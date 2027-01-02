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
	"maps"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
)

// eventLog holds the events that were recorded, each as a line such as `12 written_off by %d {"note":""}`.
type eventLog struct {
	lock  sync.Mutex
	lines []string
}

//
// take returns the lines so far and starts again.
//
func (l *eventLog) take() []string {
	l.lock.Lock()
	defer l.lock.Unlock()
	lines := l.lines
	l.lines = nil

	return lines
}

//
// hearEvents writes down every event until the test ends.
//
func (s *invoiceTest) hearEvents() *eventLog {
	log := &eventLog{}

	onInvoiceEvent = func(invoice Invoice, kind string, actorUserId uint, detail map[string]interface{}) {
		facts, err := json.Marshal(detail)
		st.Expect(s.t, err, nil)
		log.lock.Lock()
		defer log.lock.Unlock()
		log.lines = append(log.lines, fmt.Sprintf("%d %s by %d %s", invoice.Id, kind, actorUserId, facts))
	}

	s.t.Cleanup(func() { onInvoiceEvent = nil })

	return log
}

//
// columns reads every column of an invoice as the database has it.
//
func (s *invoiceTest) columns(id uint) map[string]interface{} {
	rows, err := s.db.New().Table("invoices").Where("id = ?", id).Rows()
	st.Assert(s.t, err, nil)
	defer rows.Close()
	st.Assert(s.t, rows.Next(), true)
	names, err := rows.Columns()
	st.Assert(s.t, err, nil)
	values, targets := make([]interface{}, len(names)), make([]interface{}, len(names))

	for key := range values {
		targets[key] = &values[key]
	}

	st.Assert(s.t, rows.Scan(targets...), nil)
	columns := map[string]interface{}{}

	for key, name := range names {
		columns[name] = fmt.Sprint(values[key])
	}

	return columns
}

//
// together runs each function in a goroutine of its own, all at the same moment, and returns what they returned.
//
func together(functions ...func() error) []error {
	errs, start, group := make([]error, len(functions)), make(chan bool), sync.WaitGroup{}

	for key, function := range functions {
		group.Add(1)

		go func() {
			defer group.Done()
			<-start
			errs[key] = function()
		}()
	}

	close(start)
	group.Wait()

	return errs
}

//
// TestMarkInvoiceSent01 - it is a part of the transaction of its caller: when that fails later, the invoice is still a draft
// without copies.
//
func TestMarkInvoiceSent01(t *testing.T) {
	s := newInvoiceTest(t)
	events, now := s.hearEvents(), time.Date(2027, 2, 1, 17, 20, 5, 0, time.UTC)
	invoice := s.worth(5000)
	events.take()
	before, failure := s.columns(invoice.Id), errors.New("the payment was refused")

	err := s.db.Transaction(func(tx Datastore) error {
		sent := invoice
		changed, err := MarkInvoiceSent(tx, &sent, now)
		st.Expect(t, err, nil)
		st.Expect(t, changed, true)
		st.Expect(t, sent.State, InvoiceOpen)

		inside, err := tx.GetInvoiceByAccountAndId(33, invoice.Id)
		st.Expect(t, err, nil)
		st.Expect(t, inside.State, InvoiceOpen)
		st.Expect(t, len(inside.FromSnapshot) > 0 && inside.FromSnapshot == sent.FromSnapshot, true)

		return failure
	})

	st.Expect(t, err, failure)
	st.Expect(t, s.columns(invoice.Id), before)

	// The caller records what happened, because only the caller knows.
	st.Expect(t, len(events.take()), 0)
}

//
// TestMarkInvoiceSent02 - what the caller read before the transaction does not count. A refusal reaches the caller, and an
// invoice that was sent already is left alone.
//
func TestMarkInvoiceSent02(t *testing.T) {
	s := newInvoiceTest(t)
	now := time.Date(2027, 2, 1, 17, 20, 5, 0, time.UTC)
	draft := s.worth(5000)
	empty := s.bill(nil)

	send := func(invoice Invoice) (Invoice, bool, error) {
		changed := false

		err := s.db.Transaction(func(tx Datastore) (err error) {
			changed, err = MarkInvoiceSent(tx, &invoice, now)
			return err
		})

		return invoice, changed, err
	}

	_, changed, err := send(empty)
	expectRefusal(t, err, 422, "no_lines")
	st.Expect(t, changed, false)

	for state, changes := range map[string]map[string]interface{}{
		InvoiceClosed: {"state": InvoiceClosed},
		InvoicePaid:   {"state": InvoicePaid},
	} {
		s.write(draft.Id, changes)
		_, changed, err = send(draft)
		expectRefusal(t, err, 409, "wrong_state")
		st.Expect(t, err.(*apperr.Error).Details, map[string]interface{}{"state": state})
		st.Expect(t, changed, false)
	}

	first := now.Add(-time.Hour)
	s.write(draft.Id, map[string]interface{}{"state": InvoiceOpen, "sent_at": first})
	before := s.columns(draft.Id)
	sent, changed, err := send(draft)
	st.Expect(t, err, nil)
	st.Expect(t, changed, false)
	st.Expect(t, sent.State, InvoiceOpen)
	st.Expect(t, sent.SentAt.Equal(first), true)
	st.Expect(t, s.columns(draft.Id), before)

	_, changed, err = send(Invoice{Id: draft.Id, AccountId: 34})
	expectRefusal(t, err, 404, "not_found")
	st.Expect(t, changed, false)
}

//
// TestInvoiceMoves01 - each action changes its own columns and no other, and writes one event. A repeat writes nothing at
// all.
//
func TestInvoiceMoves01(t *testing.T) {
	s := newInvoiceTest(t)
	events, now := s.hearEvents(), time.Date(2027, 2, 1, 17, 20, 5, 0, time.UTC)
	invoice, free := s.worth(5000), s.worth(0)
	id := invoice.Id
	events.take()

	sent := func(id uint) error { return s.db.MarkInvoiceSentByHand(33, s.owner.Id, id, now) }
	draft := func(id uint) error { return s.db.MarkInvoiceDraft(33, s.owner.Id, id, now) }
	reopen := func(id uint) error { return s.db.ReopenInvoice(33, s.owner.Id, id, now) }
	writeOff := func(id uint) error { return s.db.WriteOffInvoice(33, s.owner.Id, id, "Gone", now) }

	for _, step := range []struct {
		id      uint
		move    func(id uint) error
		state   string
		columns string
		event   string
	}{
		{id, sent, InvoiceOpen, "from_snapshot sent_at state to_snapshot", "marked_sent by %d {}"},
		{id, writeOff, InvoiceClosed, "closed_at state", `written_off by %d {"amount_cents":5000,"note":"Gone"}`},
		{id, reopen, InvoiceOpen, "closed_at state", "reopened by %d {}"},
		{id, draft, InvoiceDraft, "from_snapshot sent_at state to_snapshot", "marked_draft by %d {}"},
		{free.Id, sent, InvoicePaid, "from_snapshot paid_at paid_on sent_at state to_snapshot", "marked_sent by %d {}"},
		{free.Id, draft, InvoiceDraft, "from_snapshot paid_at paid_on sent_at state to_snapshot", "marked_draft by %d {}"},
	} {
		// A column that no action owns must stay, also one that somebody changed a moment ago.
		s.write(step.id, map[string]interface{}{"view_count": 3, "last_viewed_at": now, "first_viewed_at": now, "online_state": "failed"})
		before := s.columns(step.id)
		st.Expect(t, step.move(step.id), nil)
		after, changed := s.columns(step.id), []string{}

		for _, column := range slices.Sorted(maps.Keys(after)) {
			if after[column] != before[column] && column != "updated_at" {
				changed = append(changed, column)
			}
		}

		st.Expect(t, strings.Join(changed, " "), step.columns)
		st.Expect(t, after["state"], step.state)
		st.Expect(t, after["updated_at"] != before["updated_at"], true)
		st.Expect(t, events.take(), []string{fmt.Sprintf("%d "+step.event, step.id, s.owner.Id)})

		st.Expect(t, step.move(step.id), nil)
		st.Expect(t, s.columns(step.id), after)
		st.Expect(t, len(events.take()), 0)
	}
}

//
// TestInvoiceMoves02 - many presses at the same moment do an action once: one event, and the moment of the first.
//
func TestInvoiceMoves02(t *testing.T) {
	s := newInvoiceTest(t)
	events := s.hearEvents()
	invoice := s.worth(5000)
	events.take()
	sentAt := ""

	for _, step := range []struct {
		event string
		move  func(now time.Time) error
	}{
		{"marked_sent", func(now time.Time) error { return s.db.MarkInvoiceSentByHand(33, s.owner.Id, invoice.Id, now) }},
		{"written_off", func(now time.Time) error { return s.db.WriteOffInvoice(33, s.owner.Id, invoice.Id, "", now) }},
		{"reopened", func(now time.Time) error { return s.db.ReopenInvoice(33, s.owner.Id, invoice.Id, now) }},
		{"marked_draft", func(now time.Time) error { return s.db.MarkInvoiceDraft(33, s.owner.Id, invoice.Id, now) }},
	} {
		presses := []func() error{}

		for press := range 12 {
			presses = append(presses, func() error { return step.move(time.Date(2027, 2, 1, 17, press, 0, 0, time.UTC)) })
		}

		for _, err := range together(presses...) {
			st.Expect(t, err, nil)
		}

		lines := events.take()
		st.Assert(t, len(lines), 1)
		st.Expect(t, strings.Contains(lines[0], step.event), true)

		// Only the first step sets it, and only the last one clears it.
		now := fmt.Sprint(s.columns(invoice.Id)["sent_at"])

		switch step.event {
		case "marked_sent":
			sentAt = now
		case "marked_draft":
			st.Expect(t, now, "<nil>")
		default:
			st.Expect(t, now, sentAt)
		}
	}
}

//
// TestInvoiceMoves03 - two different actions at the same moment: one of them happens, and the other is refused for the state
// that the first one made.
//
func TestInvoiceMoves03(t *testing.T) {
	s := newInvoiceTest(t)
	events := s.hearEvents()
	now := time.Date(2027, 2, 1, 17, 20, 5, 0, time.UTC)

	for range 15 {
		invoice := s.worth(5000)
		st.Assert(t, s.db.MarkInvoiceSentByHand(33, s.owner.Id, invoice.Id, now), nil)
		events.take()

		errs := together(
			func() error { return s.db.MarkInvoiceDraft(33, s.owner.Id, invoice.Id, now) },
			func() error { return s.db.WriteOffInvoice(33, s.owner.Id, invoice.Id, "", now) },
		)

		st.Expect(t, len(events.take()), 1)

		if errs[0] == nil {
			expectRefusal(t, errs[1], 409, "wrong_state")
			st.Expect(t, s.stored(invoice.Id).State, InvoiceDraft)
		} else {
			st.Expect(t, errs[1], nil)
			expectRefusal(t, errs[0], 409, "wrong_state")
			st.Expect(t, s.stored(invoice.Id).State, InvoiceClosed)
		}
	}
}

//
// TestCheckInvoiceAction01 - the check before the transaction promises nothing: the state counts at the moment of the
// action.
//
func TestCheckInvoiceAction01(t *testing.T) {
	s := newInvoiceTest(t)
	now := time.Date(2027, 2, 1, 17, 20, 5, 0, time.UTC)
	invoice := s.worth(5000)

	needed, err := s.db.CheckInvoiceAction(33, invoice.Id, InvoiceActionMarkSent)
	st.Expect(t, err, nil)
	st.Expect(t, needed, true)
	st.Expect(t, s.stored(invoice.Id).State, InvoiceDraft)

	// Somebody else removes the line.
	st.Assert(t, s.db.New().Where("invoice_id = ?", invoice.Id).Delete(&InvoiceLine{}).Error, nil)
	expectRefusal(t, s.db.MarkInvoiceSentByHand(33, s.owner.Id, invoice.Id, now), 422, "no_lines")
	st.Expect(t, s.stored(invoice.Id).State, InvoiceDraft)

	s.write(invoice.Id, map[string]interface{}{"state": InvoiceOpen})
	needed, err = s.db.CheckInvoiceAction(33, invoice.Id, InvoiceActionMarkSent)
	st.Expect(t, err, nil)
	st.Expect(t, needed, false)

	_, err = s.db.CheckInvoiceAction(34, invoice.Id, InvoiceActionMarkSent)
	expectRefusal(t, err, 404, "not_found")

	// The other actions have no state to check here.
	for _, action := range []string{InvoiceActionEdit, InvoiceActionSend, InvoiceActionDelete, "x"} {
		_, err = s.db.CheckInvoiceAction(33, invoice.Id, action)
		st.Expect(t, err.Error(), action+" does not change the state of an invoice")
	}
}

//
// TestInvoiceActions01 - payments keep an invoice from draft and from a delete, and one that is clearing stops a reminder.
// An invoice that is not stored has no actions.
//
func TestInvoiceActions01(t *testing.T) {
	for _, row := range []struct {
		invoice Invoice
		lines   int
		paid    int
		actions string
	}{
		{Invoice{State: InvoiceDraft}, 0, 0, "edit duplicate delete"},
		{Invoice{State: InvoiceDraft, DueCents: 500}, 1, 0, "edit send mark_sent record_payment duplicate delete"},
		{Invoice{State: InvoiceDraft}, 1, 0, "edit send mark_sent duplicate delete"},
		{Invoice{State: InvoiceOpen, DueCents: 500}, 1, 0, "edit send remind record_payment mark_draft write_off duplicate delete"},
		{Invoice{State: InvoiceOpen, DueCents: 500}, 1, 2, "edit send remind record_payment write_off duplicate"},
		{Invoice{State: InvoiceOpen, DueCents: 500, OnlineState: InvoiceOnlineProcessing}, 1, 1, "edit send record_payment write_off duplicate"},
		{Invoice{State: InvoicePaid, TotalCents: 500}, 1, 1, "edit duplicate"},
		{Invoice{State: InvoicePaid}, 1, 0, "edit mark_draft duplicate delete"},
		{Invoice{State: InvoiceClosed, DueCents: 500}, 1, 0, "reopen duplicate delete"},
		{Invoice{State: InvoiceClosed, DueCents: 500}, 1, 1, "reopen duplicate"},
	} {
		facts := invoiceFacts{invoice: row.invoice, lines: row.lines, payments: invoicePayments{count: row.paid}}
		st.Expect(t, strings.Join(facts.actions(), " "), row.actions)
	}

	actions, err := InvoiceActions(nil, Invoice{State: InvoiceDraft}, 1)
	st.Expect(t, err, nil)
	st.Expect(t, actions, []string{})
}

//
// TestInvoiceActions02 - the refusal for an invoice with payments. The state comes first, because it says more.
//
func TestInvoiceActions02(t *testing.T) {
	payments := invoicePayments{count: 1}
	err := invoiceFacts{invoice: Invoice{State: InvoiceOpen}, payments: payments}.checkMarkDraft()
	expectRefusal(t, err, 409, "has_payments")
	st.Expect(t, err.Error(), "This invoice has payments, so it cannot go back to draft. Remove them first.")
	st.Expect(t, err.(*apperr.Error).Details, map[string]interface{}{"payments": 1})

	expectRefusal(t, invoiceFacts{invoice: Invoice{State: InvoicePaid, TotalCents: 5}, payments: payments}.checkMarkDraft(), 409, "wrong_state")
	expectRefusal(t, invoiceFacts{invoice: Invoice{State: InvoiceClosed}, payments: payments}.checkMarkDraft(), 409, "wrong_state")
	st.Expect(t, invoiceFacts{invoice: Invoice{State: InvoiceOpen}}.checkMarkDraft(), nil)
}

//
// TestWriteOffInvoice01 - the history gets what was still due, and not the total, with the reason.
//
func TestWriteOffInvoice01(t *testing.T) {
	s := newInvoiceTest(t)
	now := time.Date(2027, 2, 12, 20, 0, 0, 0, time.UTC)
	invoice := s.worth(5000)
	st.Assert(t, s.db.MarkInvoiceSentByHand(33, s.owner.Id, invoice.Id, now), nil)
	s.write(invoice.Id, map[string]interface{}{"paid_cents": 2000, "due_cents": 3000})
	events := s.hearEvents()

	st.Expect(t, s.db.WriteOffInvoice(33, s.owner.Id, invoice.Id, "Client went out of business", now), nil)
	st.Expect(t, events.take(), []string{fmt.Sprintf(`%d written_off by %d {"amount_cents":3000,"note":"Client went out of business"}`, invoice.Id, s.owner.Id)})
}

//
// TestReopenInvoice01 - an open invoice with nothing due does not exist, so one whose money came while it was written off is
// paid when it is opened again.
//
func TestReopenInvoice01(t *testing.T) {
	s := newInvoiceTest(t)
	now := time.Date(2027, 2, 12, 20, 0, 0, 0, time.UTC)
	invoice := s.worth(5000)
	st.Assert(t, s.db.MarkInvoiceSentByHand(33, s.owner.Id, invoice.Id, now), nil)
	st.Assert(t, s.db.WriteOffInvoice(33, s.owner.Id, invoice.Id, "", now), nil)
	s.write(invoice.Id, map[string]interface{}{"paid_cents": 5000, "due_cents": 0})

	st.Expect(t, s.db.ReopenInvoice(33, s.owner.Id, invoice.Id, now), nil)
	stored := s.stored(invoice.Id)
	st.Expect(t, stored.State, InvoicePaid)
	st.Expect(t, stored.PaidAt.Equal(now), true)
	st.Expect(t, stored.PaidOn, day.Day("2027-02-01"))
	st.Expect(t, stored.ClosedAt == nil, true)
}

//
// expectCopy compares a copy with its original, field by field. Every field of the struct must be in one of the three: the
// same as before, new and not blank, or a value that is known. So a new column fails here until somebody decides about it.
//
func expectCopy(t *testing.T, original interface{}, copied interface{}, same []string, fresh []string, known map[string]interface{}) {
	t.Helper()
	before, after := reflect.ValueOf(original), reflect.ValueOf(copied)

	for key := range before.NumField() {
		name := before.Type().Field(key).Name
		old, now := before.Field(key), after.Field(key)
		value, isKnown := known[name]

		if old.IsZero() {
			t.Errorf("give %s a value in the original, or nobody sees whether it is copied", name)
		}

		switch {
		case slices.Contains(same, name):
			st.Expect(t, now.Interface(), old.Interface())
		case slices.Contains(fresh, name):
			if now.IsZero() || reflect.DeepEqual(now.Interface(), old.Interface()) {
				t.Errorf("%s is %v in the copy, and not new", name, now.Interface())
			}
		case !isKnown:
			t.Errorf("decide whether a duplicate takes %s along, in copyContent and in this test", name)
		case value == nil && !now.IsZero(), value != nil && !reflect.DeepEqual(now.Interface(), value):
			t.Errorf("%s is %v in the copy, and not %v", name, now.Interface(), value)
		}
	}
}

//
// TestDuplicateInvoice01 - every column of an invoice and of its lines: what a duplicate takes along, and what it does not.
//
func TestDuplicateInvoice01(t *testing.T) {
	s := newInvoiceTest(t)
	old, uuid := time.Date(2027, 1, 5, 10, 0, 0, 0, time.UTC), "5f0f6a52-7d1c-4b53-9d0a-2f2d1f1f6c11"
	helper := User{FirstName: "Ann", Email: "ann@hilltopstudio.example"}
	st.Assert(t, s.db.New().Create(&helper).Error, nil)

	// The amounts are wrong on purpose, because a duplicate works them out.
	original := Invoice{CreatedAt: old, UpdatedAt: old, AccountId: 33, ContactId: s.acme.Id, Number: "HS-0042", NumberHead: "HS-", NumberValue: 42,
		PoNumber: "PO-7781", Subject: "Website refresh", State: InvoiceClosed, IssueDate: "2027-01-12", DueDate: "2027-01-31", Terms: "custom", Currency: "CAD",
		Notes: "Thank you", DiscountPercent: 10, TaxName: "GST", TaxPercent: 5, Tax2Name: "QST", Tax2Percent: 9.975, Tax2Compound: true,
		SubtotalCents: 1, DiscountCents: 2, TaxCents: 3, Tax2Cents: 4, TotalCents: 5, PaidCents: 6, DueCents: 7, RefundedCents: 8,
		SentAt: &old, FirstViewedAt: &old, LastViewedAt: &old, PaidAt: &old, ClosedAt: &old, PaidOn: "2027-01-20", ViewCount: 9, PublicToken: "old",
		PayCard: true, PayAch: true, OnlineState: "failed", RemindersOff: true, FromSnapshot: "{}", ToSnapshot: "{}", Source: "time",
		RecurringInvoiceId: 10, EstimateId: 11, CreatedById: s.owner.Id, ClientUuid: &uuid}
	st.Assert(t, s.db.New().Create(&original).Error, nil)

	lines := []InvoiceLine{
		{CreatedAt: old, UpdatedAt: old, AccountId: 33, InvoiceId: original.Id, Position: 3, Kind: LineProduct, Description: "Photos\nTen", Quantity: 1.5,
			UnitPriceCents: 10000, AmountCents: 1, Taxed: true, Taxed2: true, ProjectId: s.website.Id},
		{CreatedAt: old, UpdatedAt: old, AccountId: 33, InvoiceId: original.Id, Position: 7, Kind: LineFee, Description: "Fee", Quantity: 1, UnitPriceCents: 5000},
	}

	for key := range lines {
		st.Assert(t, s.db.New().Create(&lines[key]).Error, nil)
	}

	entry := TimeEntry{AccountId: 33, UserId: s.owner.Id, ProjectId: s.website.Id, TaskId: s.design.Id, Date: "2027-01-06", Seconds: 3600, RoundedSeconds: 3600,
		InvoiceId: original.Id, InvoiceLineId: lines[0].Id}
	st.Assert(t, s.db.New().Create(&entry).Error, nil)
	before, events := s.columns(original.Id), s.hearEvents()

	made, created, err := s.db.DuplicateInvoice(33, helper.Id, original.Id, InvoiceCopyInput{IssueDate: new("2027-03-01")})
	st.Assert(t, err, nil)
	st.Expect(t, created, true)
	copied := s.stored(made.Id)

	// 15000 + 5000, less 10 percent. The first line alone has the two taxes, and the second of them on top of the first.
	expectCopy(t, original, copied,
		[]string{"AccountId", "ContactId", "PoNumber", "Subject", "Terms", "Currency", "Notes", "DiscountPercent", "TaxName", "TaxPercent", "Tax2Name",
			"Tax2Percent", "Tax2Compound", "PayCard", "PayAch", "RemindersOff"},
		[]string{"Id", "CreatedAt", "UpdatedAt", "PublicToken"},
		map[string]interface{}{"Number": "0001", "NumberHead": nil, "NumberValue": int64(1), "State": InvoiceDraft, "IssueDate": day.Day("2027-03-01"),
			"DueDate": day.Day("2027-03-20"), "SubtotalCents": int64(20000), "DiscountCents": int64(2000), "TaxCents": int64(675), "Tax2Cents": int64(1414),
			"TotalCents": int64(20089), "PaidCents": nil, "DueCents": int64(20089), "RefundedCents": nil, "SentAt": nil, "FirstViewedAt": nil,
			"LastViewedAt": nil, "PaidAt": nil, "ClosedAt": nil, "PaidOn": nil, "ViewCount": nil, "OnlineState": InvoiceOnlineNone, "FromSnapshot": nil,
			"ToSnapshot": nil, "Source": "duplicate", "RecurringInvoiceId": nil, "EstimateId": nil, "CreatedById": helper.Id, "ClientUuid": nil})
	st.Expect(t, len(copied.PublicToken), 32)

	copies, err := s.db.GetInvoiceLines(33, copied.Id)
	st.Assert(t, err, nil)
	st.Assert(t, len(copies), 2)
	expectCopy(t, lines[0], copies[0], []string{"AccountId", "Kind", "Description", "Quantity", "UnitPriceCents", "Taxed", "Taxed2", "ProjectId"},
		[]string{"Id", "CreatedAt", "UpdatedAt"}, map[string]interface{}{"InvoiceId": copied.Id, "Position": 1, "AmountCents": int64(15000)})
	st.Expect(t, copies[1].Taxed || copies[1].Taxed2 || copies[1].ProjectId != 0, false)
	st.Expect(t, copies[1].Position, 2)

	// The original, its lines and its time are as they were. The copied line counts for the project.
	st.Expect(t, s.columns(original.Id), before)
	times, err := invoiceLineTimes(s.db, 33, original.Id)
	st.Expect(t, err, nil)
	st.Expect(t, times[lines[0].Id].EntryCount, 1)
	times, err = invoiceLineTimes(s.db, 33, copied.Id)
	st.Expect(t, err, nil)
	st.Expect(t, len(times), 0)
	invoiced, err := s.db.InvoicedForProjects(33, []uint{s.website.Id})
	st.Expect(t, err, nil)
	st.Expect(t, invoiced[s.website.Id].Invoices, 2)

	st.Expect(t, events.take(), []string{fmt.Sprintf(`%d created by %d {"from_invoice_id":%d,"from_number":"HS-0042","source":"duplicate"}`, copied.Id, helper.Id, original.Id)})
}

//
// TestDuplicateInvoice02 - the due date follows the terms. With custom ones the days between the two dates stay.
//
func TestDuplicateInvoice02(t *testing.T) {
	s := newInvoiceTest(t)

	for _, row := range []struct {
		terms  string
		issued day.Day
		due    day.Day
		again  string
		dueOn  day.Day
	}{
		{"net_30", "2027-02-01", "2027-03-03", "2027-01-31", "2027-03-02"},
		{"upon_receipt", "2027-02-01", "2027-02-01", "2027-03-01", "2027-03-01"},
		{"custom", "2027-01-12", "2027-01-31", "2027-02-20", "2027-03-11"},
		{"custom", "2027-01-12", "2027-01-12", "2028-02-29", "2028-02-29"},
		{"custom", "2027-02-20", "2027-03-11", "2028-02-20", "2028-03-10"},
	} {
		invoice := s.bill(nil)
		s.write(invoice.Id, map[string]interface{}{"terms": row.terms, "issue_date": row.issued, "due_date": row.due})
		copied, _, err := s.db.DuplicateInvoice(33, s.owner.Id, invoice.Id, InvoiceCopyInput{IssueDate: &row.again})
		st.Expect(t, err, nil)
		st.Expect(t, copied.IssueDate, day.Day(row.again))
		st.Expect(t, copied.DueDate, row.dueOn)
		st.Expect(t, copied.Terms, row.terms)
	}

	// The totals follow the currency of the copy, which has no cents here, and not the one of the business.
	yen := s.bill(func(i *InvoiceInput) {
		i.Lines = []InvoiceLineInput{{Description: new("Design"), Quantity: new(1.5), UnitPriceCents: cents(300)}}
	})
	st.Assert(t, s.write(yen.Id, map[string]interface{}{"currency": "JPY"}).TotalCents, int64(450))
	copied, _, err := s.db.DuplicateInvoice(33, s.owner.Id, yen.Id, InvoiceCopyInput{IssueDate: new("2027-03-01")})
	st.Expect(t, err, nil)
	st.Expect(t, fmt.Sprint(copied.Currency, copied.TotalCents, copied.DueCents), "JPY500 500")

	// Every field that is wrong has its message, and the last days of the calendar have no due date.
	invoice := s.bill(nil)
	_, created, err := s.db.DuplicateInvoice(33, s.owner.Id, invoice.Id, InvoiceCopyInput{ClientUuid: new("x")})
	expectRefusal(t, err, 400, "validation_failed")
	st.Expect(t, err.(*apperr.Error).Fields, map[string]string{"issue_date": "Choose a day.", "client_uuid": "The client_uuid field must be a UUID."})
	st.Expect(t, created, false)

	for _, date := range []string{"9999-12-15", "2027-02-30"} {
		_, _, err = s.db.DuplicateInvoice(33, s.owner.Id, invoice.Id, InvoiceCopyInput{IssueDate: &date})
		st.Expect(t, err.(*apperr.Error).Fields, map[string]string{"issue_date": "Choose a day."})
	}
}

//
// TestDuplicateInvoice03 - duplicates at the same moment get numbers in a row, and those with one client_uuid make one
// copy.
//
func TestDuplicateInvoice03(t *testing.T) {
	s := newInvoiceTest(t)
	original := s.numbered("HS-0042")
	events, uuid := s.hearEvents(), "0c0b8f5e-5b0e-4a43-9d0c-6f6f0f0a7c11"
	lock, numbers, made, presses := sync.Mutex{}, []string{}, 0, []func() error{}

	press := func(input InvoiceCopyInput) func() error {
		return func() error {
			invoice, created, err := s.db.DuplicateInvoice(33, s.owner.Id, original.Id, input)
			lock.Lock()
			defer lock.Unlock()
			numbers = append(numbers, invoice.Number)

			if created {
				made++
			}

			return err
		}
	}

	for range 10 {
		presses = append(presses, press(InvoiceCopyInput{IssueDate: new("2027-03-01")}))
	}

	for _, err := range together(presses...) {
		st.Expect(t, err, nil)
	}

	slices.Sort(numbers)
	st.Expect(t, made, 10)
	st.Expect(t, len(events.take()), 10)

	for key, number := range numbers {
		st.Expect(t, number, fmt.Sprintf("HS-%04d", 43+key))
	}

	numbers, made, presses = nil, 0, nil

	for range 10 {
		presses = append(presses, press(InvoiceCopyInput{IssueDate: new("2027-03-01"), ClientUuid: &uuid}))
	}

	for _, err := range together(presses...) {
		st.Expect(t, err, nil)
	}

	st.Expect(t, made, 1)
	st.Expect(t, len(events.take()), 1)
	st.Expect(t, slices.Compact(numbers), []string{"HS-0053"})
}

//
// TestInvoiceWriteOffInput01 - the spaces around a note do not count, and its length is in characters.
//
func TestInvoiceWriteOffInput01(t *testing.T) {
	input := InvoiceWriteOffInput{Note: "  " + strings.Repeat("é", 1000) + "\n"}
	st.Expect(t, input.Validate(nil, "", 0, 0, 0), nil)
	st.Expect(t, input.Note, strings.Repeat("é", 1000))

	input.Note += "é"
	err := input.Validate(nil, "", 0, 0, 0)
	expectRefusal(t, err, 400, "validation_failed")
	st.Expect(t, err.(*apperr.Error).Fields, map[string]string{"note": "That is too long. Use up to 1,000 characters."})
}

/* End File */
