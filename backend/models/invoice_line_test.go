//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"strings"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/money"
)

//
// onLine stores an hour of the project Website that is on a line of an invoice, last changed an hour ago.
//
func (s *invoiceTest) onLine(invoiceId uint, lineId uint, change func(e *TimeEntry)) TimeEntry {
	entry := s.time(s.website.Id, s.design.Id, func(e *TimeEntry) {
		e.InvoiceId, e.InvoiceLineId = invoiceId, lineId

		if change != nil {
			change(e)
		}
	})

	st.Assert(s.t, s.db.New().Unscoped().Model(&TimeEntry{}).Where("id = ?", entry.Id).UpdateColumn("updated_at", time.Now().Add(-time.Hour)).Error, nil)

	return entry
}

//
// isReleased says whether an entry is on no invoice, and checks that a release shows in its updated_at.
//
func (s *invoiceTest) isReleased(id uint) bool {
	s.t.Helper()
	entry := TimeEntry{}
	st.Assert(s.t, s.db.New().Unscoped().First(&entry, id).Error, nil)
	released := entry.InvoiceId == 0 && entry.InvoiceLineId == 0
	st.Expect(s.t, time.Since(entry.UpdatedAt) < time.Minute, released)

	return released
}

//
// TestReleaseTimeForLines01 - only the time of these lines in this business is free again, and deleted time as well. No
// line at all releases nothing.
//
func TestReleaseTimeForLines01(t *testing.T) {
	s := newInvoiceTest(t)
	first, second, other := s.onLine(8, 801, nil), s.onLine(8, 802, nil), s.onLine(8, 803, nil)
	theirs := s.onLine(8, 801, func(e *TimeEntry) { e.AccountId = 34 })
	gone := s.onLine(8, 801, nil)
	st.Assert(t, s.db.New().Unscoped().Model(&TimeEntry{}).Where("id = ?", gone.Id).UpdateColumn("deleted_at", time.Now()).Error, nil)

	st.Expect(t, ReleaseTimeForLines(s.db, 33, nil), nil)
	st.Expect(t, ReleaseTimeForLines(s.db, 33, []uint{0}), nil)
	st.Expect(t, s.isReleased(first.Id), false)

	// More ids than one statement takes.
	ids := []uint{801}

	for id := range uint(600) {
		ids = append(ids, 9000+id)
	}

	st.Expect(t, ReleaseTimeForLines(s.db, 33, append(ids, 802)), nil)
	st.Expect(t, s.isReleased(first.Id), true)
	st.Expect(t, s.isReleased(second.Id), true)
	st.Expect(t, s.isReleased(gone.Id), true)
	st.Expect(t, s.isReleased(other.Id), false)
	st.Expect(t, s.isReleased(theirs.Id), false)
}

//
// TestInvoiceLineTimes01 - the time behind a line is the rounded time of its entries, without deleted ones.
//
func TestInvoiceLineTimes01(t *testing.T) {
	s := newInvoiceTest(t)
	s.onLine(8, 801, func(e *TimeEntry) { e.Seconds, e.RoundedSeconds = 3000, 3600 })
	s.onLine(8, 801, func(e *TimeEntry) { e.Seconds, e.RoundedSeconds = 1700, 1800 })
	s.onLine(8, 802, nil)
	s.onLine(9, 901, nil)
	s.onLine(0, 0, nil)
	gone := s.onLine(8, 802, nil)
	st.Assert(t, s.db.New().Delete(&gone).Error, nil)

	times, err := invoiceLineTimes(s.db, 33, 8)
	st.Expect(t, err, nil)
	st.Expect(t, times, map[uint]InvoiceLineTime{801: {EntryCount: 2, Seconds: 5400, Hours: 1.5}, 802: {EntryCount: 1, Seconds: 3600, Hours: 1}})

	for account, invoice := range map[uint]uint{34: 8, 33: 0} {
		times, err = invoiceLineTimes(s.db, account, invoice)
		st.Expect(t, err, nil)
		st.Expect(t, len(times), 0)
	}
}

//
// TestInvoicedForProjects01 - the sum of the lines on invoices in any state, with the expenses apart. Two lines of one
// invoice are one invoice.
//
func TestInvoicedForProjects01(t *testing.T) {
	s := newInvoiceTest(t)
	brand, unused := s.create(s.draft("Brand guide")), s.create(s.draft("Unused"))

	line := func(project *Project, kind string, amount int64) InvoiceLineInput {
		input := InvoiceLineInput{Description: new("Work"), Kind: &kind, UnitPriceCents: &amount}

		if project != nil {
			input.ProjectId = &project.Id
		}

		return input
	}

	s.bill(func(i *InvoiceInput) {
		i.DiscountPercent = new(50.0)
		i.Lines = []InvoiceLineInput{line(&s.website, LineFee, 10000), line(&s.website, LineExpense, 700), line(&brand, LineService, 300), line(nil, LineOther, 9)}
	})

	closed := s.bill(func(i *InvoiceInput) { i.Lines = []InvoiceLineInput{line(&s.website, LineService, 5000)} })
	s.write(closed.Id, map[string]interface{}{"state": InvoiceClosed})

	invoiced, err := s.db.InvoicedForProjects(33, []uint{s.website.Id, brand.Id, unused.Id, 0})
	st.Expect(t, err, nil)
	st.Expect(t, invoiced, map[uint]ProjectInvoiced{
		s.website.Id: {AmountCents: 15700, ExpenseCents: 700, Invoices: 2},
		brand.Id:     {AmountCents: 300, Invoices: 1},
	})

	for account, ids := range map[uint][]uint{34: {s.website.Id}, 33: nil} {
		invoiced, err = s.db.InvoicedForProjects(account, ids)
		st.Expect(t, err, nil)
		st.Expect(t, len(invoiced), 0)
	}
}

//
// TestPlanInvoiceLines01 - a price, an amount and a sum over the limit are refused before they can overflow. Such a line
// counts as nothing, and the others still count.
//
func TestPlanInvoiceLines01(t *testing.T) {
	s := newInvoiceTest(t)
	line := func(quantity float64, price int64) InvoiceLineInput {
		return InvoiceLineInput{Description: new("Work"), Quantity: &quantity, UnitPriceCents: &price}
	}

	for _, row := range []struct {
		lines    []InvoiceLineInput
		problems map[string]string
		subtotal int64
	}{
		{[]InvoiceLineInput{line(1, money.MaxCents)}, map[string]string{}, money.MaxCents},
		{[]InvoiceLineInput{line(1, 500), line(0, money.MaxCents+1)}, map[string]string{"lines.1.unit_price_cents": priceTooLarge}, 500},
		{[]InvoiceLineInput{line(999999.99, money.MaxCents), line(1, 500)}, map[string]string{"lines.0.unit_price_cents": priceTooLarge}, 500},
		{[]InvoiceLineInput{line(1, -1<<63), line(1, 1<<63-1)}, map[string]string{"lines.0.unit_price_cents": priceTooLarge, "lines.1.unit_price_cents": priceTooLarge}, 0},

		// Each line fits and the sum does not. The line that goes over gets the message.
		{[]InvoiceLineInput{line(1, money.MaxCents), {}, line(1, 1), line(1, 1)}, map[string]string{"lines.2.unit_price_cents": priceTooLarge}, money.MaxCents + 2},
		{[]InvoiceLineInput{line(1, money.MaxCents), line(1, 1), line(1, -1)}, map[string]string{}, money.MaxCents},

		// A quantity that is wrong needs no second message about the price.
		{[]InvoiceLineInput{line(1e300, 5)}, map[string]string{"lines.0.quantity": "Type a quantity from 0 to 999,999.99, with up to 2 decimals."}, 0},
		{[]InvoiceLineInput{line(1.001, 10000)}, map[string]string{"lines.0.quantity": "Type a quantity from 0 to 999,999.99, with up to 2 decimals."}, 10000},
	} {
		plan, err := s.db.PlanNewInvoice(33, s.owner.Id, s.input(func(i *InvoiceInput) { i.Lines = row.lines }))
		st.Expect(t, err, nil)
		st.Expect(t, plan.Problems, row.problems)
		st.Expect(t, plan.Invoice.SubtotalCents, row.subtotal)
	}
}

//
// TestPlanInvoiceLines02 - the limits of the texts count characters, and the number of lines has one too.
//
func TestPlanInvoiceLines02(t *testing.T) {
	s := newInvoiceTest(t)
	lines := []InvoiceLineInput{{Description: new(strings.Repeat("é", 5000))}, {Description: new(strings.Repeat("é", 5001))}}
	plan, err := s.db.PlanNewInvoice(33, s.owner.Id, s.input(func(i *InvoiceInput) { i.Lines = lines }))
	st.Expect(t, err, nil)
	st.Expect(t, plan.Problems, map[string]string{"lines.1.description": "That is too long. Use up to 5,000 characters."})

	lines = nil

	for range 1000 {
		lines = append(lines, InvoiceLineInput{Description: new("Work")})
	}

	for extra, problems := range []map[string]string{{}, {"lines": "An invoice can have up to 1,000 lines."}} {
		plan, err = s.db.PlanNewInvoice(33, s.owner.Id, s.input(func(i *InvoiceInput) { i.Lines = append(lines, lines[:extra]...) }))
		st.Expect(t, err, nil)
		st.Expect(t, plan.Problems, problems)
	}
}

/* End File */
