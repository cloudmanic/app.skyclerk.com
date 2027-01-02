//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"app.skyclerk.com/backend/library/duration"
	"app.skyclerk.com/backend/library/invoicing"
	"app.skyclerk.com/backend/library/money"
)

// What a line is for.
const (
	LineService = "service"
	LineProduct = "product"
	LineExpense = "expense"
	LineFee     = "fee"
	LineOther   = "other"
)

const (
	maxInvoiceLines    = 1000
	maxLineDescription = 5000
	maxLineQuantity    = 999999.99
	priceTooLarge      = "That price is too large."
	lineIsGone         = "That line is no longer on this invoice. Reload the page and try again."
)

// InvoiceLine is one row of an invoice. The first line of its description is the title, and later lines are detail.
//
// No tag has a default, because GORM would then store it for a Taxed that says false.
type InvoiceLine struct {
	Id             uint      `gorm:"primary_key" json:"id"`
	CreatedAt      time.Time `sql:"not null" json:"created_at"`
	UpdatedAt      time.Time `sql:"not null" json:"updated_at"`
	AccountId      uint      `sql:"not null" gorm:"index" json:"account_id"`
	InvoiceId      uint      `sql:"not null" gorm:"index" json:"invoice_id"`
	Position       int       `sql:"not null" json:"position"` // 1, 2, 3 and on, in the order in which they print
	Kind           string    `sql:"not null" gorm:"type:varchar(10)" json:"kind"`
	Description    string    `sql:"not null;type:TEXT" json:"description"`
	Quantity       float64   `sql:"not null" gorm:"type:decimal(12,2)" json:"quantity"`
	UnitPriceCents int64     `sql:"not null" json:"unit_price_cents"`        // Below 0 for a credit
	AmountCents    int64     `sql:"not null" json:"amount_cents"`            // Only the totals engine works it out
	Taxed          bool      `sql:"not null" json:"taxed"`                   // Tax 1 applies. Without effect while that tax is 0
	Taxed2         bool      `sql:"not null" json:"taxed2"`                  // The same for tax 2
	ProjectId      uint      `sql:"not null" gorm:"index" json:"project_id"` // 0 = no project
}

// InvoiceLineInput is a line as somebody sends it. A field that is nil was left out and gets its default.
type InvoiceLineInput struct {
	Id             *uint    `json:"id"` // Only for a line that is stored already
	Kind           *string  `json:"kind"`
	Description    *string  `json:"description"`
	Quantity       *float64 `json:"quantity"`
	UnitPriceCents *int64   `json:"unit_price_cents"`
	Taxed          *bool    `json:"taxed"`
	Taxed2         *bool    `json:"taxed2"`
	ProjectId      *uint    `json:"project_id"`
}

// InvoiceLineTime is the tracked time behind a line. The seconds are the rounded ones, which are what is paid for.
type InvoiceLineTime struct {
	EntryCount int     `json:"entry_count"`
	Seconds    int64   `json:"seconds"`
	Hours      float64 `json:"hours"`
}

// InvoiceLineDetails is a line with what a reply shows beside it. Both are nil when there is none.
type InvoiceLineDetails struct {
	InvoiceLine
	Project *TimeProject
	Time    *InvoiceLineTime
}

// ProjectInvoiced is what was invoiced for a project, before discount and tax, on invoices in any state.
type ProjectInvoiced struct {
	AmountCents  int64
	ExpenseCents int64 // The part of AmountCents that is expenses, which never use up a fixed fee
	Invoices     int
}

// invoiceLinePlan holds the lines that an invoice will have. Places says for each where it was in the list that was sent,
// because a message about a line names that place.
type invoiceLinePlan struct {
	lines  []InvoiceLine
	places []int
}

//
// GetInvoiceLines returns the lines of an invoice in the order in which they print.
//
func (t *DB) GetInvoiceLines(accountId uint, invoiceId uint) ([]InvoiceLine, error) {
	lines := []InvoiceLine{}
	err := t.New().Where("account_id = ? AND invoice_id = ?", accountId, invoiceId).Order("position, id").Find(&lines).Error

	return lines, err
}

//
// InvoicedForProjects returns what was invoiced for each project that has an invoice line.
//
func (t *DB) InvoicedForProjects(accountId uint, projectIds []uint) (map[uint]ProjectInvoiced, error) {
	invoiced := map[uint]ProjectInvoiced{}

	for ids := range slices.Chunk(projectIds, maxIdsInStatement) {
		rows := []struct {
			ProjectId uint
			ProjectInvoiced
		}{}

		// The plus keeps SQLite from walking the lines of the whole business.
		sql := `SELECT project_id, SUM(amount_cents) AS amount_cents, COUNT(DISTINCT invoice_id) AS invoices,
				SUM(CASE WHEN kind = ? THEN amount_cents ELSE 0 END) AS expense_cents
			FROM invoice_lines WHERE +account_id = ? AND project_id IN (?) AND project_id != 0 GROUP BY project_id`

		if err := t.New().Raw(sql, LineExpense, accountId, ids).Scan(&rows).Error; err != nil {
			return nil, err
		}

		for _, row := range rows {
			invoiced[row.ProjectId] = row.ProjectInvoiced
		}
	}

	return invoiced, nil
}

//
// ReleaseTimeForLines makes the time behind some lines unbilled again. Call it in the transaction that removes the lines.
// It is the only place that takes time off an invoice. GORM moves updated_at, so a client that stays in step sees it.
//
func ReleaseTimeForLines(tx Datastore, accountId uint, lineIds []uint) error {
	for ids := range slices.Chunk(lineIds, maxIdsInStatement) {
		// The line 0 is that of all unbilled time. The plus keeps SQLite from walking all the time of the business.
		err := tx.New().Unscoped().Model(&TimeEntry{}).
			Where("+account_id = ? AND invoice_line_id IN (?) AND invoice_line_id != 0", accountId, ids).
			Updates(map[string]interface{}{"invoice_id": 0, "invoice_line_id": 0}).Error

		if err != nil {
			return err
		}
	}

	return nil
}

// ------------------ Helper Functions --------------------- //

//
// planInvoiceLines turns the list that was sent into the lines of the invoice, and adds a message to problems for each
// field that is wrong. The amounts are not worked out yet.
//
func planInvoiceLines(db Datastore, invoice Invoice, stored []InvoiceLine, inputs []InvoiceLineInput, problems map[string]string) (invoiceLinePlan, error) {
	plan, byId := invoiceLinePlan{}, map[uint]InvoiceLine{}
	projectIds := map[uint]bool{}

	for _, line := range stored {
		byId[line.Id] = line
	}

	for place, input := range inputs {
		id := valueOr(input.Id, 0)

		// An empty last row of a form does no harm.
		if id == 0 && input.isBlank() {
			continue
		}

		line, found := byId[id]

		if id != 0 && !found {
			problems[lineField(place, "id")] = lineIsGone
		}

		// A line that is twice in the list is there only once in the table.
		delete(byId, id)
		line.AccountId, line.InvoiceId, line.Position = invoice.AccountId, invoice.Id, len(plan.lines)+1
		input.copyTo(&line)

		for field, message := range line.problems(invoice.Currency) {
			problems[lineField(place, field)] = message
		}

		if line.ProjectId != 0 {
			projectIds[line.ProjectId] = true
		}

		plan.lines, plan.places = append(plan.lines, line), append(plan.places, place)
	}

	if len(plan.lines) > maxInvoiceLines {
		problems["lines"] = "An invoice can have up to 1,000 lines."
	}

	return plan, plan.checkProjects(db, invoice, projectIds, problems)
}

//
// checkProjects checks that each line is for a project of the client. Without a client there is nothing to compare with.
//
func (p invoiceLinePlan) checkProjects(db Datastore, invoice Invoice, projectIds map[uint]bool, problems map[string]string) error {
	clients := map[uint]uint{}

	for ids := range slices.Chunk(slices.Sorted(maps.Keys(projectIds)), maxIdsInStatement) {
		projects := []Project{}

		if err := db.New().Select("id, contact_id").Where("account_id = ? AND id IN (?)", invoice.AccountId, ids).Find(&projects).Error; err != nil {
			return err
		}

		for _, project := range projects {
			clients[project.Id] = project.ContactId
		}
	}

	_, clientIsWrong := problems["client_id"]

	for key, line := range p.lines {
		if line.ProjectId == 0 {
			continue
		}

		client, found := clients[line.ProjectId]

		if !found {
			problems[lineField(p.places[key], "project_id")] = "Project not found."
			p.lines[key].ProjectId = 0
		} else if client != invoice.ContactId && !clientIsWrong {
			problems[lineField(p.places[key], "project_id")] = "That project belongs to another client."
		}
	}

	return nil
}

//
// calculate works out the amounts of the lines and the totals of the invoice. An amount that is too large becomes a
// problem. Such a line counts as 0, so that the sums of a preview stay numbers.
//
func (p invoiceLinePlan) calculate(invoice *Invoice, problems map[string]string) {
	lines := []invoicing.Line{}

	for key, line := range p.lines {
		counted := invoicing.Line{Quantity: line.Quantity, UnitPriceCents: line.UnitPriceCents, Taxed: line.Taxed, Taxed2: line.Taxed2}

		if !invoicing.Fits(line.Quantity, line.UnitPriceCents) {
			counted.Quantity, counted.UnitPriceCents = 0, 0

			// When the quantity is what is wrong, its own message is enough.
			if _, found := problems[lineField(p.places[key], "quantity")]; !found || !invoicing.WithinLimit(line.UnitPriceCents) {
				problems[lineField(p.places[key], "unit_price_cents")] = priceTooLarge
			}
		}

		lines = append(lines, counted)
	}

	totals := invoicing.Calculate(lines, invoice.rates(), invoice.Currency)
	sum, isTooLarge := int64(0), !invoicing.WithinLimit(totals.Subtotal)

	for key, cents := range totals.LineCents {
		p.lines[key].AmountCents = cents
		sum += cents

		// The line that takes the sum over the limit gets the message.
		if isTooLarge && !invoicing.WithinLimit(sum) {
			problems[lineField(p.places[key], "unit_price_cents")] = priceTooLarge
			isTooLarge = false
		}
	}

	invoice.SubtotalCents, invoice.DiscountCents, invoice.TotalCents = totals.Subtotal, totals.Discount, totals.Total
	invoice.TaxCents, invoice.Tax2Cents = totals.Tax, totals.Tax2
	invoice.DueCents = invoice.TotalCents - invoice.PaidCents
}

//
// isBlank says whether nobody typed anything on a new line that matters.
//
func (i InvoiceLineInput) isBlank() bool {
	return len(strings.TrimSpace(valueOr(i.Description, ""))) == 0 && valueOr(i.UnitPriceCents, 0) == 0
}

//
// copyTo puts what was sent on a line, with the default for each field that was left out.
//
func (i InvoiceLineInput) copyTo(line *InvoiceLine) {
	line.Kind = valueOr(i.Kind, LineService)
	line.Description = strings.TrimSpace(valueOr(i.Description, ""))
	line.Quantity = valueOr(i.Quantity, 1)
	line.UnitPriceCents = valueOr(i.UnitPriceCents, 0)
	line.Taxed = valueOr(i.Taxed, true)
	line.Taxed2 = valueOr(i.Taxed2, true)
	line.ProjectId = valueOr(i.ProjectId, 0)
}

//
// problems checks the fields that need no look at anything else, and returns a message for each that is wrong.
//
func (l InvoiceLine) problems(currency string) map[string]string {
	problems := map[string]string{}

	switch l.Kind {
	case LineService, LineProduct, LineExpense, LineFee, LineOther:
	default:
		problems["kind"] = "Choose a kind from the list."
	}

	if len(l.Description) == 0 {
		problems["description"] = "Say what this line is for."
	} else if utf8.RuneCountInString(l.Description) > maxLineDescription {
		problems["description"] = tooLong(maxLineDescription)
	}

	if l.Quantity < 0 || l.Quantity > maxLineQuantity || decimalsOf(l.Quantity) > 2 {
		problems["quantity"] = "Type a quantity from 0 to 999,999.99, with up to 2 decimals."
	}

	if money.Scale(currency) == 0 && l.UnitPriceCents%100 != 0 {
		problems["unit_price_cents"] = "This currency has no cents."
	}

	return problems
}

//
// lineField names a field of a line as the errors do. Places count from 0.
//
func lineField(place int, field string) string {
	return fmt.Sprintf("lines.%d.%s", place, field)
}

//
// changesFrom returns the columns of a line that differ from the line as it was. A column that is not here cannot be
// changed by an update.
//
func (l InvoiceLine) changesFrom(before InvoiceLine) map[string]interface{} {
	columns := func(l InvoiceLine) map[string]interface{} {
		return map[string]interface{}{
			"position":         l.Position,
			"kind":             l.Kind,
			"description":      l.Description,
			"quantity":         l.Quantity,
			"unit_price_cents": l.UnitPriceCents,
			"amount_cents":     l.AmountCents,
			"taxed":            l.Taxed,
			"taxed2":           l.Taxed2,
			"project_id":       l.ProjectId,
		}
	}

	return changedColumns(columns(l), columns(before))
}

//
// sameLines says whether somebody sent the lines as they are stored. The amounts and the positions come from the server,
// so they do not count.
//
func sameLines(sent []InvoiceLine, stored []InvoiceLine) bool {
	return slices.EqualFunc(sent, stored, func(line InvoiceLine, before InvoiceLine) bool {
		line.AmountCents, line.Position = before.AmountCents, before.Position

		return line.Id == before.Id && len(line.changesFrom(before)) == 0
	})
}

//
// saveInvoiceLines makes the stored lines of an invoice the same as the list, and says whether anything was written. The
// time of a line that goes is unbilled again. Time behind a line that stays does not change, whatever the line says now.
//
func saveInvoiceLines(tx Datastore, invoice Invoice, stored []InvoiceLine, lines []InvoiceLine) (bool, error) {
	removed := map[uint]InvoiceLine{}
	written := false

	for _, line := range stored {
		removed[line.Id] = line
	}

	for key := range lines {
		line := &lines[key]

		if line.Id == 0 {
			line.AccountId, line.InvoiceId = invoice.AccountId, invoice.Id
			written = true

			if err := tx.New().Create(line).Error; err != nil {
				return false, err
			}

			continue
		}

		changes := line.changesFrom(removed[line.Id])
		delete(removed, line.Id)

		if len(changes) == 0 {
			continue
		}

		written = true

		if err := tx.New().Model(&InvoiceLine{}).Where("account_id = ? AND invoice_id = ? AND id = ?", invoice.AccountId, invoice.Id, line.Id).Updates(changes).Error; err != nil {
			return false, err
		}
	}

	if len(removed) == 0 {
		return written, nil
	}

	return true, deleteInvoiceLines(tx, invoice, slices.Sorted(maps.Keys(removed)))
}

//
// deleteInvoiceLines removes some lines of an invoice and gives their time back.
//
func deleteInvoiceLines(tx Datastore, invoice Invoice, ids []uint) error {
	if err := ReleaseTimeForLines(tx, invoice.AccountId, ids); err != nil {
		return err
	}

	for part := range slices.Chunk(ids, maxIdsInStatement) {
		if err := tx.New().Where("account_id = ? AND invoice_id = ? AND id IN (?)", invoice.AccountId, invoice.Id, part).Delete(&InvoiceLine{}).Error; err != nil {
			return err
		}
	}

	return nil
}

//
// invoiceLineTimes returns the tracked time behind each line of an invoice, by the id of the line. A line without time is
// not in it.
//
func invoiceLineTimes(db Datastore, accountId uint, invoiceId uint) (map[uint]InvoiceLineTime, error) {
	times := map[uint]InvoiceLineTime{}

	// No invoice is what all unbilled time has.
	if invoiceId == 0 {
		return times, nil
	}

	rows := []struct {
		InvoiceLineId uint
		InvoiceLineTime
	}{}

	// The plus keeps SQLite from walking all the time of the business.
	sql := `SELECT invoice_line_id, COUNT(*) AS entry_count, SUM(rounded_seconds) AS seconds FROM time_entries
		WHERE +account_id = ? AND invoice_id = ? AND deleted_at IS NULL GROUP BY invoice_line_id`

	if err := db.New().Raw(sql, accountId, invoiceId).Scan(&rows).Error; err != nil {
		return nil, err
	}

	for _, row := range rows {
		row.Hours = duration.Hours(row.Seconds)
		times[row.InvoiceLineId] = row.InvoiceLineTime
	}

	return times, nil
}

/* End File */
