//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	validation "github.com/go-ozzo/ozzo-validation"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/request"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

// projectListOptions says how the list of projects can be sorted. Two clients can have the same name, and the id
// between the names keeps the projects of each together.
var projectListOptions = request.ListOptions{
	Order: map[string]string{
		"client":     models.ContactDisplayNameSql + " COLLATE NOCASE, projects.contact_id ASC, projects.name COLLATE NOCASE",
		"name":       "projects.name COLLATE NOCASE",
		"id":         "projects.id",
		"created_at": "projects.created_at",
		"updated_at": "projects.updated_at",
	},
	DefaultOrder: "client",
	DefaultSort:  "asc",
}

// projectReply is a project as the API shows it.
type projectReply struct {
	Id                        uint                          `json:"id"`
	Client                    models.ClientRef              `json:"client"`
	Name                      string                        `json:"name"`
	Code                      string                        `json:"code"`
	Notes                     string                        `json:"notes"`
	StartsOn                  day.Day                       `json:"starts_on"`
	EndsOn                    day.Day                       `json:"ends_on"`
	Type                      string                        `json:"type"`
	BillBy                    string                        `json:"bill_by"`
	RateCents                 int64                         `json:"rate_cents"`
	FeeCents                  int64                         `json:"fee_cents"`
	FeeSchedule               string                        `json:"fee_schedule"`
	BudgetBy                  string                        `json:"budget_by"`
	BudgetSeconds             int64                         `json:"budget_seconds"`
	BudgetCents               int64                         `json:"budget_cents"`
	BudgetIsMonthly           bool                          `json:"budget_is_monthly"`
	BudgetIncludesNonBillable bool                          `json:"budget_includes_non_billable"`
	BudgetIncludesExpenses    bool                          `json:"budget_includes_expenses"`
	BudgetAlertEnabled        bool                          `json:"budget_alert_enabled"`
	BudgetAlertPercent        int                           `json:"budget_alert_percent"`
	Tasks                     []models.ProjectTaskDetails   `json:"tasks"`
	RemovedTasks              []models.TaskRef              `json:"removed_tasks"`
	Members                   []models.ProjectMemberDetails `json:"members"`
	ActiveTaskCount           int                           `json:"active_task_count"`
	Usage                     models.ProjectUse             `json:"usage"`
	Budget                    *struct{}                     `json:"budget"` // Always null: nothing calculates what is spent
	ArchivedAt                *time.Time                    `json:"archived_at"`
	CreatedBy                 *models.UserRef               `json:"created_by"`
	ClientUuid                *string                       `json:"client_uuid"`
	CreatedAt                 time.Time                     `json:"created_at"`
	UpdatedAt                 time.Time                     `json:"updated_at"`
}

// projectRowReply is a project in a list.
type projectRowReply struct {
	Id              uint             `json:"id"`
	Client          models.ClientRef `json:"client"`
	Name            string           `json:"name"`
	Code            string           `json:"code"`
	StartsOn        day.Day          `json:"starts_on"`
	EndsOn          day.Day          `json:"ends_on"`
	Type            string           `json:"type"`
	BillBy          string           `json:"bill_by"`
	RateCents       int64            `json:"rate_cents"`
	FeeCents        int64            `json:"fee_cents"`
	BudgetBy        string           `json:"budget_by"`
	BudgetSeconds   int64            `json:"budget_seconds"` // The size of the budget, also when it is the sum of its parts
	BudgetCents     int64            `json:"budget_cents"`
	BudgetIsMonthly bool             `json:"budget_is_monthly"`
	ActiveTaskCount int              `json:"active_task_count"`
	MonthSeconds    int64            `json:"month_seconds"`
	UnbilledCents   int64            `json:"unbilled_cents"` // Always 0: nothing calculates it
	Budget          *struct{}        `json:"budget"`         // Always null: nothing calculates what is spent
	ArchivedAt      *time.Time       `json:"archived_at"`
	CreatedAt       time.Time        `json:"created_at"`
	UpdatedAt       time.Time        `json:"updated_at"`
}

// projectInput is the body of a new or changed project. The pointers tell a field that was left out from a zero or
// a false. A day is text here, so that a wrong one is an error of its field and not of the whole body.
type projectInput struct {
	ClientId                  *uint                       `json:"client_id"`
	Name                      *string                     `json:"name"`
	Code                      *string                     `json:"code"`
	Notes                     *string                     `json:"notes"`
	StartsOn                  *string                     `json:"starts_on"`
	EndsOn                    *string                     `json:"ends_on"`
	Type                      *string                     `json:"type"`
	BillBy                    *string                     `json:"bill_by"`
	RateCents                 *int64                      `json:"rate_cents"`
	FeeCents                  *int64                      `json:"fee_cents"`
	FeeSchedule               *string                     `json:"fee_schedule"`
	BudgetBy                  *string                     `json:"budget_by"`
	BudgetSeconds             *int64                      `json:"budget_seconds"`
	BudgetCents               *int64                      `json:"budget_cents"`
	BudgetIsMonthly           *bool                       `json:"budget_is_monthly"`
	BudgetIncludesNonBillable *bool                       `json:"budget_includes_non_billable"`
	BudgetIncludesExpenses    *bool                       `json:"budget_includes_expenses"`
	BudgetAlertEnabled        *bool                       `json:"budget_alert_enabled"`
	BudgetAlertPercent        *int                        `json:"budget_alert_percent"`
	Tasks                     []models.ProjectTaskInput   `json:"tasks"`
	Members                   []models.ProjectMemberInput `json:"members"`
	ClientUuid                *string                     `json:"client_uuid"`
}

// projectTasksInput is the body that replaces only the task list.
type projectTasksInput struct {
	Tasks []models.ProjectTaskInput `json:"tasks"`
}

// projectMembersInput is the body that replaces only the list of people.
type projectMembersInput struct {
	Members []models.ProjectMemberInput `json:"members"`
}

// projectCopyInput is the body of a duplicate. Every field can be left out.
type projectCopyInput struct {
	Name       *string `json:"name"`
	ClientId   *uint   `json:"client_id"`
	ClientUuid *string `json:"client_uuid"`
}

//
// Validate has nothing to check. The model checks a project when it stores it, because most of the checks need
// what nobody else can change at that moment.
//
func (i *projectInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	return nil
}

//
// Validate refuses a body without the list, which would otherwise count as an empty one.
//
func (i *projectTasksInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	if i.Tasks == nil {
		return validation.Errors{"tasks": errors.New("The tasks field is required.")}
	}

	return nil
}

//
// Validate refuses a body without the list, which would otherwise count as an empty one.
//
func (i *projectMembersInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	if i.Members == nil {
		return validation.Errors{"members": errors.New("The members field is required.")}
	}

	return nil
}

//
// Validate has nothing to check. The model checks the copy as it checks a new project.
//
func (i *projectCopyInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	return nil
}

//
// draft returns the project that the body describes. A field that was left out is blank, 0 or false, except three
// that always start with something else. The checks then ask for the ones that must be there.
//
func (i *projectInput) draft(accountId uint, id uint) models.ProjectDraft {
	return models.ProjectDraft{
		Project: models.Project{
			Id:                        id,
			AccountId:                 accountId,
			ContactId:                 valueOr(i.ClientId, 0),
			Name:                      valueOr(i.Name, ""),
			Code:                      valueOr(i.Code, ""),
			Notes:                     valueOr(i.Notes, ""),
			StartsOn:                  day.Day(valueOr(i.StartsOn, "")),
			EndsOn:                    day.Day(valueOr(i.EndsOn, "")),
			Type:                      valueOr(i.Type, ""),
			BillBy:                    valueOr(i.BillBy, ""),
			RateCents:                 valueOr(i.RateCents, 0),
			FeeCents:                  valueOr(i.FeeCents, 0),
			FeeSchedule:               valueOr(i.FeeSchedule, models.FeeScheduleSingle),
			BudgetBy:                  valueOr(i.BudgetBy, ""),
			BudgetSeconds:             valueOr(i.BudgetSeconds, 0),
			BudgetCents:               valueOr(i.BudgetCents, 0),
			BudgetIsMonthly:           valueOr(i.BudgetIsMonthly, false),
			BudgetIncludesNonBillable: valueOr(i.BudgetIncludesNonBillable, true),
			BudgetIncludesExpenses:    valueOr(i.BudgetIncludesExpenses, false),
			BudgetAlertEnabled:        valueOr(i.BudgetAlertEnabled, false),
			BudgetAlertPercent:        valueOr(i.BudgetAlertPercent, models.DefaultBudgetAlertPercent),
		},
		Tasks:   i.Tasks,
		Members: i.Members,
	}
}

//
// setNewDefaults fills in what a new project gets for the choices that were left out.
//
func (i *projectInput) setNewDefaults(db models.Datastore, accountId uint) error {
	kind, billBy, budgetBy := valueOr(i.Type, models.ProjectTimeMaterials), models.BillByProject, models.BudgetByNone

	if kind == models.ProjectFixedFee || kind == models.ProjectNonBillable {
		billBy = models.BillByNone
	}

	billBy = valueOr(i.BillBy, billBy)
	budgetBy = valueOr(i.BudgetBy, budgetBy)
	i.Type, i.BillBy, i.BudgetBy = &kind, &billBy, &budgetBy

	if i.RateCents != nil || billBy != models.BillByProject {
		return nil
	}

	rate, err := db.GetOwnerRate(accountId)
	i.RateCents = &rate

	return err
}

//
// GetProjects returns the projects of the business with their figures, without the archived ones unless they are
// asked for.
//
func (t *Controller) GetProjects(c *gin.Context) {
	query, err := t.projectQuery(c)

	if err != nil {
		response.Fail(c, err)
		return
	}

	projects, count, err := t.db.QueryProjects(uint(c.MustGet("accountId").(int)), query)

	if err != nil {
		response.Fail(c, err)
		return
	}

	replies := []projectRowReply{}

	for _, project := range projects {
		replies = append(replies, newProjectRowReply(project))
	}

	response.List(c, replies, t.db.GetQueryMetaData(count, models.QueryParam{Page: query.Page, Limit: query.Limit}))
}

//
// GetProject returns one project, archived or not.
//
func (t *Controller) GetProject(c *gin.Context) {
	if id, ok := idInAddress(c); ok {
		t.replyProject(c, http.StatusOK, id)
	}
}

//
// CreateProject adds a project. A client and a name are enough.
//
func (t *Controller) CreateProject(c *gin.Context) {
	accountId := uint(c.MustGet("accountId").(int))
	input := projectInput{}

	if !t.bindAndValidate(c, &input, "create") {
		return
	}

	if err := input.setNewDefaults(t.db, accountId); err != nil {
		response.Fail(c, err)
		return
	}

	draft := input.draft(accountId, 0)
	draft.Project.CreatedById = uint(c.MustGet("userId").(int))
	draft.Project.ClientUuid = input.ClientUuid

	created, err := t.db.CreateProject(&draft)

	if err != nil {
		response.Fail(c, err)
		return
	}

	t.replyProject(c, createdStatus(created), draft.Project.Id)
}

//
// UpdateProject replaces the settings of a project, and the lists that are in the body.
//
func (t *Controller) UpdateProject(c *gin.Context) {
	input := projectInput{}

	t.saveProject(c, &input, func(accountId uint, id uint) error {
		return t.db.UpdateProject(input.draft(accountId, id))
	})
}

//
// UpdateProjectTasks replaces the task list of a project.
//
func (t *Controller) UpdateProjectTasks(c *gin.Context) {
	input := projectTasksInput{}

	t.saveProject(c, &input, func(accountId uint, id uint) error {
		return t.db.UpdateProjectTasks(accountId, id, input.Tasks)
	})
}

//
// UpdateProjectMembers replaces the people with their own rate or budget on a project.
//
func (t *Controller) UpdateProjectMembers(c *gin.Context) {
	input := projectMembersInput{}

	t.saveProject(c, &input, func(accountId uint, id uint) error {
		return t.db.UpdateProjectMembers(accountId, id, input.Members)
	})
}

//
// ArchiveProject takes a project out of the pickers. Doing it twice is fine.
//
func (t *Controller) ArchiveProject(c *gin.Context) {
	t.saveProject(c, nil, t.db.ArchiveProject)
}

//
// RestoreProject brings an archived project back. Doing it twice is fine.
//
func (t *Controller) RestoreProject(c *gin.Context) {
	t.saveProject(c, nil, t.db.RestoreProject)
}

//
// DuplicateProject makes a new project with the setup of the one in the address. The body can be left out.
//
func (t *Controller) DuplicateProject(c *gin.Context) {
	id, ok := t.findProject(c)

	if !ok {
		return
	}

	input := projectCopyInput{}
	allowNoBody(c)

	if !t.bindAndValidate(c, &input, "create") {
		return
	}

	project, created, err := t.db.DuplicateProject(uint(c.MustGet("accountId").(int)), id, models.ProjectCopy{
		Name:       valueOr(input.Name, ""),
		ContactId:  input.ClientId,
		ClientUuid: input.ClientUuid,
		UserId:     uint(c.MustGet("userId").(int)),
	})

	if err != nil {
		response.Fail(c, err)
		return
	}

	t.replyProject(c, createdStatus(created), project.Id)
}

//
// DeleteProject removes a project that has no time and no invoices.
//
func (t *Controller) DeleteProject(c *gin.Context) {
	id, ok := idInAddress(c)

	if !ok {
		return
	}

	if err := t.db.DeleteProjectByAccountAndId(uint(c.MustGet("accountId").(int)), id); err != nil {
		response.Fail(c, err)
		return
	}

	response.RespondDeleted(c, nil)
}

// ------------------ Helper Functions --------------------- //

//
// saveProject runs a change on the project in the address, and answers with the project as it is then. Without an
// input it does not read the body.
//
func (t *Controller) saveProject(c *gin.Context, input ValidateRequest, change func(accountId uint, id uint) error) {
	id, ok := t.findProject(c)

	if !ok || (input != nil && !t.bindAndValidate(c, input, "update")) {
		return
	}

	if err := change(uint(c.MustGet("accountId").(int)), id); err != nil {
		response.Fail(c, err)
		return
	}

	t.replyProject(c, http.StatusOK, id)
}

//
// findProject returns the id of the project in the address. When there is none it writes the error reply and returns
// false, so a project of another business is not found before its body is even looked at.
//
func (t *Controller) findProject(c *gin.Context) (uint, bool) {
	id, ok := idInAddress(c)

	if !ok {
		return 0, false
	}

	if _, err := t.db.GetProjectByAccountAndId(uint(c.MustGet("accountId").(int)), id); err != nil {
		response.Fail(c, err)
		return 0, false
	}

	return id, true
}

//
// replyProject answers with the whole project.
//
func (t *Controller) replyProject(c *gin.Context, status int, id uint) {
	project, err := t.db.GetProjectDetails(uint(c.MustGet("accountId").(int)), id)

	if err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(status, newProjectReply(project))
}

//
// projectQuery reads the parameters of the list. A wrong value is an error and is not ignored.
//
func (t *Controller) projectQuery(c *gin.Context) (models.ProjectQuery, error) {
	list, err := request.GetListParams(c, projectListOptions)

	if err != nil {
		return models.ProjectQuery{}, err
	}

	query := models.ProjectQuery{
		Status:       c.Query("status"),
		Type:         c.Query("type"),
		Search:       list.Search,
		UpdatedSince: list.UpdatedSince,
		Order:        list.Order,
		Sort:         list.Sort,
		Page:         list.Page,
		Limit:        list.Limit,
	}

	switch query.Status {
	case "active", "archived", "all":
	case "":
		query.Status = "active"
	default:
		return query, apperr.BadInput(apperr.CodeInvalidParameter, "The status parameter must be one of: active, archived, all.")
	}

	switch query.Type {
	case "", models.ProjectTimeMaterials, models.ProjectFixedFee, models.ProjectNonBillable:
	default:
		return query, apperr.BadInput(apperr.CodeInvalidParameter, "The type parameter must be one of: time_materials, fixed_fee, non_billable.")
	}

	if value := c.Query("client_id"); len(value) > 0 {
		for _, part := range strings.Split(value, ",") {
			id, err := strconv.ParseUint(strings.TrimSpace(part), 10, 32)

			if err != nil {
				return query, apperr.BadInput(apperr.CodeInvalidParameter, "The client_id parameter must be one id, or several separated by commas.")
			}

			query.ClientIds = append(query.ClientIds, uint(id))
		}
	}

	if query.Today, err = day.Parse(c.Query("today")); err != nil {
		return query, apperr.BadInput(apperr.CodeInvalidParameter, "The today parameter must be a date such as 2027-03-02.")
	}

	if query.Today.IsZero() {
		account, err := t.db.GetAccountById(uint(c.MustGet("accountId").(int)))

		if err != nil {
			return query, err
		}

		query.Today = day.Of(time.Now(), account.BusinessLocation())
	}

	return query, nil
}

//
// newProjectReply returns a project as the API shows it.
//
func newProjectReply(project models.ProjectDetails) projectReply {
	return projectReply{
		Id:                        project.Id,
		Client:                    project.Client,
		Name:                      project.Name,
		Code:                      project.Code,
		Notes:                     project.Notes,
		StartsOn:                  project.StartsOn,
		EndsOn:                    project.EndsOn,
		Type:                      project.Type,
		BillBy:                    project.BillBy,
		RateCents:                 project.RateCents,
		FeeCents:                  project.FeeCents,
		FeeSchedule:               project.FeeSchedule,
		BudgetBy:                  project.BudgetBy,
		BudgetSeconds:             project.BudgetSeconds,
		BudgetCents:               project.BudgetCents,
		BudgetIsMonthly:           project.BudgetIsMonthly,
		BudgetIncludesNonBillable: project.BudgetIncludesNonBillable,
		BudgetIncludesExpenses:    project.BudgetIncludesExpenses,
		BudgetAlertEnabled:        project.BudgetAlertEnabled,
		BudgetAlertPercent:        project.BudgetAlertPercent,
		Tasks:                     project.Tasks,
		RemovedTasks:              project.RemovedTasks,
		Members:                   project.Members,
		ActiveTaskCount:           project.ActiveTaskCount(),
		Usage:                     project.Use,
		ArchivedAt:                apiMomentOrNil(project.ArchivedAt),
		CreatedBy:                 project.CreatedBy,
		ClientUuid:                project.ClientUuid,
		CreatedAt:                 apiMoment(project.CreatedAt),
		UpdatedAt:                 apiMoment(project.UpdatedAt),
	}
}

//
// newProjectRowReply returns a project as a list shows it.
//
func newProjectRowReply(project models.ProjectRow) projectRowReply {
	return projectRowReply{
		Id:              project.Id,
		Client:          project.Client,
		Name:            project.Name,
		Code:            project.Code,
		StartsOn:        project.StartsOn,
		EndsOn:          project.EndsOn,
		Type:            project.Type,
		BillBy:          project.BillBy,
		RateCents:       project.RateCents,
		FeeCents:        project.FeeCents,
		BudgetBy:        project.BudgetBy,
		BudgetSeconds:   project.BudgetSize.Seconds,
		BudgetCents:     project.BudgetSize.Cents,
		BudgetIsMonthly: project.BudgetIsMonthly,
		ActiveTaskCount: project.ActiveTaskCount,
		MonthSeconds:    project.MonthSeconds,
		ArchivedAt:      apiMomentOrNil(project.ArchivedAt),
		CreatedAt:       apiMoment(project.CreatedAt),
		UpdatedAt:       apiMoment(project.UpdatedAt),
	}
}

//
// createdStatus is 201 for a new row, and 200 for one that an earlier request with the same client_uuid made.
//
func createdStatus(created bool) int {
	if created {
		return http.StatusCreated
	}

	return http.StatusOK
}

//
// allowNoBody turns a request without a body into one with an empty object, for an action whose body can be left
// out.
//
func allowNoBody(c *gin.Context) {
	body := []byte{}

	// A body that cannot be read to its end is not valid JSON, and the handler refuses it for that.
	if c.Request.Body != nil {
		body, _ = io.ReadAll(c.Request.Body)
	}

	if len(bytes.TrimSpace(body)) == 0 {
		body = []byte("{}")
	}

	c.Request.Body = io.NopCloser(bytes.NewReader(body))
}

//
// valueOr returns the value of a field that was sent, and the fallback for one that was left out.
//
func valueOr[T any](value *T, fallback T) T {
	if value == nil {
		return fallback
	}

	return *value
}

/* End File */
