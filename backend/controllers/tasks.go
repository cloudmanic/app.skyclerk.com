//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	validation "github.com/go-ozzo/ozzo-validation"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/request"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

// taskListOptions says how the list of tasks can be sorted.
var taskListOptions = request.ListOptions{
	Order: map[string]string{
		"name":       "name COLLATE NOCASE",
		"created_at": "created_at",
	},
	DefaultOrder: "name",
	DefaultSort:  "asc",
}

// taskReply is a task as the API shows it.
type taskReply struct {
	Id                  uint       `json:"id"`
	Name                string     `json:"name"`
	BillableByDefault   bool       `json:"billable_by_default"`
	DefaultRateCents    int64      `json:"default_rate_cents"`
	IsDefault           bool       `json:"is_default"`
	ArchivedAt          *time.Time `json:"archived_at"`
	ActiveProjectCount  int        `json:"active_project_count"`
	MissingProjectCount int        `json:"missing_project_count"`
	TimeEntryCount      int        `json:"time_entry_count"`
	ClientUuid          *string    `json:"client_uuid"`
	CreatedAt           time.Time  `json:"created_at"`
	UpdatedAt           time.Time  `json:"updated_at"`
}

// taskInput is the body of a new or changed task. The pointers tell a missing field from a false or a zero.
type taskInput struct {
	Name              *string `json:"name"`
	BillableByDefault *bool   `json:"billable_by_default"`
	DefaultRateCents  *int64  `json:"default_rate_cents"`
	IsDefault         *bool   `json:"is_default"`
	ClientUuid        *string `json:"client_uuid"`
}

//
// Validate checks what only the body can tell. The model checks the values when it stores the task.
//
func (i *taskInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	if action == "create" {
		clean, err := models.CleanClientUuid(i.ClientUuid)
		i.ClientUuid = clean

		return err
	}

	return validation.ValidateStruct(i,
		validation.Field(&i.Name, validation.NotNil.Error("The name field is required.")),
		validation.Field(&i.BillableByDefault, validation.NotNil.Error("The billable_by_default field is required.")),
		validation.Field(&i.DefaultRateCents, validation.NotNil.Error("The default_rate_cents field is required.")),
		validation.Field(&i.IsDefault, validation.NotNil.Error("The is_default field is required.")),
	)
}

//
// copyTo puts the fields that were sent into a task and leaves the others as they are.
//
func (i *taskInput) copyTo(task *models.Task) {
	if i.Name != nil {
		task.Name = *i.Name
	}

	if i.BillableByDefault != nil {
		task.BillableByDefault = *i.BillableByDefault
	}

	if i.DefaultRateCents != nil {
		task.DefaultRateCents = *i.DefaultRateCents
	}

	if i.IsDefault != nil {
		task.IsDefault = *i.IsDefault
	}
}

//
// GetTasks returns the tasks of the business, without the archived ones unless they are asked for.
//
func (t *Controller) GetTasks(c *gin.Context) {
	list, err := request.GetListParams(c, taskListOptions)

	if err != nil {
		response.Fail(c, err)
		return
	}

	params := models.QueryParam{
		Page:       list.Page,
		Limit:      list.Limit,
		Order:      list.Order,
		Sort:       list.Sort,
		ThenBy:     "id ASC",
		SearchCols: []string{"name"},
		SearchTerm: list.Search,
		Filters:    []models.Filter{{Column: "account_id", Op: "=", Value: c.MustGet("accountId").(int)}},
	}

	switch c.Query("status") {
	case "active", "":
		params.Filters = append(params.Filters, models.Filter{Column: "archived_at", Op: "IS NULL"})
	case "archived":
		params.Filters = append(params.Filters, models.Filter{Column: "archived_at", Op: "IS NOT NULL"})
	case "all":
	default:
		response.Fail(c, apperr.BadInput(apperr.CodeInvalidParameter, "The status parameter must be one of: active, archived, all."))
		return
	}

	switch value := c.Query("is_default"); value {
	case "":
	case "true", "false":
		params.Filters = append(params.Filters, models.Filter{Column: "is_default", Op: "=", Value: value == "true"})
	default:
		response.Fail(c, apperr.BadInput(apperr.CodeInvalidParameter, "The is_default parameter must be true or false."))
		return
	}

	if list.UpdatedSince != nil {
		params.Filters = append(params.Filters, models.UpdatedSince("updated_at", *list.UpdatedSince))
	}

	tasks := []models.Task{}
	meta, err := t.db.QueryMeta(&tasks, params)

	if err != nil {
		response.Fail(c, err)
		return
	}

	replies := []taskReply{}

	for _, task := range tasks {
		replies = append(replies, newTaskReply(task))
	}

	response.List(c, replies, meta)
}

//
// GetTask returns one task, archived or not.
//
func (t *Controller) GetTask(c *gin.Context) {
	if task, ok := t.findTask(c); ok {
		c.JSON(http.StatusOK, newTaskReply(task))
	}
}

//
// CreateTask adds a task to the list of the business. It is on no project.
//
func (t *Controller) CreateTask(c *gin.Context) {
	input := taskInput{}

	if !t.bindAndValidate(c, &input, "create") {
		return
	}

	task := models.Task{
		AccountId:         uint(c.MustGet("accountId").(int)),
		BillableByDefault: true,
		ClientUuid:        input.ClientUuid,
	}

	input.copyTo(&task)
	created, err := t.db.CreateTask(&task)

	if err != nil {
		response.Fail(c, err)
		return
	}

	status := http.StatusOK

	if created {
		status = http.StatusCreated
	}

	c.JSON(status, newTaskReply(task))
}

//
// UpdateTask changes the name of a task and what it starts with on a project.
//
func (t *Controller) UpdateTask(c *gin.Context) {
	// First we make sure this is an entry we have access to.
	task, ok := t.findTask(c)

	if !ok {
		return
	}

	input := taskInput{}

	if !t.bindAndValidate(c, &input, "update") {
		return
	}

	input.copyTo(&task)

	if err := t.db.UpdateTask(&task); err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(http.StatusOK, newTaskReply(task))
}

//
// DeleteTask removes a task that has no time.
//
func (t *Controller) DeleteTask(c *gin.Context) {
	task, ok := t.findTask(c)

	if !ok {
		return
	}

	if err := t.db.DeleteTaskByAccountAndId(task.AccountId, task.Id); err != nil {
		response.Fail(c, err)
		return
	}

	response.RespondDeleted(c, nil)
}

//
// ArchiveTask hides a task from the pickers. Doing it twice is fine.
//
func (t *Controller) ArchiveTask(c *gin.Context) {
	t.changeTask(c, t.db.ArchiveTask)
}

//
// RestoreTask brings an archived task back. Doing it twice is fine.
//
func (t *Controller) RestoreTask(c *gin.Context) {
	t.changeTask(c, t.db.RestoreTask)
}

// ------------------ Helper Functions --------------------- //

//
// changeTask runs an action without a body on the task in the address, and answers with the task as it is then.
//
func (t *Controller) changeTask(c *gin.Context, change func(accountId uint, id uint) error) {
	task, ok := t.findTask(c)

	if !ok {
		return
	}

	err := change(task.AccountId, task.Id)

	if err == nil {
		task, err = t.db.GetTaskByAccountAndId(task.AccountId, task.Id)
	}

	if err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(http.StatusOK, newTaskReply(task))
}

//
// findTask returns the task in the address. When there is none it writes the error reply and returns false.
//
func (t *Controller) findTask(c *gin.Context) (models.Task, bool) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)

	if err != nil {
		response.Fail(c, apperr.BadInput(apperr.CodeInvalidParameter, "The id in the address must be a whole number."))
		return models.Task{}, false
	}

	task, err := t.db.GetTaskByAccountAndId(uint(c.MustGet("accountId").(int)), uint(id))

	if err != nil {
		response.Fail(c, err)
		return models.Task{}, false
	}

	return task, true
}

//
// newTaskReply returns a task as the API shows it. Moments are in UTC and whole seconds. The three counts are 0,
// because no project and no time entry can point to a task.
//
func newTaskReply(task models.Task) taskReply {
	reply := taskReply{
		Id:                task.Id,
		Name:              task.Name,
		BillableByDefault: task.BillableByDefault,
		DefaultRateCents:  task.DefaultRateCents,
		IsDefault:         task.IsDefault,
		ClientUuid:        task.ClientUuid,
		CreatedAt:         task.CreatedAt.UTC().Truncate(time.Second),
		UpdatedAt:         task.UpdatedAt.UTC().Truncate(time.Second),
	}

	if task.ArchivedAt != nil {
		archivedAt := task.ArchivedAt.UTC().Truncate(time.Second)
		reply.ArchivedAt = &archivedAt
	}

	return reply
}

/* End File */
