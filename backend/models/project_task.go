//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"fmt"
	"reflect"
	"sort"
	"strings"
	"time"

	"app.skyclerk.com/backend/library/apperr"
)

// maxProjectTasks is how many tasks somebody can give a project. It can get more from the server, which adds a task to
// every project or copies a list, and nobody could shorten such a list if it were refused.
const maxProjectTasks = 200

// ProjectTask is a task on a project, with the switch, the rate and the budget it has there. It is active when
// neither this row nor the task itself is archived.
//
// The budgets are pointers because blank and 0 differ: without a budget the task is not counted, and with a budget
// of 0 it is over from the first second.
type ProjectTask struct {
	Id            uint       `gorm:"primary_key" json:"id"`
	CreatedAt     time.Time  `sql:"not null" json:"created_at"`
	UpdatedAt     time.Time  `sql:"not null" json:"updated_at"`
	AccountId     uint       `sql:"not null" gorm:"index" json:"account_id"`
	ProjectId     uint       `sql:"not null" gorm:"unique_index:idx_project_tasks_project_task" json:"project_id"`
	TaskId        uint       `sql:"not null" gorm:"unique_index:idx_project_tasks_project_task;index" json:"task_id"`
	Billable      bool       `sql:"not null;default:0" json:"billable"`
	RateCents     int64      `sql:"not null;default:0" json:"rate_cents"` // Used when the project bills by task. 0 = no rate
	BudgetSeconds *int64     `json:"budget_seconds"`                      // Used for task_hours
	BudgetCents   *int64     `json:"budget_cents"`                        // Used for task_fees
	ArchivedAt    *time.Time `json:"archived_at"`                         // Set = removed from the project, and kept because it has time
}

// ProjectTaskInput is a row of the task list that somebody sends. A switch or a rate that is nil was left out: a
// task that is new to the project takes the value of the business's task, and one that is there keeps its own.
type ProjectTaskInput struct {
	TaskId        uint   `json:"task_id"`
	Billable      *bool  `json:"billable"`
	RateCents     *int64 `json:"rate_cents"`
	BudgetSeconds *int64 `json:"budget_seconds"`
	BudgetCents   *int64 `json:"budget_cents"`
}

// ProjectTaskDetails is a task of a project as the API shows it.
type ProjectTaskDetails struct {
	TaskId        uint   `json:"task_id"`
	Name          string `json:"name"`
	Billable      bool   `json:"billable"`
	RateCents     int64  `json:"rate_cents"`
	BudgetSeconds *int64 `json:"budget_seconds"`
	BudgetCents   *int64 `json:"budget_cents"`
	IsActive      bool   `json:"is_active"` // False when the task is archived in the business
	HasTime       bool   `json:"has_time"`  // Removing it then keeps the row
}

// TaskRef names a task inside another object.
type TaskRef struct {
	TaskId uint   `json:"task_id"`
	Name   string `json:"name"`
}

// projectTaskPlan is what a new task list changes on a project.
type projectTaskPlan struct {
	save   []ProjectTask // New rows, which have no id yet, and changed ones
	remove []uint        // The tasks that are no longer in the list, by name
	names  map[uint]string
}

//
// AddTaskToActiveProjects puts a task on every active project of the business that does not have it. A project from
// which it was removed gets its old row back, with the rate and the switch of then.
//
func (t *DB) AddTaskToActiveProjects(accountId uint, id uint) (added int, restored int, unchanged int, err error) {
	err = t.Transaction(func(tx Datastore) error {
		task, err := tx.GetTaskByAccountAndId(accountId, id)

		if err != nil {
			return err
		}

		if task.ArchivedAt != nil {
			return taskArchived()
		}

		now := time.Now()
		total := 0

		if err := tx.New().Model(&Project{}).Where("account_id = ? AND archived_at IS NULL", accountId).Count(&total).Error; err != nil {
			return err
		}

		// This comes first, because afterwards nothing tells which projects have changed.
		touched := tx.New().Exec(`UPDATE projects SET updated_at = ?
			WHERE account_id = ? AND archived_at IS NULL AND NOT EXISTS (
				SELECT 1 FROM project_tasks pt WHERE pt.project_id = projects.id AND pt.task_id = ? AND pt.archived_at IS NULL
			)`, now, accountId, id)

		if touched.Error != nil {
			return touched.Error
		}

		back := tx.New().Exec(`UPDATE project_tasks SET archived_at = NULL, updated_at = ?
			WHERE account_id = ? AND task_id = ? AND archived_at IS NOT NULL
			AND project_id IN (SELECT id FROM projects WHERE account_id = ? AND archived_at IS NULL)`, now, accountId, id, accountId)

		if back.Error != nil {
			return back.Error
		}

		fresh := tx.New().Exec(`INSERT INTO project_tasks (created_at, updated_at, account_id, project_id, task_id, billable, rate_cents)
			SELECT ?, ?, p.account_id, p.id, ?, ?, ? FROM projects p
			WHERE p.account_id = ? AND p.archived_at IS NULL
			AND NOT EXISTS (SELECT 1 FROM project_tasks pt WHERE pt.project_id = p.id AND pt.task_id = ?)`,
			now, now, id, task.BillableByDefault, task.DefaultRateCents, accountId, id)

		if fresh.Error != nil {
			return fresh.Error
		}

		added, restored = int(fresh.RowsAffected), int(back.RowsAffected)
		unchanged = total - added - restored

		return nil
	})

	if err != nil {
		return 0, 0, 0, err
	}

	return added, restored, unchanged, nil
}

// ------------------ Helper Functions --------------------- //

//
// planProjectTasks checks a task list and works out what it changes. A project that is not saved yet has the id 0
// and no rows. The list can be as long as the limit, or as the one that the project has. Every problem is added to
// problems, and the plan may be used only when there are none.
//
func planProjectTasks(tx Datastore, accountId uint, projectId uint, inputs []ProjectTaskInput, limit int, problems map[string]string) (projectTaskPlan, error) {
	plan := projectTaskPlan{names: map[uint]string{}}
	tasks, err := businessTasks(tx, accountId)

	if err != nil {
		return plan, err
	}

	rows, err := projectTaskRows(tx, accountId, projectId)

	if err != nil {
		return plan, err
	}

	present := 0

	for _, row := range rows {
		if row.ArchivedAt == nil {
			present++
		}
	}

	// Thousands of rows would only give thousands of messages.
	if len(inputs) > max(limit, present) {
		problems["tasks"] = "A project can have 200 tasks at most."
		return plan, nil
	}

	sent := map[uint]bool{}
	active, wrong := 0, false

	for key, input := range inputs {
		path := fmt.Sprintf("tasks.%d.", key)
		task, found := tasks[input.TaskId]
		row, hasRow := rows[input.TaskId]
		problem := ""

		if !found {
			problem = "Task not found."
		} else if sent[input.TaskId] {
			problem = "This task is in the list twice."
		} else if task.ArchivedAt != nil && (!hasRow || row.ArchivedAt != nil) {
			problem = taskArchivedMessage
		}

		if len(problem) > 0 {
			problems[path+"task_id"] = problem
			wrong = true
		} else if task.ArchivedAt == nil {
			active++
		}

		sent[input.TaskId] = true
		checkRate(problems, path+"rate_cents", input.RateCents)
		checkBudgetSeconds(problems, path+"budget_seconds", input.BudgetSeconds)
		checkBudgetCents(problems, path+"budget_cents", input.BudgetCents)

		if changed := input.applyTo(row, task); !hasRow || !reflect.DeepEqual(changed, row) {
			changed.AccountId = accountId
			plan.save = append(plan.save, changed)
		}
	}

	for taskId, row := range rows {
		if row.ArchivedAt == nil && !sent[taskId] {
			plan.remove = append(plan.remove, taskId)
			plan.names[taskId] = tasks[taskId].Name
		}
	}

	// Time always goes on a task, so a list without an active one would close the project for tracking. When its tasks
	// were archived in the business, it is closed already and can be sent back. A wrong row has its own message.
	if active == 0 && !wrong && (projectId == 0 || len(plan.remove) > 0) {
		problems["tasks"] = "Pick at least one task."
	}

	sort.Slice(plan.remove, func(i, j int) bool {
		return strings.ToLower(plan.names[plan.remove[i]]) < strings.ToLower(plan.names[plan.remove[j]])
	})

	return plan, nil
}

//
// applyTo returns the row as it is after this input. A row without an id is new to the project.
//
func (i ProjectTaskInput) applyTo(row ProjectTask, task Task) ProjectTask {
	if row.Id == 0 {
		row = ProjectTask{TaskId: i.TaskId, Billable: task.BillableByDefault, RateCents: task.DefaultRateCents}
	}

	if i.Billable != nil {
		row.Billable = *i.Billable
	}

	if i.RateCents != nil {
		row.RateCents = *i.RateCents
	}

	row.BudgetSeconds, row.BudgetCents, row.ArchivedAt = i.BudgetSeconds, i.BudgetCents, nil

	return row
}

//
// apply writes the plan and says whether it changed anything. It is refused while a timer runs on a task that goes.
//
func (p projectTaskPlan) apply(tx Datastore, accountId uint, projectId uint) (bool, error) {
	if err := p.removeTasks(tx, accountId, projectId); err != nil {
		return false, err
	}

	for _, row := range p.save {
		if row.Id == 0 {
			row.ProjectId = projectId

			if err := tx.New().Create(&row).Error; err != nil {
				return false, err
			}

			continue
		}

		changes := map[string]interface{}{
			"billable":       row.Billable,
			"rate_cents":     row.RateCents,
			"budget_seconds": row.BudgetSeconds,
			"budget_cents":   row.BudgetCents,
			"archived_at":    nil,
		}

		if err := tx.New().Model(&ProjectTask{}).Where("account_id = ? AND id = ?", accountId, row.Id).Updates(changes).Error; err != nil {
			return false, err
		}
	}

	return len(p.save) > 0 || len(p.remove) > 0, nil
}

//
// removeTasks takes the tasks that go off the project. The row of a task with time is only archived, because it
// holds the settings for when the task comes back.
//
func (p projectTaskPlan) removeTasks(tx Datastore, accountId uint, projectId uint) error {
	if len(p.remove) == 0 {
		return nil
	}

	timers, err := findTimers(tx, accountId, "e.project_id = ? AND e.task_id IN (?)", projectId, p.remove)

	if err != nil {
		return err
	}

	for _, taskId := range p.remove {
		mine := []timerRow{}

		for _, timer := range timers {
			if timer.TaskId == taskId {
				mine = append(mine, timer)
			}
		}

		if len(mine) > 0 {
			return apperr.Conflict(apperr.CodeTimerRunning, "A timer is running on "+p.names[taskId]+". Stop it first.").With("timers", timerRefs(mine))
		}
	}

	const gone = "account_id = ? AND project_id = ? AND task_id IN (?)"
	const hasTime = `EXISTS (SELECT 1 FROM time_entries e WHERE e.account_id = project_tasks.account_id
		AND e.project_id = project_tasks.project_id AND e.task_id = project_tasks.task_id AND e.deleted_at IS NULL)`

	if err := tx.New().Where(gone+" AND NOT "+hasTime, accountId, projectId, p.remove).Delete(&ProjectTask{}).Error; err != nil {
		return err
	}

	return tx.New().Model(&ProjectTask{}).Where(gone, accountId, projectId, p.remove).Update("archived_at", time.Now()).Error
}

//
// businessTasks returns every task of a business by its id, archived ones included.
//
func businessTasks(tx Datastore, accountId uint) (map[uint]Task, error) {
	rows := []Task{}

	if err := tx.New().Where("account_id = ?", accountId).Find(&rows).Error; err != nil {
		return nil, err
	}

	tasks := map[uint]Task{}

	for _, task := range rows {
		tasks[task.Id] = task
	}

	return tasks, nil
}

//
// projectTaskRows returns the rows of a project by the id of their task, removed ones included.
//
func projectTaskRows(tx Datastore, accountId uint, projectId uint) (map[uint]ProjectTask, error) {
	list := []ProjectTask{}

	if err := tx.New().Where("account_id = ? AND project_id = ?", accountId, projectId).Find(&list).Error; err != nil {
		return nil, err
	}

	rows := map[uint]ProjectTask{}

	for _, row := range list {
		rows[row.TaskId] = row
	}

	return rows, nil
}

//
// projectTaskDetails returns the tasks of a project by name, and apart from them the tasks that were removed and
// have time.
//
func projectTaskDetails(db Datastore, accountId uint, projectId uint) ([]ProjectTaskDetails, []TaskRef, error) {
	sql := `SELECT pt.task_id, t.name, pt.billable, pt.rate_cents, pt.budget_seconds, pt.budget_cents,
			t.archived_at IS NULL AS is_active, pt.archived_at IS NOT NULL AS is_removed,
			EXISTS (
				SELECT 1 FROM time_entries e WHERE e.account_id = pt.account_id
				AND e.project_id = pt.project_id AND e.task_id = pt.task_id AND e.deleted_at IS NULL
			) AS has_time
		FROM project_tasks pt
		JOIN tasks t ON t.id = pt.task_id
		WHERE pt.account_id = ? AND pt.project_id = ?
		ORDER BY t.name COLLATE NOCASE, t.id`

	rows := []struct {
		ProjectTaskDetails
		IsRemoved bool
	}{}

	if err := db.New().Raw(sql, accountId, projectId).Scan(&rows).Error; err != nil {
		return nil, nil, err
	}

	tasks, removed := []ProjectTaskDetails{}, []TaskRef{}

	for _, row := range rows {
		if !row.IsRemoved {
			tasks = append(tasks, row.ProjectTaskDetails)
		} else if row.HasTime {
			removed = append(removed, TaskRef{TaskId: row.TaskId, Name: row.Name})
		}
	}

	return tasks, removed, nil
}

/* End File */
