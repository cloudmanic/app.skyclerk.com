//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/request"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

// invoiceListOptions says how the list of invoices can be sorted. The number has two parts, so that 9 comes before 10.
var invoiceListOptions = request.ListOptions{
	Order: map[string]string{
		"issue_date":  "invoices.issue_date",
		"due_date":    "invoices.due_date",
		"number":      "invoices.number_head, invoices.number_value",
		"client":      models.ContactDisplayNameSql + " COLLATE NOCASE",
		"total_cents": "invoices.total_cents",
		"due_cents":   "MAX(invoices.due_cents, 0)", // What the list shows
		"paid_on":     "invoices.paid_on",
		"updated_at":  "invoices.updated_at",
		"id":          "invoices.id",
	},
	DefaultOrder: "issue_date",
	DefaultSort:  "desc",
}

// onlinePaymentReply says how the client can pay online now.
type onlinePaymentReply struct {
	Available bool     `json:"available"`
	Methods   []string `json:"methods"`
	Reason    string   `json:"reason"`
}

// invoiceLineReply is a line as the API shows it.
type invoiceLineReply struct {
	Id             *uint                   `json:"id"` // Null in a preview, for a line that is not stored
	Position       int                     `json:"position"`
	Kind           string                  `json:"kind"`
	Description    string                  `json:"description"`
	Quantity       float64                 `json:"quantity"`
	UnitPriceCents int64                   `json:"unit_price_cents"`
	AmountCents    int64                   `json:"amount_cents"`
	Taxed          bool                    `json:"taxed"`
	Taxed2         bool                    `json:"taxed2"`
	Project        *models.TimeProject     `json:"project"`
	Time           *models.InvoiceLineTime `json:"time"`
}

// invoiceReply is an invoice as the API shows it. The id and the two moments are null in the preview of a new one.
type invoiceReply struct {
	Id              *uint                  `json:"id"`
	ClientUuid      *string                `json:"client_uuid"`
	Number          string                 `json:"number"`
	PoNumber        string                 `json:"po_number"`
	Subject         string                 `json:"subject"`
	State           string                 `json:"state"`
	DisplayStatus   string                 `json:"display_status"`
	IsLate          bool                   `json:"is_late"`
	DaysLate        int                    `json:"days_late"`
	Client          models.ClientRef       `json:"client"`
	From            models.InvoiceSender   `json:"from"`
	To              models.InvoiceReceiver `json:"to"`
	DetailsAreLive  bool                   `json:"details_are_live"`
	IssueDate       day.Day                `json:"issue_date"`
	DueDate         day.Day                `json:"due_date"`
	Terms           string                 `json:"terms"`
	Currency        string                 `json:"currency"`
	Lines           []invoiceLineReply     `json:"lines"`
	DiscountPercent float64                `json:"discount_percent"`
	TaxName         string                 `json:"tax_name"`
	TaxPercent      float64                `json:"tax_percent"`
	Tax2Name        string                 `json:"tax2_name"`
	Tax2Percent     float64                `json:"tax2_percent"`
	Tax2Compound    bool                   `json:"tax2_compound"`
	SubtotalCents   int64                  `json:"subtotal_cents"`
	DiscountCents   int64                  `json:"discount_cents"`
	TaxCents        int64                  `json:"tax_cents"`
	Tax2Cents       int64                  `json:"tax2_cents"`
	TotalCents      int64                  `json:"total_cents"`
	PaidCents       int64                  `json:"paid_cents"`
	DueCents        int64                  `json:"due_cents"`
	OverpaidCents   int64                  `json:"overpaid_cents"`
	RefundedCents   int64                  `json:"refunded_cents"`
	Notes           string                 `json:"notes"`
	SentAt          *time.Time             `json:"sent_at"`
	FirstViewedAt   *time.Time             `json:"first_viewed_at"`
	LastViewedAt    *time.Time             `json:"last_viewed_at"`
	ViewCount       int                    `json:"view_count"`
	PaidAt          *time.Time             `json:"paid_at"`
	PaidOn          day.Day                `json:"paid_on"`
	ClosedAt        *time.Time             `json:"closed_at"`
	PayCard         bool                   `json:"pay_card"`
	PayAch          bool                   `json:"pay_ach"`
	OnlineState     string                 `json:"online_state"`
	OnlinePayment   onlinePaymentReply     `json:"online_payment"`
	PaymentLock     *struct{}              `json:"payment_lock"` // Always null: no payment can be clearing
	RemindersOff    bool                   `json:"reminders_off"`
	Source          string                 `json:"source"`
	CreatedBy       *models.UserRef        `json:"created_by"`
	Actions         []string               `json:"actions"` // What the server accepts now, so that no screen works the rules out again
	CreatedAt       *time.Time             `json:"created_at"`
	UpdatedAt       *time.Time             `json:"updated_at"`
}

// invoicePreviewReply is an invoice as a save would make it. Problems is empty, and not null, when all is well.
type invoicePreviewReply struct {
	invoiceReply
	Problems map[string]string `json:"problems"`
}

// invoiceRowReply is an invoice in a list.
type invoiceRowReply struct {
	Id            uint             `json:"id"`
	Number        string           `json:"number"`
	Client        models.ClientRef `json:"client"`
	Subject       string           `json:"subject"`
	State         string           `json:"state"`
	DisplayStatus string           `json:"display_status"`
	IsLate        bool             `json:"is_late"`
	DaysLate      int              `json:"days_late"`
	IssueDate     day.Day          `json:"issue_date"`
	DueDate       day.Day          `json:"due_date"`
	Terms         string           `json:"terms"`
	Currency      string           `json:"currency"`
	TotalCents    int64            `json:"total_cents"`
	PaidCents     int64            `json:"paid_cents"`
	DueCents      int64            `json:"due_cents"`
	PaidOn        day.Day          `json:"paid_on"`
	ClosedAt      *time.Time       `json:"closed_at"`
	SentAt        *time.Time       `json:"sent_at"`
	LastViewedAt  *time.Time       `json:"last_viewed_at"`
	OnlineState   string           `json:"online_state"`
	UpdatedAt     time.Time        `json:"updated_at"`
}

// invoiceInput is the body of a new or changed invoice.
type invoiceInput struct {
	models.InvoiceInput
	Preview bool `json:"preview"` // Calculate and reply, and store nothing
}

//
// Validate has nothing to check. The model checks an invoice when it stores it, because most of the checks need what
// nobody else can change at that moment.
//
func (i *invoiceInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	return nil
}

//
// GetInvoices returns the invoices of the business that match the parameters.
//
func (t *Controller) GetInvoices(c *gin.Context) {
	query, err := t.invoiceQuery(c)

	if err != nil {
		response.Fail(c, err)
		return
	}

	invoices, count, err := t.db.QueryInvoices(uint(c.MustGet("accountId").(int)), query)

	if err != nil {
		response.Fail(c, err)
		return
	}

	replies := []invoiceRowReply{}

	for _, invoice := range invoices {
		replies = append(replies, newInvoiceRowReply(invoice, query.Today))
	}

	response.List(c, replies, t.db.GetQueryMetaData(count, models.QueryParam{Page: query.Page, Limit: query.Limit}))
}

//
// GetInvoice returns one invoice with its lines.
//
func (t *Controller) GetInvoice(c *gin.Context) {
	if id, ok := idInAddress(c); ok {
		t.replyInvoice(c, http.StatusOK, id)
	}
}

//
// GetInvoiceSummary returns the figures for the top of the list.
//
func (t *Controller) GetInvoiceSummary(c *gin.Context) {
	query := models.InvoiceSummaryQuery{}
	var err error

	if query.From, query.To, err = dayRange(c); err != nil {
		response.Fail(c, err)
		return
	}

	if query.From.IsZero() != query.To.IsZero() {
		response.Fail(c, apperr.BadInput(apperr.CodeInvalidParameter, "Send both the from and the to parameter, or neither."))
		return
	}

	clients, err := idsParameter(c, "client_id")

	if err == nil && len(clients) > 1 {
		err = apperr.BadInput(apperr.CodeInvalidParameter, "The client_id parameter must be one id.")
	}

	if err != nil {
		response.Fail(c, err)
		return
	}

	if len(clients) == 1 {
		query.ClientId = &clients[0]
	}

	summary, err := t.db.GetInvoiceSummary(uint(c.MustGet("accountId").(int)), query, t.now())

	if err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(http.StatusOK, summary)
}

//
// CreateInvoice adds a draft, or shows what it would be. A client and a day are enough.
//
func (t *Controller) CreateInvoice(c *gin.Context) {
	accountId, userId := uint(c.MustGet("accountId").(int)), uint(c.MustGet("userId").(int))
	input := invoiceInput{}

	if !t.bindAndValidate(c, &input, "create") {
		return
	}

	if input.Preview {
		plan, err := t.db.PlanNewInvoice(accountId, userId, input.InvoiceInput)
		t.replyInvoicePreview(c, plan, err)
		return
	}

	invoice, created, err := t.db.CreateInvoice(accountId, userId, input.InvoiceInput)

	if err != nil {
		response.Fail(c, err)
		return
	}

	t.replyInvoice(c, createdStatus(created), invoice.Id)
}

//
// UpdateInvoice replaces the fields and the lines of an invoice, or shows what that would give.
//
func (t *Controller) UpdateInvoice(c *gin.Context) {
	accountId := uint(c.MustGet("accountId").(int))
	id, ok := t.findInvoice(c)

	if !ok {
		return
	}

	input := invoiceInput{}

	if !t.bindAndValidate(c, &input, "update") {
		return
	}

	plan, err := t.db.PlanInvoiceUpdate(accountId, id, input.InvoiceInput)

	if input.Preview {
		t.replyInvoicePreview(c, plan, err)
		return
	}

	if err == nil {
		err = plan.Check(t.db)
	}

	// A check that uses the network belongs here: the plan says what would change, and no transaction is open yet.
	if err == nil {
		err = t.db.UpdateInvoice(accountId, uint(c.MustGet("userId").(int)), id, input.InvoiceInput)
	}

	if err != nil {
		response.Fail(c, err)
		return
	}

	t.replyInvoice(c, http.StatusOK, id)
}

//
// DeleteInvoice removes an invoice that has no payments.
//
func (t *Controller) DeleteInvoice(c *gin.Context) {
	accountId := uint(c.MustGet("accountId").(int))
	id, ok := idInAddress(c)

	if !ok {
		return
	}

	err := t.db.CheckInvoiceDelete(accountId, id)

	// As in UpdateInvoice, a check that uses the network belongs between the two.
	if err == nil {
		err = t.db.DeleteInvoice(accountId, id)
	}

	if err != nil {
		response.Fail(c, err)
		return
	}

	response.RespondDeleted(c, nil)
}

// ------------------ Helper Functions --------------------- //

//
// findInvoice reads the id of the address and makes sure that the business has the invoice. An invoice that is not there is a
// 404, whatever the body holds. It writes the error reply itself and returns false when the handler must stop.
//
func (t *Controller) findInvoice(c *gin.Context) (uint, bool) {
	id, ok := idInAddress(c)

	if !ok {
		return 0, false
	}

	if _, err := t.db.GetInvoiceByAccountAndId(uint(c.MustGet("accountId").(int)), id); err != nil {
		response.Fail(c, err)
		return 0, false
	}

	return id, true
}

//
// invoiceQuery reads the parameters of the list. A wrong value is an error and is not ignored.
//
func (t *Controller) invoiceQuery(c *gin.Context) (models.InvoiceQuery, error) {
	list, err := request.GetListParams(c, invoiceListOptions)

	if err != nil {
		return models.InvoiceQuery{}, err
	}

	query := models.InvoiceQuery{
		Search:       list.Search,
		UpdatedSince: list.UpdatedSince,
		Order:        list.Order,
		Sort:         list.Sort,
		Page:         list.Page,
		Limit:        list.Limit,
	}

	query.States, err = choicesParameter(c, "state", models.InvoiceDraft, models.InvoiceOpen, models.InvoicePaid, models.InvoiceClosed)

	if err != nil {
		return query, err
	}

	query.DisplayStatuses, err = choicesParameter(c, "display_status", models.DisplayDraft, models.DisplaySent, models.DisplayViewed,
		models.DisplayPartial, models.DisplayLate, models.DisplayPaid, models.DisplayWrittenOff)

	if err != nil {
		return query, err
	}

	if query.ClientIds, err = idsParameter(c, "client_id"); err != nil {
		return query, err
	}

	if query.ProjectIds, err = idsParameter(c, "project_id"); err != nil {
		return query, err
	}

	if query.From, query.To, err = dayRange(c); err != nil {
		return query, err
	}

	account, err := t.db.GetAccountById(uint(c.MustGet("accountId").(int)))
	query.Today = account.Today(t.now())

	return query, err
}

//
// dayRange reads from and to. Either one can be left out.
//
func dayRange(c *gin.Context) (from day.Day, to day.Day, err error) {
	for _, parameter := range []struct {
		name string
		date *day.Day
	}{{"from", &from}, {"to", &to}} {
		if *parameter.date, err = day.Parse(c.Query(parameter.name)); err != nil {
			return "", "", apperr.BadInput(apperr.CodeInvalidParameter, "The "+parameter.name+" parameter must be a date such as 2027-03-02.")
		}
	}

	if !from.IsZero() && !to.IsZero() && to.Before(from) {
		return "", "", apperr.BadInput(apperr.CodeInvalidParameter, "The to parameter must not be before the from parameter.")
	}

	return from, to, nil
}

//
// choicesParameter reads one value of a short list, or several separated by commas. Nil = not sent.
//
func choicesParameter(c *gin.Context, name string, choices ...string) ([]string, error) {
	value := c.Query(name)

	if len(value) == 0 {
		return nil, nil
	}

	values := []string{}

	for _, part := range strings.Split(value, ",") {
		part = strings.TrimSpace(part)

		if !slices.Contains(choices, part) {
			return nil, apperr.BadInput(apperr.CodeInvalidParameter, "The "+name+" parameter must be one or more of: "+strings.Join(choices, ", ")+".")
		}

		values = append(values, part)
	}

	return values, nil
}

//
// replyInvoice answers with an invoice as it is stored now.
//
func (t *Controller) replyInvoice(c *gin.Context, status int, id uint) {
	invoice, err := t.db.GetInvoiceDetails(uint(c.MustGet("accountId").(int)), id, t.now())

	if err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(status, newInvoiceReply(invoice))
}

//
// replyInvoicePreview answers with an invoice that is not stored. A person who is still typing sees what is wrong beside
// the totals. An unknown client is no typing mistake, so it is an error.
//
func (t *Controller) replyInvoicePreview(c *gin.Context, plan models.InvoicePlan, err error) {
	if err == nil && plan.ClientUnknown {
		err = apperr.Invalid(map[string]string{"client_id": plan.Problems["client_id"]})
	}

	if err != nil {
		response.Fail(c, err)
		return
	}

	invoice, err := t.db.DescribeInvoice(plan.Invoice, plan.Lines, t.now())

	if err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(http.StatusOK, invoicePreviewReply{invoiceReply: newInvoiceReply(invoice), Problems: plan.Problems})
}

//
// idOrNil returns the id of a row, or nil for one that is not stored.
//
func idOrNil(id uint) *uint {
	if id == 0 {
		return nil
	}

	return &id
}

//
// momentOrNil is apiMoment for a moment that is blank in a row that is not stored.
//
func momentOrNil(moment time.Time) *time.Time {
	if moment.IsZero() {
		return nil
	}

	return apiMomentOrNil(&moment)
}

//
// newInvoiceReply returns an invoice as the API shows it.
//
func newInvoiceReply(invoice models.InvoiceDetails) invoiceReply {
	reply := invoiceReply{
		Id:              idOrNil(invoice.Id),
		ClientUuid:      invoice.ClientUuid,
		Number:          invoice.Number,
		PoNumber:        invoice.PoNumber,
		Subject:         invoice.Subject,
		State:           invoice.State,
		DisplayStatus:   invoice.DisplayStatus(invoice.Today),
		IsLate:          invoice.IsLate(invoice.Today),
		DaysLate:        invoice.DaysLate(invoice.Today),
		Client:          invoice.Client,
		From:            invoice.From,
		To:              invoice.To,
		DetailsAreLive:  invoice.DetailsAreLive,
		IssueDate:       invoice.IssueDate,
		DueDate:         invoice.DueDate,
		Terms:           invoice.Terms,
		Currency:        invoice.Currency,
		Lines:           []invoiceLineReply{},
		DiscountPercent: invoice.DiscountPercent,
		TaxName:         invoice.TaxName,
		TaxPercent:      invoice.TaxPercent,
		Tax2Name:        invoice.Tax2Name,
		Tax2Percent:     invoice.Tax2Percent,
		Tax2Compound:    invoice.Tax2Compound,
		SubtotalCents:   invoice.SubtotalCents,
		DiscountCents:   invoice.DiscountCents,
		TaxCents:        invoice.TaxCents,
		Tax2Cents:       invoice.Tax2Cents,
		TotalCents:      invoice.TotalCents,
		PaidCents:       invoice.PaidCents,
		DueCents:        invoice.StillDueCents(),
		OverpaidCents:   invoice.OverpaidCents(),
		RefundedCents:   invoice.RefundedCents,
		Notes:           invoice.Notes,
		SentAt:          apiMomentOrNil(invoice.SentAt),
		FirstViewedAt:   apiMomentOrNil(invoice.FirstViewedAt),
		LastViewedAt:    apiMomentOrNil(invoice.LastViewedAt),
		ViewCount:       invoice.ViewCount,
		PaidAt:          apiMomentOrNil(invoice.PaidAt),
		PaidOn:          invoice.PaidOn,
		ClosedAt:        apiMomentOrNil(invoice.ClosedAt),
		PayCard:         invoice.PayCard,
		PayAch:          invoice.PayAch,
		OnlineState:     invoice.OnlineState,
		OnlinePayment:   onlinePaymentReply{Methods: []string{}, Reason: "not_configured"},
		RemindersOff:    invoice.RemindersOff,
		Source:          invoice.Source,
		CreatedBy:       invoice.CreatedBy,
		Actions:         invoice.Actions,
		CreatedAt:       momentOrNil(invoice.CreatedAt),
		UpdatedAt:       momentOrNil(invoice.UpdatedAt),
	}

	for _, line := range invoice.Lines {
		reply.Lines = append(reply.Lines, invoiceLineReply{
			Id:             idOrNil(line.Id),
			Position:       line.Position,
			Kind:           line.Kind,
			Description:    line.Description,
			Quantity:       line.Quantity,
			UnitPriceCents: line.UnitPriceCents,
			AmountCents:    line.AmountCents,
			Taxed:          line.Taxed,
			Taxed2:         line.Taxed2,
			Project:        line.Project,
			Time:           line.Time,
		})
	}

	return reply
}

//
// newInvoiceRowReply returns an invoice as a list shows it.
//
func newInvoiceRowReply(invoice models.InvoiceRow, today day.Day) invoiceRowReply {
	return invoiceRowReply{
		Id:            invoice.Id,
		Number:        invoice.Number,
		Client:        invoice.Client,
		Subject:       invoice.Subject,
		State:         invoice.State,
		DisplayStatus: invoice.DisplayStatus(today),
		IsLate:        invoice.IsLate(today),
		DaysLate:      invoice.DaysLate(today),
		IssueDate:     invoice.IssueDate,
		DueDate:       invoice.DueDate,
		Terms:         invoice.Terms,
		Currency:      invoice.Currency,
		TotalCents:    invoice.TotalCents,
		PaidCents:     invoice.PaidCents,
		DueCents:      invoice.StillDueCents(),
		PaidOn:        invoice.PaidOn,
		ClosedAt:      apiMomentOrNil(invoice.ClosedAt),
		SentAt:        apiMomentOrNil(invoice.SentAt),
		LastViewedAt:  apiMomentOrNil(invoice.LastViewedAt),
		OnlineState:   invoice.OnlineState,
		UpdatedAt:     apiMoment(invoice.UpdatedAt),
	}
}

/* End File */
