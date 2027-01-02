//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"strings"
	"time"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/invoicing"
)

// What somebody can do with an invoice, as a reply lists it.
const (
	InvoiceActionEdit          = "edit"
	InvoiceActionSend          = "send"
	InvoiceActionMarkSent      = "mark_sent"
	InvoiceActionRemind        = "remind"
	InvoiceActionRecordPayment = "record_payment"
	InvoiceActionMarkDraft     = "mark_draft"
	InvoiceActionWriteOff      = "write_off"
	InvoiceActionReopen        = "reopen"
	InvoiceActionDuplicate     = "duplicate"
	InvoiceActionDelete        = "delete"
)

const (
	maxWriteOffNote = 1000
	reopenFirst     = "This invoice is written off. Reopen it first."
)

// InvoiceWriteOffInput is why somebody does not expect the money any more. It can be blank.
type InvoiceWriteOffInput struct {
	Note string `json:"note"`
}

// InvoiceCopyInput is what somebody sends to duplicate an invoice. The day is text for the same reason as in InvoiceInput.
type InvoiceCopyInput struct {
	IssueDate  *string `json:"issue_date"`
	ClientUuid *string `json:"client_uuid"`
}

// invoiceFacts is an invoice with what else decides about its actions.
type invoiceFacts struct {
	invoice  Invoice
	lines    int
	payments invoicePayments
}

// invoiceMove is an action that brings an invoice to another state.
type invoiceMove struct {
	isDone func(i Invoice) bool                                      // The invoice is there already, so a repeat changes nothing
	check  func(f invoiceFacts) error                                // Nil = it may be done. It is not asked about an invoice that is there
	apply  func(tx Datastore, invoice *Invoice, now time.Time) error // Changes only the columns of this action
}

// invoiceMoves has the rules of each move. The endpoints and the list of actions in a reply both go by it.
var invoiceMoves = map[string]invoiceMove{
	InvoiceActionMarkSent: {
		// With a total of 0 nothing is due, so marking it as sent makes it paid.
		isDone: func(i Invoice) bool { return i.State == InvoiceOpen || (i.State == InvoicePaid && i.TotalCents == 0) },
		check:  invoiceFacts.checkMarkSent,
		apply:  applyMarkSent,
	},
	InvoiceActionMarkDraft: {
		isDone: func(i Invoice) bool { return i.State == InvoiceDraft },
		check:  invoiceFacts.checkMarkDraft,
		apply:  applyMarkDraft,
	},
	InvoiceActionWriteOff: {
		isDone: func(i Invoice) bool { return i.State == InvoiceClosed },
		check:  invoiceFacts.checkWriteOff,
		apply:  applyWriteOff,
	},
	InvoiceActionReopen: {
		isDone: func(i Invoice) bool { return i.State == InvoiceOpen },
		check:  invoiceFacts.checkReopen,
		apply:  applyReopen,
	},
}

//
// Validate trims the note, because it is kept that way, and then checks how long it is.
//
func (i *InvoiceWriteOffInput) Validate(db Datastore, action string, userId uint, accountId uint, objId uint) error {
	i.Note = strings.TrimSpace(i.Note)
	problems := map[string]string{}
	checkLength(i.Note, maxWriteOffNote, "note", problems)

	if len(problems) > 0 {
		return apperr.Invalid(problems)
	}

	return nil
}

//
// InvoiceActions returns what the server accepts for an invoice now, always in the same order. Nothing can be done with an
// invoice that is not stored. A repeat of an action is accepted as well, but it changes nothing, so it is not in the list.
//
func InvoiceActions(db Datastore, invoice Invoice, lines int) ([]string, error) {
	if invoice.Id == 0 {
		return []string{}, nil
	}

	payments, err := findInvoicePayments(db, invoice)

	return invoiceFacts{invoice: invoice, lines: lines, payments: payments}.actions(), err
}

//
// MarkInvoiceSent makes a draft an open invoice, and keeps the names and addresses that it is sent with. It returns false
// when the invoice was sent before, and then changes nothing.
//
// Call it inside a transaction. It reads the invoice again, because the caller may have read it before that transaction
// began. When the transaction fails later, invoice says more than is stored, so do not show it then. It records no event: the
// caller does that, when the result is true, because only the caller knows what happened.
//
func MarkInvoiceSent(tx Datastore, invoice *Invoice, now time.Time) (bool, error) {
	return moveInvoice(tx, invoice, InvoiceActionMarkSent, now)
}

//
// CheckInvoiceAction says whether an action that changes the state (mark_sent, mark_draft, write_off or reopen) would change
// an invoice. It is false for a repeat, and an error when the invoice does not allow it.
//
func (t *DB) CheckInvoiceAction(accountId uint, id uint, action string) (bool, error) {
	facts, err := findInvoiceFacts(t, accountId, id)

	if err != nil {
		return false, err
	}

	return facts.needs(action)
}

//
// MarkInvoiceSentByHand marks an invoice as sent that somebody gave to the client outside of Skyclerk.
//
func (t *DB) MarkInvoiceSentByHand(accountId uint, userId uint, id uint, now time.Time) error {
	return changeInvoiceState(t, accountId, userId, id, InvoiceActionMarkSent, InvoiceEventMarkedSent, now, nil)
}

//
// MarkInvoiceDraft takes a sent invoice back to draft. It shows the live names and addresses then, and gets new copies when
// it is sent again. The tracked time stays on its lines.
//
func (t *DB) MarkInvoiceDraft(accountId uint, userId uint, id uint, now time.Time) error {
	return changeInvoiceState(t, accountId, userId, id, InvoiceActionMarkDraft, InvoiceEventMarkedDraft, now, nil)
}

//
// WriteOffInvoice closes an invoice whose money nobody expects any more. What was due stays on it. The ledger does not
// change, because money that never came was never income.
//
func (t *DB) WriteOffInvoice(accountId uint, userId uint, id uint, note string, now time.Time) error {
	return changeInvoiceState(t, accountId, userId, id, InvoiceActionWriteOff, InvoiceEventWrittenOff, now, func(invoice Invoice) map[string]interface{} {
		return map[string]interface{}{"amount_cents": invoice.StillDueCents(), "note": note}
	})
}

//
// ReopenInvoice makes an invoice that was written off one that is owed again.
//
func (t *DB) ReopenInvoice(accountId uint, userId uint, id uint, now time.Time) error {
	return changeInvoiceState(t, accountId, userId, id, InvoiceActionReopen, InvoiceEventReopened, now, nil)
}

//
// DuplicateInvoice stores a new draft with the content of another invoice, in any state, and returns true. When its
// client_uuid was used before, it returns that invoice instead and false.
//
func (t *DB) DuplicateInvoice(accountId uint, userId uint, id uint, input InvoiceCopyInput) (Invoice, bool, error) {
	return storeNewInvoice(t, accountId, input.ClientUuid, false, func(tx Datastore) (InvoicePlan, error) {
		return planInvoiceCopy(tx, accountId, userId, id, input)
	})
}

// ------------------ Helper Functions --------------------- //

//
// wrongState is the refusal of an action that the state of the invoice does not allow.
//
func wrongState(invoice Invoice, message string) error {
	return apperr.Conflict(apperr.CodeWrongState, message).With("state", invoice.State)
}

//
// findInvoiceFacts reads what decides about the actions on an invoice.
//
func findInvoiceFacts(db Datastore, accountId uint, id uint) (invoiceFacts, error) {
	facts := invoiceFacts{}
	var err error

	if facts.invoice, err = db.GetInvoiceByAccountAndId(accountId, id); err != nil {
		return facts, err
	}

	if facts.payments, err = findInvoicePayments(db, facts.invoice); err != nil {
		return facts, err
	}

	return facts, db.New().Model(&InvoiceLine{}).Where("account_id = ? AND invoice_id = ?", accountId, id).Count(&facts.lines).Error
}

//
// needs says whether a move would change the invoice. It is an error when the invoice does not allow it.
//
func (f invoiceFacts) needs(action string) (bool, error) {
	move, found := invoiceMoves[action]

	if !found {
		return false, errors.New(action + " does not change the state of an invoice")
	}

	if move.isDone(f.invoice) {
		return false, nil
	}

	if err := move.check(f); err != nil {
		return false, err
	}

	return true, nil
}

//
// allows says whether a move can be done and would change something.
//
func (f invoiceFacts) allows(action string) bool {
	needed, err := f.needs(action)

	return needed && err == nil
}

//
// actions is the list of InvoiceActions, without the database.
//
func (f invoiceFacts) actions() []string {
	isOpen := f.invoice.State == InvoiceOpen
	canReachClient := isOpen || (f.invoice.State == InvoiceDraft && f.lines > 0)
	actions := []string{}

	for _, action := range []struct {
		name    string
		allowed bool
	}{
		{InvoiceActionEdit, f.invoice.State != InvoiceClosed},
		{InvoiceActionSend, canReachClient},
		{InvoiceActionMarkSent, f.allows(InvoiceActionMarkSent)},
		{InvoiceActionRemind, isOpen && f.invoice.OnlineState != InvoiceOnlineProcessing},
		{InvoiceActionRecordPayment, canReachClient && f.invoice.DueCents > 0},
		{InvoiceActionMarkDraft, f.allows(InvoiceActionMarkDraft)},
		{InvoiceActionWriteOff, f.allows(InvoiceActionWriteOff)},
		{InvoiceActionReopen, f.allows(InvoiceActionReopen)},
		{InvoiceActionDuplicate, true},
		{InvoiceActionDelete, f.payments.checkDelete() == nil},
	} {
		if action.allowed {
			actions = append(actions, action.name)
		}
	}

	return actions
}

//
// checkMarkSent returns what stops a draft from being marked as sent.
//
func (f invoiceFacts) checkMarkSent() error {
	switch {
	case f.invoice.State == InvoicePaid:
		return wrongState(f.invoice, "This invoice is already paid.")
	case f.invoice.State == InvoiceClosed:
		return wrongState(f.invoice, reopenFirst)
	case f.lines == 0:
		return apperr.Refused("no_lines", "Add at least one line before you send this invoice.")
	}

	return nil
}

//
// checkMarkDraft returns what stops an invoice from going back to draft. One with a total of 0 was paid without a payment,
// so it can go back.
//
func (f invoiceFacts) checkMarkDraft() error {
	switch {
	case f.invoice.State == InvoiceClosed:
		return wrongState(f.invoice, reopenFirst)
	case f.invoice.State == InvoicePaid && f.invoice.TotalCents != 0:
		return wrongState(f.invoice, "This invoice is paid, so it cannot go back to draft.")
	case f.payments.count > 0:
		return apperr.Conflict("has_payments", "This invoice has payments, so it cannot go back to draft. Remove them first.").With("payments", f.payments.count)
	}

	return nil
}

//
// checkWriteOff returns what stops an invoice from being written off.
//
func (f invoiceFacts) checkWriteOff() error {
	switch f.invoice.State {
	case InvoiceDraft:
		return wrongState(f.invoice, "A draft was never sent. Delete it instead.")
	case InvoicePaid:
		return wrongState(f.invoice, "This invoice is paid. There is nothing to write off.")
	}

	return nil
}

//
// checkReopen returns what stops an invoice from being opened again.
//
func (f invoiceFacts) checkReopen() error {
	switch f.invoice.State {
	case InvoiceDraft:
		return wrongState(f.invoice, "This invoice is a draft. There is nothing to reopen.")
	case InvoicePaid:
		return wrongState(f.invoice, "This invoice is paid. Remove a payment or change the total to open it again.")
	}

	return nil
}

//
// moveInvoice reads an invoice again inside a transaction, checks the move and does it. It returns false when the invoice
// was there already.
//
func moveInvoice(tx Datastore, invoice *Invoice, action string, now time.Time) (bool, error) {
	facts, err := findInvoiceFacts(tx, invoice.AccountId, invoice.Id)

	if err != nil {
		return false, err
	}

	*invoice = facts.invoice
	needed, err := facts.needs(action)

	if err != nil || !needed {
		return false, err
	}

	return true, invoiceMoves[action].apply(tx, invoice, now)
}

//
// changeInvoiceState does a move in a transaction of its own and records it. A repeat records nothing. The detail of the
// event is made from the invoice as it is then, and is empty when the function is nil.
//
func changeInvoiceState(t *DB, accountId uint, userId uint, id uint, action string, event string, now time.Time, detail func(invoice Invoice) map[string]interface{}) error {
	return t.Transaction(func(tx Datastore) error {
		invoice, facts := Invoice{Id: id, AccountId: accountId}, map[string]interface{}{}
		changed, err := moveInvoice(tx, &invoice, action, now)

		if err != nil || !changed {
			return err
		}

		if detail != nil {
			facts = detail(invoice)
		}

		return RecordInvoiceEvent(tx, invoice, event, userId, facts)
	})
}

//
// writeInvoiceColumns changes some columns of an invoice and leaves the others as they are, also when they changed since it
// was read.
//
func writeInvoiceColumns(tx Datastore, invoice Invoice, columns map[string]interface{}) error {
	return tx.New().Model(&Invoice{}).Where("account_id = ? AND id = ?", invoice.AccountId, invoice.Id).Updates(columns).Error
}

//
// applyMarkSent stores that a draft was sent. SettleInvoice then makes it paid when nothing is due.
//
func applyMarkSent(tx Datastore, invoice *Invoice, now time.Time) error {
	if err := invoice.keepParties(tx); err != nil {
		return err
	}

	invoice.State, invoice.SentAt = InvoiceOpen, &now

	err := writeInvoiceColumns(tx, *invoice, map[string]interface{}{
		"state":         invoice.State,
		"sent_at":       invoice.SentAt,
		"from_snapshot": invoice.FromSnapshot,
		"to_snapshot":   invoice.ToSnapshot,
	})

	if err != nil {
		return err
	}

	return SettleInvoice(tx, invoice, now)
}

//
// applyMarkDraft stores that an invoice is a draft again. Its views stay, because they happened.
//
func applyMarkDraft(tx Datastore, invoice *Invoice, now time.Time) error {
	invoice.State, invoice.SentAt, invoice.PaidAt, invoice.PaidOn = InvoiceDraft, nil, nil, ""
	invoice.FromSnapshot, invoice.ToSnapshot = "", ""

	return writeInvoiceColumns(tx, *invoice, map[string]interface{}{
		"state":         invoice.State,
		"sent_at":       invoice.SentAt,
		"paid_at":       invoice.PaidAt,
		"paid_on":       invoice.PaidOn,
		"from_snapshot": invoice.FromSnapshot,
		"to_snapshot":   invoice.ToSnapshot,
	})
}

//
// applyWriteOff stores that an invoice was written off.
//
func applyWriteOff(tx Datastore, invoice *Invoice, now time.Time) error {
	invoice.State, invoice.ClosedAt = InvoiceClosed, &now

	return writeInvoiceColumns(tx, *invoice, map[string]interface{}{"state": invoice.State, "closed_at": invoice.ClosedAt})
}

//
// applyReopen stores that an invoice is owed again. SettleInvoice has the last word, because an open invoice with nothing
// due does not exist.
//
func applyReopen(tx Datastore, invoice *Invoice, now time.Time) error {
	invoice.State, invoice.ClosedAt = InvoiceOpen, nil

	if err := writeInvoiceColumns(tx, *invoice, map[string]interface{}{"state": invoice.State, "closed_at": invoice.ClosedAt}); err != nil {
		return err
	}

	return SettleInvoice(tx, invoice, now)
}

//
// planInvoiceCopy works out the draft that a duplicate stores, with the next free number and its own totals.
//
func planInvoiceCopy(db Datastore, accountId uint, userId uint, id uint, input InvoiceCopyInput) (InvoicePlan, error) {
	original, err := db.GetInvoiceByAccountAndId(accountId, id)

	if err != nil {
		return InvoicePlan{}, err
	}

	lines, err := db.GetInvoiceLines(accountId, id)

	if err != nil {
		return InvoicePlan{}, err
	}

	business, err := findBusiness(db, accountId)

	if err != nil {
		return InvoicePlan{}, err
	}

	plan := InvoicePlan{
		Invoice:  original.copyContent(),
		Problems: map[string]string{},
		business: business,
		origin:   map[string]interface{}{"from_invoice_id": original.Id, "from_number": original.Number},
	}

	plan.Invoice.CreatedById = userId
	plan.Invoice.IssueDate = checkDay(valueOr(input.IssueDate, ""), "issue_date", plan.Problems)
	plan.Invoice.DueDate = dueDateAfter(plan.Invoice.IssueDate, original.daysToPay(), plan.Problems)
	number, err := plan.nextNumber(db)

	if err != nil {
		return InvoicePlan{}, err
	}

	plan.Invoice.setNumber(number)
	copies := invoiceLinePlan{}

	for place, line := range lines {
		line = line.copyContent()
		line.Position = place + 1
		copies.lines, copies.places = append(copies.lines, line), append(copies.places, place)
	}

	copies.calculate(&plan.Invoice, plan.Problems)
	plan.Lines = copies.lines

	return plan, nil
}

//
// daysToPay returns the days from the issue date to the due date. Custom terms have no number of their own, so for them it
// is the distance between the two days.
//
func (i Invoice) daysToPay() int {
	if term, found := invoicing.FindTerm(i.Terms); found && term.Value != invoicing.TermsCustom {
		return term.Days
	}

	return i.IssueDate.DaysUntil(i.DueDate)
}

//
// copyContent returns a draft that asks for the same. It names each column that a duplicate takes along, so that a new
// column stays behind until somebody decides about it. The totals are not in it, because only the totals engine fills them.
//
func (i Invoice) copyContent() Invoice {
	return Invoice{
		AccountId:       i.AccountId,
		ContactId:       i.ContactId,
		PoNumber:        i.PoNumber,
		Subject:         i.Subject,
		State:           InvoiceDraft,
		Terms:           i.Terms,
		Currency:        i.Currency,
		Notes:           i.Notes,
		DiscountPercent: i.DiscountPercent,
		TaxName:         i.TaxName,
		TaxPercent:      i.TaxPercent,
		Tax2Name:        i.Tax2Name,
		Tax2Percent:     i.Tax2Percent,
		Tax2Compound:    i.Tax2Compound,
		PayCard:         i.PayCard,
		PayAch:          i.PayAch,
		OnlineState:     InvoiceOnlineNone,
		RemindersOff:    i.RemindersOff,
		Source:          InvoiceSourceDuplicate,
	}
}

//
// copyContent returns a new line that says the same. The tracked time stays behind the old one, because no hour is billed
// twice.
//
func (l InvoiceLine) copyContent() InvoiceLine {
	return InvoiceLine{
		Kind:           l.Kind,
		Description:    l.Description,
		Quantity:       l.Quantity,
		UnitPriceCents: l.UnitPriceCents,
		Taxed:          l.Taxed,
		Taxed2:         l.Taxed2,
		ProjectId:      l.ProjectId,
	}
}

/* End File */
