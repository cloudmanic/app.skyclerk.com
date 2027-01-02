//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/duration"
	"app.skyclerk.com/backend/library/request"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

// timeEntryListOptions says how the list of time can be sorted.
var timeEntryListOptions = request.ListOptions{
	Order: map[string]string{
		"date":       "date",
		"seconds":    "seconds",
		"created_at": "created_at",
	},
	DefaultOrder: "date",
	DefaultSort:  "desc",
}

// timeEntryReply is time as the API shows it. Every endpoint about time uses it. A pointer is null when there is nothing,
// or when this person may not see it.
type timeEntryReply struct {
	Id             uint                 `json:"id"`
	ClientUuid     *string              `json:"client_uuid"`
	Date           day.Day              `json:"date"`
	User           models.UserRef       `json:"user"`
	Client         models.ClientRef     `json:"client"`
	Project        models.TimeProject   `json:"project"`
	Task           models.TimeTask      `json:"task"`
	Seconds        int64                `json:"seconds"`
	Hours          float64              `json:"hours"`
	RoundedSeconds int64                `json:"rounded_seconds"`
	Notes          string               `json:"notes"`
	IsRunning      bool                 `json:"is_running"`
	TimerStartedAt *time.Time           `json:"timer_started_at"`
	RunningSeconds int64                `json:"running_seconds"`
	StoppedAtLimit bool                 `json:"stopped_at_limit"`
	StartedAt      *time.Time           `json:"started_at"`
	EndedAt        *time.Time           `json:"ended_at"`
	Billable       bool                 `json:"billable"`
	RateCents      *int64               `json:"rate_cents"`
	RateSource     *string              `json:"rate_source"`
	AmountCents    *int64               `json:"amount_cents"`
	IsBilled       bool                 `json:"is_billed"`
	Invoice        *struct{}            `json:"invoice"` // Always null: nothing puts time on an invoice
	ApprovalStatus string               `json:"approval_status"`
	IsLocked       bool                 `json:"is_locked"`
	LockCode       *string              `json:"lock_code"`
	LockedReason   *string              `json:"locked_reason"`
	EditLevel      string               `json:"edit_level"`
	External       *models.ExternalItem `json:"external"`
	CreatedAt      time.Time            `json:"created_at"`
	UpdatedAt      time.Time            `json:"updated_at"` // Clients send it back as base_updated_at, so it must keep every digit
	DeletedAt      *time.Time           `json:"deleted_at"`
}

// timeEntryInput is the body of new or changed time.
type timeEntryInput struct {
	models.TimeEntryInput
}

//
// Validate has nothing to check. The model checks time when it stores it, because most of the checks need what nobody
// else can change at that moment.
//
func (i *timeEntryInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	return nil
}

//
// GetTimeEntries returns time, the caller's own unless they ask for more.
//
func (t *Controller) GetTimeEntries(c *gin.Context) {
	accountId := uint(c.MustGet("accountId").(int))
	caller, ok := t.timeCaller(c)

	if !ok {
		return
	}

	query, err := timeEntryQuery(c, caller)

	if err != nil {
		response.Fail(c, err)
		return
	}

	entries, count, err := t.db.QueryTimeEntries(accountId, query)

	if err != nil {
		response.Fail(c, err)
		return
	}

	replies, err := t.newTimeEntryReplies(accountId, caller, entries, t.now())

	if err != nil {
		response.Fail(c, err)
		return
	}

	response.List(c, replies, t.db.GetQueryMetaData(count, models.QueryParam{Page: query.Page, Limit: query.Limit}))
}

//
// GetTimeEntry returns one entry.
//
func (t *Controller) GetTimeEntry(c *gin.Context) {
	id, caller, ok := t.timeEntryInAddress(c)

	if !ok {
		return
	}

	// A deleted entry has an answer only for a repeated create.
	if _, err := t.db.GetTimeEntry(uint(c.MustGet("accountId").(int)), caller, id); err != nil {
		response.Fail(c, err)
		return
	}

	t.replyTimeEntry(c, http.StatusOK, caller, id)
}

//
// CreateTimeEntry adds finished time.
//
func (t *Controller) CreateTimeEntry(c *gin.Context) {
	input := timeEntryInput{}
	caller, ok := t.timeCaller(c)

	if !ok || !t.bindAndValidate(c, &input, "create") {
		return
	}

	entry, created, err := t.db.CreateTimeEntry(uint(c.MustGet("accountId").(int)), caller, input.TimeEntryInput)

	if err != nil {
		response.Fail(c, err)
		return
	}

	t.replyTimeEntry(c, createdStatus(created), caller, entry.Id)
}

//
// UpdateTimeEntry changes time. When somebody else changed it first, the error has the entry as it is now, so that the
// client can show both.
//
func (t *Controller) UpdateTimeEntry(c *gin.Context) {
	accountId := uint(c.MustGet("accountId").(int))
	input := timeEntryInput{}
	id, caller, ok := t.timeEntryInAddress(c)

	if !ok || !t.bindAndValidate(c, &input, "update") {
		return
	}

	err := t.db.UpdateTimeEntry(accountId, caller, id, input.TimeEntryInput, t.now())
	var refusal *apperr.Error

	if errors.As(err, &refusal) && refusal.Code == apperr.CodeChangedElsewhere {
		entry, readErr := t.db.GetTimeEntryDetails(accountId, caller, id)
		err = readErr

		if readErr == nil {
			err = refusal.With("entry", newTimeEntryReply(entry, caller, t.now()))
		}
	}

	if err != nil {
		response.Fail(c, err)
		return
	}

	t.replyTimeEntry(c, http.StatusOK, caller, id)
}

//
// DeleteTimeEntry deletes time. Doing it twice is fine.
//
func (t *Controller) DeleteTimeEntry(c *gin.Context) {
	id, caller, ok := t.timeEntryInAddress(c)

	if !ok {
		return
	}

	if err := t.db.DeleteTimeEntry(uint(c.MustGet("accountId").(int)), caller, id); err != nil {
		response.Fail(c, err)
		return
	}

	response.RespondDeleted(c, nil)
}

// ------------------ Helper Functions --------------------- //

//
// timeCaller returns who asks for time. When their role cannot be read it writes the error reply and returns false: an
// owner who got the answer of a member would believe that their rates are gone.
//
func (t *Controller) timeCaller(c *gin.Context) (models.TimeCaller, bool) {
	role, err := t.findMemberRole(c)

	if err != nil {
		response.Fail(c, err)
		return models.TimeCaller{}, false
	}

	return models.TimeCaller{UserId: uint(c.MustGet("userId").(int)), Role: role}, true
}

//
// timeEntryInAddress reads the id of an entry and who asks for it. It writes the error reply itself and returns false
// when the handler must stop.
//
func (t *Controller) timeEntryInAddress(c *gin.Context) (uint, models.TimeCaller, bool) {
	id, ok := idInAddress(c)

	if !ok {
		return 0, models.TimeCaller{}, false
	}

	caller, ok := t.timeCaller(c)

	return id, caller, ok
}

//
// replyTimeEntry answers with an entry as it is stored now. A repeated create also gets one that was deleted since.
//
func (t *Controller) replyTimeEntry(c *gin.Context, status int, caller models.TimeCaller, id uint) {
	entry, err := t.db.GetTimeEntryDetails(uint(c.MustGet("accountId").(int)), caller, id)

	if err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(status, newTimeEntryReply(entry, caller, t.now()))
}

//
// newTimeEntryReplies returns entries of one business as this person may see them, in the same order.
//
func (t *Controller) newTimeEntryReplies(accountId uint, caller models.TimeCaller, entries []models.TimeEntry, now time.Time) ([]timeEntryReply, error) {
	details, err := t.db.DescribeTimeEntries(accountId, caller, entries)

	if err != nil {
		return nil, err
	}

	replies := []timeEntryReply{}

	for _, entry := range details {
		replies = append(replies, newTimeEntryReply(entry, caller, now))
	}

	return replies, nil
}

//
// newTimeEntryReply returns an entry as this person may see it: a member never sees money.
//
func newTimeEntryReply(entry models.TimeEntryDetails, caller models.TimeCaller, now time.Time) timeEntryReply {
	reply := timeEntryReply{
		Id:             entry.Id,
		ClientUuid:     entry.ClientUuid,
		Date:           entry.Date,
		User:           entry.User,
		Client:         entry.Client,
		Project:        entry.Project,
		Task:           entry.Task,
		Seconds:        entry.Seconds,
		Hours:          duration.Hours(entry.Seconds),
		RoundedSeconds: entry.RoundedSeconds,
		Notes:          entry.Notes,
		IsRunning:      entry.TimerStartedAt != nil,
		TimerStartedAt: exactMomentOrNil(entry.TimerStartedAt),
		RunningSeconds: entry.RunningSeconds(now),
		StoppedAtLimit: entry.StoppedAtLimit,
		StartedAt:      exactMomentOrNil(entry.StartedAt),
		EndedAt:        exactMomentOrNil(entry.EndedAt),
		Billable:       entry.Billable,
		IsBilled:       entry.IsBilled(),
		ApprovalStatus: entry.ApprovalStatus,
		IsLocked:       entry.Lock.IsLocked(),
		EditLevel:      entry.Lock.EditLevel,
		External:       entry.External(),
		CreatedAt:      entry.CreatedAt.UTC(),
		UpdatedAt:      entry.UpdatedAt.UTC(),
		DeletedAt:      exactMomentOrNil(entry.DeletedAt),
	}

	if entry.Lock.IsLocked() {
		reply.LockCode, reply.LockedReason = &entry.Lock.Code, &entry.Lock.Reason
	}

	if caller.SeesEverybody() {
		amount := entry.AmountCents()
		reply.RateCents, reply.RateSource, reply.AmountCents = &entry.RateCents, &entry.RateSource, &amount
	}

	return reply
}

//
// exactMomentOrNil writes a moment in UTC with every digit that is stored. Nil stays nil.
//
func exactMomentOrNil(moment *time.Time) *time.Time {
	if moment == nil {
		return nil
	}

	written := moment.UTC()

	return &written
}

//
// timeEntryQuery reads the parameters of the list. A wrong value is an error and is not ignored.
//
func timeEntryQuery(c *gin.Context, caller models.TimeCaller) (models.TimeEntryQuery, error) {
	list, err := request.GetListParams(c, timeEntryListOptions)

	if err != nil {
		return models.TimeEntryQuery{}, err
	}

	query := models.TimeEntryQuery{
		ExternalService: strings.TrimSpace(c.Query("external_service")),
		ExternalId:      strings.TrimSpace(c.Query("external_id")),
		Search:          list.Search,
		UpdatedSince:    list.UpdatedSince,
		Order:           list.Order,
		Sort:            list.Sort,
		Page:            list.Page,
		Limit:           list.Limit,
	}

	if query.InvoiceId, err = invoiceParameter(c, "invoice_id", caller); err != nil {
		return query, err
	}

	if query.InvoiceLineId, err = invoiceParameter(c, "invoice_line_id", caller); err != nil {
		return query, err
	}

	// Somebody who opens an invoice wants all of its time. 0 is no invoice, and says nothing about whose time it is.
	wholeInvoice := valueOr(query.InvoiceId, 0) != 0 || valueOr(query.InvoiceLineId, 0) != 0

	if query.TimeEntryFilter, err = timeEntryFilter(c, caller, wholeInvoice); err != nil {
		return query, err
	}

	withDeleted, err := boolParameter(c, "include_deleted")

	if err != nil {
		return query, err
	}

	query.IncludeDeleted = valueOr(withDeleted, false)

	status, err := choiceParameter(c, "status", "all", "running", "stopped", "all")

	if err != nil {
		return query, err
	}

	if status != "all" {
		running := status == "running"
		query.Running = &running
	}

	return query, nil
}

//
// timeEntryFilter reads the parameters that the list and the totals share. Without a user_id it is the time of the
// caller, or of everybody for an invoice: seeing the time of a colleague by accident is worse than having to ask for it.
//
func timeEntryFilter(c *gin.Context, caller models.TimeCaller, everybody bool) (models.TimeEntryFilter, error) {
	filter := models.TimeEntryFilter{}
	var err error

	if value := c.Query("user_id"); value == "all" {
		everybody = true
	} else if len(value) > 0 {
		everybody = false

		if filter.UserIds, err = idsParameter(c, "user_id"); err != nil {
			return filter, apperr.BadInput(apperr.CodeInvalidParameter, "The user_id parameter must be one id, several separated by commas, or all.")
		}
	} else if !everybody {
		filter.UserIds = []uint{caller.UserId}
	}

	if everybody && !caller.SeesEverybody() || slices.ContainsFunc(filter.UserIds, func(id uint) bool { return !caller.MayReach(id) }) {
		return filter, models.OnlyOwnTime()
	}

	for name, ids := range map[string]*[]uint{"client_id": &filter.ClientIds, "project_id": &filter.ProjectIds, "task_id": &filter.TaskIds} {
		if *ids, err = idsParameter(c, name); err != nil {
			return filter, err
		}
	}

	for name, date := range map[string]*day.Day{"from": &filter.From, "to": &filter.To} {
		if *date, err = day.Parse(c.Query(name)); err != nil {
			return filter, apperr.BadInput(apperr.CodeInvalidParameter, "The "+name+" parameter must be a date such as 2027-03-02.")
		}
	}

	if !filter.From.IsZero() && !filter.To.IsZero() && filter.To.Before(filter.From) {
		return filter, apperr.BadInput(apperr.CodeInvalidParameter, "The to parameter must not be before the from parameter.")
	}

	for name, value := range map[string]**bool{"billable": &filter.Billable, "invoiced": &filter.Invoiced} {
		if *value, err = boolParameter(c, name); err != nil {
			return filter, err
		}
	}

	return filter, nil
}

//
// invoiceParameter reads the id of an invoice or of one of its lines. A member may not know about invoices, so they may
// not ask for any value of it. Nil = not sent.
//
func invoiceParameter(c *gin.Context, name string, caller models.TimeCaller) (*uint, error) {
	value := c.Query(name)

	if len(value) == 0 {
		return nil, nil
	}

	if !caller.SeesEverybody() {
		return nil, models.OnlyOwnTime()
	}

	id, err := strconv.ParseUint(value, 10, 32)

	if err != nil {
		return nil, apperr.BadInput(apperr.CodeInvalidParameter, "The "+name+" parameter must be one id.")
	}

	number := uint(id)

	return &number, nil
}

//
// idsParameter reads one id, or several separated by commas. Nil = not sent.
//
func idsParameter(c *gin.Context, name string) ([]uint, error) {
	value := c.Query(name)

	if len(value) == 0 {
		return nil, nil
	}

	ids := []uint{}

	for _, part := range strings.Split(value, ",") {
		id, err := strconv.ParseUint(strings.TrimSpace(part), 10, 32)

		if err != nil {
			return nil, apperr.BadInput(apperr.CodeInvalidParameter, "The "+name+" parameter must be one id, or several separated by commas.")
		}

		ids = append(ids, uint(id))
	}

	return ids, nil
}

//
// boolParameter reads true or false. Nil = not sent.
//
func boolParameter(c *gin.Context, name string) (*bool, error) {
	value, err := choiceParameter(c, name, "", "true", "false")

	if err != nil || len(value) == 0 {
		return nil, err
	}

	yes := value == "true"

	return &yes, nil
}

//
// choiceParameter reads a parameter that has only a few values. The fallback is for one that was not sent.
//
func choiceParameter(c *gin.Context, name string, fallback string, choices ...string) (string, error) {
	value := c.Query(name)

	if len(value) == 0 {
		return fallback, nil
	}

	if !slices.Contains(choices, value) {
		return "", apperr.BadInput(apperr.CodeInvalidParameter, "The "+name+" parameter must be one of: "+strings.Join(choices, ", ")+".")
	}

	return value, nil
}

/* End File */
