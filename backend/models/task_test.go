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
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
)

// firstTasks are the names that a business starts with, sorted.
const firstTasks = "Admin, Consulting, Design, Development, Meetings, Project Management"

//
// newTaskTestDB returns a test database with the businesses 33 and 34, without any task.
//
func newTaskTestDB(t *testing.T) *DB {
	db, dbName, _ := NewTestDB("")
	t.Cleanup(func() { TestingTearDown(db, dbName) })

	owner := addPerson(t, db, "owner")
	addBusiness(t, db, 33, owner)
	addBusiness(t, db, 34, owner)

	return db
}

//
// taskNames returns the names of all tasks of a business, sorted, archived ones included.
//
func taskNames(t *testing.T, db *DB, accountId uint) string {
	tasks, names := []Task{}, []string{}
	st.Assert(t, db.New().Where("account_id = ?", accountId).Order("name").Find(&tasks).Error, nil)

	for _, task := range tasks {
		names = append(names, task.Name)
	}

	return strings.Join(names, ", ")
}

//
// addTask stores a task through CreateTask.
//
func addTask(t *testing.T, db *DB, accountId uint, name string) Task {
	task := Task{AccountId: accountId, Name: name, BillableByDefault: true}
	created, err := db.CreateTask(&task)
	st.Assert(t, err, nil)
	st.Assert(t, created, true)

	return task
}

//
// expectProblem checks that an error is about these fields and nothing else.
//
func expectProblem(t *testing.T, err error, fields map[string]string) {
	var refusal *apperr.Error
	st.Assert(t, errors.As(err, &refusal), true)
	st.Expect(t, refusal.Status, 400)
	st.Expect(t, refusal.Code, "validation_failed")
	st.Expect(t, refusal.Fields, fields)
}

//
// TestLoadDefaultTasks01 - a business gets six tasks that go on every new project. Only Admin is not billable.
//
func TestLoadDefaultTasks01(t *testing.T) {
	db := newTaskTestDB(t)
	before := time.Now()
	st.Expect(t, db.LoadDefaultTasks(33), nil)
	st.Expect(t, taskNames(t, db, 33), firstTasks)
	st.Expect(t, taskNames(t, db, 34), "")

	tasks := []Task{}
	st.Assert(t, db.New().Find(&tasks).Error, nil)

	for _, task := range tasks {
		st.Expect(t, task.BillableByDefault, task.Name != "Admin")
		st.Expect(t, task.DefaultRateCents, int64(0))
		st.Expect(t, task.IsDefault, true)
		st.Expect(t, task.ArchivedAt == nil, true)
		st.Expect(t, task.ClientUuid == nil, true)
		st.Expect(t, task.UpdatedAt.Equal(task.CreatedAt), true)
	}

	// The stored text compares with the times that GORM writes.
	count := 0
	st.Expect(t, db.New().Model(&Task{}).Where("created_at >= ? AND created_at <= ?", before, time.Now()).Count(&count).Error, nil)
	st.Expect(t, count, 6)

	// A second time changes nothing.
	st.Expect(t, db.LoadDefaultTasks(33), nil)
	st.Expect(t, taskNames(t, db, 33), firstTasks)
}

//
// TestLoadDefaultTasks02 - a business with one task of its own, also an archived one, gets nothing.
//
func TestLoadDefaultTasks02(t *testing.T) {
	db := newTaskTestDB(t)
	addTask(t, db, 33, "Gardening")
	st.Expect(t, db.LoadDefaultTasks(33), nil)
	st.Expect(t, taskNames(t, db, 33), "Gardening")

	archived := addTask(t, db, 34, "Gardening")
	st.Expect(t, db.ArchiveTask(34, archived.Id), nil)
	st.Expect(t, db.LoadDefaultTasks(34), nil)
	st.Expect(t, taskNames(t, db, 34), "Gardening")
}

//
// TestLoadDefaultTasks03 - many calls at the same moment give six tasks, and none of them fails.
//
func TestLoadDefaultTasks03(t *testing.T) {
	db := newTaskTestDB(t)
	failures := make([]error, 20)
	wait := sync.WaitGroup{}

	for key := range failures {
		wait.Add(1)

		go func() {
			defer wait.Done()

			if key%2 == 0 {
				failures[key] = db.LoadDefaultTasks(33)
			} else {
				failures[key] = backfillTasks(db.New())
			}
		}()
	}

	wait.Wait()

	for _, err := range failures {
		st.Expect(t, err, nil)
	}

	st.Expect(t, taskNames(t, db, 33), firstTasks)
	st.Expect(t, taskNames(t, db, 34), firstTasks)
}

//
// TestBackfillTasks01 - a start gives six tasks to a business without any, and nothing to one that has a task or
// only archived ones. The next start adds nothing.
//
func TestBackfillTasks01(t *testing.T) {
	t.Setenv("DB_PATH", filepath.Join(t.TempDir(), "books.db"))

	db, err := NewDB()
	st.Assert(t, err, nil)

	owner := addPerson(t, db, "owner")

	for _, id := range []uint{33, 34, 35, 36} {
		addBusiness(t, db, id, owner)
	}

	addTask(t, db, 34, "Gardening")
	archived := addTask(t, db, 35, "Photography")
	st.Assert(t, db.ArchiveTask(35, archived.Id), nil)

	for range 2 {
		db.Close()
		db, err = NewDB()
		st.Assert(t, err, nil)

		st.Expect(t, taskNames(t, db, 33), firstTasks)
		st.Expect(t, taskNames(t, db, 34), "Gardening")
		st.Expect(t, taskNames(t, db, 35), "Photography")
		st.Expect(t, taskNames(t, db, 36), firstTasks)
	}

	db.Close()
}

//
// TestBackfillTasks02 - the server does not start when a business cannot get its tasks.
//
func TestBackfillTasks02(t *testing.T) {
	t.Setenv("DB_PATH", filepath.Join(t.TempDir(), "books.db"))

	db, err := NewDB()
	st.Assert(t, err, nil)
	addBusiness(t, db, 33, addPerson(t, db, "owner"))
	failWrites(t, db, "INSERT ON tasks")
	db.Close()

	_, err = NewDB()
	st.Reject(t, err, nil)
}

//
// TestGetTaskByAccountAndId01 - a task is found in its own business only, archived or not.
//
func TestGetTaskByAccountAndId01(t *testing.T) {
	db := newTaskTestDB(t)
	design := addTask(t, db, 33, "Design")

	found, err := db.GetTaskByAccountAndId(33, design.Id)
	st.Expect(t, err, nil)
	st.Expect(t, found.Name, "Design")

	st.Expect(t, db.ArchiveTask(33, design.Id), nil)
	found, err = db.GetTaskByAccountAndId(33, design.Id)
	st.Expect(t, err, nil)
	st.Expect(t, found.ArchivedAt != nil, true)

	for _, row := range [][]uint{{34, design.Id}, {33, 999}} {
		_, err = db.GetTaskByAccountAndId(row[0], row[1])
		expectRefusal(t, err, 404, "not_found")
		st.Expect(t, err.Error(), "Task not found.")
	}
}

//
// TestGetDefaultTasks01 - only active tasks for new projects, by name whatever the letter case.
//
func TestGetDefaultTasks01(t *testing.T) {
	db := newTaskTestDB(t)

	for _, name := range []string{"Writing", "design", "Meetings", "Old"} {
		_, err := db.CreateTask(&Task{AccountId: 33, Name: name, IsDefault: true})
		st.Assert(t, err, nil)
	}

	addTask(t, db, 33, "Rare")
	_, err := db.CreateTask(&Task{AccountId: 34, Name: "Elsewhere", IsDefault: true})
	st.Assert(t, err, nil)

	old := Task{}
	st.Assert(t, db.New().Where("name = ?", "Old").First(&old).Error, nil)
	st.Assert(t, db.ArchiveTask(33, old.Id), nil)

	tasks, err := db.GetDefaultTasks(33)
	st.Expect(t, err, nil)
	st.Assert(t, len(tasks), 3)
	st.Expect(t, tasks[0].Name, "design")
	st.Expect(t, tasks[1].Name, "Meetings")
	st.Expect(t, tasks[2].Name, "Writing")

	tasks, err = db.GetDefaultTasks(99)
	st.Expect(t, err, nil)
	st.Expect(t, len(tasks), 0)
}

//
// TestGetTaskUse01 - nothing refers to a task, and the list of timers is a list and not null.
//
func TestGetTaskUse01(t *testing.T) {
	db := newTaskTestDB(t)
	use, err := db.GetTaskUse(33, addTask(t, db, 33, "Design").Id)
	st.Expect(t, err, nil)
	st.Expect(t, use, TaskUse{RunningTimers: []TimerRef{}})
}

//
// TestGetTaskUse02 - time, active projects and running timers count. What was deleted, removed from a project,
// archived or belongs to another task or business does not.
//
func TestGetTaskUse02(t *testing.T) {
	s := newProjectTest(t)
	project, removed, old := s.create(s.draft("Website")), s.create(s.draft("Removed")), s.create(s.draft("Old"))
	s.create(s.draft("Fourth"))
	s.project34("Theirs")

	s.time(project.Id, s.design.Id, nil)
	s.time(removed.Id, s.design.Id, nil)
	s.time(old.Id, s.design.Id, nil)
	s.time(project.Id, s.meetings.Id, nil)
	deleted := s.time(project.Id, s.design.Id, nil)
	st.Assert(t, s.db.New().Delete(&deleted).Error, nil)
	s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.AccountId = 34 })
	timer := s.timer(project.Id, s.design.Id, s.owner.Id)

	st.Assert(t, s.db.UpdateProjectTasks(33, removed.Id, []ProjectTaskInput{{TaskId: s.meetings.Id}}), nil)
	st.Assert(t, s.db.ArchiveProject(33, old.Id), nil)

	use, err := s.db.GetTaskUse(33, s.design.Id)
	st.Expect(t, err, nil)
	st.Expect(t, use, TaskUse{
		TimeEntries:    4,
		ActiveProjects: 2,
		RunningTimers:  []TimerRef{{TimeEntryId: timer.Id, User: UserRef{Id: s.owner.Id, Name: "owner Test"}, Date: "2027-03-02"}},
	})

	counts, err := s.db.GetTaskCounts(33, []uint{s.design.Id, s.writing.Id})
	st.Expect(t, err, nil)
	st.Expect(t, counts, map[uint]TaskCounts{
		s.design.Id:  {ActiveProjects: 2, MissingProjects: 1, TimeEntries: 4},
		s.writing.Id: {MissingProjects: 3},
	})

	// A task of another business has no figures, and neither has a page without tasks.
	counts, err = s.db.GetTaskCounts(34, []uint{s.design.Id})
	st.Expect(t, err, nil)
	st.Expect(t, len(counts), 0)
	counts, err = s.db.GetTaskCounts(33, []uint{})
	st.Expect(t, err, nil)
	st.Expect(t, len(counts), 0)
}

//
// TestTaskUse01 - a running timer blocks archiving, and time blocks deleting. Each says what is in the way.
//
func TestTaskUse01(t *testing.T) {
	free := TaskUse{ActiveProjects: 3}
	st.Expect(t, free.refuseArchive(), nil)
	st.Expect(t, free.refuseDelete(), nil)

	busy := TaskUse{
		TimeEntries:   42,
		RunningTimers: []TimerRef{{TimeEntryId: 811, User: UserRef{Id: 109, Name: "Jane Baker"}, Date: "2027-03-02"}},
	}

	err := busy.refuseArchive()
	expectRefusal(t, err, 409, "timer_running")
	st.Expect(t, err.Error(), "A timer is running on this task. Stop it first.")

	details, _ := json.Marshal(err.(*apperr.Error).Details)
	st.Expect(t, string(details), `{"timers":[{"time_entry_id":811,"user":{"id":109,"name":"Jane Baker"},"date":"2027-03-02"}]}`)

	err = busy.refuseDelete()
	expectRefusal(t, err, 409, "in_use")
	st.Expect(t, err.Error(), "This task has tracked time, so it can only be archived.")
	st.Expect(t, err.(*apperr.Error).Details, map[string]interface{}{"time_entries": 42})
}

//
// TestCreateTask01 - every value is stored as it is, also a false that is billable_by_default.
//
func TestCreateTask01(t *testing.T) {
	db := newTaskTestDB(t)
	task := Task{AccountId: 33, Name: "  Site \t visits ", DefaultRateCents: MaxRateCents, IsDefault: true, ClientUuid: uuidText(uuidOne)}

	created, err := db.CreateTask(&task)
	st.Expect(t, err, nil)
	st.Expect(t, created, true)

	stored, err := db.GetTaskByAccountAndId(33, task.Id)
	st.Expect(t, err, nil)
	st.Expect(t, stored.Name, "Site visits")
	st.Expect(t, stored.BillableByDefault, false)
	st.Expect(t, stored.DefaultRateCents, int64(MaxRateCents))
	st.Expect(t, stored.IsDefault, true)
	st.Expect(t, *stored.ClientUuid, uuidOne)
}

//
// TestCreateTask02 - a client_uuid that was used before gives the first task, whatever the repeat says. Another
// business can use the same one.
//
func TestCreateTask02(t *testing.T) {
	db := newTaskTestDB(t)
	first := Task{AccountId: 33, Name: "Design", ClientUuid: uuidText(uuidOne)}
	_, err := db.CreateTask(&first)
	st.Assert(t, err, nil)

	for _, name := range []string{"Design", "Something else", ""} {
		repeat := Task{AccountId: 33, Name: name, DefaultRateCents: -1, ClientUuid: uuidText(uuidOne)}
		created, err := db.CreateTask(&repeat)
		st.Expect(t, err, nil)
		st.Expect(t, created, false)
		st.Expect(t, repeat.Id, first.Id)
		st.Expect(t, repeat.Name, "Design")
	}

	st.Expect(t, taskNames(t, db, 33), "Design")

	created, err := db.CreateTask(&Task{AccountId: 34, Name: "Design", ClientUuid: uuidText(uuidOne)})
	st.Expect(t, err, nil)
	st.Expect(t, created, true)
}

//
// TestCreateTask03 - the limits of the name and the rate. All problems come in one reply.
//
func TestCreateTask03(t *testing.T) {
	db := newTaskTestDB(t)

	for _, row := range []struct {
		name   string
		rate   int64
		fields map[string]string
	}{
		{" \t ", 0, map[string]string{"name": "Give the task a name."}},
		{strings.Repeat("é", 256), 0, map[string]string{"name": "This name is too long."}},
		{"Design", -1, map[string]string{"default_rate_cents": "The rate must be between 0 and 1,000,000.00."}},
		{"Design", MaxRateCents + 1, map[string]string{"default_rate_cents": "The rate must be between 0 and 1,000,000.00."}},
		{"", -1, map[string]string{"name": "Give the task a name.", "default_rate_cents": "The rate must be between 0 and 1,000,000.00."}},
	} {
		created, err := db.CreateTask(&Task{AccountId: 33, Name: row.name, DefaultRateCents: row.rate})
		st.Expect(t, created, false)
		expectProblem(t, err, row.fields)
	}

	st.Expect(t, taskNames(t, db, 33), "")
	addTask(t, db, 33, strings.Repeat("é", 255))
}

//
// TestCreateTask04 - a name is taken whatever its letter case and spaces, also by an archived task, but not by a
// task of another business.
//
func TestCreateTask04(t *testing.T) {
	db := newTaskTestDB(t)
	addTask(t, db, 33, "Site visits")
	addTask(t, db, 33, "Étude")
	old := addTask(t, db, 33, "Old")
	st.Assert(t, db.ArchiveTask(33, old.Id), nil)
	addTask(t, db, 34, "Elsewhere")

	for _, name := range []string{"Site visits", "SITE VISITS", "  site   visits ", "étude", "ÉTUDE"} {
		_, err := db.CreateTask(&Task{AccountId: 33, Name: name})
		expectProblem(t, err, map[string]string{"name": "You already have a task with this name."})
	}

	_, err := db.CreateTask(&Task{AccountId: 33, Name: "OLD"})
	expectProblem(t, err, map[string]string{"name": "An archived task has this name. Restore it instead."})

	addTask(t, db, 33, "Elsewhere")
}

//
// TestCreateTask05 - a business has 500 tasks at most, archived ones included. A repeat still gives its task.
//
func TestCreateTask05(t *testing.T) {
	db := newTaskTestDB(t)
	first := Task{AccountId: 33, Name: "Task 1", ClientUuid: uuidText(uuidOne)}
	_, err := db.CreateTask(&first)
	st.Assert(t, err, nil)
	st.Assert(t, db.ArchiveTask(33, first.Id), nil)

	err = db.Transaction(func(tx Datastore) error {
		for i := 2; i <= 499; i++ {
			if err := tx.New().Create(&Task{AccountId: 33, Name: fmt.Sprintf("Task %d", i)}).Error; err != nil {
				return err
			}
		}

		return nil
	})
	st.Assert(t, err, nil)
	addTask(t, db, 33, "Task 500")

	_, err = db.CreateTask(&Task{AccountId: 33, Name: "Task 501"})
	expectRefusal(t, err, 422, "too_many_tasks")
	st.Expect(t, err.Error(), "You can have 500 tasks at most.")

	repeat := Task{AccountId: 33, Name: "Task 501", ClientUuid: uuidText(uuidOne)}
	created, err := db.CreateTask(&repeat)
	st.Expect(t, err, nil)
	st.Expect(t, created, false)
	st.Expect(t, repeat.Id, first.Id)

	// The list is full for this business only, and a full list can still change.
	addTask(t, db, 34, "Design")
	repeat.Name = "Renamed"
	st.Expect(t, db.UpdateTask(&repeat), nil)
}

//
// TestCreateTask06 - of many creates with one name at the same moment one wins, also when SQLite does not see that
// the names are the same. The same client_uuid at the same moment gives everybody the same task.
//
func TestCreateTask06(t *testing.T) {
	db := newTaskTestDB(t)

	// together runs creates at the same moment and returns the tasks and the errors.
	together := func(build func(key int) Task) ([]Task, []error) {
		tasks, failures := []Task{}, []error{}
		lock, wait := sync.Mutex{}, sync.WaitGroup{}

		for key := range 10 {
			wait.Add(1)

			go func() {
				defer wait.Done()
				task := build(key)
				_, err := db.CreateTask(&task)

				lock.Lock()
				defer lock.Unlock()

				if err != nil {
					failures = append(failures, err)
				} else {
					tasks = append(tasks, task)
				}
			}()
		}

		wait.Wait()

		return tasks, failures
	}

	for _, names := range [][]string{{"design", "Design"}, {"étude", "Étude"}} {
		tasks, failures := together(func(key int) Task { return Task{AccountId: 33, Name: names[key%2]} })
		st.Expect(t, len(tasks), 1)
		st.Expect(t, len(failures), 9)

		for _, err := range failures {
			expectProblem(t, err, map[string]string{"name": "You already have a task with this name."})
		}
	}

	tasks, failures := together(func(key int) Task { return Task{AccountId: 34, Name: "Design", ClientUuid: uuidText(uuidOne)} })
	st.Expect(t, len(failures), 0)
	st.Assert(t, len(tasks), 10)

	for _, task := range tasks {
		st.Expect(t, task.Id, tasks[0].Id)
	}

	st.Expect(t, taskNames(t, db, 34), "Design")
}

//
// TestCreateTask07 - when only the index sees that a name is taken, the message is the same. Any other fault of
// the database stays a fault.
//
func TestCreateTask07(t *testing.T) {
	db := newTaskTestDB(t)
	review := addTask(t, db, 33, "Review")

	// Each trigger puts the same name in the table between the check and the write.
	const sneak = ` BEGIN INSERT INTO tasks (created_at, updated_at, account_id, name, billable_by_default, default_rate_cents, is_default)
		VALUES ('2027-01-01', '2027-01-01', 33, LOWER(NEW.name), 1, 0, 0); END`
	st.Assert(t, db.New().Exec("CREATE TRIGGER sneak_in BEFORE INSERT ON tasks WHEN NEW.name = 'Design'"+sneak).Error, nil)
	st.Assert(t, db.New().Exec("CREATE TRIGGER sneak_up BEFORE UPDATE ON tasks WHEN NEW.name = 'Design'"+sneak).Error, nil)

	created, err := db.CreateTask(&Task{AccountId: 33, Name: "Design"})
	st.Expect(t, created, false)
	expectProblem(t, err, map[string]string{"name": "You already have a task with this name."})

	review.Name = "Design"
	expectProblem(t, db.UpdateTask(&review), map[string]string{"name": "You already have a task with this name."})
	st.Expect(t, taskNames(t, db, 33), "Review")

	failWrites(t, db, "INSERT ON tasks")
	_, err = db.CreateTask(&Task{AccountId: 33, Name: "Support"})
	st.Reject(t, err, nil)

	var refusal *apperr.Error
	st.Expect(t, errors.As(err, &refusal), false)
}

//
// TestUpdateTask01 - the four fields change and nothing else does. The task keeps its own name in another letter
// case.
//
func TestUpdateTask01(t *testing.T) {
	db := newTaskTestDB(t)
	design := Task{AccountId: 33, Name: "design", BillableByDefault: true, DefaultRateCents: 9000, IsDefault: true, ClientUuid: uuidText(uuidOne)}
	_, err := db.CreateTask(&design)
	st.Assert(t, err, nil)

	// Somebody else archives the task while it is open on a screen.
	change := Task{Id: design.Id, AccountId: 33, Name: " DESIGN "}
	st.Assert(t, db.ArchiveTask(33, design.Id), nil)
	st.Expect(t, db.UpdateTask(&change), nil)

	stored, err := db.GetTaskByAccountAndId(33, design.Id)
	st.Expect(t, err, nil)
	st.Expect(t, change.ArchivedAt != nil && change.ArchivedAt.Equal(*stored.ArchivedAt), true)
	st.Expect(t, stored.Name, "DESIGN")
	st.Expect(t, stored.BillableByDefault, false)
	st.Expect(t, stored.DefaultRateCents, int64(0))
	st.Expect(t, stored.IsDefault, false)
	st.Expect(t, *stored.ClientUuid, uuidOne)
	st.Expect(t, stored.CreatedAt.Equal(design.CreatedAt), true)
	st.Expect(t, stored.UpdatedAt.After(design.UpdatedAt), true)
}

//
// TestUpdateTask02 - a change has the same checks as a new task, and a task of another business is not found.
//
func TestUpdateTask02(t *testing.T) {
	db := newTaskTestDB(t)
	design, old := addTask(t, db, 33, "Design"), addTask(t, db, 33, "Old")
	addTask(t, db, 33, "Étude")
	st.Assert(t, db.ArchiveTask(33, old.Id), nil)

	try := func(accountId uint, id uint, name string, rate int64) error {
		return db.UpdateTask(&Task{Id: id, AccountId: accountId, Name: name, DefaultRateCents: rate})
	}

	expectProblem(t, try(33, design.Id, "", -1), map[string]string{"name": "Give the task a name.", "default_rate_cents": "The rate must be between 0 and 1,000,000.00."})
	expectProblem(t, try(33, design.Id, "éTUDE", 0), map[string]string{"name": "You already have a task with this name."})
	expectProblem(t, try(33, design.Id, "old", 0), map[string]string{"name": "An archived task has this name. Restore it instead."})
	expectRefusal(t, try(34, design.Id, "Mine", 0), 404, "not_found")
	expectRefusal(t, try(33, 999, "Mine", 0), 404, "not_found")
	st.Expect(t, taskNames(t, db, 33), "Design, Old, Étude")
}

//
// TestArchiveTask01 - archiving and restoring change the archive date and the moment of the change, and nothing
// else. The second time changes nothing at all.
//
func TestArchiveTask01(t *testing.T) {
	db := newTaskTestDB(t)
	design := Task{AccountId: 33, Name: "Design", BillableByDefault: true, DefaultRateCents: 9000, IsDefault: true}
	_, err := db.CreateTask(&design)
	st.Assert(t, err, nil)
	other := addTask(t, db, 33, "Meetings")

	// twice runs an action two times and returns the task, which the second time must not change.
	twice := func(action func(accountId uint, id uint) error) Task {
		st.Expect(t, action(33, design.Id), nil)
		first, err := db.GetTaskByAccountAndId(33, design.Id)
		st.Expect(t, err, nil)

		st.Expect(t, action(33, design.Id), nil)
		second, err := db.GetTaskByAccountAndId(33, design.Id)
		st.Expect(t, err, nil)
		st.Expect(t, second, first)

		return first
	}

	// expectRest checks that only the two moments differ from the task as it was made.
	expectRest := func(task Task) {
		st.Expect(t, task.UpdatedAt.After(design.UpdatedAt), true)
		st.Expect(t, task.CreatedAt.Equal(design.CreatedAt), true)
		task.ArchivedAt, task.CreatedAt, task.UpdatedAt = nil, design.CreatedAt, design.UpdatedAt
		st.Expect(t, task, design)
	}

	archived := twice(db.ArchiveTask)
	st.Assert(t, archived.ArchivedAt != nil, true)
	st.Expect(t, time.Since(*archived.ArchivedAt) < time.Minute, true)
	expectRest(archived)

	restored := twice(db.RestoreTask)
	st.Expect(t, restored.ArchivedAt == nil, true)
	expectRest(restored)

	other, err = db.GetTaskByAccountAndId(33, other.Id)
	st.Expect(t, err, nil)
	st.Expect(t, other.ArchivedAt == nil, true)
}

//
// TestDeleteTaskByAccountAndId01 - a task without time goes, and only that one. Each action on a task of another
// business says that there is none, and changes nothing.
//
func TestDeleteTaskByAccountAndId01(t *testing.T) {
	db := newTaskTestDB(t)
	design, _ := addTask(t, db, 33, "Design"), addTask(t, db, 33, "Meetings")
	theirs := addTask(t, db, 34, "Design")

	for _, action := range []func(accountId uint, id uint) error{db.ArchiveTask, db.RestoreTask, db.DeleteTaskByAccountAndId} {
		expectRefusal(t, action(33, theirs.Id), 404, "not_found")
	}

	again, err := db.GetTaskByAccountAndId(34, theirs.Id)
	st.Expect(t, err, nil)
	st.Expect(t, again.ArchivedAt == nil, true)

	st.Expect(t, db.DeleteTaskByAccountAndId(33, design.Id), nil)
	st.Expect(t, taskNames(t, db, 33), "Meetings")
	st.Expect(t, taskNames(t, db, 34), "Design")
	expectRefusal(t, db.DeleteTaskByAccountAndId(33, design.Id), 404, "not_found")
}

//
// TestDeleteTaskByAccountAndId02 - a task with time stays. One without goes from every project too, and those have a
// new date. Time that was deleted does not stop it.
//
func TestDeleteTaskByAccountAndId02(t *testing.T) {
	s := newProjectTest(t)
	project, other := s.create(s.draft("Website")), s.create(s.draft("Other"))
	st.Assert(t, s.db.UpdateProjectTasks(33, other.Id, []ProjectTaskInput{{TaskId: s.meetings.Id}}), nil)
	entry := s.time(project.Id, s.design.Id, nil)

	err := s.db.DeleteTaskByAccountAndId(33, s.design.Id)
	expectRefusal(t, err, 409, "in_use")
	st.Expect(t, err.(*apperr.Error).Details, map[string]interface{}{"time_entries": 1})
	st.Reject(t, s.taskRow(project.Id, s.design.Id).Id, uint(0))

	st.Assert(t, s.db.New().Delete(&entry).Error, nil)
	s.age(project.Id)
	s.age(other.Id)
	st.Expect(t, s.db.DeleteTaskByAccountAndId(33, s.design.Id), nil)
	st.Expect(t, s.rows(project.Id), "[1 1 0 1]")
	st.Expect(t, justNow(s.details(project.Id).UpdatedAt), true)
	st.Expect(t, justNow(s.details(other.Id).UpdatedAt), false)
}

//
// TestArchiveTask02 - a timer that runs on the task stops it. The rows of the projects stay as they are.
//
func TestArchiveTask02(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	row := s.taskRow(project.Id, s.design.Id)
	timer := s.timer(project.Id, s.design.Id, s.owner.Id)
	expectRefusal(t, s.db.ArchiveTask(33, s.design.Id), 409, "timer_running")

	st.Assert(t, s.db.New().Model(&timer).UpdateColumn("timer_started_at", nil).Error, nil)
	st.Expect(t, s.db.ArchiveTask(33, s.design.Id), nil)
	st.Expect(t, s.taskRow(project.Id, s.design.Id), row)
	st.Expect(t, s.details(project.Id).Tasks[0].IsActive, false)
	st.Expect(t, s.db.RestoreTask(33, s.design.Id), nil)
	st.Expect(t, s.details(project.Id).Tasks[0].IsActive, true)
}

/* End File */
