//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jinzhu/gorm"
	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/helpers"
)

// invoiceTest is business 33 with the client Acme Studio, who has one project, Website.
type invoiceTest struct {
	*projectTest
	website Project
}

//
// newInvoiceTest stores the business.
//
func newInvoiceTest(t *testing.T) *invoiceTest {
	s := &invoiceTest{projectTest: newProjectTest(t)}
	s.website = s.create(s.draft("Website"))

	return s
}

//
// input returns the least that somebody has to send. The change, which can be nil, is made to it.
//
func (s *invoiceTest) input(change func(i *InvoiceInput)) InvoiceInput {
	input := InvoiceInput{ClientId: &s.acme.Id, IssueDate: new("2027-02-01")}

	if change != nil {
		change(&input)
	}

	return input
}

//
// bill stores an invoice of business 33.
//
func (s *invoiceTest) bill(change func(i *InvoiceInput)) Invoice {
	s.t.Helper()
	invoice, created, err := s.db.CreateInvoice(33, s.owner.Id, s.input(change))
	st.Assert(s.t, err, nil)
	st.Assert(s.t, created, true)

	return invoice
}

//
// numbered stores an invoice with a number that somebody typed.
//
func (s *invoiceTest) numbered(number string) Invoice {
	s.t.Helper()

	return s.bill(func(i *InvoiceInput) { i.Number = &number })
}

//
// worth stores an invoice with one line of an amount.
//
func (s *invoiceTest) worth(amount int64) Invoice {
	s.t.Helper()

	return s.bill(func(i *InvoiceInput) {
		i.Lines = []InvoiceLineInput{{Description: new("Design"), UnitPriceCents: &amount}}
	})
}

//
// stored reads an invoice of any business back.
//
func (s *invoiceTest) stored(id uint) Invoice {
	invoice := Invoice{}
	st.Assert(s.t, s.db.New().First(&invoice, id).Error, nil)

	return invoice
}

//
// write changes columns of an invoice as a later part of the app will, such as the one that sends it.
//
func (s *invoiceTest) write(id uint, columns map[string]interface{}) Invoice {
	st.Assert(s.t, s.db.New().Model(&Invoice{}).Where("id = ?", id).Updates(columns).Error, nil)

	return s.stored(id)
}

//
// expectNext checks the number that the next invoice would get.
//
func (s *invoiceTest) expectNext(number string) {
	s.t.Helper()
	plan, err := s.db.PlanNewInvoice(33, s.owner.Id, s.input(nil))
	st.Expect(s.t, err, nil)
	st.Expect(s.t, plan.Invoice.Number, number)
}

//
// TestNextInvoiceNumber01 - the first number, a gap that stays, and the highest number that comes back after a delete.
//
func TestNextInvoiceNumber01(t *testing.T) {
	s := newInvoiceTest(t)
	s.expectNext("0001")
	invoices := []Invoice{}

	for range 4 {
		invoices = append(invoices, s.bill(nil))
	}

	st.Expect(t, invoices[3].Number, "0004")
	st.Expect(t, s.db.DeleteInvoice(33, invoices[1].Id), nil)
	s.expectNext("0005")
	st.Expect(t, s.db.DeleteInvoice(33, invoices[3].Id), nil)
	s.expectNext("0004")
}

//
// TestNextInvoiceNumber02 - a typed number moves the series only when it has its prefix and is not lower. Then its width
// counts from there on.
//
func TestNextInvoiceNumber02(t *testing.T) {
	s := newInvoiceTest(t)
	s.numbered("HS-0001")
	s.expectNext("HS-0002")

	s.numbered("HS-0042")
	s.expectNext("HS-0043")

	// Another head, no digits at the end, and a lower number with another width.
	for _, number := range []string{"2027-900", "ACME", "HS-0100-A", "HS-00007"} {
		s.numbered(number)
		s.expectNext("HS-0043")
	}

	s.numbered("  HS-00500 ")
	s.expectNext("HS-00501")
	s.numbered("HS-501")
	s.expectNext("HS-502")
}

//
// TestNextInvoiceNumber03 - only the first number of a business that never chose how to number sets the prefix.
//
func TestNextInvoiceNumber03(t *testing.T) {
	s := newInvoiceTest(t)
	s.bill(nil)
	s.numbered("HS-0007")
	s.expectNext("0002")

	settings, err := s.db.GetInvoiceSettings(33)
	st.Expect(t, err, nil)
	st.Expect(t, settings, defaultInvoiceSettings(33))

	// Settings that somebody chose win over the first number.
	s = newInvoiceTest(t)
	st.Assert(t, s.db.New().Create(&InvoiceSettings{AccountId: 33, NumberPrefix: "A-", NextNumber: 70, NumberPadding: 3}).Error, nil)
	s.expectNext("A-070")
	s.numbered("HS-0007")
	s.expectNext("A-070")

	// A prefix that is too long for the settings, and a number with nothing to count on from.
	for _, number := range []string{strings.Repeat("x", 21) + "1", "ACME", "1234567890123"} {
		s = newInvoiceTest(t)
		s.numbered(number)
		s.expectNext("0001")
	}
}

//
// TestNextInvoiceNumber04 - the number of an edit counts as well. One that is changed back leaves nothing behind but its
// width, and a suggestion that is taken is skipped.
//
func TestNextInvoiceNumber04(t *testing.T) {
	s := newInvoiceTest(t)
	invoice := s.bill(nil)
	s.bill(nil)

	rename := func(number string) error {
		return s.db.UpdateInvoice(33, s.owner.Id, invoice.Id, s.input(func(i *InvoiceInput) {
			i.Number, i.Terms, i.Lines = &number, new("net_30"), []InvoiceLineInput{}
		}))
	}

	st.Expect(t, rename("00900"), nil)
	st.Expect(t, s.stored(invoice.Id).NumberValue, int64(900))
	s.expectNext("00901")
	st.Expect(t, rename("0001"), nil)
	s.expectNext("00003")

	err := rename("0002")
	expectRefusal(t, err, 409, "duplicate")
	st.Expect(t, err.Error(), "0002 is already used. The next free number is 00003.")
	st.Expect(t, err.(*apperr.Error).Details, map[string]interface{}{"field": "number", "suggested_number": "00003"})

	// The number that the invoice itself gives up is not suggested to it.
	st.Expect(t, rename("0003"), nil)
	err = rename("0002")
	expectRefusal(t, err, 409, "duplicate")
	st.Expect(t, err.(*apperr.Error).Details["suggested_number"], "0004")

	// An edit never sets the prefix, also when there is no other invoice.
	s = newInvoiceTest(t)
	invoice = s.bill(nil)
	st.Expect(t, rename("HS-0007"), nil)
	s.expectNext("0001")

	// These numbers have another head than the prefix, so the highest number does not see them.
	s = newInvoiceTest(t)
	st.Assert(t, s.db.New().Create(&InvoiceSettings{AccountId: 33, NumberPrefix: "2027", NextNumber: 1, NumberPadding: 3}).Error, nil)
	s.bill(nil)
	s.expectNext("2027002")
}

//
// TestCreateInvoice01 - twenty creates at the same moment get twenty numbers in a row.
//
func TestCreateInvoice01(t *testing.T) {
	s := newInvoiceTest(t)
	errs, numbers, group := make([]error, 20), make([]string, 20), sync.WaitGroup{}

	for key := range errs {
		group.Add(1)

		go func() {
			defer group.Done()
			invoice, _, err := s.db.CreateInvoice(33, s.owner.Id, s.input(nil))
			errs[key], numbers[key] = err, invoice.Number
		}()
	}

	group.Wait()
	slices.Sort(numbers)

	for key := range errs {
		st.Expect(t, errs[key], nil)
		st.Expect(t, numbers[key], fmt.Sprintf("%04d", key+1))
	}
}

//
// TestCreateInvoice02 - the database itself refuses a second invoice with a number, and the same number is fine in
// another business.
//
func TestCreateInvoice02(t *testing.T) {
	s := newInvoiceTest(t)
	first := s.numbered("HS-0042")
	copied := first
	copied.Id, copied.PublicToken = 0, "another"
	err := s.db.New().Create(&copied).Error
	st.Expect(t, isDuplicateNumber(err), true)
	st.Expect(t, IsDuplicateClientUuid(err), false)
	st.Expect(t, isDuplicateNumber(nil), false)

	copied.Id, copied.Number, copied.PublicToken = 0, "HS-0043", first.PublicToken
	err = s.db.New().Create(&copied).Error
	st.Expect(t, err != nil && !isDuplicateNumber(err), true)

	copied.Id, copied.AccountId, copied.Number, copied.PublicToken = 0, 34, "HS-0042", "a third"
	st.Expect(t, s.db.New().Create(&copied).Error, nil)
	s.expectNext("HS-0043")
}

//
// TestCreateInvoice03 - a zero and a false are stored as they are, also when they are not what a new invoice starts with.
// Every invoice has a secret token of its own, and its contact becomes a client.
//
func TestCreateInvoice03(t *testing.T) {
	s := newInvoiceTest(t)
	st.Assert(t, s.db.New().Model(&Contact{}).Where("ContactsId = ?", s.acme.Id).UpdateColumn("is_client", false).Error, nil)

	invoice := s.bill(func(i *InvoiceInput) {
		i.Lines = []InvoiceLineInput{{Description: new("Free"), Quantity: new(0.0), UnitPriceCents: cents(500), Taxed: new(false), Taxed2: new(false)}}
	})

	lines, err := s.db.GetInvoiceLines(33, invoice.Id)
	st.Expect(t, err, nil)
	st.Assert(t, len(lines), 1)
	st.Expect(t, lines[0].Quantity, 0.0)
	st.Expect(t, lines[0].Taxed || lines[0].Taxed2, false)
	st.Expect(t, lines[0].AmountCents, int64(0))

	stored := s.stored(invoice.Id)
	st.Expect(t, len(stored.PublicToken), 32)
	st.Expect(t, stored.PublicToken != s.bill(nil).PublicToken, true)
	st.Expect(t, loadContact(t, s.db, s.acme.Id).IsClient, true)
	st.Expect(t, stored.CreatedById, s.owner.Id)
	st.Expect(t, stored.SentAt == nil && stored.PaidAt == nil && stored.ClientUuid == nil, true)

	// What was sent wins over every default, and what was left out gets it.
	defaults := InvoiceDefaults{Terms: "net_15", Notes: "Thanks", DiscountPercent: 5, TaxName: "VAT", TaxPercent: 20, Tax2Compound: true}
	filled, problems := Invoice{}, map[string]string{}
	InvoiceInput{IssueDate: new("2027-02-01")}.copyTo(&filled, defaults, problems)
	st.Expect(t, filled.Terms+filled.Notes+filled.TaxName, "net_15ThanksVAT")
	st.Expect(t, []float64{filled.DiscountPercent, filled.TaxPercent}, []float64{5, 20})
	st.Expect(t, filled.DueDate, day.Day("2027-02-16"))
	st.Expect(t, filled.Tax2Compound, true)

	InvoiceInput{IssueDate: new("2027-02-01"), Notes: new(""), TaxPercent: new(0.0), DiscountPercent: new(0.0), Tax2Compound: new(false)}.copyTo(&filled, defaults, problems)
	st.Expect(t, filled.Notes, "")
	st.Expect(t, []float64{filled.DiscountPercent, filled.TaxPercent}, []float64{0, 0})
	st.Expect(t, filled.Tax2Compound, false)
	st.Expect(t, problems, map[string]string{})
}

//
// TestCreateInvoice04 - an invoice that is refused leaves nothing behind.
//
func TestCreateInvoice04(t *testing.T) {
	s := newInvoiceTest(t)
	_, created, err := s.db.CreateInvoice(33, s.owner.Id, s.input(func(i *InvoiceInput) {
		i.Number, i.Lines = new("HS-0001"), []InvoiceLineInput{{Description: new("Credit"), UnitPriceCents: cents(-1)}}
	}))

	expectRefusal(t, err, 422, "total_below_zero")
	st.Expect(t, err.Error(), "An invoice cannot total less than zero.")
	st.Expect(t, created, false)
	s.expectNext("0001")

	count := 0
	st.Expect(t, s.db.New().Model(&Invoice{}).Count(&count).Error, nil)
	st.Expect(t, count, 0)
}

//
// TestCreateInvoice05 - when the index refuses a number all the same, the server takes the next one and tries five times
// more. Somebody who typed the number chooses another one. The callback plays a second save that is faster.
//
func TestCreateInvoice05(t *testing.T) {
	s := newInvoiceTest(t)
	s.bill(nil)
	tries, lost := 0, 0

	s.db.New().Callback().Create().Before("gorm:create").Register("test:faster", func(scope *gorm.Scope) {
		if _, isInvoice := scope.Value.(*Invoice); !isInvoice {
			return
		}

		if tries++; tries <= lost {
			scope.SetColumn("Number", "0001")
		}
	})

	for _, row := range []struct {
		lost   int
		tries  int
		number string
	}{{0, 1, "0002"}, {2, 3, "0003"}, {5, 6, "0004"}} {
		tries, lost = 0, row.lost
		st.Expect(t, s.bill(nil).Number, row.number)
		st.Expect(t, tries, row.tries)
	}

	tries, lost = 0, 100
	_, created, err := s.db.CreateInvoice(33, s.owner.Id, s.input(nil))
	st.Expect(t, isDuplicateNumber(err), true)
	st.Expect(t, created, false)
	st.Expect(t, tries, 6)

	tries = 0
	_, created, err = s.db.CreateInvoice(33, s.owner.Id, s.input(func(i *InvoiceInput) { i.Number = new("0042") }))
	expectRefusal(t, err, 409, "duplicate")
	st.Expect(t, created, false)
	st.Expect(t, tries, 1)
	s.expectNext("0005")
}

//
// TestInvoiceDueDate01 - each of the terms, across the end of a month, a leap day and the end of a year.
//
func TestInvoiceDueDate01(t *testing.T) {
	for _, row := range [][3]string{
		{"upon_receipt", "2027-02-01", "2027-02-01"},
		{"net_7", "2027-01-28", "2027-02-04"},
		{"net_15", "2027-12-20", "2028-01-04"},
		{"net_30", "2027-02-01", "2027-03-03"},
		{"net_30", "2028-02-01", "2028-03-02"},
		{"net_45", "2027-11-30", "2028-01-14"},
		{"net_60", "2028-01-01", "2028-03-01"},
	} {
		invoice, problems := Invoice{Terms: row[0]}, map[string]string{}
		InvoiceInput{IssueDate: &row[1]}.copyDates(&invoice, problems)
		st.Expect(t, string(invoice.DueDate), row[2])
		st.Expect(t, problems, map[string]string{})
	}

	// A Day has four digits for the year.
	invoice, problems := Invoice{Terms: "net_30"}, map[string]string{}
	InvoiceInput{IssueDate: new("9999-12-15")}.copyDates(&invoice, problems)
	st.Expect(t, problems, map[string]string{"issue_date": "Choose a day."})
	st.Expect(t, invoice.DueDate, day.Day(""))
}

//
// TestDisplayStatus01 - Go and SQL give the same word for every mix of state, due date, payment and views. It is tomorrow
// already in UTC, and still today in Los Angeles.
//
func TestDisplayStatus01(t *testing.T) {
	s := newInvoiceTest(t)
	moment := time.Date(2027, 2, 13, 5, 30, 0, 0, time.UTC)
	location, err := time.LoadLocation("America/Los_Angeles")
	st.Assert(t, err, nil)
	today := day.Of(moment, location)
	st.Assert(t, today, day.Day("2027-02-12"))

	sent := time.Date(2027, 2, 1, 17, 20, 5, 400000000, time.UTC)
	before, same, after := sent.Add(-time.Second), sent.In(location), sent.Add(time.Hour).In(time.FixedZone("", 9*3600))
	later := sent.Add(200 * time.Millisecond)
	words, seen := map[uint]string{}, map[string]int{}

	for _, state := range []string{InvoiceDraft, InvoiceOpen, InvoicePaid, InvoiceClosed} {
		for _, due := range []day.Day{"2027-01-01", "2027-02-11", "2027-02-12", "2027-02-13"} {
			for _, paid := range []int64{0, 500} {
				for _, sentAt := range []*time.Time{nil, &sent} {
					for _, viewedAt := range []*time.Time{nil, &before, &same, &later, &after} {
						invoice := Invoice{AccountId: 33, ContactId: s.acme.Id, Number: fmt.Sprint(len(words)), PublicToken: helpers.RandStr(32),
							State: state, DueDate: due, IssueDate: due, PaidCents: paid, SentAt: sentAt, LastViewedAt: viewedAt}
						st.Assert(t, s.db.New().Create(&invoice).Error, nil)
						words[invoice.Id] = s.stored(invoice.Id).DisplayStatus(today)
						seen[words[invoice.Id]]++
						st.Expect(t, invoice.IsLate(today), words[invoice.Id] == DisplayLate)
					}
				}
			}
		}
	}

	rows := []struct {
		Id   uint
		Word string
	}{}

	st.Assert(t, s.db.New().Table("invoices").Select("id, "+displayStatusSql+" AS word", today).Scan(&rows).Error, nil)
	st.Assert(t, len(rows), 320)

	for _, row := range rows {
		if row.Word != words[row.Id] {
			t.Errorf("%+v is %s in Go and %s in SQL", s.stored(row.Id), words[row.Id], row.Word)
		}
	}

	// Of 80 open ones, two due dates are past. Of the other 40, half have a payment. Of the rest, 2 x 3 were viewed.
	st.Expect(t, seen, map[string]int{"draft": 80, "paid": 80, "written_off": 80, "late": 40, "partial": 20, "viewed": 6, "sent": 14})
}

//
// TestDaysLate01 - the days count from the due date, and only while money is due.
//
func TestDaysLate01(t *testing.T) {
	invoice := Invoice{State: InvoiceOpen, DueDate: "2027-02-27"}
	st.Expect(t, invoice.DaysLate("2027-02-27"), 0)
	st.Expect(t, invoice.DaysLate("2027-03-02"), 3)
	invoice.State = InvoicePaid
	st.Expect(t, invoice.DaysLate("2027-03-02"), 0)
}

//
// TestSettleInvoice01 - a sent invoice is paid as soon as nothing is due, and open again when something is. The first
// moment of being paid stays.
//
func TestSettleInvoice01(t *testing.T) {
	s := newInvoiceTest(t)
	settle := func(id uint) Invoice {
		invoice := s.stored(id)
		st.Expect(t, SettleInvoice(s.db, &invoice, time.Now()), nil)
		stored := s.stored(id)
		st.Expect(t, invoice.State+string(invoice.PaidOn), stored.State+string(stored.PaidOn))
		st.Expect(t, invoice.PaidAt == nil, stored.PaidAt == nil)

		return stored
	}

	invoice := s.worth(5000)
	s.write(invoice.Id, map[string]interface{}{"state": InvoiceOpen, "paid_cents": 4999, "due_cents": 1})
	st.Expect(t, settle(invoice.Id).State, InvoiceOpen)

	for _, due := range []int64{0, -100} {
		s.write(invoice.Id, map[string]interface{}{"state": InvoiceOpen, "paid_at": nil, "paid_on": "", "due_cents": due})
		paid := settle(invoice.Id)
		st.Expect(t, paid.State, InvoicePaid)
		st.Expect(t, paid.PaidOn, day.Day("2027-02-01"))
		st.Expect(t, time.Since(*paid.PaidAt) < time.Minute, true)

		first := time.Now().Add(-time.Hour)
		updated := s.write(invoice.Id, map[string]interface{}{"paid_at": first}).UpdatedAt
		again := settle(invoice.Id)
		st.Expect(t, again.PaidAt.Equal(first), true)
		st.Expect(t, again.UpdatedAt.Equal(updated), true)
	}

	s.write(invoice.Id, map[string]interface{}{"due_cents": 1})
	opened := settle(invoice.Id)
	st.Expect(t, opened.State, InvoiceOpen)
	st.Expect(t, opened.PaidAt == nil, true)
	st.Expect(t, opened.PaidOn, day.Day(""))

	// Nothing is due on these either, and they stay what they are.
	for _, state := range []string{InvoiceDraft, InvoiceClosed} {
		s.write(invoice.Id, map[string]interface{}{"state": state, "due_cents": 0})
		st.Expect(t, settle(invoice.Id).State, state)
	}
}

//
// TestSettleInvoice02 - the day of the last payment wins over the issue date.
//
func TestSettleInvoice02(t *testing.T) {
	now := time.Now()
	invoice := Invoice{State: InvoiceOpen, IssueDate: "2027-02-01"}
	invoice.settle(invoicePayments{count: 1, lastDay: "2027-02-20"}, now)
	st.Expect(t, invoice.State, InvoicePaid)
	st.Expect(t, invoice.PaidOn, day.Day("2027-02-20"))
	st.Expect(t, invoice.PaidAt.Equal(now), true)
}

//
// TestUpdateInvoice01 - a save that changes nothing writes nothing, and one that changes only a line still moves the
// moment that a client in step looks at.
//
func TestUpdateInvoice01(t *testing.T) {
	s := newInvoiceTest(t)
	invoice := s.worth(5000)
	lines, err := s.db.GetInvoiceLines(33, invoice.Id)
	st.Assert(t, err, nil)

	save := func(description string) Invoice {
		old := time.Now().Add(-time.Hour)
		st.Assert(t, s.db.New().Model(&Invoice{}).Where("id = ?", invoice.Id).UpdateColumn("updated_at", old).Error, nil)

		st.Expect(t, s.db.UpdateInvoice(33, s.owner.Id, invoice.Id, s.input(func(i *InvoiceInput) {
			i.Number, i.Terms = &invoice.Number, new("net_30")
			i.Lines = []InvoiceLineInput{{Id: &lines[0].Id, Description: &description, UnitPriceCents: cents(5000)}}
		})), nil)

		return s.stored(invoice.Id)
	}

	st.Expect(t, time.Since(save("Design").UpdatedAt) > time.Minute, true)
	st.Expect(t, time.Since(save("Writing").UpdatedAt) < time.Minute, true)
}

//
// TestUpdateInvoice02 - the state counts at the moment of the save, and not when somebody looked at the plan.
//
func TestUpdateInvoice02(t *testing.T) {
	s := newInvoiceTest(t)
	invoice := s.worth(5000)
	input := s.input(func(i *InvoiceInput) {
		i.Number, i.Terms, i.Lines = &invoice.Number, new("net_30"), []InvoiceLineInput{}
	})

	plan, err := s.db.PlanInvoiceUpdate(33, invoice.Id, input)
	st.Expect(t, err, nil)
	st.Expect(t, plan.Check(s.db), nil)
	st.Expect(t, []int64{plan.Before.TotalCents, plan.Invoice.TotalCents}, []int64{5000, 0})

	s.write(invoice.Id, map[string]interface{}{"state": InvoiceClosed})
	expectRefusal(t, s.db.UpdateInvoice(33, s.owner.Id, invoice.Id, input), 409, "invoice_closed")
	s.write(invoice.Id, map[string]interface{}{"state": InvoicePaid, "paid_cents": 5000, "due_cents": 0})
	expectRefusal(t, s.db.UpdateInvoice(33, s.owner.Id, invoice.Id, input), 409, "invoice_paid")
	st.Expect(t, s.stored(invoice.Id).TotalCents, int64(5000))
}

//
// TestDeleteInvoice01 - payments stop a delete, whatever the state is. Nothing else does.
//
func TestDeleteInvoice01(t *testing.T) {
	err := invoicePayments{count: 2}.checkDelete()
	expectRefusal(t, err, 409, "in_use")
	st.Expect(t, err.Error(), "This invoice has payments. Remove them first, or write it off instead.")
	st.Expect(t, err.(*apperr.Error).Details, map[string]interface{}{"payments": 2})

	s := newInvoiceTest(t)

	for _, state := range []string{InvoiceDraft, InvoiceOpen, InvoicePaid, InvoiceClosed} {
		invoice := s.worth(5000)
		s.write(invoice.Id, map[string]interface{}{"state": state})
		st.Expect(t, s.db.CheckInvoiceDelete(33, invoice.Id), nil)
		expectRefusal(t, s.db.DeleteInvoice(34, invoice.Id), 404, "not_found")
		st.Expect(t, s.db.DeleteInvoice(33, invoice.Id), nil)
		expectRefusal(t, s.db.DeleteInvoice(33, invoice.Id), 404, "not_found")
	}
}

//
// TestGetDueByClient01 - only open invoices in the currency of the business count, each with no less than 0. The late
// ones are also in the larger sum.
//
func TestGetDueByClient01(t *testing.T) {
	s := newInvoiceTest(t)
	northwind := addContact(t, s.db, Contact{Name: "Northwind"})
	now := time.Now()
	today := Account{}.Today(now)

	open := func(contactId uint, due int64, date day.Day, columns map[string]interface{}) {
		invoice := s.worth(100)
		s.write(invoice.Id, map[string]interface{}{"contact_id": contactId, "state": InvoiceOpen, "due_cents": due, "due_date": date})
		s.write(invoice.Id, columns)
	}

	none := map[string]interface{}{}
	open(s.acme.Id, 7000, today, none)
	open(s.acme.Id, 500, today.AddDays(-1), none)
	open(s.acme.Id, -900, today.AddDays(-1), none)
	open(s.acme.Id, 20000, today, map[string]interface{}{"state": InvoiceDraft})
	open(s.acme.Id, 20000, today, map[string]interface{}{"state": InvoiceClosed})
	open(s.acme.Id, 20000, today, map[string]interface{}{"currency": "EUR"})
	open(s.acme.Id, 20000, today, map[string]interface{}{"account_id": 34})
	open(northwind.Id, 30, today.AddDays(1), none)

	due, err := s.db.GetDueByClient(33, now)
	st.Expect(t, err, nil)
	st.Expect(t, due, map[uint]ClientDue{s.acme.Id: {OutstandingCents: 7500, LateCents: 500}, northwind.Id: {OutstandingCents: 30}})
}

//
// TestAddressLines01 - empty parts leave no gap, and the country is there only for a letter that crosses a border.
//
func TestAddressLines01(t *testing.T) {
	for _, row := range []struct {
		parts [7]string
		lines string
	}{
		{[7]string{"410 Alder Street", "Suite 3", "Newberg", "OR", "97132", "United States", "united states "}, "410 Alder Street|Suite 3|Newberg, OR 97132"},
		{[7]string{"22 Mill Road", "", "Portland", "", "97201", "United States", ""}, "22 Mill Road|Portland, 97201"},
		{[7]string{" 22 Mill Road ", " ", "", "OR", "", "United States", "Canada"}, "22 Mill Road|OR|United States"},
		{[7]string{"", "", "Oslo", "", "", "", "Canada"}, "Oslo"},
		{[7]string{}, ""},
	} {
		p := row.parts
		st.Expect(t, strings.Join(addressLines(p[0], p[1], p[2], p[3], p[4], p[5], p[6]), "|"), row.lines)
	}
}

//
// TestOneLine01 - a line break becomes one space, and spaces that somebody typed stay.
//
func TestOneLine01(t *testing.T) {
	for text, line := range map[string]string{"a\r\n\r\nBcc: x": "a Bcc: x", "\n a  b\t": "a  b", "\n": "", "Überweisung für Mai": "Überweisung für Mai"} {
		st.Expect(t, oneLine(text), line)
	}
}

//
// TestTooLong01 - a limit is written as a person writes it.
//
func TestTooLong01(t *testing.T) {
	st.Expect(t, tooLong(200), "That is too long. Use up to 200 characters.")
	st.Expect(t, tooLong(5000), "That is too long. Use up to 5,000 characters.")
}

//
// TestDecimalsOf01 - the decimals are those that a person sees.
//
func TestDecimalsOf01(t *testing.T) {
	for value, decimals := range map[float64]int{0: 0, 12: 0, 12.5: 1, 0.05: 2, 9.975: 3, 999999.99: 2, 1e-7: 7, 1e300: 0, 0.30000000000000004: 17} {
		st.Expect(t, decimalsOf(value), decimals)
	}
}

//
// TestPlanNewInvoice01 - a business that does not exist has no invoices.
//
func TestPlanNewInvoice01(t *testing.T) {
	s := newInvoiceTest(t)
	_, err := s.db.PlanNewInvoice(99, s.owner.Id, s.input(nil))
	expectRefusal(t, err, 404, "not_found")
}

/* End File */
