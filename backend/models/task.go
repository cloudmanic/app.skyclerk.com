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
	"unicode/utf8"

	"github.com/jinzhu/gorm"
	"github.com/mattn/go-sqlite3"

	"app.skyclerk.com/backend/library/apperr"
)

const (
	maxTasks      = 500
	maxTaskName   = 255
	taskNameTaken = "You already have a task with this name."

	taskArchivedMessage = "This task is archived. Restore it first."
)

// taskNameIndex is the unique index on the name of a task. It is written as SQL because a GORM tag cannot make
// an index that ignores letter case.
const taskNameIndex = "CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_account_name ON tasks (account_id, name COLLATE NOCASE)"

// Task is a kind of work, such as Design. The list belongs to the business, and every project draws from it. The
// switches and the rate are only what a project starts with when the task is added to it.
//
// BillableByDefault has no default in its tag, because GORM would then store true for a new task that says false.
type Task struct {
	Id                uint       `gorm:"primary_key" json:"id"`
	CreatedAt         time.Time  `sql:"not null" json:"created_at"`
	UpdatedAt         time.Time  `sql:"not null" json:"updated_at"`
	AccountId         uint       `sql:"not null" gorm:"unique_index:idx_tasks_client_uuid" json:"account_id"`
	Name              string     `sql:"not null" gorm:"type:varchar(255)" json:"name"`
	BillableByDefault bool       `sql:"not null" json:"billable_by_default"`
	DefaultRateCents  int64      `sql:"not null;default:0" json:"default_rate_cents"` // 0 = no rate
	IsDefault         bool       `sql:"not null;default:0" json:"is_default"`         // Added to every new project
	ArchivedAt        *time.Time `json:"archived_at"`                                 // Set = archived
	ClientUuid        *string    `gorm:"type:varchar(36);unique_index:idx_tasks_client_uuid" json:"client_uuid"`
}

// TaskUse says what refers to a task. Entries that were deleted do not count.
type TaskUse struct {
	TimeEntries    int
	ActiveProjects int
	RunningTimers  []TimerRef
}

// TaskCounts are the figures of a task in a list.
type TaskCounts struct {
	ActiveProjects  int // Active projects that have the task
	MissingProjects int // Active projects that do not, which AddTaskToActiveProjects would change
	TimeEntries     int
}

// UserRef is the small copy of a person that other rows carry.
type UserRef struct {
	Id   uint   `json:"id"`
	Name string `json:"name"`
}

// defaultTasks are the tasks that every business starts with. All of them go on every new project.
var defaultTasks = []Task{
	{Name: "Consulting", BillableByDefault: true},
	{Name: "Design", BillableByDefault: true},
	{Name: "Development", BillableByDefault: true},
	{Name: "Meetings", BillableByDefault: true},
	{Name: "Project Management", BillableByDefault: true},
	{Name: "Admin", BillableByDefault: false},
}

//
// LoadDefaultTasks gives a business its first tasks. It does nothing when the business has a task already, also an
// archived one.
//
func (t *DB) LoadDefaultTasks(accountId uint) error {
	sql, args := defaultTasksInsert()

	return t.New().Exec(sql+" AND a.id = ?", append(args, accountId)...).Error
}

//
// GetTaskByAccountAndId returns a task, archived or not.
//
func (t *DB) GetTaskByAccountAndId(accountId uint, id uint) (Task, error) {
	task := Task{}
	result := t.New().Where("account_id = ? AND id = ?", accountId, id).First(&task)

	if result.RecordNotFound() {
		return Task{}, apperr.NotFound("Task")
	}

	return task, result.Error
}

//
// GetDefaultTasks returns the tasks that go on a new project, by name.
//
func (t *DB) GetDefaultTasks(accountId uint) ([]Task, error) {
	tasks := []Task{}
	err := t.New().Where("account_id = ? AND is_default = ? AND archived_at IS NULL", accountId, true).Order("name COLLATE NOCASE").Find(&tasks).Error

	return tasks, err
}

//
// GetTaskUse says what refers to a task. Deleting and archiving ask only here whether they may go on.
//
func (t *DB) GetTaskUse(accountId uint, id uint) (TaskUse, error) {
	counts, err := t.GetTaskCounts(accountId, []uint{id})

	if err != nil {
		return TaskUse{}, err
	}

	timers, err := findTimers(t, accountId, "e.task_id = ?", id)

	if err != nil {
		return TaskUse{}, err
	}

	return TaskUse{
		TimeEntries:    counts[id].TimeEntries,
		ActiveProjects: counts[id].ActiveProjects,
		RunningTimers:  timerRefs(timers),
	}, nil
}

//
// GetTaskCounts returns the figures of a whole page of tasks, by the id of the task, with one query.
//
func (t *DB) GetTaskCounts(accountId uint, ids []uint) (map[uint]TaskCounts, error) {
	sql := `SELECT t.id,
			(SELECT COUNT(*) FROM project_tasks pt JOIN projects p ON p.id = pt.project_id
				WHERE pt.task_id = t.id AND pt.account_id = ? AND pt.archived_at IS NULL AND p.archived_at IS NULL) AS active_projects,
			(SELECT COUNT(*) FROM projects WHERE account_id = ? AND archived_at IS NULL) AS all_projects,
			(SELECT COUNT(*) FROM time_entries e
				WHERE e.task_id = t.id AND e.account_id = ? AND e.deleted_at IS NULL) AS time_entries
		FROM tasks t WHERE t.account_id = ? AND t.id IN (?)`

	rows := []struct {
		Id             uint
		ActiveProjects int
		AllProjects    int
		TimeEntries    int
	}{}

	if err := t.New().Raw(sql, accountId, accountId, accountId, accountId, ids).Scan(&rows).Error; err != nil {
		return nil, err
	}

	counts := map[uint]TaskCounts{}

	for _, row := range rows {
		counts[row.Id] = TaskCounts{
			ActiveProjects:  row.ActiveProjects,
			MissingProjects: row.AllProjects - row.ActiveProjects,
			TimeEntries:     row.TimeEntries,
		}
	}

	return counts, nil
}

//
// CreateTask stores a new task and returns true. When its client_uuid was used before, it loads that task
// instead, looks at nothing else and returns false.
//
func (t *DB) CreateTask(task *Task) (bool, error) {
	created := false

	// The checks are inside, because nobody else can add a task between them and the insert.
	err := t.Transaction(func(tx Datastore) error {
		existing := Task{}
		found, err := tx.FindByClientUuid(&existing, task.AccountId, task.ClientUuid)

		if err != nil {
			return err
		}

		if found {
			*task = existing
			return nil
		}

		others, err := otherTasks(tx, task)

		if err != nil {
			return err
		}

		if err := checkTask(task, others); err != nil {
			return err
		}

		if len(others) >= maxTasks {
			return apperr.Refused("too_many_tasks", "You can have 500 tasks at most.")
		}

		created = true

		return taskWriteError(tx.New().Create(task).Error)
	})

	return created && err == nil, err
}

//
// UpdateTask stores the name, the switches and the rate of a task, and loads it again. Nothing else is written,
// so it cannot undo an archive of a moment ago.
//
func (t *DB) UpdateTask(task *Task) error {
	return t.Transaction(func(tx Datastore) error {
		if _, err := tx.GetTaskByAccountAndId(task.AccountId, task.Id); err != nil {
			return err
		}

		others, err := otherTasks(tx, task)

		if err != nil {
			return err
		}

		if err := checkTask(task, others); err != nil {
			return err
		}

		changes := map[string]interface{}{
			"name":                task.Name,
			"billable_by_default": task.BillableByDefault,
			"default_rate_cents":  task.DefaultRateCents,
			"is_default":          task.IsDefault,
		}

		err = tx.New().Model(&Task{}).Where("account_id = ? AND id = ?", task.AccountId, task.Id).Updates(changes).Error

		if err != nil {
			return taskWriteError(err)
		}

		*task, err = tx.GetTaskByAccountAndId(task.AccountId, task.Id)

		return err
	})
}

//
// ArchiveTask hides a task from every picker and from new projects. It is refused while a timer runs on the task.
// An archived task keeps its first archive date.
//
func (t *DB) ArchiveTask(accountId uint, id uint) error {
	return t.Transaction(func(tx Datastore) error {
		task, err := tx.GetTaskByAccountAndId(accountId, id)

		if err != nil || task.ArchivedAt != nil {
			return err
		}

		use, err := tx.GetTaskUse(accountId, id)

		if err != nil {
			return err
		}

		if err := use.refuseArchive(); err != nil {
			return err
		}

		return tx.New().Model(&Task{}).Where("account_id = ? AND id = ?", accountId, id).Update("archived_at", time.Now()).Error
	})
}

//
// RestoreTask brings an archived task back. A task that is not archived stays as it is.
//
func (t *DB) RestoreTask(accountId uint, id uint) error {
	return t.Transaction(func(tx Datastore) error {
		task, err := tx.GetTaskByAccountAndId(accountId, id)

		if err != nil || task.ArchivedAt == nil {
			return err
		}

		return tx.New().Model(&Task{}).Where("account_id = ? AND id = ?", accountId, id).Update("archived_at", nil).Error
	})
}

//
// DeleteTaskByAccountAndId removes a task for good, also from every project. It is refused when the task has time,
// because that time would lose its name.
//
func (t *DB) DeleteTaskByAccountAndId(accountId uint, id uint) error {
	return t.Transaction(func(tx Datastore) error {
		if _, err := tx.GetTaskByAccountAndId(accountId, id); err != nil {
			return err
		}

		use, err := tx.GetTaskUse(accountId, id)

		if err != nil {
			return err
		}

		if err := use.refuseDelete(); err != nil {
			return err
		}

		// A client that stays in step must see that the task list of these projects is shorter.
		err = tx.New().Exec(`UPDATE projects SET updated_at = ? WHERE account_id = ? AND id IN (
			SELECT project_id FROM project_tasks WHERE account_id = ? AND task_id = ? AND archived_at IS NULL)`, time.Now(), accountId, accountId, id).Error

		if err != nil {
			return err
		}

		if err := tx.New().Where("account_id = ? AND task_id = ?", accountId, id).Delete(&ProjectTask{}).Error; err != nil {
			return err
		}

		return tx.New().Where("account_id = ? AND id = ?", accountId, id).Delete(&Task{}).Error
	})
}

// ------------------ Helper Functions --------------------- //

//
// taskArchived is the refusal to use an archived task for something new.
//
func taskArchived() error {
	return apperr.Conflict(apperr.CodeTaskArchived, taskArchivedMessage)
}

//
// refuseArchive returns the refusal when a task with this use cannot be archived, and nil when it can.
//
func (u TaskUse) refuseArchive() error {
	if len(u.RunningTimers) == 0 {
		return nil
	}

	return apperr.Conflict(apperr.CodeTimerRunning, "A timer is running on this task. Stop it first.").With("timers", u.RunningTimers)
}

//
// refuseDelete returns the refusal when a task with this use cannot be deleted, and nil when it can.
//
func (u TaskUse) refuseDelete() error {
	if u.TimeEntries == 0 {
		return nil
	}

	return apperr.Conflict(apperr.CodeInUse, "This task has tracked time, so it can only be archived.").With("time_entries", u.TimeEntries)
}

//
// otherTasks returns every task of the business but this one, archived ones included.
//
func otherTasks(tx Datastore, task *Task) ([]Task, error) {
	others := []Task{}
	err := tx.New().Where("account_id = ? AND id != ?", task.AccountId, task.Id).Find(&others).Error

	return others, err
}

//
// checkTask tidies the spaces in the name and checks the fields. Names are compared here and not in SQL, because
// SQLite ignores letter case only for A to Z.
//
func checkTask(task *Task, others []Task) error {
	task.Name = strings.Join(strings.Fields(task.Name), " ")
	name := strings.ToLower(task.Name)
	problems := map[string]string{}

	if len(task.Name) == 0 {
		problems["name"] = "Give the task a name."
	} else if utf8.RuneCountInString(task.Name) > maxTaskName {
		problems["name"] = "This name is too long."
	}

	for _, other := range others {
		if strings.ToLower(other.Name) != name {
			continue
		}

		problems["name"] = taskNameTaken

		if other.ArchivedAt != nil {
			problems["name"] = "An archived task has this name. Restore it instead."
		}
	}

	if task.DefaultRateCents < 0 || task.DefaultRateCents > MaxRateCents {
		problems["default_rate_cents"] = RateLimitMessage
	}

	if len(problems) > 0 {
		return apperr.Invalid(problems)
	}

	return nil
}

//
// taskWriteError turns a refusal of the unique index on the name into the message that checkTask gives. Every
// other error stays as it is.
//
func taskWriteError(err error) error {
	var failure sqlite3.Error

	if errors.As(err, &failure) && failure.ExtendedCode == sqlite3.ErrConstraintUnique && strings.Contains(failure.Error(), "tasks.name") {
		return apperr.Invalid(map[string]string{"name": taskNameTaken})
	}

	return err
}

//
// defaultTasksInsert returns the statement that gives the default tasks to every business without a task. It ends
// in its WHERE, so a caller can add a condition on accounts as "a". One statement both looks and writes, so two
// that run at the same moment cannot both add them.
//
func defaultTasksInsert() (string, []interface{}) {
	// The time comes from Go, so that it is stored in the same format as every other time.
	now := time.Now()
	args := []interface{}{now, now}
	rows := []string{}

	for _, task := range defaultTasks {
		rows = append(rows, "SELECT ? AS name, ? AS billable")
		args = append(args, task.Name, task.BillableByDefault)
	}

	sql := `INSERT INTO tasks
			(created_at, updated_at, account_id, name, billable_by_default, default_rate_cents, is_default)
		SELECT ?, ?, a.id, d.name, d.billable, 0, 1
		FROM accounts a
		CROSS JOIN (` + strings.Join(rows, " UNION ALL ") + `) d
		WHERE NOT EXISTS (SELECT 1 FROM tasks t WHERE t.account_id = a.id)`

	return sql, args
}

//
// backfillTasks gives every business without a task the default ones, because nobody can track time without a
// task. A business that archived all of its tasks still has them and gets nothing, so this can run at every start.
//
func backfillTasks(db *gorm.DB) error {
	sql, args := defaultTasksInsert()

	return db.Exec(sql, args...).Error
}

/* End File */
