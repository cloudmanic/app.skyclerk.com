//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
)

//
// taskRow reads the row of a task on a project, removed or not. Without one it returns a row with the id 0.
//
func (s *projectTest) taskRow(projectId uint, taskId uint) ProjectTask {
	rows := []ProjectTask{}
	st.Assert(s.t, s.db.New().Where("project_id = ? AND task_id = ?", projectId, taskId).Find(&rows).Error, nil)

	if len(rows) == 0 {
		return ProjectTask{}
	}

	return rows[0]
}

//
// TestUpdateProjectTasks01 - a new row takes what was left out from the task, a row that is there keeps its own, and
// a budget that was left out goes. A budget of 0 is not the same as none.
//
func TestUpdateProjectTasks01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	first := s.taskRow(project.Id, s.design.Id)
	s.age(project.Id)

	no := false
	st.Expect(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{
		{TaskId: s.design.Id, Billable: &no, RateCents: cents(5000), BudgetSeconds: cents(0), BudgetCents: cents(100)},
		{TaskId: s.writing.Id},
	}), nil)

	st.Expect(t, s.details(project.Id).Tasks, []ProjectTaskDetails{
		{TaskId: s.design.Id, Name: "Design", RateCents: 5000, BudgetSeconds: cents(0), BudgetCents: cents(100), IsActive: true},
		{TaskId: s.writing.Id, Name: "Writing", RateCents: 7000, IsActive: true},
	})
	st.Expect(t, s.taskRow(project.Id, s.design.Id).Id, first.Id)
	st.Expect(t, s.taskRow(project.Id, s.meetings.Id).Id, uint(0))
	st.Expect(t, justNow(s.details(project.Id).UpdatedAt), true)

	// The task changes in the business, which changes no project.
	s.writing.DefaultRateCents = 1
	st.Assert(t, s.db.UpdateTask(&s.writing), nil)
	s.age(project.Id)
	st.Expect(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.design.Id, BudgetCents: cents(100)}, {TaskId: s.writing.Id}}), nil)

	design := s.taskRow(project.Id, s.design.Id)
	st.Expect(t, design.Billable, false)
	st.Expect(t, design.RateCents, int64(5000))
	st.Expect(t, design.BudgetSeconds == nil, true)
	st.Expect(t, *design.BudgetCents, int64(100))
	st.Expect(t, s.taskRow(project.Id, s.writing.Id).RateCents, int64(7000))

	// The same list again writes nothing.
	s.age(project.Id)
	st.Expect(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.design.Id, BudgetCents: cents(100)}, {TaskId: s.writing.Id}}), nil)
	st.Expect(t, justNow(s.details(project.Id).UpdatedAt), false)
}

//
// TestUpdateProjectTasks02 - removing a task with time keeps the row, and putting it back brings its settings back.
// Entries that were deleted, or that are on another project or task, are no time here.
//
func TestUpdateProjectTasks02(t *testing.T) {
	s := newProjectTest(t)
	other := s.create(s.draft("Other"))
	draft := s.draft("Website")
	draft.Tasks = []ProjectTaskInput{
		{TaskId: s.design.Id, RateCents: cents(5000), BudgetSeconds: cents(60)},
		{TaskId: s.meetings.Id},
		{TaskId: s.writing.Id},
	}
	project := s.create(draft)
	row := s.taskRow(project.Id, s.design.Id)

	entry := s.time(project.Id, s.design.Id, nil)
	s.time(other.Id, s.meetings.Id, nil)
	deleted := s.time(project.Id, s.meetings.Id, nil)
	st.Assert(t, s.db.New().Delete(&deleted).Error, nil)

	st.Expect(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.writing.Id}}), nil)
	details := s.details(project.Id)
	st.Expect(t, len(details.Tasks), 1)
	st.Expect(t, details.RemovedTasks, []TaskRef{{TaskId: s.design.Id, Name: "Design"}})
	st.Expect(t, details.Use.TimeEntries, 1)
	st.Expect(t, s.taskRow(project.Id, s.design.Id).ArchivedAt != nil, true)
	st.Expect(t, s.taskRow(project.Id, s.meetings.Id).Id, uint(0))
	expectRefusal(t, s.db.CheckTrackable(33, project.Id, s.design.Id), 422, "task_not_on_project")

	// A list without the removed task leaves it as it is.
	removed := s.taskRow(project.Id, s.design.Id)
	st.Expect(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.writing.Id}}), nil)
	st.Expect(t, s.taskRow(project.Id, s.design.Id), removed)

	st.Expect(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.design.Id}, {TaskId: s.writing.Id}}), nil)
	back := s.taskRow(project.Id, s.design.Id)
	st.Expect(t, back.Id, row.Id)
	st.Expect(t, back.ArchivedAt == nil, true)
	st.Expect(t, back.RateCents, int64(5000))
	st.Expect(t, s.details(project.Id).RemovedTasks, []TaskRef{})
	st.Expect(t, s.details(project.Id).Tasks[0].HasTime, true)

	// The time stayed as it was.
	stored := TimeEntry{}
	st.Assert(t, s.db.New().First(&stored, entry.Id).Error, nil)
	st.Expect(t, stored.RateCents, entry.RateCents)
	st.Expect(t, stored.UpdatedAt.Equal(entry.UpdatedAt), true)
}

//
// TestUpdateProjectTasks03 - a task on which somebody's timer runs stays, and the refusal says whose it is. A timer on
// another project does not matter.
//
func TestUpdateProjectTasks03(t *testing.T) {
	s := newProjectTest(t)
	sam := s.person("sam")
	project, other := s.create(s.draft("Website")), s.create(s.draft("Other"))
	timer := s.timer(project.Id, s.design.Id, sam.Id)

	err := s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.writing.Id}})
	expectRefusal(t, err, 409, "timer_running")
	st.Expect(t, err.Error(), "A timer is running on Design. Stop it first.")
	details, _ := json.Marshal(err.(*apperr.Error).Details)
	st.Expect(t, string(details), fmt.Sprintf(`{"timers":[{"time_entry_id":%d,"user":{"id":%d,"name":"sam Test"},"date":"2027-03-02"}]}`, timer.Id, sam.Id))

	// Nothing of the list was saved.
	st.Expect(t, len(s.details(project.Id).Tasks), 2)
	st.Expect(t, s.taskRow(project.Id, s.writing.Id).Id, uint(0))

	st.Expect(t, s.db.UpdateProjectTasks(33, other.Id, []ProjectTaskInput{{TaskId: s.writing.Id}}), nil)
	st.Expect(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.design.Id}}), nil)
}

//
// TestUpdateProjectTasks04 - what is refused. An archived task can stay on a project that has it, and cannot be added
// to one that does not, also when it was there before.
//
func TestUpdateProjectTasks04(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	theirs := addTask(t, s.db, 34, "Design")
	archived := addTask(t, s.db, 33, "Old")
	st.Assert(t, s.db.ArchiveTask(33, archived.Id), nil)
	st.Assert(t, s.db.ArchiveTask(33, s.design.Id), nil)

	// Design is on the project and archived in the business.
	both := []ProjectTaskInput{{TaskId: s.design.Id}, {TaskId: s.meetings.Id}}
	st.Expect(t, s.db.UpdateProjectTasks(33, project.Id, both), nil)
	tasks := s.details(project.Id).Tasks
	st.Assert(t, len(tasks), 2)
	st.Expect(t, tasks[0].IsActive, false)
	st.Expect(t, tasks[1].IsActive, true)
	st.Expect(t, s.details(project.Id).ActiveTaskCount(), 1)

	expectProblem(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.design.Id}}), map[string]string{"tasks": "Pick at least one task."})
	expectProblem(t, s.db.UpdateProjectTasks(33, project.Id, nil), map[string]string{"tasks": "Pick at least one task."})
	expectProblem(t, s.db.UpdateProjectTasks(33, project.Id, make([]ProjectTaskInput, 201)), map[string]string{"tasks": "A project can have 200 tasks at most."})

	expectProblem(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{
		{TaskId: theirs.Id},
		{TaskId: 9999},
		{TaskId: archived.Id},
		{TaskId: s.meetings.Id, RateCents: cents(100000001), BudgetSeconds: cents(-1), BudgetCents: cents(-1)},
		{TaskId: s.meetings.Id},
	}), map[string]string{
		"tasks.0.task_id":        "Task not found.",
		"tasks.1.task_id":        "Task not found.",
		"tasks.2.task_id":        "This task is archived. Restore it first.",
		"tasks.3.rate_cents":     "The rate must be between 0 and 1,000,000.00.",
		"tasks.3.budget_seconds": "This budget is too large.",
		"tasks.3.budget_cents":   "This budget is too large.",
		"tasks.4.task_id":        "This task is in the list twice.",
	})

	// Removed from the project, an archived task cannot come back before it is restored.
	s.time(project.Id, s.design.Id, nil)
	st.Expect(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.meetings.Id}}), nil)
	expectProblem(t, s.db.UpdateProjectTasks(33, project.Id, both), map[string]string{"tasks.0.task_id": "This task is archived. Restore it first."})
	st.Assert(t, s.db.RestoreTask(33, s.design.Id), nil)
	st.Expect(t, s.db.UpdateProjectTasks(33, project.Id, both), nil)
}

//
// TestUpdateProjectTasks05 - a project whose tasks were all archived or deleted in the business can be sent back as it
// is, and a list that would close a project cannot.
//
func TestUpdateProjectTasks05(t *testing.T) {
	s := newProjectTest(t)
	draft := s.draft("Website")
	draft.Tasks = []ProjectTaskInput{{TaskId: s.design.Id}, {TaskId: s.meetings.Id}}
	project := s.create(draft)
	none := map[string]string{"tasks": "Pick at least one task."}

	st.Assert(t, s.db.ArchiveTask(33, s.design.Id), nil)
	expectProblem(t, s.db.UpdateProjectTasks(33, project.Id, draft.Tasks[:1]), none)
	st.Assert(t, s.db.ArchiveTask(33, s.meetings.Id), nil)

	draft.Project.Id, draft.Project.Name = project.Id, "Renamed"
	st.Expect(t, s.db.UpdateProject(draft), nil)
	st.Expect(t, s.details(project.Id).Name, "Renamed")
	expectProblem(t, s.db.UpdateProjectTasks(33, project.Id, draft.Tasks[:1]), none)
	expectProblem(t, s.db.UpdateProjectTasks(33, project.Id, nil), none)

	st.Assert(t, s.db.DeleteTaskByAccountAndId(33, s.design.Id), nil)
	st.Assert(t, s.db.DeleteTaskByAccountAndId(33, s.meetings.Id), nil)
	st.Expect(t, s.db.UpdateProjectTasks(33, project.Id, nil), nil)
}

//
// TestUpdateProjectTasks06 - nobody can send a list of more than 200 tasks, but a project can get more from the server.
// It can then still be sent back, shortened and copied, and not grow.
//
func TestUpdateProjectTasks06(t *testing.T) {
	s := newProjectTest(t)
	inputs := []ProjectTaskInput{}

	for number := range 202 {
		task := Task{AccountId: 33, Name: fmt.Sprint("Task ", number), IsDefault: true}
		st.Assert(t, s.db.New().Create(&task).Error, nil)
		inputs = append(inputs, ProjectTaskInput{TaskId: task.Id})
	}

	tooMany := map[string]string{"tasks": "A project can have 200 tasks at most."}
	draft := s.draft("Website")
	draft.Tasks = inputs[:201]
	_, err := s.db.CreateProject(&draft)
	expectProblem(t, err, tooMany)

	draft = s.draft("Website")
	draft.Tasks = inputs[:200]
	project := s.create(draft)
	expectProblem(t, s.db.UpdateProjectTasks(33, project.Id, inputs[:201]), tooMany)

	_, _, _, err = s.db.AddTaskToActiveProjects(33, inputs[200].TaskId)
	st.Assert(t, err, nil)
	st.Expect(t, s.db.UpdateProjectTasks(33, project.Id, inputs[:201]), nil)
	expectProblem(t, s.db.UpdateProjectTasks(33, project.Id, inputs), tooMany)

	copied, _, err := s.db.DuplicateProject(33, project.Id, ProjectCopy{})
	st.Assert(t, err, nil)
	st.Expect(t, len(s.details(copied.Id).Tasks), 201)
	st.Expect(t, s.db.UpdateProjectTasks(33, project.Id, inputs[:5]), nil)
	expectProblem(t, s.db.UpdateProjectTasks(33, project.Id, inputs[:201]), tooMany)

	// Without a list, a new project gets every default task: these, Design and Meetings.
	st.Expect(t, len(s.details(s.create(s.draft("Defaults")).Id).Tasks), 204)
}

//
// TestAddTaskToActiveProjects01 - a project gets the task, gets its old row back, or stays as it is. Archived
// projects and other businesses are left alone, and only what changed has a new date.
//
func TestAddTaskToActiveProjects01(t *testing.T) {
	s := newProjectTest(t)
	without, had, has, old := s.create(s.draft("Without")), s.create(s.draft("Had")), s.create(s.draft("Has")), s.create(s.draft("Old"))
	st.Assert(t, s.db.ArchiveProject(33, old.Id), nil)

	design := ProjectTaskInput{TaskId: s.design.Id}
	writing := ProjectTaskInput{TaskId: s.writing.Id, RateCents: cents(123), BudgetSeconds: cents(60)}
	st.Assert(t, s.db.UpdateProjectTasks(33, had.Id, []ProjectTaskInput{design, writing}), nil)
	s.time(had.Id, s.writing.Id, nil)
	st.Assert(t, s.db.UpdateProjectTasks(33, had.Id, []ProjectTaskInput{design}), nil)
	st.Assert(t, s.db.UpdateProjectTasks(33, has.Id, []ProjectTaskInput{writing}), nil)
	theirs := s.project34("Theirs")

	for _, project := range []Project{without, had, has, old, theirs} {
		s.age(project.Id)
	}

	counts := func() string {
		added, restored, unchanged, err := s.db.AddTaskToActiveProjects(33, s.writing.Id)
		st.Expect(t, err, nil)

		return fmt.Sprint(added, restored, unchanged)
	}

	st.Expect(t, counts(), "1 1 1")

	fresh := s.taskRow(without.Id, s.writing.Id)
	st.Expect(t, fresh.AccountId, uint(33))
	st.Expect(t, fresh.Billable, s.writing.BillableByDefault)
	st.Expect(t, fresh.RateCents, int64(7000))
	st.Expect(t, fresh.BudgetSeconds == nil && fresh.BudgetCents == nil && fresh.ArchivedAt == nil, true)
	st.Expect(t, justNow(fresh.CreatedAt) && justNow(fresh.UpdatedAt), true)

	back := s.taskRow(had.Id, s.writing.Id)
	st.Expect(t, back.ArchivedAt == nil, true)
	st.Expect(t, back.RateCents, int64(123))
	st.Expect(t, *back.BudgetSeconds, int64(60))
	st.Expect(t, s.taskRow(has.Id, s.writing.Id).RateCents, int64(123))
	st.Expect(t, s.taskRow(old.Id, s.writing.Id).Id, uint(0))
	st.Expect(t, s.taskRow(theirs.Id, s.writing.Id).Id, uint(0))

	for id, changed := range map[uint]bool{without.Id: true, had.Id: true, has.Id: false, old.Id: false, theirs.Id: false} {
		project := Project{}
		st.Assert(t, s.db.New().First(&project, id).Error, nil)
		st.Expect(t, justNow(project.UpdatedAt), changed)
	}

	// A second call changes nothing.
	s.age(without.Id)
	st.Expect(t, counts(), "0 0 3")
	st.Expect(t, justNow(s.details(without.Id).UpdatedAt), false)
}

//
// TestAddTaskToActiveProjects02 - an archived task, a task of another business, and a failure that saves nothing.
//
func TestAddTaskToActiveProjects02(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	s.age(project.Id)

	_, _, _, err := s.db.AddTaskToActiveProjects(34, s.writing.Id)
	expectRefusal(t, err, 404, "not_found")

	st.Assert(t, s.db.ArchiveTask(33, s.writing.Id), nil)
	_, _, _, err = s.db.AddTaskToActiveProjects(33, s.writing.Id)
	expectRefusal(t, err, 409, "task_archived")
	st.Expect(t, err.Error(), "This task is archived. Restore it first.")
	st.Assert(t, s.db.RestoreTask(33, s.writing.Id), nil)

	failWrites(t, s.db, "INSERT ON project_tasks")
	added, _, _, err := s.db.AddTaskToActiveProjects(33, s.writing.Id)
	st.Reject(t, err, nil)
	st.Expect(t, added, 0)
	st.Expect(t, time.Since(s.details(project.Id).UpdatedAt) > time.Minute, true)
}

/* End File */
