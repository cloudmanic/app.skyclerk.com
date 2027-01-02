//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/mattn/go-sqlite3"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/helpers"
	"app.skyclerk.com/backend/library/invoicing"
	"app.skyclerk.com/backend/library/money"
)

// The stored states of an invoice. What a person sees is its display status.
const (
	InvoiceDraft  = "draft"
	InvoiceOpen   = "open" // It was sent, and money is still due
	InvoicePaid   = "paid"
	InvoiceClosed = "closed" // It was written off
)

// What a person sees. DisplayStatus and displayStatusSql work it out.
const (
	DisplayDraft      = "draft"
	DisplaySent       = "sent"
	DisplayViewed     = "viewed"
	DisplayPartial    = "partial"
	DisplayLate       = "late"
	DisplayPaid       = "paid"
	DisplayWrittenOff = "written_off"
)

// What an invoice was made from.
const InvoiceSourceBlank = "blank"

// InvoiceOnlineNone is the online state while nobody is paying on a payment page.
const InvoiceOnlineNone = "none"

const (
	maxInvoiceNumber  = 30
	maxPoNumber       = 60
	maxInvoiceSubject = 200
	maxTaxName        = 40
	maxInvoiceNotes   = 5000
	publicTokenLength = 32
	maxNumberRetries  = 5
	chooseDay         = "Choose a day."
	firstTaxFirst     = "Fill in the first tax before the second."
)

// displayStatusSql is DisplayStatus in SQL. Its one argument is today in the time zone of the business. A test compares
// the two.
const displayStatusSql = `CASE
	WHEN invoices.state = 'draft' THEN 'draft'
	WHEN invoices.state = 'closed' THEN 'written_off'
	WHEN invoices.state = 'paid' THEN 'paid'
	WHEN invoices.due_date < ? THEN 'late'
	WHEN invoices.paid_cents > 0 THEN 'partial'
	WHEN unixepoch(invoices.last_viewed_at) >= unixepoch(invoices.sent_at) THEN 'viewed'
	ELSE 'sent' END`

// invoiceRowColumns are the columns that a row of a list needs. The notes and the stored copies can be long.
const invoiceRowColumns = `invoices.id, invoices.number, invoices.contact_id, invoices.subject, invoices.state, invoices.issue_date,
	invoices.due_date, invoices.terms, invoices.currency, invoices.total_cents, invoices.paid_cents, invoices.due_cents, invoices.paid_on,
	invoices.closed_at, invoices.sent_at, invoices.last_viewed_at, invoices.online_state, invoices.updated_at`

// Invoice asks one client for money. Only the totals engine fills the calculated amounts, and only a payment changes
// PaidCents.
//
// No tag has a default, because GORM would then store it for a false or a 0.
type Invoice struct {
	Id                 uint       `gorm:"primary_key" json:"id"`
	CreatedAt          time.Time  `sql:"not null" json:"created_at"`
	UpdatedAt          time.Time  `sql:"not null" json:"updated_at"`
	AccountId          uint       `sql:"not null" gorm:"unique_index:idx_invoices_account_number,idx_invoices_client_uuid" json:"account_id"`
	ContactId          uint       `sql:"not null" gorm:"index" json:"client_id"` // The client
	Number             string     `sql:"not null" gorm:"type:varchar(30);unique_index:idx_invoices_account_number" json:"number"`
	NumberHead         string     `sql:"not null" gorm:"type:varchar(30)" json:"-"` // Number without the digits at its end
	NumberValue        int64      `sql:"not null" json:"-"`                         // Those digits. 0 = there are none
	PoNumber           string     `sql:"not null" gorm:"type:varchar(60)" json:"po_number"`
	Subject            string     `sql:"not null" gorm:"type:varchar(200)" json:"subject"`
	State              string     `sql:"not null" gorm:"type:varchar(10);index" json:"state"`
	IssueDate          day.Day    `sql:"not null;type:TEXT" json:"issue_date"`
	DueDate            day.Day    `sql:"not null;type:TEXT" json:"due_date"` // Filled in also when the terms decide it
	Terms              string     `sql:"not null" gorm:"type:varchar(20)" json:"terms"`
	Currency           string     `sql:"not null" gorm:"type:varchar(3)" json:"currency"` // That of the business when the invoice was made
	Notes              string     `sql:"not null;type:TEXT" json:"notes"`                 // Printed under the lines
	DiscountPercent    float64    `sql:"not null" gorm:"type:decimal(6,3)" json:"discount_percent"`
	TaxName            string     `sql:"not null" gorm:"type:varchar(40)" json:"tax_name"`
	TaxPercent         float64    `sql:"not null" gorm:"type:decimal(6,3)" json:"tax_percent"` // 0 = no tax
	Tax2Name           string     `sql:"not null" gorm:"column:tax2_name;type:varchar(40)" json:"tax2_name"`
	Tax2Percent        float64    `sql:"not null" gorm:"column:tax2_percent;type:decimal(6,3)" json:"tax2_percent"`
	Tax2Compound       bool       `sql:"not null" gorm:"column:tax2_compound" json:"tax2_compound"` // Tax 2 is charged on top of tax 1
	SubtotalCents      int64      `sql:"not null" json:"subtotal_cents"`
	DiscountCents      int64      `sql:"not null" json:"discount_cents"`
	TaxCents           int64      `sql:"not null" json:"tax_cents"`
	Tax2Cents          int64      `sql:"not null" gorm:"column:tax2_cents" json:"tax2_cents"`
	TotalCents         int64      `sql:"not null" json:"total_cents"`
	PaidCents          int64      `sql:"not null" json:"paid_cents"`
	DueCents           int64      `sql:"not null" json:"due_cents"` // Below 0 when too much was paid. StillDueCents never is
	RefundedCents      int64      `sql:"not null" json:"refunded_cents"`
	SentAt             *time.Time `json:"sent_at"`
	FirstViewedAt      *time.Time `json:"first_viewed_at"`
	LastViewedAt       *time.Time `json:"last_viewed_at"`
	PaidAt             *time.Time `json:"paid_at"` // When Skyclerk learned that it was paid, which can be a week after PaidOn
	ClosedAt           *time.Time `json:"closed_at"`
	PaidOn             day.Day    `sql:"not null;type:TEXT" json:"paid_on"` // The day of the last payment. Blank until it is paid
	ViewCount          int        `sql:"not null" json:"view_count"`
	PublicToken        string     `sql:"not null" gorm:"type:varchar(64);unique_index" json:"-"` // Opens the invoice without a sign-in, so no reply may show it
	PayCard            bool       `sql:"not null" json:"pay_card"`
	PayAch             bool       `sql:"not null" json:"pay_ach"`
	OnlineState        string     `sql:"not null" gorm:"type:varchar(12)" json:"online_state"`
	RemindersOff       bool       `sql:"not null" json:"reminders_off"`
	FromSnapshot       string     `sql:"not null;type:TEXT" json:"-"` // Who sent it, as it was printed. Blank = show live values
	ToSnapshot         string     `sql:"not null;type:TEXT" json:"-"`
	Source             string     `sql:"not null" gorm:"type:varchar(12)" json:"source"`
	RecurringInvoiceId uint       `sql:"not null" json:"recurring_invoice_id"`
	EstimateId         uint       `sql:"not null" json:"estimate_id"`
	CreatedById        uint       `sql:"not null" json:"created_by_id"`
	ClientUuid         *string    `gorm:"type:varchar(36);unique_index:idx_invoices_client_uuid" json:"client_uuid"`
}

// InvoiceInput is an invoice as somebody sends it. A field that is nil was left out. The days are text, so that a wrong
// one is an error of its field and not of the whole body.
type InvoiceInput struct {
	ClientUuid      *string            `json:"client_uuid"` // Only for a new invoice
	ClientId        *uint              `json:"client_id"`
	Number          *string            `json:"number"`
	PoNumber        *string            `json:"po_number"`
	Subject         *string            `json:"subject"`
	IssueDate       *string            `json:"issue_date"`
	DueDate         *string            `json:"due_date"` // Only with custom terms
	Terms           *string            `json:"terms"`
	Notes           *string            `json:"notes"`
	DiscountPercent *float64           `json:"discount_percent"`
	TaxName         *string            `json:"tax_name"`
	TaxPercent      *float64           `json:"tax_percent"`
	Tax2Name        *string            `json:"tax2_name"`
	Tax2Percent     *float64           `json:"tax2_percent"`
	Tax2Compound    *bool              `json:"tax2_compound"`
	Lines           []InvoiceLineInput `json:"lines"`
	EditPaid        bool               `json:"edit_paid"` // Says that changing a paid invoice is no accident
	Source          string             `json:"-"`         // For a new invoice. Blank = blank
}

// InvoiceDefaults is what a new invoice starts with for each field that was left out.
type InvoiceDefaults struct {
	Terms           string
	Subject         string
	Notes           string
	DiscountPercent float64
	TaxName         string
	TaxPercent      float64
	Tax2Name        string
	Tax2Percent     float64
	Tax2Compound    bool
}

// InvoicePlan is an invoice as a save would store it, with everything that is wrong with it.
type InvoicePlan struct {
	Before        Invoice // As it is stored. Blank for a new one
	Invoice       Invoice
	Lines         []InvoiceLine
	Problems      map[string]string // A message for each field that is wrong
	ClientUnknown bool              // The business has no such client
	before        []InvoiceLine
	business      Account
}

// InvoiceSender is who an invoice comes from, as it prints.
type InvoiceSender struct {
	Name         string   `json:"name"`
	AddressLine1 string   `json:"address_line1"`
	AddressLine2 string   `json:"address_line2"`
	City         string   `json:"city"`
	State        string   `json:"state"`
	Zip          string   `json:"zip"`
	Country      string   `json:"country"`
	Phone        string   `json:"phone"`
	Email        string   `json:"email"`
	Website      string   `json:"website"`
	TaxId        string   `json:"tax_id"`
	LogoUrl      *string  `json:"logo_url"`      // Signed, and works for 5 minutes
	AddressLines []string `json:"address_lines"` // Ready to draw
}

// InvoiceReceiver is who an invoice is for, as it prints.
type InvoiceReceiver struct {
	Name         string   `json:"name"`
	AddressLine1 string   `json:"address_line1"`
	AddressLine2 string   `json:"address_line2"`
	City         string   `json:"city"`
	State        string   `json:"state"`
	Zip          string   `json:"zip"`
	Country      string   `json:"country"`
	AddressLines []string `json:"address_lines"`
}

// InvoiceDetails is an invoice with everything that its page shows.
type InvoiceDetails struct {
	Invoice
	Client         ClientRef
	From           InvoiceSender
	To             InvoiceReceiver
	DetailsAreLive bool // From and To are what the business and the client are now, and not a stored copy
	Lines          []InvoiceLineDetails
	CreatedBy      *UserRef // Nil when nobody is known to have made it
	Today          day.Day  // In the time zone of the business, for IsLate
}

// InvoiceQuery says which invoices a list wants. Order and Sort go into the SQL, so they never come straight from a
// request.
type InvoiceQuery struct {
	States          []string // Nil = every state, as with the three lists below
	DisplayStatuses []string
	ClientIds       []uint
	ProjectIds      []uint  // Invoices with a line for one of these projects
	From            day.Day // The first and the last issue date. Blank = open
	To              day.Day
	Search          string  // Text in the number, the subject or the name of the client
	Today           day.Day // In the time zone of the business
	UpdatedSince    *time.Time
	Order           string
	Sort            string
	Page            int
	Limit           int
}

// InvoiceRow is an invoice in a list. It has only the fields that a list shows.
type InvoiceRow struct {
	Invoice
	Client ClientRef
}

// InvoiceSummaryQuery says what the figures are about.
type InvoiceSummaryQuery struct {
	ClientId *uint   // Nil = every client
	From     day.Day // The period of the money that came in. Blank both = this year until today
	To       day.Day
}

// InvoiceSum is a number of invoices and what is still due on them.
type InvoiceSum struct {
	Count    int   `json:"count"`
	DueCents int64 `json:"due_cents"`
}

// InvoiceDraftSum is a number of drafts and what they add up to.
type InvoiceDraftSum struct {
	Count      int   `json:"count"`
	TotalCents int64 `json:"total_cents"`
}

// InvoicePaidSum is the money that came in over some days. Count is the number of payments.
type InvoicePaidSum struct {
	From        day.Day `json:"from"`
	To          day.Day `json:"to"`
	Count       int     `json:"count"`
	AmountCents int64   `json:"amount_cents"`
}

// InvoiceSummary has the figures for the top of the list. All sums are in the present currency of the business.
type InvoiceSummary struct {
	Currency           string          `json:"currency"`
	Today              day.Day         `json:"today"`
	Open               InvoiceSum      `json:"open"` // Late ones too
	Late               InvoiceSum      `json:"late"` // The part of Open that is past due
	Draft              InvoiceDraftSum `json:"draft"`
	Paid               InvoicePaidSum  `json:"paid"`
	OtherCurrencyCount int             `json:"other_currency_count"` // Open invoices and drafts that are in no sum
}

// ClientDue is what a client still has to pay.
type ClientDue struct {
	OutstandingCents int64
	LateCents        int64 // The part of OutstandingCents that is past due
}

// invoicePayments says what is known about the payments of an invoice.
type invoicePayments struct {
	count   int     // Those that failed do not count
	lastDay day.Day // Blank without a payment
}

//
// DisplayStatus returns the word that a person sees. Today is the day in the time zone of the business. The first rule
// that fits decides.
//
func (i Invoice) DisplayStatus(today day.Day) string {
	switch {
	case i.State == InvoiceDraft:
		return DisplayDraft
	case i.State == InvoiceClosed:
		return DisplayWrittenOff
	case i.State == InvoicePaid:
		return DisplayPaid
	case i.IsLate(today):
		return DisplayLate
	case i.PaidCents > 0:
		return DisplayPartial

	// An invoice that was sent again is new to the client. Whole seconds are what the replies show and what SQL compares.
	case i.LastViewedAt != nil && i.SentAt != nil && i.LastViewedAt.Unix() >= i.SentAt.Unix():
		return DisplayViewed
	}

	return DisplaySent
}

//
// IsLate says whether money is still due after the due date. An invoice that is due today is not late.
//
func (i Invoice) IsLate(today day.Day) bool {
	return i.State == InvoiceOpen && i.DueDate.Before(today)
}

//
// DaysLate returns the days since the due date, and 0 for an invoice that is not late.
//
func (i Invoice) DaysLate(today day.Day) int {
	if !i.IsLate(today) {
		return 0
	}

	return i.DueDate.DaysUntil(today)
}

//
// StillDueCents returns what the client still has to pay.
//
func (i Invoice) StillDueCents() int64 {
	return max(i.DueCents, 0)
}

//
// OverpaidCents returns what was paid too much.
//
func (i Invoice) OverpaidCents() int64 {
	return max(-i.DueCents, 0)
}

//
// InvoiceDefaultsFor returns what a new invoice for this client starts with. The contact is 0 while nobody has chosen one.
// It is the only place that turns settings into an invoice.
//
func (t *DB) InvoiceDefaultsFor(accountId uint, contactId uint) (InvoiceDefaults, error) {
	settings, err := t.GetInvoiceSettings(accountId)

	return settings.invoiceDefaults(), err
}

//
// GetInvoiceByAccountAndId returns an invoice without its lines.
//
func (t *DB) GetInvoiceByAccountAndId(accountId uint, id uint) (Invoice, error) {
	invoice := Invoice{}
	result := t.New().Where("account_id = ? AND id = ?", accountId, id).First(&invoice)

	if result.RecordNotFound() {
		return Invoice{}, apperr.NotFound("Invoice")
	}

	return invoice, result.Error
}

//
// GetInvoiceDetails returns an invoice with its lines and everything that its page shows.
//
func (t *DB) GetInvoiceDetails(accountId uint, id uint, now time.Time) (InvoiceDetails, error) {
	invoice, err := t.GetInvoiceByAccountAndId(accountId, id)

	if err != nil {
		return InvoiceDetails{}, err
	}

	lines, err := t.GetInvoiceLines(accountId, id)

	if err != nil {
		return InvoiceDetails{}, err
	}

	return t.DescribeInvoice(invoice, lines, now)
}

//
// DescribeInvoice adds what a page shows to an invoice, which does not have to be stored.
//
func (t *DB) DescribeInvoice(invoice Invoice, lines []InvoiceLine, now time.Time) (InvoiceDetails, error) {
	details := InvoiceDetails{Invoice: invoice, DetailsAreLive: true, Lines: []InvoiceLineDetails{}}
	business, err := findBusiness(t, invoice.AccountId)

	if err != nil {
		return InvoiceDetails{}, err
	}

	logo, err := findLogo(t, business)

	if err != nil {
		return InvoiceDetails{}, err
	}

	// A preview may not have a client yet.
	contact, err := t.FindContact(invoice.AccountId, invoice.ContactId)

	if err != nil && !isNotFound(err) {
		return InvoiceDetails{}, err
	}

	times, err := invoiceLineTimes(t, invoice.AccountId, invoice.Id)

	if err != nil {
		return InvoiceDetails{}, err
	}

	projects, people := map[uint]bool{}, map[uint]bool{}

	for _, line := range lines {
		if line.ProjectId != 0 {
			projects[line.ProjectId] = true
		}
	}

	if invoice.CreatedById != 0 {
		people[invoice.CreatedById] = true
	}

	names, err := loadTimeNames(t, invoice.AccountId, projects, nil, people)

	if err != nil {
		return InvoiceDetails{}, err
	}

	for _, line := range lines {
		described := InvoiceLineDetails{InvoiceLine: line}

		if line.ProjectId != 0 {
			project := names.project(line.ProjectId)
			described.Project = &project
		}

		if worked, found := times[line.Id]; found {
			described.Time = &worked
		}

		details.Lines = append(details.Lines, described)
	}

	if invoice.CreatedById != 0 {
		person := names.person(invoice.CreatedById)
		details.CreatedBy = &person
	}

	details.Today = business.Today(now)
	details.Client = ClientRef{Id: invoice.ContactId, Name: contact.DisplayName()}
	details.From, details.To = newInvoiceSender(business, logo), newInvoiceReceiver(contact)
	details.From.AddressLines = addressLines(business.Address, business.AddressLine2, business.City, business.State, business.Zip, business.Country, contact.Country)
	details.To.AddressLines = addressLines(contact.Address, contact.Address2, contact.City, contact.State, contact.Zip, contact.Country, business.Country)

	return details, nil
}

//
// QueryInvoices returns one page of invoices with their clients, and the number of invoices on all pages.
//
func (t *DB) QueryInvoices(accountId uint, q InvoiceQuery) ([]InvoiceRow, int, error) {
	query := t.New().Table("invoices").
		Joins("LEFT JOIN Contacts ON Contacts.ContactsId = invoices.contact_id AND Contacts.ContactsAccountId = invoices.account_id").
		Where("invoices.account_id = ?", accountId)

	// The plus keeps SQLite from the index on the state, which holds the invoices of every business.
	if q.States != nil {
		query = query.Where("+invoices.state IN (?)", q.States)
	}

	if q.DisplayStatuses != nil {
		query = query.Where(displayStatusSql+" IN (?)", q.Today, q.DisplayStatuses)
	}

	if q.ClientIds != nil {
		query = query.Where("invoices.contact_id IN (?)", q.ClientIds)
	}

	if q.ProjectIds != nil {
		query = query.Where("EXISTS (SELECT 1 FROM invoice_lines WHERE invoice_lines.invoice_id = invoices.id AND +invoice_lines.project_id IN (?))", q.ProjectIds)
	}

	if !q.From.IsZero() {
		query = query.Where("invoices.issue_date >= ?", q.From)
	}

	if !q.To.IsZero() {
		query = query.Where("invoices.issue_date <= ?", q.To)
	}

	if len(q.Search) > 0 {
		term := "%" + escapeLike(q.Search) + "%"
		query = query.Where(`invoices.number LIKE ? ESCAPE '\' OR invoices.subject LIKE ? ESCAPE '\' OR `+ContactDisplayNameSql+` LIKE ? ESCAPE '\'`, term, term, term)
	}

	if q.UpdatedSince != nil {
		since := UpdatedSince("invoices.updated_at", *q.UpdatedSince)
		query = query.Where(since.Column+" "+since.Op+" ?", since.Value)
	}

	count := 0

	if err := query.Count(&count).Error; err != nil {
		return nil, 0, err
	}

	found := []struct {
		Invoice
		Client string
	}{}

	err := query.Select(invoiceRowColumns + ", " + ContactDisplayNameSql + " AS client").
		Order(q.Order + " " + q.Sort).Order("invoices.id DESC").
		Limit(q.Limit).Offset((q.Page - 1) * q.Limit).Scan(&found).Error

	if err != nil {
		return nil, 0, err
	}

	rows := []InvoiceRow{}

	for _, row := range found {
		rows = append(rows, InvoiceRow{Invoice: row.Invoice, Client: ClientRef{Id: row.ContactId, Name: row.Client}})
	}

	return rows, count, nil
}

//
// GetInvoiceSummary returns what is open, late and not sent yet, and the money that came in over some days.
//
func (t *DB) GetInvoiceSummary(accountId uint, q InvoiceSummaryQuery, now time.Time) (InvoiceSummary, error) {
	business, err := findBusiness(t, accountId)

	if err != nil {
		return InvoiceSummary{}, err
	}

	today := business.Today(now)
	summary := InvoiceSummary{Currency: business.Currency, Today: today, Paid: InvoicePaidSum{From: q.From, To: q.To}}

	if q.From.IsZero() && q.To.IsZero() {
		summary.Paid.From, summary.Paid.To = day.Day(string(today)[:4]+"-01-01"), today
	}

	query := t.New().Table("invoices").Where("account_id = ? AND +state IN (?)", accountId, []string{InvoiceDraft, InvoiceOpen})

	if q.ClientId != nil {
		query = query.Where("contact_id = ?", *q.ClientId)
	}

	rows := []struct {
		State      string
		IsOurs     bool // In the currency of the business
		IsLate     bool
		Invoices   int
		DueCents   int64
		TotalCents int64
	}{}

	err = query.Select(`state, currency = ? AS is_ours, due_date < ? AS is_late, COUNT(*) AS invoices,
		SUM(MAX(due_cents, 0)) AS due_cents, SUM(total_cents) AS total_cents`, business.Currency, today).
		Group("state, is_ours, is_late").Scan(&rows).Error

	if err != nil {
		return InvoiceSummary{}, err
	}

	for _, row := range rows {
		switch {
		case !row.IsOurs:
			summary.OtherCurrencyCount += row.Invoices
		case row.State == InvoiceDraft:
			summary.Draft.Count += row.Invoices
			summary.Draft.TotalCents += row.TotalCents
		default:
			summary.Open.Count += row.Invoices
			summary.Open.DueCents += row.DueCents

			if row.IsLate {
				summary.Late.Count += row.Invoices
				summary.Late.DueCents += row.DueCents
			}
		}
	}

	return summary, nil
}

//
// GetDueByClient returns what each client still has to pay, in the present currency of the business. A client without an
// open invoice is not in it.
//
func (t *DB) GetDueByClient(accountId uint, now time.Time) (map[uint]ClientDue, error) {
	business, err := findBusiness(t, accountId)

	if err != nil {
		return nil, err
	}

	rows := []struct {
		ContactId uint
		ClientDue
	}{}

	sql := `SELECT contact_id, SUM(MAX(due_cents, 0)) AS outstanding_cents,
			SUM(CASE WHEN due_date < ? THEN MAX(due_cents, 0) ELSE 0 END) AS late_cents
		FROM invoices WHERE account_id = ? AND +state = ? AND currency = ? GROUP BY contact_id`

	if err := t.New().Raw(sql, business.Today(now), accountId, InvoiceOpen, business.Currency).Scan(&rows).Error; err != nil {
		return nil, err
	}

	due := map[uint]ClientDue{}

	for _, row := range rows {
		due[row.ContactId] = row.ClientDue
	}

	return due, nil
}

//
// PlanNewInvoice works out a new invoice without storing anything. Its number is free now, and another save can take it.
//
func (t *DB) PlanNewInvoice(accountId uint, userId uint, input InvoiceInput) (InvoicePlan, error) {
	return planNewInvoice(t, accountId, userId, input)
}

//
// CreateInvoice stores a draft with its lines and returns true. Its contact becomes a client. When its client_uuid was
// used before, it returns that invoice instead, looks at nothing else and returns false.
//
func (t *DB) CreateInvoice(accountId uint, userId uint, input InvoiceInput) (Invoice, bool, error) {
	uuid, uuidErr := CleanClientUuid(input.ClientUuid)

	for retry := 0; ; retry++ {
		invoice, created := Invoice{}, false

		// A transaction holds the write lock from its start, so two creates never see the same number as free.
		err := t.Transaction(func(tx Datastore) error {
			found, err := tx.FindByClientUuid(&invoice, accountId, uuid)

			if err != nil || found {
				return err
			}

			plan, err := planNewInvoice(tx, accountId, userId, input)

			if err != nil {
				return err
			}

			if uuidErr != nil {
				plan.Problems["client_uuid"] = uuidErr.(*apperr.Error).Fields["client_uuid"]
			}

			plan.Invoice.ClientUuid = uuid
			created = true

			if err := createInvoice(tx, &plan, input.Number != nil); err != nil {
				return err
			}

			invoice = plan.Invoice

			return nil
		})

		// The index is the last word on a number. One that the server chose can be another one.
		if isDuplicateNumber(err) && input.Number == nil && retry < maxNumberRetries {
			continue
		}

		if err != nil {
			return Invoice{}, false, err
		}

		return invoice, created, nil
	}
}

//
// PlanInvoiceUpdate works out a change without storing anything. It is an error when the state of the invoice does not
// allow the change. What is wrong with the fields is in the plan.
//
func (t *DB) PlanInvoiceUpdate(accountId uint, id uint, input InvoiceInput) (InvoicePlan, error) {
	return planInvoiceUpdate(t, accountId, id, input)
}

//
// UpdateInvoice replaces the fields and the lines of an invoice. It checks everything again, because the invoice can have
// changed since somebody called PlanInvoiceUpdate.
//
func (t *DB) UpdateInvoice(accountId uint, userId uint, id uint, input InvoiceInput) error {
	return t.Transaction(func(tx Datastore) error {
		plan, err := planInvoiceUpdate(tx, accountId, id, input)

		if err != nil {
			return err
		}

		if err := plan.Check(tx); err != nil {
			return err
		}

		return updateInvoice(tx, &plan, userId)
	})
}

//
// CheckInvoiceDelete returns nil when an invoice may be deleted.
//
func (t *DB) CheckInvoiceDelete(accountId uint, id uint) error {
	_, err := findDeletableInvoice(t, accountId, id)

	return err
}

//
// DeleteInvoice removes an invoice and its lines for good, and makes its time unbilled again. Its number is free then.
//
func (t *DB) DeleteInvoice(accountId uint, id uint) error {
	return t.Transaction(func(tx Datastore) error {
		invoice, err := findDeletableInvoice(tx, accountId, id)

		if err != nil {
			return err
		}

		ids := []uint{}

		if err := tx.New().Model(&InvoiceLine{}).Where("account_id = ? AND invoice_id = ?", accountId, id).Pluck("id", &ids).Error; err != nil {
			return err
		}

		if err := deleteInvoiceLines(tx, invoice, ids); err != nil {
			return err
		}

		return tx.New().Where("account_id = ? AND id = ?", accountId, id).Delete(&Invoice{}).Error
	})
}

//
// SettleInvoice makes the state of a sent invoice agree with what is still due, and is the only rule for "paid". Call it
// in the transaction of every change to its total or its payments, after that change is stored. Drafts and invoices that
// were written off stay as they are.
//
func SettleInvoice(tx Datastore, invoice *Invoice) error {
	payments, err := findInvoicePayments(tx, *invoice)

	if err != nil {
		return err
	}

	before := *invoice
	invoice.settle(payments, time.Now())

	if invoice.State == before.State && invoice.PaidOn == before.PaidOn && (invoice.PaidAt == nil) == (before.PaidAt == nil) {
		return nil
	}

	return tx.New().Model(&Invoice{}).Where("account_id = ? AND id = ?", invoice.AccountId, invoice.Id).
		Updates(map[string]interface{}{"state": invoice.State, "paid_at": invoice.PaidAt, "paid_on": invoice.PaidOn}).Error
}

//
// Check returns what stops a save, and nil when nothing does. Wrong fields come first, because the other refusals depend
// on them.
//
func (p InvoicePlan) Check(db Datastore) error {
	if len(p.Problems) > 0 {
		return apperr.Invalid(p.Problems)
	}

	if p.Invoice.TotalCents < 0 {
		return apperr.Refused("total_below_zero", "An invoice cannot total less than zero.")
	}

	if p.Invoice.TotalCents != p.Before.TotalCents && p.Invoice.TotalCents < p.Invoice.PaidCents {
		paid := money.NewFormatter(p.business.Locale, p.Invoice.Currency).Format(p.Invoice.PaidCents)

		return apperr.Refused("total_below_paid", "This invoice already has "+paid+" in payments, so the total cannot be less than that.").
			With("paid_cents", p.Invoice.PaidCents).
			With("minimum_total_cents", p.Invoice.PaidCents)
	}

	if p.Invoice.Number == p.Before.Number {
		return nil
	}

	used := p.numbersInUse(db)
	taken, err := used.Has(p.Invoice.Number)

	if err != nil || !taken {
		return err
	}

	return p.numberTaken(db)
}

// ------------------ Helper Functions --------------------- //

//
// valueOr returns the value of a field that was sent, and the fallback for one that was left out.
//
func valueOr[T any](value *T, fallback T) T {
	if value == nil {
		return fallback
	}

	return *value
}

//
// oneLine puts a space in the place of line breaks and other control characters. These texts print on one line, and one
// of them can become the subject of an email, where a line break would start another header.
//
func oneLine(text string) string {
	return strings.TrimSpace(strings.Join(strings.FieldsFunc(text, unicode.IsControl), " "))
}

//
// tooLong is the message for a text over its limit.
//
func tooLong(limit int) string {
	return "That is too long. Use up to " + money.NewFormatter("en-US", "USD").Number(float64(limit), 0) + " characters."
}

//
// decimalsOf counts the decimals of a number as a person would write it.
//
func decimalsOf(value float64) int {
	_, decimals, _ := strings.Cut(strconv.FormatFloat(value, 'f', -1, 64), ".")

	return len(decimals)
}

//
// changedColumns returns the columns whose value is not the old one.
//
func changedColumns(columns map[string]interface{}, old map[string]interface{}) map[string]interface{} {
	changes := map[string]interface{}{}

	for column, value := range columns {
		if value != old[column] {
			changes[column] = value
		}
	}

	return changes
}

//
// isDuplicateNumber says whether an insert or an update failed because the business uses the number already.
//
func isDuplicateNumber(err error) bool {
	var failure sqlite3.Error

	return errors.As(err, &failure) &&
		failure.ExtendedCode == sqlite3.ErrConstraintUnique &&
		strings.Contains(failure.Error(), "invoices.number")
}

//
// newInvoiceSender copies what an invoice prints about the business, without the lines of the address.
//
func newInvoiceSender(business Account, logo *BusinessLogo) InvoiceSender {
	sender := InvoiceSender{
		Name:         business.Name,
		AddressLine1: business.Address,
		AddressLine2: business.AddressLine2,
		City:         business.City,
		State:        business.State,
		Zip:          business.Zip,
		Country:      business.Country,
		Phone:        business.Phone,
		Email:        business.Email,
		Website:      business.Website,
		TaxId:        business.TaxId,
	}

	if logo != nil {
		sender.LogoUrl = &logo.Url
	}

	return sender
}

//
// newInvoiceReceiver copies what an invoice prints about the client, without the lines of the address.
//
func newInvoiceReceiver(contact Contact) InvoiceReceiver {
	return InvoiceReceiver{
		Name:         contact.DisplayName(),
		AddressLine1: contact.Address,
		AddressLine2: contact.Address2,
		City:         contact.City,
		State:        contact.State,
		Zip:          contact.Zip,
		Country:      contact.Country,
	}
}

//
// addressLines returns an address as it prints. The country is there only when the other side is in another one, because a
// letter within one country does not name it. A side without a country counts as the same.
//
func addressLines(line1 string, line2 string, city string, state string, zip string, country string, otherCountry string) []string {
	country, otherCountry = strings.TrimSpace(country), strings.TrimSpace(otherCountry)

	if len(otherCountry) == 0 || strings.EqualFold(country, otherCountry) {
		country = ""
	}

	place := joinTexts(", ", city, joinTexts(" ", state, zip))
	lines := []string{}

	for _, line := range []string{line1, line2, place, country} {
		if line = strings.TrimSpace(line); len(line) > 0 {
			lines = append(lines, line)
		}
	}

	return lines
}

//
// joinTexts joins the texts that are not blank.
//
func joinTexts(separator string, texts ...string) string {
	filled := []string{}

	for _, text := range texts {
		if text = strings.TrimSpace(text); len(text) > 0 {
			filled = append(filled, text)
		}
	}

	return strings.Join(filled, separator)
}

//
// findInvoicePayments returns what is known about the payments of an invoice. Payments have no table, so there are none.
//
func findInvoicePayments(db Datastore, invoice Invoice) (invoicePayments, error) {
	return invoicePayments{}, nil
}

//
// checkDelete returns nil when the payments do not stop a delete, and otherwise the refusal.
//
func (p invoicePayments) checkDelete() error {
	if p.count == 0 {
		return nil
	}

	return apperr.Conflict(apperr.CodeInUse, "This invoice has payments. Remove them first, or write it off instead.").With("payments", p.count)
}

//
// findDeletableInvoice returns an invoice that may be deleted, or the refusal.
//
func findDeletableInvoice(db Datastore, accountId uint, id uint) (Invoice, error) {
	invoice, err := db.GetInvoiceByAccountAndId(accountId, id)

	if err != nil {
		return Invoice{}, err
	}

	payments, err := findInvoicePayments(db, invoice)

	if err != nil {
		return Invoice{}, err
	}

	return invoice, payments.checkDelete()
}

//
// settle is the rule of SettleInvoice, without the database.
//
func (i *Invoice) settle(payments invoicePayments, now time.Time) {
	if i.State != InvoiceOpen && i.State != InvoicePaid {
		return
	}

	if i.DueCents > 0 {
		i.State, i.PaidAt, i.PaidOn = InvoiceOpen, nil, ""
		return
	}

	if i.State != InvoicePaid || i.PaidAt == nil {
		i.PaidAt = &now
	}

	i.State, i.PaidOn = InvoicePaid, payments.lastDay

	if i.PaidOn.IsZero() {
		i.PaidOn = i.IssueDate
	}
}

//
// rates returns the percentages for the totals engine.
//
func (i Invoice) rates() invoicing.Rates {
	return invoicing.Rates{Discount: i.DiscountPercent, Tax: i.TaxPercent, Tax2: i.Tax2Percent, Tax2Compound: i.Tax2Compound}
}

//
// setNumber gives the invoice a number, and its parts for the order of a list and for the next number.
//
func (i *Invoice) setNumber(number string) {
	parts := invoicing.SplitNumber(number)
	i.Number, i.NumberHead, i.NumberValue = number, parts.Head, parts.Value
}

//
// changesFrom returns the columns that an edit changes. A column that is not here cannot be changed by one.
//
func (i Invoice) changesFrom(before Invoice) map[string]interface{} {
	columns := func(i Invoice) map[string]interface{} {
		return map[string]interface{}{
			"contact_id":       i.ContactId,
			"number":           i.Number,
			"number_head":      i.NumberHead,
			"number_value":     i.NumberValue,
			"po_number":        i.PoNumber,
			"subject":          i.Subject,
			"issue_date":       i.IssueDate,
			"due_date":         i.DueDate,
			"terms":            i.Terms,
			"notes":            i.Notes,
			"discount_percent": i.DiscountPercent,
			"tax_name":         i.TaxName,
			"tax_percent":      i.TaxPercent,
			"tax2_name":        i.Tax2Name,
			"tax2_percent":     i.Tax2Percent,
			"tax2_compound":    i.Tax2Compound,
			"subtotal_cents":   i.SubtotalCents,
			"discount_cents":   i.DiscountCents,
			"tax_cents":        i.TaxCents,
			"tax2_cents":       i.Tax2Cents,
			"total_cents":      i.TotalCents,
			"due_cents":        i.DueCents,
		}
	}

	return changedColumns(columns(i), columns(before))
}

//
// copyTo puts the fields that were sent on an invoice, all but the client, the number and the lines, and adds a message
// to problems for each that is wrong. A wrong percentage counts as 0 and a wrong day as none.
//
func (i InvoiceInput) copyTo(invoice *Invoice, defaults InvoiceDefaults, problems map[string]string) {
	// Somebody who wants no tax on this invoice does not want the second one of the settings either.
	if i.TaxPercent != nil && *i.TaxPercent == 0 {
		defaults.Tax2Percent, defaults.Tax2Compound = 0, false
	}

	invoice.PoNumber = oneLine(valueOr(i.PoNumber, ""))
	invoice.Subject = oneLine(valueOr(i.Subject, defaults.Subject))
	invoice.Notes = strings.TrimSpace(valueOr(i.Notes, defaults.Notes))
	invoice.Tax2Compound = valueOr(i.Tax2Compound, defaults.Tax2Compound)

	invoice.DiscountPercent = checkPercent(valueOr(i.DiscountPercent, defaults.DiscountPercent), "discount_percent", problems)
	invoice.TaxPercent = checkPercent(valueOr(i.TaxPercent, defaults.TaxPercent), "tax_percent", problems)
	invoice.Tax2Percent = checkPercent(valueOr(i.Tax2Percent, defaults.Tax2Percent), "tax2_percent", problems)

	if _, taxIsWrong := problems["tax_percent"]; invoice.Tax2Percent > 0 && invoice.TaxPercent == 0 && !taxIsWrong {
		problems["tax2_percent"] = firstTaxFirst
	}

	invoice.TaxName = nameTax(valueOr(i.TaxName, defaults.TaxName), invoice.TaxPercent, "Tax")
	invoice.Tax2Name = nameTax(valueOr(i.Tax2Name, defaults.Tax2Name), invoice.Tax2Percent, "Tax 2")

	checkLength(invoice.PoNumber, maxPoNumber, "po_number", problems)
	checkLength(invoice.Subject, maxInvoiceSubject, "subject", problems)
	checkLength(invoice.TaxName, maxTaxName, "tax_name", problems)
	checkLength(invoice.Tax2Name, maxTaxName, "tax2_name", problems)
	checkLength(invoice.Notes, maxInvoiceNotes, "notes", problems)

	invoice.Terms = valueOr(i.Terms, defaults.Terms)
	i.copyDates(invoice, problems)
}

//
// copyDates puts the two days on an invoice. A due date that the terms do not use is refused and not ignored, because the
// person who chose it would believe that it counts.
//
func (i InvoiceInput) copyDates(invoice *Invoice, problems map[string]string) {
	sentDueDate := strings.TrimSpace(valueOr(i.DueDate, ""))
	term, found := invoicing.FindTerm(invoice.Terms)
	invoice.IssueDate, invoice.DueDate = checkDay(valueOr(i.IssueDate, ""), "issue_date", problems), ""

	if !found {
		problems["terms"] = "Choose the payment terms from the list."
		return
	}

	if term.Value == invoicing.TermsCustom {
		invoice.DueDate = checkDay(sentDueDate, "due_date", problems)

		if !invoice.DueDate.IsZero() && invoice.DueDate.Before(invoice.IssueDate) {
			problems["due_date"] = "The due date is before the issue date."
		}

		return
	}

	if len(sentDueDate) > 0 {
		problems["due_date"] = "Set the terms to custom to choose a due date."
	}

	if invoice.IssueDate.IsZero() {
		return
	}

	// The last days that a Day can hold have no day 30 days later.
	due, err := day.Parse(string(invoice.IssueDate.AddDays(term.Days)))

	if err != nil || due.IsZero() {
		problems["issue_date"] = chooseDay
		return
	}

	invoice.DueDate = due
}

//
// checkDay returns the day in a text, or none with a message in problems.
//
func checkDay(text string, field string, problems map[string]string) day.Day {
	date, err := day.Parse(strings.TrimSpace(text))

	if err != nil || date.IsZero() {
		problems[field] = chooseDay
		return ""
	}

	return date
}

//
// isPercent says whether a discount or a tax can have this percentage.
//
func isPercent(value float64) bool {
	return value >= 0 && value <= 100 && decimalsOf(value) <= 3
}

//
// nameTax returns the name of a tax on one line. A tax that is charged always prints with a name.
//
func nameTax(name string, percent float64, fallback string) string {
	name = oneLine(name)

	if percent > 0 && len(name) == 0 {
		return fallback
	}

	return name
}

//
// checkPercent returns a percentage that can be used, or 0 with a message in problems.
//
func checkPercent(value float64, field string, problems map[string]string) float64 {
	if !isPercent(value) {
		problems[field] = "Type a percentage from 0 to 100, with up to 3 decimals."
		return 0
	}

	return value
}

//
// checkLength adds a message to problems for a text that is too long. It counts characters and not bytes.
//
func checkLength(text string, limit int, field string, problems map[string]string) {
	if utf8.RuneCountInString(text) > limit {
		problems[field] = tooLong(limit)
	}
}

//
// checkNumber returns the number that somebody typed without the spaces around it, and adds a message to problems when it
// cannot be one.
//
func checkNumber(typed string, problems map[string]string) string {
	number := strings.TrimSpace(typed)

	if len(number) == 0 || strings.ContainsFunc(number, func(letter rune) bool { return !unicode.IsGraphic(letter) }) {
		problems["number"] = "Type an invoice number."
	} else if utf8.RuneCountInString(number) > maxInvoiceNumber {
		problems["number"] = "An invoice number can be up to 30 characters."
	}

	return number
}

//
// planNewInvoice does the work of PlanNewInvoice, also inside a transaction.
//
func planNewInvoice(db Datastore, accountId uint, userId uint, input InvoiceInput) (InvoicePlan, error) {
	business, err := findBusiness(db, accountId)

	if err != nil {
		return InvoicePlan{}, err
	}

	plan := InvoicePlan{business: business, Problems: map[string]string{}, Invoice: Invoice{
		AccountId:   accountId,
		ContactId:   valueOr(input.ClientId, 0),
		State:       InvoiceDraft,
		Currency:    business.Currency,
		OnlineState: InvoiceOnlineNone,
		Source:      input.Source,
		CreatedById: userId,
	}}

	if len(plan.Invoice.Source) == 0 {
		plan.Invoice.Source = InvoiceSourceBlank
	}

	if err := plan.checkClient(db); err != nil {
		return InvoicePlan{}, err
	}

	defaults, err := db.InvoiceDefaultsFor(accountId, plan.Invoice.ContactId)

	if err != nil {
		return InvoicePlan{}, err
	}

	input.copyTo(&plan.Invoice, defaults, plan.Problems)

	if input.Number != nil {
		plan.Invoice.setNumber(checkNumber(*input.Number, plan.Problems))
	} else if number, err := plan.nextNumber(db); err != nil {
		return InvoicePlan{}, err
	} else {
		plan.Invoice.setNumber(number)
	}

	// No line of a new invoice can be stored already.
	lines := slices.Clone(input.Lines)

	for key := range lines {
		lines[key].Id = nil
	}

	return plan, plan.addLines(db, lines)
}

//
// planInvoiceUpdate does the work of PlanInvoiceUpdate, also inside a transaction.
//
func planInvoiceUpdate(db Datastore, accountId uint, id uint, input InvoiceInput) (InvoicePlan, error) {
	before, err := db.GetInvoiceByAccountAndId(accountId, id)

	if err != nil {
		return InvoicePlan{}, err
	}

	if before.State == InvoiceClosed {
		return InvoicePlan{}, apperr.Conflict("invoice_closed", "This invoice is written off. Reopen it to make changes.")
	}

	business, err := findBusiness(db, accountId)

	if err != nil {
		return InvoicePlan{}, err
	}

	stored, err := db.GetInvoiceLines(accountId, id)

	if err != nil {
		return InvoicePlan{}, err
	}

	plan := InvoicePlan{Before: before, Invoice: before, before: stored, business: business, Problems: map[string]string{}}
	plan.Invoice.ContactId = valueOr(input.ClientId, 0)

	if err := plan.checkClient(db); err != nil {
		return InvoicePlan{}, err
	}

	// Everything is replaced, so what was left out becomes blank and not the default of a new invoice.
	input.copyTo(&plan.Invoice, InvoiceDefaults{}, plan.Problems)
	plan.Invoice.setNumber(checkNumber(valueOr(input.Number, ""), plan.Problems))

	if input.Lines == nil {
		plan.Problems["lines"] = "The lines field is required."
	}

	if err := plan.addLines(db, input.Lines); err != nil {
		return InvoicePlan{}, err
	}

	if before.State == InvoicePaid && !input.EditPaid {
		if fields := plan.lockedFields(); len(fields) > 0 {
			return InvoicePlan{}, apperr.Conflict("invoice_paid", "This invoice is paid. Only the subject, notes and PO number can change.").With("fields", fields)
		}
	}

	if err := plan.checkClientChange(db); err != nil {
		return InvoicePlan{}, err
	}

	payments, err := findInvoicePayments(db, plan.Invoice)

	if err != nil {
		return InvoicePlan{}, err
	}

	plan.Invoice.settle(payments, time.Now())

	return plan, nil
}

//
// checkClient adds a message to the problems when there is no client, or not in this business. An archived client is fine,
// because the last bill often comes after the work.
//
func (p *InvoicePlan) checkClient(db Datastore) error {
	if p.Invoice.ContactId == 0 {
		p.Problems["client_id"] = "Choose a client."
		return nil
	}

	_, err := db.FindContact(p.Invoice.AccountId, p.Invoice.ContactId)

	if isNotFound(err) {
		p.Problems["client_id"], p.ClientUnknown = "Client not found.", true
		return nil
	}

	return err
}

//
// checkClientChange adds a message to the problems when the invoice may not go to another client. The client of a sent
// invoice may have its link already, and tracked time belongs to the client of its project.
//
func (p *InvoicePlan) checkClientChange(db Datastore) error {
	if _, found := p.Problems["client_id"]; found || p.Invoice.ContactId == p.Before.ContactId {
		return nil
	}

	if p.Before.State != InvoiceDraft {
		p.Problems["client_id"] = "The client of a sent invoice cannot change. Make a new invoice."
		return nil
	}

	times, err := invoiceLineTimes(db, p.Invoice.AccountId, p.Invoice.Id)

	if err != nil {
		return err
	}

	// Lines that this save removes give their time back, so they are not in the way.
	holdsTime := slices.ContainsFunc(p.Lines, func(line InvoiceLine) bool {
		_, found := times[line.Id]
		return found
	})

	if !holdsTime {
		return nil
	}

	client, err := db.FindContact(p.Before.AccountId, p.Before.ContactId)

	if err != nil {
		return err
	}

	p.Problems["client_id"] = "This draft holds time tracked for " + client.DisplayName() + ". Remove those lines before you change the client."

	return nil
}

//
// addLines puts the lines on the plan and works out every amount.
//
func (p *InvoicePlan) addLines(db Datastore, inputs []InvoiceLineInput) error {
	lines, err := planInvoiceLines(db, p.Invoice, p.before, inputs, p.Problems)

	if err != nil {
		return err
	}

	lines.calculate(&p.Invoice, p.Problems)
	p.Lines = lines.lines

	return nil
}

//
// lockedFields returns the fields that differ and that a paid invoice keeps. A field that is wrong in itself is not in
// it, because it has a message of its own.
//
func (p InvoicePlan) lockedFields() []string {
	now, before, fields := p.Invoice, p.Before, []string{}

	// The due date of other terms only follows, and the person did not choose it.
	dueDateDiffers := now.Terms == invoicing.TermsCustom && now.DueDate != before.DueDate

	for _, field := range []struct {
		name    string
		differs bool
	}{
		{"client_id", now.ContactId != before.ContactId},
		{"number", now.Number != before.Number},
		{"issue_date", now.IssueDate != before.IssueDate},
		{"due_date", dueDateDiffers},
		{"terms", now.Terms != before.Terms},
		{"discount_percent", now.DiscountPercent != before.DiscountPercent},
		{"tax_name", now.TaxName != before.TaxName},
		{"tax_percent", now.TaxPercent != before.TaxPercent},
		{"tax2_name", now.Tax2Name != before.Tax2Name},
		{"tax2_percent", now.Tax2Percent != before.Tax2Percent},
		{"tax2_compound", now.Tax2Compound != before.Tax2Compound},
		{"lines", !sameLines(p.Lines, p.before)},
	} {
		if field.differs && !p.hasProblem(field.name) {
			fields = append(fields, field.name)
		}
	}

	return fields
}

//
// hasProblem says whether a field, or a part of it, is wrong.
//
func (p InvoicePlan) hasProblem(field string) bool {
	for name := range p.Problems {
		if name == field || strings.HasPrefix(name, field+".") {
			return true
		}
	}

	return false
}

//
// numbersInUse returns the numbers of the other invoices of the business.
//
func (p InvoicePlan) numbersInUse(db Datastore) numbersInUse {
	return numbersInUse{db: db, table: "invoices", accountId: p.Invoice.AccountId, exceptId: p.Invoice.Id}
}

//
// nextNumber returns the next free number of the business.
//
func (p InvoicePlan) nextNumber(db Datastore) (string, error) {
	settings, err := db.GetInvoiceSettings(p.Invoice.AccountId)

	if err != nil {
		return "", err
	}

	_, number, err := settings.series().NextFree(p.numbersInUse(db))

	return number, err
}

//
// numberTaken returns the refusal of the number of this plan.
//
func (p InvoicePlan) numberTaken(db Datastore) error {
	// The number that this invoice gives up would be a strange thing to suggest.
	used := p.numbersInUse(db)
	used.exceptId = 0
	settings, err := db.GetInvoiceSettings(p.Invoice.AccountId)

	if err != nil {
		return err
	}

	_, number, err := settings.series().NextFree(used)

	if err != nil {
		return err
	}

	return numberTaken(p.Invoice.Number, number)
}

//
// followNumber lets the next number go on from the one that somebody typed. Call it before the invoice is stored. An
// invoice that gets another number counts here as well, so an edit never sets the prefix.
//
func (p InvoicePlan) followNumber(tx Datastore) error {
	invoices := 0

	if err := tx.New().Model(&Invoice{}).Where("account_id = ?", p.Invoice.AccountId).Count(&invoices).Error; err != nil {
		return err
	}

	return followTypedNumber(tx, p.Invoice.AccountId, p.numbersInUse(tx), p.Invoice.Number, invoices == 0)
}

//
// createInvoice stores a new invoice inside its transaction, and fills in the ids.
//
func createInvoice(tx Datastore, plan *InvoicePlan, numberIsTyped bool) error {
	if err := plan.Check(tx); err != nil {
		return err
	}

	invoice := &plan.Invoice
	token, err := helpers.GenerateRandomString(publicTokenLength)

	if err != nil {
		return err
	}

	invoice.PublicToken = token

	if numberIsTyped {
		if err := plan.followNumber(tx); err != nil {
			return err
		}
	}

	if err := tx.New().Create(invoice).Error; err != nil {
		if numberIsTyped && isDuplicateNumber(err) {
			return plan.numberTaken(tx)
		}

		return err
	}

	if _, err := saveInvoiceLines(tx, *invoice, nil, plan.Lines); err != nil {
		return err
	}

	if err := tx.MarkContactAsClient(invoice.AccountId, invoice.ContactId); err != nil {
		return err
	}

	return RecordInvoiceEvent(tx, *invoice, InvoiceEventCreated, invoice.CreatedById, map[string]interface{}{"source": invoice.Source})
}

//
// updateInvoice stores the changes of a plan inside its transaction. It writes nothing when nothing differs.
//
func updateInvoice(tx Datastore, plan *InvoicePlan, userId uint) error {
	before, invoice := plan.Before, plan.Invoice
	changes := invoice.changesFrom(before)

	if invoice.Number != before.Number {
		if err := plan.followNumber(tx); err != nil {
			return err
		}
	}

	linesChanged, err := saveInvoiceLines(tx, invoice, plan.before, plan.Lines)

	if err != nil {
		return err
	}

	// The lines are in another table, and a client that stays in step must still see that the invoice changed.
	if linesChanged {
		changes["updated_at"] = time.Now()
	}

	if len(changes) > 0 {
		if err := tx.New().Model(&Invoice{}).Where("account_id = ? AND id = ?", invoice.AccountId, invoice.Id).Updates(changes).Error; err != nil {
			return err
		}
	}

	if invoice.ContactId != before.ContactId {
		if err := tx.MarkContactAsClient(invoice.AccountId, invoice.ContactId); err != nil {
			return err
		}
	}

	// The plan has the new state already. What is stored is still the old one.
	invoice.State, invoice.PaidAt, invoice.PaidOn = before.State, before.PaidAt, before.PaidOn

	if err := SettleInvoice(tx, &invoice); err != nil {
		return err
	}

	if len(changes) == 0 {
		return nil
	}

	return RecordInvoiceEvent(tx, invoice, InvoiceEventUpdated, userId, map[string]interface{}{
		"total_before_cents": before.TotalCents,
		"total_cents":        invoice.TotalCents,
	})
}

/* End File */
