//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"encoding/json"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
)

//
// newClientTestDB returns a test database that is removed after the test.
//
func newClientTestDB(t *testing.T) *DB {
	db, dbName, _ := NewTestDB("")
	t.Cleanup(func() { TestingTearDown(db, dbName) })

	return db
}

//
// addContact stores a contact that was last changed an hour ago, so that a test can see whether it changed again.
//
func addContact(t *testing.T, db *DB, contact Contact) Contact {
	if contact.AccountId == 0 {
		contact.AccountId = 33
	}

	contact.Avatar = "a.png"
	contact.UpdatedAt = time.Now().Add(-time.Hour)
	st.Assert(t, db.New().Create(&contact).Error, nil)

	return loadContact(t, db, contact.Id)
}

//
// loadContact reads a contact back, whatever business it is in.
//
func loadContact(t *testing.T, db *DB, id uint) Contact {
	contact := Contact{}
	st.Assert(t, db.New().Where("ContactsId = ?", id).First(&contact).Error, nil)

	return contact
}

//
// addClientPerson stores somebody at a client.
//
func addClientPerson(t *testing.T, db *DB, accountId uint, contactId uint, first string, email string, invoiceTo bool) ClientPerson {
	person := ClientPerson{AccountId: accountId, ContactId: contactId, FirstName: first, Email: email, InvoiceTo: invoiceTo}
	st.Assert(t, db.New().Create(&person).Error, nil)

	return person
}

//
// justNow says whether a moment is in the last minute.
//
func justNow(moment time.Time) bool {
	return time.Since(moment) < time.Minute
}

//
// TestContactUse01 - each rule looks at its own counts, and the refusal holds them.
//
func TestContactUse01(t *testing.T) {
	refusal := func(err error) apperr.Error {
		var found *apperr.Error
		st.Assert(t, errors.As(err, &found), true)

		return *found
	}

	// Nothing refers to the contact.
	st.Expect(t, ContactUse{}.CheckArchive(), nil)
	st.Expect(t, ContactUse{}.CheckDelete(), nil)
	st.Expect(t, ContactUse{}.CheckUnmark(), nil)

	// The ledger only stops a delete, with the sentence that the apps know. It comes before the rest.
	st.Expect(t, ContactUse{LedgerEntries: 1}.CheckArchive(), nil)
	st.Expect(t, ContactUse{LedgerEntries: 1}.CheckUnmark(), nil)
	st.Expect(t, ContactUse{LedgerEntries: 1, Projects: 2}.CheckDelete(), ErrContactInLedger)

	// Archived projects, time and invoices do not stop an archive, and each of them stops a delete.
	st.Expect(t, ContactUse{Projects: 3, TimeEntries: 42, Invoices: 2}.CheckArchive(), nil)

	for _, use := range []ContactUse{{Projects: 1}, {TimeEntries: 1}, {Invoices: 1}} {
		err := refusal(use.CheckDelete())
		st.Expect(t, err.Status, 409)
		st.Expect(t, err.Code, "in_use")
		st.Expect(t, err.Message, "This client has projects, time or invoices. Archive it instead.")
		st.Expect(t, err.Details, map[string]interface{}{"projects": use.Projects, "time_entries": use.TimeEntries, "invoices": use.Invoices})
	}

	// Time alone cannot exist without a project, so only these two keep a client a client.
	st.Expect(t, ContactUse{TimeEntries: 1}.CheckUnmark(), nil)

	for _, use := range []ContactUse{{Projects: 1}, {Invoices: 1}} {
		err := refusal(use.CheckUnmark())
		st.Expect(t, err.Status, 409)
		st.Expect(t, err.Code, "in_use")
		st.Expect(t, err.Message, "This client has projects or invoices, so it stays a client.")
		st.Expect(t, err.Details, map[string]interface{}{"projects": use.Projects, "invoices": use.Invoices})
	}
}

//
// TestContactUse02 - the refusal to archive names at most 20 active projects, by name.
//
func TestContactUse02(t *testing.T) {
	use := ContactUse{Projects: 3, ActiveProjects: []ProjectRef{{5, "Website refresh"}, {9, "brand guide"}, {2, "Annual report"}}}

	var refusal *apperr.Error
	st.Assert(t, errors.As(use.CheckArchive(), &refusal), true)
	st.Expect(t, refusal.Status, 409)
	st.Expect(t, refusal.Code, "active_projects")
	st.Expect(t, refusal.Message, "Archive this client's projects first.")

	details, _ := json.Marshal(refusal.Details)
	st.Expect(t, string(details), `{"projects":[{"id":2,"name":"Annual report"},{"id":9,"name":"brand guide"},{"id":5,"name":"Website refresh"}]}`)

	// The list of the caller keeps its order.
	st.Expect(t, use.ActiveProjects[0].Id, uint(5))

	use = ContactUse{}

	for i := 30; i > 0; i-- {
		use.ActiveProjects = append(use.ActiveProjects, ProjectRef{uint(i), fmt.Sprintf("Project %02d", i)})
	}

	st.Assert(t, errors.As(use.CheckArchive(), &refusal), true)
	named := refusal.Details["projects"].([]ProjectRef)
	st.Assert(t, len(named), 20)
	st.Expect(t, named[0].Name, "Project 01")
	st.Expect(t, named[19].Name, "Project 20")
}

// busyStore is a database in which every contact has the same use.
type busyStore struct {
	*DB
	use ContactUse
}

//
// GetContactUse gives the fixed answer.
//
func (b busyStore) GetContactUse(accountId uint, contactId uint) (ContactUse, error) {
	return b.use, nil
}

//
// TestContactUse03 - archive and delete follow the rules, and a refusal changes nothing.
//
func TestContactUse03(t *testing.T) {
	db := newClientTestDB(t)
	acme := addContact(t, db, Contact{Name: "Acme Studio", IsClient: true})
	addClientPerson(t, db, 33, acme.Id, "Nora", "nora@acme.example", true)

	busy := busyStore{db, ContactUse{Projects: 2, ActiveProjects: []ProjectRef{{5, "Website refresh"}}}}
	expectRefusal(t, archiveClient(busy, 33, acme.Id), 409, "active_projects")
	expectRefusal(t, deleteContact(busy, 33, acme.Id), 409, "in_use")
	st.Expect(t, loadContact(t, db, acme.Id), acme)
	st.Expect(t, countPeople(t, db), 1)

	// Without an active project it can be archived, and still not be deleted.
	busy.use.ActiveProjects = nil
	st.Expect(t, archiveClient(busy, 33, acme.Id), nil)
	st.Expect(t, loadContact(t, db, acme.Id).ArchivedAt != nil, true)
	expectRefusal(t, deleteContact(busy, 33, acme.Id), 409, "in_use")

	// An archived client stays archived, whatever it has.
	busy.use.ActiveProjects = []ProjectRef{{5, "Website refresh"}}
	st.Expect(t, archiveClient(busy, 33, acme.Id), nil)
}

//
// TestGetContactUse01 - the entries of this contact in this business are counted, and no others.
//
func TestGetContactUse01(t *testing.T) {
	db := newClientTestDB(t)
	acme := addContact(t, db, Contact{Name: "Acme Studio"})
	other := addContact(t, db, Contact{Name: "Hilltop Air"})

	newTestEntry(db, 33, acme.Id, 1, 1)
	newTestEntry(db, 33, acme.Id, 1, 2)
	newTestEntry(db, 33, other.Id, 1, 3)
	newTestEntry(db, 34, acme.Id, 1, 4)

	use, err := db.GetContactUse(33, acme.Id)
	st.Expect(t, err, nil)
	st.Expect(t, use, ContactUse{LedgerEntries: 2})

	// A count that fails is not a count of 0, which would allow a delete.
	st.Assert(t, db.New().DropTable(&Ledger{}).Error, nil)
	_, err = db.GetContactUse(33, acme.Id)
	st.Reject(t, err, nil)
	st.Reject(t, db.ArchiveClient(33, addContact(t, db, Contact{Name: "Northwind", IsClient: true}).Id), nil)
	st.Reject(t, db.DeleteContactByAccountAndId(33, acme.Id), nil)
	st.Expect(t, loadContact(t, db, acme.Id).Name, "Acme Studio")
}

//
// TestMarkContactAsClient01 - only is_client and updated_at change, and a second call writes nothing.
//
func TestMarkContactAsClient01(t *testing.T) {
	db := newClientTestDB(t)
	before := addContact(t, db, Contact{Name: "Acme Studio", Phone: "555-0188", Address2: "Floor 2", StripeCustID: "cus_1"})
	other := addContact(t, db, Contact{Name: "Hilltop Air"})

	st.Expect(t, db.MarkContactAsClient(33, before.Id), nil)

	after := loadContact(t, db, before.Id)
	st.Expect(t, after.IsClient, true)
	st.Expect(t, justNow(before.UpdatedAt), false)
	st.Expect(t, justNow(after.UpdatedAt), true)

	before.IsClient, before.UpdatedAt = true, after.UpdatedAt
	st.Expect(t, after, before)
	st.Expect(t, loadContact(t, db, other.Id), other)

	// A client that is one already, archived or not, stays as it is.
	st.Expect(t, db.MarkContactAsClient(33, before.Id), nil)
	st.Expect(t, loadContact(t, db, before.Id), after)

	archivedAt := time.Now().Add(-time.Hour)
	archived := addContact(t, db, Contact{Name: "Northwind", IsClient: true, ArchivedAt: &archivedAt})
	st.Expect(t, db.MarkContactAsClient(33, archived.Id), nil)
	st.Expect(t, loadContact(t, db, archived.Id), archived)

	// A contact of another business, and none at all.
	expectRefusal(t, db.MarkContactAsClient(34, other.Id), 404, "not_found")
	expectRefusal(t, db.MarkContactAsClient(33, 9999), 404, "not_found")
	st.Expect(t, loadContact(t, db, other.Id), other)
}

//
// TestArchiveClient01 - archive and restore write only their own column, and a second call keeps the first date.
//
func TestArchiveClient01(t *testing.T) {
	db := newClientTestDB(t)
	before := addContact(t, db, Contact{Name: "Acme Studio", Phone: "555-0188", IsClient: true})
	st.Expect(t, justNow(before.UpdatedAt), false)

	st.Expect(t, db.ArchiveClient(33, before.Id), nil)
	archived := loadContact(t, db, before.Id)
	st.Assert(t, archived.ArchivedAt != nil, true)
	st.Expect(t, justNow(*archived.ArchivedAt), true)
	st.Expect(t, justNow(archived.UpdatedAt), true)
	st.Expect(t, archived.IsClient, true)
	st.Expect(t, archived.Phone, "555-0188")

	// Twice in a row.
	st.Expect(t, db.ArchiveClient(33, before.Id), nil)
	st.Expect(t, loadContact(t, db, before.Id), archived)

	// Back to where it was, except for updated_at.
	st.Assert(t, db.New().Model(&Contact{}).Where("ContactsId = ?", before.Id).UpdateColumn("ContactsUpdatedAt", before.UpdatedAt).Error, nil)
	st.Expect(t, db.RestoreClient(33, before.Id), nil)
	restored := loadContact(t, db, before.Id)
	st.Expect(t, justNow(restored.UpdatedAt), true)
	before.UpdatedAt = restored.UpdatedAt
	st.Expect(t, restored, before)

	// Restoring what is not archived changes nothing.
	st.Expect(t, db.RestoreClient(33, before.Id), nil)
	st.Expect(t, loadContact(t, db, before.Id), restored)
}

//
// TestArchiveClient02 - a plain contact and a contact of another business are refused, and stay as they were.
//
func TestArchiveClient02(t *testing.T) {
	db := newClientTestDB(t)
	archivedAt := time.Now().Add(-time.Hour)
	plain := addContact(t, db, Contact{Name: "Hilltop Air"})
	strange := addContact(t, db, Contact{AccountId: 34, Name: "Acme Studio", IsClient: true})
	gone := addContact(t, db, Contact{AccountId: 34, Name: "Northwind", IsClient: true, ArchivedAt: &archivedAt})

	expectRefusal(t, db.ArchiveClient(33, plain.Id), 422, "not_a_client")
	expectRefusal(t, db.ArchiveClient(33, strange.Id), 404, "not_found")
	expectRefusal(t, db.RestoreClient(33, gone.Id), 404, "not_found")
	st.Expect(t, db.RestoreClient(33, plain.Id), nil)

	st.Expect(t, loadContact(t, db, plain.Id), plain)
	st.Expect(t, loadContact(t, db, strange.Id), strange)
	st.Expect(t, loadContact(t, db, gone.Id), gone)
}

//
// TestGetInvoiceRecipients01 - the contact comes first with its display name, then the people who get invoices, by
// id. One address is in the list once.
//
func TestGetInvoiceRecipients01(t *testing.T) {
	db := newClientTestDB(t)

	expect := func(contactId uint, want ...Recipient) {
		got, err := db.GetInvoiceRecipients(33, contactId)
		st.Expect(t, err, nil)
		st.Expect(t, got, append([]Recipient{}, want...))
	}

	// Nobody.
	empty := addContact(t, db, Contact{Name: "Hilltop Air"})
	expect(empty.Id)

	// Only the email of the contact, which is a person.
	jane := addContact(t, db, Contact{FirstName: "Jane", LastName: "Baker", Email: "jane@baker.example"})
	expect(jane.Id, Recipient{"Jane Baker", "jane@baker.example"})

	// Only people, and not those without the switch or at another client or business.
	addClientPerson(t, db, 33, empty.Id, "Zoe", "zoe@hilltop.example", true)
	addClientPerson(t, db, 33, empty.Id, "Adam", "adam@hilltop.example", true)
	addClientPerson(t, db, 33, empty.Id, "Nora", "nora@hilltop.example", false)
	addClientPerson(t, db, 34, empty.Id, "Sue", "sue@hilltop.example", true)
	addClientPerson(t, db, 33, empty.Id, "", "office@hilltop.example", true)
	expect(empty.Id, Recipient{"Zoe", "zoe@hilltop.example"}, Recipient{"Adam", "adam@hilltop.example"}, Recipient{"", "office@hilltop.example"})

	// The same address at the contact and at a person, in other letters.
	acme := addContact(t, db, Contact{Name: "Acme Studio", FirstName: "Ana", Email: "Hello@Acme.example"})
	addClientPerson(t, db, 33, acme.Id, "Ana", "hello@acme.example", true)
	addClientPerson(t, db, 33, acme.Id, "Leo", "leo@acme.example", true)
	expect(acme.Id, Recipient{"Acme Studio", "Hello@Acme.example"}, Recipient{"Leo", "leo@acme.example"})

	_, err := db.GetInvoiceRecipients(34, acme.Id)
	expectRefusal(t, err, 404, "not_found")
}

//
// TestGetContactUse02 - projects, and the time on them, of this contact in this business. Only active projects are
// named.
//
func TestGetContactUse02(t *testing.T) {
	s := newProjectTest(t)
	active, archived := s.create(s.draft("Website")), s.create(s.draft("Old"))
	draft := s.draft("Theirs")
	draft.Project.ContactId = addContact(t, s.db, Contact{Name: "Northwind"}).Id
	other := s.create(draft)

	s.time(active.Id, s.design.Id, nil)
	s.time(archived.Id, s.design.Id, nil)
	s.time(other.Id, s.design.Id, nil)
	deleted := s.time(active.Id, s.design.Id, nil)
	st.Assert(t, s.db.New().Delete(&deleted).Error, nil)
	st.Assert(t, s.db.ArchiveProject(33, archived.Id), nil)

	use, err := s.db.GetContactUse(33, s.acme.Id)
	st.Expect(t, err, nil)
	st.Expect(t, use, ContactUse{Projects: 2, TimeEntries: 2, ActiveProjects: []ProjectRef{{Id: active.Id, Name: "Website"}}})

	use, err = s.db.GetContactUse(34, s.acme.Id)
	st.Expect(t, err, nil)
	st.Expect(t, use, ContactUse{})
}

//
// TestArchiveClient03 - an active project stops an archive, and an archived one stops only a delete. A project that is
// gone stops nothing.
//
func TestArchiveClient03(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))

	err := s.db.ArchiveClient(33, s.acme.Id)
	expectRefusal(t, err, 409, "active_projects")
	st.Expect(t, err.(*apperr.Error).Details, map[string]interface{}{"projects": []ProjectRef{{Id: project.Id, Name: "Website"}}})
	expectRefusal(t, s.db.DeleteContactByAccountAndId(33, s.acme.Id), 409, "in_use")

	st.Assert(t, s.db.ArchiveProject(33, project.Id), nil)
	st.Expect(t, s.db.ArchiveClient(33, s.acme.Id), nil)
	expectRefusal(t, s.db.DeleteContactByAccountAndId(33, s.acme.Id), 409, "in_use")

	st.Assert(t, s.db.DeleteProjectByAccountAndId(33, project.Id), nil)
	st.Expect(t, s.db.DeleteContactByAccountAndId(33, s.acme.Id), nil)
}

//
// TestFillClientFigures01 - each client gets the number of its own active projects.
//
func TestFillClientFigures01(t *testing.T) {
	s := newProjectTest(t)
	s.create(s.draft("Website"))
	s.create(s.draft("Brand guide"))
	st.Assert(t, s.db.ArchiveProject(33, s.create(s.draft("Old")).Id), nil)
	other := addContact(t, s.db, Contact{Name: "Northwind"})

	clients := []Client{{Contact: other}, {Contact: s.acme}}
	st.Expect(t, s.db.FillClientFigures(33, clients, time.Now()), nil)
	st.Expect(t, clients[0].ActiveProjectCount, 0)
	st.Expect(t, clients[1].ActiveProjectCount, 2)
	st.Expect(t, clients[1].UnbilledCents, int64(0))
	st.Expect(t, s.db.FillClientFigures(33, nil, time.Now()), nil)
}

//
// TestFillClientFigures02 - a client shows what its open invoices still bring in, and the late part of it.
//
func TestFillClientFigures02(t *testing.T) {
	s := newInvoiceTest(t)
	s.worth(900)
	s.write(s.worth(5000).Id, map[string]interface{}{"state": InvoiceOpen, "due_date": Account{}.Today(time.Now())})
	s.write(s.worth(700).Id, map[string]interface{}{"state": InvoiceOpen, "due_date": Account{}.Today(time.Now()).AddDays(-1)})

	clients := []Client{{Contact: addContact(t, s.db, Contact{Name: "Northwind"})}, {Contact: s.acme}}
	st.Expect(t, s.db.FillClientFigures(33, clients, time.Now()), nil)
	st.Expect(t, []int64{clients[0].OutstandingCents, clients[0].LateCents}, []int64{0, 0})
	st.Expect(t, []int64{clients[1].OutstandingCents, clients[1].LateCents}, []int64{5700, 700})
}

//
// TestDeleteContactWithInvoice01 - a client with an invoice stays, and can still be archived.
//
func TestDeleteContactWithInvoice01(t *testing.T) {
	s := newInvoiceTest(t)
	northwind := addContact(t, s.db, Contact{Name: "Northwind", IsClient: true})
	invoice := s.bill(func(i *InvoiceInput) { i.ClientId = &northwind.Id })

	err := s.db.DeleteContactByAccountAndId(33, northwind.Id)
	expectRefusal(t, err, 409, "in_use")
	st.Expect(t, err.(*apperr.Error).Details, map[string]interface{}{"projects": 0, "time_entries": 0, "invoices": 1})
	st.Expect(t, s.db.ArchiveClient(33, northwind.Id), nil)

	// The last bill often comes after the work.
	s.bill(func(i *InvoiceInput) { i.ClientId = &northwind.Id })

	use, err := s.db.GetContactUse(34, northwind.Id)
	st.Expect(t, err, nil)
	st.Expect(t, use.Invoices, 0)

	st.Expect(t, s.db.DeleteInvoice(33, invoice.Id), nil)
	expectRefusal(t, s.db.DeleteContactByAccountAndId(33, northwind.Id), 409, "in_use")
	st.Expect(t, s.db.DeleteInvoice(33, invoice.Id+1), nil)
	st.Expect(t, s.db.DeleteContactByAccountAndId(33, northwind.Id), nil)
}

/* End File */
