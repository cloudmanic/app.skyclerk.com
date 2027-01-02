//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"sort"
	"strings"
	"time"

	"app.skyclerk.com/backend/library/apperr"
)

// maxProjectsInRefusal is how many projects an error names. A client with hundreds would fill the screen.
const maxProjectsInRefusal = 20

// Client is a contact with the figures of the work for it. The figures are not on Contact, because that is also
// inside every ledger entry, where nobody fills them.
type Client struct {
	Contact
	DisplayName        string `json:"display_name"`
	ActiveProjectCount int    `json:"active_project_count"` // Projects that are not archived
	UnbilledCents      int64  `json:"unbilled_cents"`       // Work that is on no invoice yet, in archived projects too
	OutstandingCents   int64  `json:"outstanding_cents"`    // What is still due on open invoices
	LateCents          int64  `json:"late_cents"`           // The part of OutstandingCents that is past its due date
}

// ContactUse says what refers to a contact.
type ContactUse struct {
	LedgerEntries  int
	Projects       int // Archived ones too
	ActiveProjects []ProjectRef
	TimeEntries    int
	Invoices       int
}

// ProjectRef names a project inside another object.
type ProjectRef struct {
	Id   uint   `json:"id"`
	Name string `json:"name"`
}

// Recipient is one address an invoice goes to.
type Recipient struct {
	Name  string `json:"name"`
	Email string `json:"email"`
}

//
// CheckArchive returns nil when the client may be archived, and otherwise the refusal. Only active projects are
// in the way: an archived client can still get a last invoice and pay it.
//
func (u ContactUse) CheckArchive() error {
	if len(u.ActiveProjects) == 0 {
		return nil
	}

	projects := append([]ProjectRef{}, u.ActiveProjects...)
	sort.SliceStable(projects, func(i, j int) bool {
		return strings.ToLower(projects[i].Name) < strings.ToLower(projects[j].Name)
	})

	return apperr.Conflict("active_projects", "Archive this client's projects first.").
		With("projects", projects[:min(len(projects), maxProjectsInRefusal)])
}

//
// CheckDelete returns nil when nothing refers to the contact, and otherwise the refusal. The ledger comes first,
// because the apps look for its sentence.
//
func (u ContactUse) CheckDelete() error {
	if u.LedgerEntries > 0 {
		return ErrContactInLedger
	}

	if u.Projects == 0 && u.TimeEntries == 0 && u.Invoices == 0 {
		return nil
	}

	return apperr.Conflict(apperr.CodeInUse, "This client has projects, time or invoices. Archive it instead.").
		With("projects", u.Projects).
		With("time_entries", u.TimeEntries).
		With("invoices", u.Invoices)
}

//
// CheckUnmark returns nil when the client may become a plain contact again, and otherwise the refusal.
//
func (u ContactUse) CheckUnmark() error {
	if u.Projects == 0 && u.Invoices == 0 {
		return nil
	}

	return apperr.Conflict(apperr.CodeInUse, "This client has projects or invoices, so it stays a client.").
		With("projects", u.Projects).
		With("invoices", u.Invoices)
}

//
// GetContactUse counts what refers to a contact, for the archive and delete rules.
//
func (t *DB) GetContactUse(accountId uint, contactId uint) (ContactUse, error) {
	use := ContactUse{}
	err := t.New().Model(&Ledger{}).Where("LedgerAccountId = ? AND LedgerContactId = ?", accountId, contactId).Count(&use.LedgerEntries).Error

	if err != nil {
		return ContactUse{}, err
	}

	projects := []Project{}

	if err := t.New().Select("id, name, archived_at").Where("account_id = ? AND contact_id = ?", accountId, contactId).Order("id").Find(&projects).Error; err != nil {
		return ContactUse{}, err
	}

	use.Projects = len(projects)

	for _, project := range projects {
		if project.ArchivedAt == nil {
			use.ActiveProjects = append(use.ActiveProjects, ProjectRef{Id: project.Id, Name: project.Name})
		}
	}

	// Time belongs to a project, and only through that to a client.
	err = t.New().Model(&TimeEntry{}).
		Where("account_id = ? AND project_id IN (SELECT id FROM projects WHERE account_id = ? AND contact_id = ?)", accountId, accountId, contactId).
		Count(&use.TimeEntries).Error

	if err != nil {
		return ContactUse{}, err
	}

	err = t.New().Model(&Invoice{}).Where("+account_id = ? AND contact_id = ?", accountId, contactId).Count(&use.Invoices).Error

	if err != nil {
		return ContactUse{}, err
	}

	return use, nil
}

//
// FillClientFigures fills the figures of a whole page of clients, with one grouped query for each figure.
//
func (t *DB) FillClientFigures(accountId uint, clients []Client, now time.Time) error {
	if len(clients) == 0 {
		return nil
	}

	// A page can hold every contact of the business, which is more ids than one statement takes. So this counts the
	// projects of all clients.
	counts := []struct {
		ContactId uint
		Projects  int
	}{}

	err := t.New().Raw("SELECT contact_id, COUNT(*) AS projects FROM projects WHERE account_id = ? AND archived_at IS NULL GROUP BY contact_id", accountId).Scan(&counts).Error

	if err != nil {
		return err
	}

	active := map[uint]int{}

	for _, row := range counts {
		active[row.ContactId] = row.Projects
	}

	due, err := t.GetDueByClient(accountId, now)

	if err != nil {
		return err
	}

	// UnbilledCents stays at 0, because nothing calculates unbilled work.
	for key, client := range clients {
		clients[key].ActiveProjectCount = active[client.Id]
		clients[key].OutstandingCents, clients[key].LateCents = due[client.Id].OutstandingCents, due[client.Id].LateCents
	}

	return nil
}

//
// MarkContactAsClient makes a contact a client. It writes nothing when it already is one, so an archived client
// stays archived. Call it in the transaction that gives the contact its first person, project or invoice.
//
func (t *DB) MarkContactAsClient(accountId uint, contactId uint) error {
	result := t.New().Model(&Contact{}).
		Where("ContactsAccountId = ? AND ContactsId = ? AND is_client = ?", accountId, contactId, false).
		Updates(map[string]interface{}{"is_client": true})

	if result.Error != nil || result.RowsAffected > 0 {
		return result.Error
	}

	// Nothing was written: it is a client already, or there is no such contact.
	_, err := t.FindContact(accountId, contactId)

	return err
}

//
// ArchiveClient sets archived_at. A client that is archived already keeps its date.
//
func (t *DB) ArchiveClient(accountId uint, contactId uint) error {
	return t.Transaction(func(tx Datastore) error { return archiveClient(tx, accountId, contactId) })
}

//
// RestoreClient clears archived_at. It does nothing to a contact that is not archived.
//
func (t *DB) RestoreClient(accountId uint, contactId uint) error {
	return t.Transaction(func(tx Datastore) error {
		contact, err := tx.FindContact(accountId, contactId)

		if err != nil || contact.ArchivedAt == nil {
			return err
		}

		return saveArchivedAt(tx, accountId, contactId, nil)
	})
}

//
// GetInvoiceRecipients returns who receives the invoices of a client, the contact's own email first. Each address
// is in the list once. An empty list is not an error.
//
func (t *DB) GetInvoiceRecipients(accountId uint, contactId uint) ([]Recipient, error) {
	contact, err := t.FindContact(accountId, contactId)

	if err != nil {
		return nil, err
	}

	people := []ClientPerson{}

	if err := t.New().Where("account_id = ? AND contact_id = ? AND invoice_to = ?", accountId, contactId, true).Order("id ASC").Find(&people).Error; err != nil {
		return nil, err
	}

	all := []Recipient{{Name: contact.DisplayName(), Email: strings.TrimSpace(contact.Email)}}

	for _, person := range people {
		all = append(all, Recipient{Name: person.FullName(), Email: strings.TrimSpace(person.Email)})
	}

	recipients := []Recipient{}
	seen := map[string]bool{"": true}

	for _, row := range all {
		if key := strings.ToLower(row.Email); !seen[key] {
			seen[key] = true
			recipients = append(recipients, row)
		}
	}

	return recipients, nil
}

// ------------------ Helper Functions --------------------- //

//
// archiveClient does the work of ArchiveClient inside its transaction.
//
func archiveClient(tx Datastore, accountId uint, contactId uint) error {
	contact, err := tx.FindContact(accountId, contactId)

	if err != nil {
		return err
	}

	if !contact.IsClient {
		return apperr.Refused("not_a_client", "Only a client can be archived.")
	}

	if contact.ArchivedAt != nil {
		return nil
	}

	use, err := tx.GetContactUse(accountId, contactId)

	if err != nil {
		return err
	}

	if err := use.CheckArchive(); err != nil {
		return err
	}

	now := time.Now()

	return saveArchivedAt(tx, accountId, contactId, &now)
}

//
// saveArchivedAt writes only the archive date. A save of the whole row could undo a change that somebody else
// just made.
//
func saveArchivedAt(tx Datastore, accountId uint, contactId uint, moment *time.Time) error {
	return tx.New().Model(&Contact{}).Where("ContactsAccountId = ? AND ContactsId = ?", accountId, contactId).
		Updates(map[string]interface{}{"archived_at": moment}).Error
}

/* End File */
