//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
)

// projectTest is business 33 with an owner, a client and three tasks. Design and Meetings go on every new project.
type projectTest struct {
	t        *testing.T
	db       *DB
	owner    User
	acme     Contact
	design   Task
	meetings Task
	writing  Task // Not billable, and with a rate of 7000
}

//
// newProjectTest stores the business. Business 34 has the same owner and nothing else.
//
func newProjectTest(t *testing.T) *projectTest {
	s := &projectTest{t: t, db: newTaskTestDB(t)}
	st.Assert(t, s.db.New().First(&s.owner).Error, nil)
	st.Assert(t, backfillAccountMembers(s.db.DB), nil)

	s.acme = addContact(t, s.db, Contact{Name: "Acme Studio"})
	s.design = Task{AccountId: 33, Name: "Design", BillableByDefault: true, IsDefault: true, DefaultRateCents: 9000}
	s.meetings = Task{AccountId: 33, Name: "Meetings", BillableByDefault: true, IsDefault: true}
	s.writing = Task{AccountId: 33, Name: "Writing", DefaultRateCents: 7000}

	for _, task := range []*Task{&s.design, &s.meetings, &s.writing} {
		_, err := s.db.CreateTask(task)
		st.Assert(t, err, nil)
	}

	return s
}

//
// draft returns a project for Acme that is billed by the hour and can be saved.
//
func (s *projectTest) draft(name string) ProjectDraft {
	return ProjectDraft{Project: Project{
		AccountId:                 33,
		ContactId:                 s.acme.Id,
		Name:                      name,
		Type:                      ProjectTimeMaterials,
		BillBy:                    BillByProject,
		RateCents:                 11000,
		BudgetBy:                  BudgetByNone,
		BudgetIncludesNonBillable: true,
		BudgetAlertPercent:        DefaultBudgetAlertPercent,
		FeeSchedule:               FeeScheduleSingle,
	}}
}

//
// create stores a project through CreateProject.
//
func (s *projectTest) create(draft ProjectDraft) Project {
	created, err := s.db.CreateProject(&draft)
	st.Assert(s.t, err, nil)
	st.Assert(s.t, created, true)

	return draft.Project
}

//
// project34 stores a project of business 34, with a client and a task of its own.
//
func (s *projectTest) project34(name string) Project {
	task := addTask(s.t, s.db, 34, "Task of "+name)
	draft := s.draft(name)
	draft.Project.AccountId = 34
	draft.Project.ContactId = addContact(s.t, s.db, Contact{AccountId: 34, Name: "Client of " + name}).Id
	draft.Tasks = []ProjectTaskInput{{TaskId: task.Id}}

	return s.create(draft)
}

//
// details reads a project of business 33 back.
//
func (s *projectTest) details(id uint) ProjectDetails {
	details, err := s.db.GetProjectDetails(33, id)
	st.Assert(s.t, err, nil)

	return details
}

//
// person stores somebody who is in business 33.
//
func (s *projectTest) person(name string) User {
	user := addPerson(s.t, s.db, name)
	_, err := s.db.AddUserToAccount(33, user.Id, RoleMember)
	st.Assert(s.t, err, nil)

	return user
}

//
// time stores an hour of the owner. The change, which can be nil, is made before it is stored.
//
func (s *projectTest) time(projectId uint, taskId uint, change func(e *TimeEntry)) TimeEntry {
	entry := TimeEntry{AccountId: 33, UserId: s.owner.Id, ProjectId: projectId, TaskId: taskId, Date: "2027-03-02",
		Seconds: 3600, RoundedSeconds: 3600, Billable: true, RateCents: 4200}

	if change != nil {
		change(&entry)
	}

	st.Assert(s.t, s.db.New().Create(&entry).Error, nil)
	st.Assert(s.t, s.db.New().First(&entry, entry.Id).Error, nil)

	return entry
}

//
// timer stores a timer that runs.
//
func (s *projectTest) timer(projectId uint, taskId uint, userId uint) TimeEntry {
	return s.time(projectId, taskId, func(e *TimeEntry) {
		now := time.Now()
		e.UserId, e.TimerStartedAt = userId, &now
	})
}

//
// age makes a project look unchanged for an hour, so that a test can see whether it is written.
//
func (s *projectTest) age(id uint) {
	st.Assert(s.t, s.db.New().Model(&Project{}).Where("id = ?", id).UpdateColumn("updated_at", time.Now().Add(-time.Hour)).Error, nil)
}

//
// rows counts the rows of each project table for a project.
//
func (s *projectTest) rows(id uint) string {
	counts := []int{}

	for table, column := range map[int]string{0: "projects.id", 1: "project_tasks.project_id", 2: "project_members.project_id", 3: "time_entries.project_id"} {
		count := 0
		st.Assert(s.t, s.db.New().Table(strings.Split(column, ".")[0]).Where(column+" = ?", id).Count(&count).Error, nil)
		counts = append(counts, table*1000+count)
	}

	found := [4]int{}

	for _, count := range counts {
		found[count/1000] = count % 1000
	}

	return fmt.Sprint(found)
}

//
// cents returns a pointer to an amount, or to a number of seconds.
//
func cents(amount int64) *int64 {
	return &amount
}

//
// TestCreateProject01 - every setting is stored as it is, also a false and a 0, and the contact becomes a client.
// Without a task list the project gets the default tasks with their own switch and rate.
//
func TestCreateProject01(t *testing.T) {
	s := newProjectTest(t)
	st.Expect(t, s.acme.IsClient, false)

	draft := s.draft("  Website refresh ")
	draft.Project.Code, draft.Project.Notes = " WEB ", "Launch before the spring fair."
	draft.Project.StartsOn, draft.Project.EndsOn = "2027-01-11", "2027-01-11"
	draft.Project.RateCents, draft.Project.BudgetIncludesNonBillable = 0, false
	draft.Project.CreatedById = s.owner.Id
	project := s.create(draft)

	stored, err := s.db.GetProjectByAccountAndId(33, project.Id)
	st.Expect(t, err, nil)
	st.Expect(t, stored.Name, "Website refresh")
	st.Expect(t, stored.Code, "WEB")
	st.Expect(t, stored.Notes, "Launch before the spring fair.")
	st.Expect(t, stored.StartsOn, day.Day("2027-01-11"))
	st.Expect(t, stored.RateCents, int64(0))
	st.Expect(t, stored.BudgetIncludesNonBillable, false)
	st.Expect(t, stored.BudgetAlertPercent, 80)
	st.Expect(t, stored.ArchivedAt == nil && stored.ClientUuid == nil, true)
	st.Expect(t, loadContact(t, s.db, s.acme.Id).IsClient, true)

	details := s.details(project.Id)
	st.Expect(t, details.Client, ClientRef{Id: s.acme.Id, Name: "Acme Studio"})
	st.Expect(t, details.CreatedBy, &UserRef{Id: s.owner.Id, Name: "owner Test"})
	st.Expect(t, details.ActiveTaskCount(), 2)
	st.Expect(t, details.RemovedTasks, []TaskRef{})
	st.Expect(t, details.Members, []ProjectMemberDetails{})
	st.Expect(t, details.Use, ProjectUse{})
	st.Expect(t, details.Tasks, []ProjectTaskDetails{
		{TaskId: s.design.Id, Name: "Design", Billable: true, RateCents: 9000, IsActive: true},
		{TaskId: s.meetings.Id, Name: "Meetings", Billable: true, IsActive: true},
	})

	// Nobody made it, and a login that is gone.
	st.Expect(t, s.details(s.create(s.draft("Second")).Id).CreatedBy == nil, true)
	draft = s.draft("Third")
	draft.Project.CreatedById = 9999
	st.Expect(t, s.details(s.create(draft).Id).CreatedBy, &UserRef{Id: 9999})

	_, err = s.db.GetProjectDetails(34, project.Id)
	expectRefusal(t, err, 404, "not_found")
}

//
// TestCreateProject02 - the same client_uuid gives the first project, whatever else was sent. Another business can use
// it again.
//
func TestCreateProject02(t *testing.T) {
	s := newProjectTest(t)
	first := s.draft("Website")
	first.Project.ClientUuid = uuidText(uuidOne)
	project := s.create(first)

	again := ProjectDraft{Project: Project{AccountId: 33, ClientUuid: uuidText(strings.ToUpper(uuidOne))}}
	created, err := s.db.CreateProject(&again)
	st.Expect(t, err, nil)
	st.Expect(t, created, false)
	st.Expect(t, again.Project.Id, project.Id)
	st.Expect(t, again.Project.Name, "Website")

	// A text that is no UUID is a problem like the others.
	wrong := s.draft("")
	wrong.Project.ClientUuid = uuidText("nope")
	_, err = s.db.CreateProject(&wrong)
	expectProblem(t, err, map[string]string{"name": "Give the project a name.", "client_uuid": "The client_uuid field must be a UUID."})

	task := addTask(t, s.db, 34, "Design")
	theirs := s.draft("Website")
	theirs.Project.AccountId, theirs.Project.ClientUuid = 34, uuidText(uuidOne)
	theirs.Project.ContactId = addContact(t, s.db, Contact{AccountId: 34, Name: "Northwind"}).Id
	theirs.Tasks = []ProjectTaskInput{{TaskId: task.Id}}
	st.Reject(t, s.create(theirs).Id, project.Id)
}

//
// TestCreateProject03 - a project that is refused, or that fails in the middle, leaves nothing behind. The contact
// stays a plain contact.
//
func TestCreateProject03(t *testing.T) {
	s := newProjectTest(t)
	draft := s.draft("Website")
	draft.Tasks = []ProjectTaskInput{{TaskId: s.design.Id}, {TaskId: 9999}}
	_, err := s.db.CreateProject(&draft)
	expectProblem(t, err, map[string]string{"tasks.1.task_id": "Task not found."})

	failWrites(t, s.db, "INSERT ON project_members")
	draft = s.draft("Website")
	draft.Members = []ProjectMemberInput{{UserId: s.owner.Id, RateCents: cents(1)}}
	created, err := s.db.CreateProject(&draft)
	st.Reject(t, err, nil)
	st.Expect(t, created, false)

	for _, table := range []string{"projects", "project_tasks", "project_members"} {
		count := 0
		st.Expect(t, s.db.New().Table(table).Count(&count).Error, nil)
		st.Expect(t, count, 0)
	}

	st.Expect(t, loadContact(t, s.db, s.acme.Id), s.acme)
}

//
// TestCreateProject04 - a name is used once among the active projects of a client, in any letter case. Two requests
// that arrive together cannot both pass.
//
func TestCreateProject04(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Étude"))

	try := func(name string, contactId uint) error {
		draft := s.draft(name)
		draft.Project.ContactId = contactId
		_, err := s.db.CreateProject(&draft)

		return err
	}

	taken := map[string]string{"name": "This client already has an active project with this name."}
	expectProblem(t, try("éTUDE ", s.acme.Id), taken)
	st.Expect(t, try("Étude", addContact(t, s.db, Contact{Name: "Northwind"}).Id), nil)
	st.Assert(t, s.db.ArchiveProject(33, project.Id), nil)
	st.Expect(t, try("Étude", s.acme.Id), nil)

	errs := [6]error{}
	group := sync.WaitGroup{}

	for key := range errs {
		group.Add(1)

		go func() {
			defer group.Done()
			errs[key] = try("Together", s.acme.Id)
		}()
	}

	group.Wait()
	saved := 0

	for _, err := range errs {
		if err == nil {
			saved++
		} else {
			expectProblem(t, err, taken)
		}
	}

	st.Expect(t, saved, 1)
}

//
// TestCreateProject05 - which contact can be the client, and a business in which no task is a default.
//
func TestCreateProject05(t *testing.T) {
	s := newProjectTest(t)
	archivedAt := time.Now()

	try := func(contactId uint) error {
		draft := s.draft("Website")
		draft.Project.ContactId = contactId
		_, err := s.db.CreateProject(&draft)

		return err
	}

	expectProblem(t, try(0), map[string]string{"client_id": "Choose a client."})
	expectProblem(t, try(9999), map[string]string{"client_id": "Client not found."})
	expectProblem(t, try(addContact(t, s.db, Contact{AccountId: 34, Name: "Northwind"}).Id), map[string]string{"client_id": "Client not found."})
	expectProblem(t, try(addContact(t, s.db, Contact{Name: "Brightside", IsClient: true, ArchivedAt: &archivedAt}).Id), map[string]string{"client_id": "This client is archived. Restore it first."})

	st.Assert(t, s.db.ArchiveTask(33, s.design.Id), nil)
	st.Assert(t, s.db.ArchiveTask(33, s.meetings.Id), nil)
	expectProblem(t, try(s.acme.Id), map[string]string{"tasks": "Pick at least one task."})
}

//
// TestUpdateProject01 - a project that is sent back as it is writes nothing, and each list that is not sent stays.
//
func TestUpdateProject01(t *testing.T) {
	s := newProjectTest(t)
	draft := s.draft("Website")
	draft.Members = []ProjectMemberInput{{UserId: s.owner.Id, RateCents: cents(0)}}
	project := s.create(draft)
	s.time(project.Id, s.design.Id, nil)
	s.time(project.Id, s.meetings.Id, nil)
	st.Assert(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.design.Id, BudgetSeconds: cents(0)}}), nil)
	s.age(project.Id)
	before := s.details(project.Id)

	same := ProjectDraft{
		Project: before.Project,
		Tasks:   []ProjectTaskInput{{TaskId: s.design.Id, Billable: &before.Tasks[0].Billable, RateCents: cents(9000), BudgetSeconds: cents(0)}},
		Members: draft.Members,
	}
	st.Expect(t, s.db.UpdateProject(same), nil)
	st.Expect(t, s.details(project.Id), before)

	// Without the lists, a change touches only the field.
	same.Tasks, same.Members = nil, nil
	same.Project.Notes = "New"
	st.Expect(t, s.db.UpdateProject(same), nil)
	after := s.details(project.Id)
	st.Expect(t, justNow(after.UpdatedAt), true)
	st.Expect(t, after.Notes, "New")
	st.Expect(t, after.Tasks, before.Tasks)
	st.Expect(t, after.RemovedTasks, before.RemovedTasks)
	st.Expect(t, after.Members, before.Members)
}

//
// TestUpdateProject02 - what is no setting cannot be changed, and an amount that stops to apply is kept.
//
func TestUpdateProject02(t *testing.T) {
	s := newProjectTest(t)
	draft := s.draft("Website")
	draft.Project.CreatedById, draft.Project.ClientUuid = s.owner.Id, uuidText(uuidOne)
	before := s.create(draft)

	now := time.Now()
	change := s.draft("Website")
	change.Project.Id = before.Id
	change.Project.ArchivedAt, change.Project.CreatedById, change.Project.InvoicePoNumber = &now, 7, "PO 1"
	change.Project.Type, change.Project.BillBy, change.Project.FeeCents = ProjectFixedFee, BillByTask, 500000
	st.Expect(t, s.db.UpdateProject(change), nil)

	after := s.details(before.Id)
	st.Expect(t, after.ArchivedAt == nil, true)
	st.Expect(t, after.CreatedById, s.owner.Id)
	st.Expect(t, after.InvoicePoNumber, "")
	st.Expect(t, *after.ClientUuid, uuidOne)
	st.Expect(t, after.Type, ProjectFixedFee)
	st.Expect(t, after.BillBy, BillByTask)
	st.Expect(t, after.RateCents, int64(11000))
	st.Expect(t, after.FeeCents, int64(500000))
	st.Expect(t, after.Tasks[0].RateCents, int64(9000))

	change.Project.AccountId = 34
	expectRefusal(t, s.db.UpdateProject(change), 404, "not_found")
}

//
// TestUpdateProject03 - a change that is refused or fails on its last part saves nothing of the rest.
//
func TestUpdateProject03(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	before := s.details(project.Id)

	change := s.draft("New name")
	change.Project.Id = project.Id
	change.Project.ContactId = addContact(t, s.db, Contact{Name: "Northwind"}).Id
	change.Tasks = []ProjectTaskInput{{TaskId: s.writing.Id}, {TaskId: 9999}}
	change.Members = []ProjectMemberInput{{UserId: 9999}}
	expectProblem(t, s.db.UpdateProject(change), map[string]string{"tasks.1.task_id": "Task not found.", "members.0.user_id": "Person not found."})
	st.Expect(t, s.details(project.Id), before)

	change.Tasks, change.Members = []ProjectTaskInput{{TaskId: s.writing.Id}}, nil
	failWrites(t, s.db, "UPDATE ON projects")
	st.Reject(t, s.db.UpdateProject(change), nil)
	st.Expect(t, s.details(project.Id), before)
	st.Expect(t, loadContact(t, s.db, change.Project.ContactId).IsClient, false)
}

//
// TestUpdateProject04 - a project can move to another client while nothing is invoiced. That contact becomes a client.
//
func TestUpdateProject04(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	northwind := addContact(t, s.db, Contact{Name: "Northwind"})
	entry := s.time(project.Id, s.design.Id, nil)

	change := s.draft("Website")
	change.Project.Id, change.Project.ContactId = project.Id, northwind.Id
	st.Expect(t, s.db.UpdateProject(change), nil)
	st.Expect(t, s.details(project.Id).Client.Name, "Northwind")
	st.Expect(t, loadContact(t, s.db, northwind.Id).IsClient, true)

	st.Assert(t, s.db.New().Model(&entry).UpdateColumn("invoice_id", 8).Error, nil)
	change.Project.ContactId = s.acme.Id
	err := s.db.UpdateProject(change)
	expectRefusal(t, err, 409, "has_invoices")
	st.Expect(t, err.Error(), "This project has invoices, so its client cannot change.")
	st.Expect(t, err.(*apperr.Error).Details, map[string]interface{}{"time_entries": 1, "invoiced_entries": 1, "invoices": 0})

	// A field that is wrong comes first.
	change.Project.Name = ""
	expectProblem(t, s.db.UpdateProject(change), map[string]string{"name": "Give the project a name."})

	// The client was archived after the project was made, and the project can still change.
	st.Assert(t, s.db.New().Model(&Contact{}).Where("ContactsId = ?", northwind.Id).UpdateColumn("archived_at", time.Now()).Error, nil)
	change.Project.ContactId, change.Project.Name = northwind.Id, "Renamed"
	st.Expect(t, s.db.UpdateProject(change), nil)
}

//
// TestUpdateProject05 - each cell of the type table, and no change of a project touches an entry it has.
//
func TestUpdateProject05(t *testing.T) {
	s := newProjectTest(t)
	types := []string{ProjectTimeMaterials, ProjectFixedFee, ProjectNonBillable}

	for _, from := range types {
		for _, to := range types {
			for _, state := range []string{"no time", "time", "invoiced"} {
				if from == to || (from == ProjectNonBillable && state == "invoiced") {
					continue
				}

				name := from + " to " + to + " with " + state
				draft := s.draft(name)
				draft.Project.Type, draft.Project.BillBy = from, BillByNone
				project := s.create(draft)
				entry := TimeEntry{}

				if state != "no time" {
					entry = s.time(project.Id, s.design.Id, func(e *TimeEntry) {
						if state == "invoiced" {
							e.InvoiceId = 8
						}
					})
				}

				draft.Project.Id, draft.Project.Type = project.Id, to
				draft.Tasks = []ProjectTaskInput{{TaskId: s.design.Id, Billable: new(bool), RateCents: cents(1)}}
				err := s.db.UpdateProject(draft)

				if to == ProjectNonBillable && state == "invoiced" {
					expectRefusal(t, err, 409, "has_invoices")
					st.Expect(t, err.Error(), "This project has invoices, so it cannot become non-billable.")
					st.Expect(t, s.details(project.Id).Type, from)
				} else if err != nil || s.details(project.Id).Type != to {
					t.Errorf("%s: %v", name, err)
				}

				if state != "no time" {
					after := TimeEntry{}
					st.Assert(t, s.db.New().First(&after, entry.Id).Error, nil)
					st.Expect(t, after, entry)
				}
			}
		}
	}
}

//
// TestArchiveProject01 - archive and restore change the archive date and nothing else, and the second time nothing at
// all. An archived project cannot be changed.
//
func TestArchiveProject01(t *testing.T) {
	s := newProjectTest(t)
	draft := s.draft("Website")
	draft.Members = []ProjectMemberInput{{UserId: s.owner.Id, RateCents: cents(0)}}
	project := s.create(draft)
	s.time(project.Id, s.design.Id, nil)
	before := s.details(project.Id)

	// twice runs an action two times and returns the project, which the second time must not change.
	twice := func(action func(accountId uint, id uint) error) ProjectDetails {
		s.age(project.Id)
		st.Expect(t, action(33, project.Id), nil)
		first := s.details(project.Id)
		st.Expect(t, justNow(first.UpdatedAt), true)
		st.Expect(t, action(33, project.Id), nil)
		st.Expect(t, s.details(project.Id), first)

		return first
	}

	archived := twice(s.db.ArchiveProject)
	st.Assert(t, archived.ArchivedAt != nil, true)
	st.Expect(t, justNow(*archived.ArchivedAt), true)

	change := s.draft("New")
	change.Project.Id = project.Id

	for _, err := range []error{
		s.db.UpdateProject(change),
		s.db.UpdateProjectTasks(33, project.Id, nil),
		s.db.UpdateProjectMembers(33, project.Id, nil),
		s.db.CheckTrackable(33, project.Id, s.design.Id),
	} {
		expectRefusal(t, err, 409, "project_archived")
		st.Expect(t, err.Error(), "This project is archived. Restore it first.")
	}

	restored := twice(s.db.RestoreProject)
	restored.UpdatedAt = before.UpdatedAt
	st.Expect(t, restored, before)

	for _, action := range []func(accountId uint, id uint) error{s.db.ArchiveProject, s.db.RestoreProject, s.db.DeleteProjectByAccountAndId} {
		expectRefusal(t, action(34, project.Id), 404, "not_found")
	}
}

//
// TestArchiveProject02 - anybody's running timer stops it.
//
func TestArchiveProject02(t *testing.T) {
	s := newProjectTest(t)
	sam := s.person("sam")
	project := s.create(s.draft("Website"))
	timer := s.timer(project.Id, s.design.Id, sam.Id)

	err := s.db.ArchiveProject(33, project.Id)
	expectRefusal(t, err, 409, "timer_running")
	st.Expect(t, err.Error(), "A timer is running on this project. Stop it first.")
	st.Expect(t, err.(*apperr.Error).Details, map[string]interface{}{
		"timers": []TimerRef{{TimeEntryId: timer.Id, User: UserRef{Id: sam.Id, Name: "sam Test"}, Date: "2027-03-02"}},
	})
	st.Expect(t, s.details(project.Id).ArchivedAt == nil, true)
}

//
// TestRestoreProject01 - it stays archived while its client is, and while another active project has its name.
//
func TestRestoreProject01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	st.Assert(t, s.db.ArchiveProject(33, project.Id), nil)
	st.Assert(t, s.db.ArchiveClient(33, s.acme.Id), nil)

	err := s.db.RestoreProject(33, project.Id)
	expectRefusal(t, err, 409, "client_archived")
	st.Expect(t, err.Error(), "Restore the client Acme Studio first.")

	st.Assert(t, s.db.RestoreClient(33, s.acme.Id), nil)
	second := s.create(s.draft("WEBSITE"))
	err = s.db.RestoreProject(33, project.Id)
	expectRefusal(t, err, 409, "duplicate")
	st.Expect(t, err.Error(), "This client already has an active project with this name. Rename it first.")
	st.Expect(t, s.details(project.Id).ArchivedAt != nil, true)

	st.Assert(t, s.db.ArchiveProject(33, second.Id), nil)
	st.Expect(t, s.db.RestoreProject(33, project.Id), nil)
}

//
// TestDuplicateProject01 - the settings, the active tasks and the people who are still there go along. Time, dates, the
// PO number and what was removed do not.
//
func TestDuplicateProject01(t *testing.T) {
	s := newProjectTest(t)
	sam, kim := s.person("sam"), s.person("kim")
	old := addTask(t, s.db, 33, "Old")

	draft := s.draft("Website")
	draft.Project.Code, draft.Project.Notes, draft.Project.StartsOn, draft.Project.EndsOn = "WEB", "Notes", "2027-01-11", "2027-02-11"
	draft.Project.Type, draft.Project.FeeCents, draft.Project.BillBy = ProjectFixedFee, 500000, BillByTask
	draft.Project.BudgetBy, draft.Project.BudgetCents, draft.Project.BudgetSeconds = BudgetByProjectFees, 7, 8
	draft.Project.BudgetIsMonthly, draft.Project.BudgetIncludesNonBillable, draft.Project.BudgetIncludesExpenses = true, false, true
	draft.Project.BudgetAlertEnabled, draft.Project.BudgetAlertPercent = true, 50
	draft.Project.CreatedById, draft.Project.ClientUuid = s.owner.Id, uuidText(uuidOne)
	draft.Tasks = []ProjectTaskInput{
		{TaskId: s.design.Id, Billable: new(bool), RateCents: cents(1), BudgetSeconds: cents(0), BudgetCents: cents(3)},
		{TaskId: s.meetings.Id},
		{TaskId: old.Id},
	}
	draft.Members = []ProjectMemberInput{{UserId: sam.Id, RateCents: cents(0), BudgetSeconds: cents(5)}, {UserId: kim.Id, RateCents: cents(1)}}
	project := s.create(draft)
	st.Assert(t, s.db.New().Model(&Project{}).Where("id = ?", project.Id).UpdateColumn("invoice_po_number", "PO 1").Error, nil)

	// Meetings is removed with time, Old is archived in the business, and Kim has left.
	s.time(project.Id, s.meetings.Id, nil)
	st.Assert(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.design.Id, BudgetSeconds: cents(0), BudgetCents: cents(3)}, {TaskId: old.Id}}), nil)
	st.Assert(t, s.db.ArchiveTask(33, old.Id), nil)
	st.Assert(t, s.db.ArchiveMember(33, kim.Id), nil)
	st.Assert(t, s.db.ArchiveProject(33, project.Id), nil)
	before := s.details(project.Id)

	copied, created, err := s.db.DuplicateProject(33, project.Id, ProjectCopy{UserId: sam.Id, ClientUuid: uuidText(uuidTwo)})
	st.Assert(t, err, nil)
	st.Expect(t, created, true)
	after := s.details(copied.Id)
	st.Expect(t, after.Tasks, []ProjectTaskDetails{
		{TaskId: s.design.Id, Name: "Design", RateCents: 1, BudgetSeconds: cents(0), BudgetCents: cents(3), IsActive: true},
	})
	st.Expect(t, after.RemovedTasks, []TaskRef{})
	st.Expect(t, after.Members, []ProjectMemberDetails{{UserId: sam.Id, Name: "sam Test", RateCents: cents(0), BudgetSeconds: cents(5)}})
	st.Expect(t, after.Use, ProjectUse{})
	st.Expect(t, after.Name, "Website (copy)")
	st.Expect(t, after.CreatedById, sam.Id)
	st.Expect(t, *after.ClientUuid, uuidTwo)
	st.Expect(t, after.StartsOn.IsZero() && after.EndsOn.IsZero() && after.InvoicePoNumber == "" && after.ArchivedAt == nil, true)
	st.Expect(t, justNow(after.CreatedAt), true)
	st.Expect(t, after.changesFrom(before.Project), map[string]interface{}{"name": "Website (copy)", "starts_on": day.Day(""), "ends_on": day.Day("")})
	st.Expect(t, s.details(project.Id), before)

	// The same client_uuid gives the first copy.
	again, created, err := s.db.DuplicateProject(33, project.Id, ProjectCopy{ClientUuid: uuidText(uuidTwo)})
	st.Expect(t, err, nil)
	st.Expect(t, created, false)
	st.Expect(t, again.Id, copied.Id)

	// With no active task left, the copy gets the default tasks.
	st.Assert(t, s.db.New().Model(&Task{}).Where("id = ?", s.design.Id).UpdateColumn("archived_at", time.Now()).Error, nil)
	copied, _, err = s.db.DuplicateProject(33, project.Id, ProjectCopy{})
	st.Assert(t, err, nil)
	tasks := s.details(copied.Id).Tasks
	st.Assert(t, len(tasks), 1)
	st.Expect(t, tasks[0].Name, "Meetings")
}

//
// TestDuplicateProject02 - the name and the client that were asked for, and the client who is archived or not there.
//
func TestDuplicateProject02(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	northwind := addContact(t, s.db, Contact{Name: "Northwind"})

	duplicate := func(wanted ProjectCopy) (Project, error) {
		project, _, err := s.db.DuplicateProject(33, project.Id, wanted)
		return project, err
	}

	// Another client has no project of this name, and still it is a copy.
	copied, err := duplicate(ProjectCopy{ContactId: &northwind.Id})
	st.Expect(t, err, nil)
	st.Expect(t, copied.Name, "Website (copy)")
	st.Expect(t, copied.ContactId, northwind.Id)
	st.Expect(t, loadContact(t, s.db, northwind.Id).IsClient, true)

	copied, err = duplicate(ProjectCopy{Name: " Website 2028 "})
	st.Expect(t, err, nil)
	st.Expect(t, copied.Name, "Website 2028")
	st.Expect(t, copied.ContactId, s.acme.Id)

	_, err = duplicate(ProjectCopy{Name: "website 2028"})
	expectProblem(t, err, map[string]string{"name": "This client already has an active project with this name."})
	_, err = duplicate(ProjectCopy{ContactId: new(uint)})
	expectProblem(t, err, map[string]string{"client_id": "Choose a client."})
	theirs := addContact(t, s.db, Contact{AccountId: 34, Name: "Theirs"})
	_, err = duplicate(ProjectCopy{ContactId: &theirs.Id})
	expectProblem(t, err, map[string]string{"client_id": "Client not found."})
	_, _, err = s.db.DuplicateProject(34, project.Id, ProjectCopy{})
	expectRefusal(t, err, 404, "not_found")

	archivedAt := time.Now()
	gone := addContact(t, s.db, Contact{FirstName: "Kim", LastName: "Reed", IsClient: true, ArchivedAt: &archivedAt})
	_, err = duplicate(ProjectCopy{ContactId: &gone.Id})
	expectRefusal(t, err, 409, "client_archived")
	st.Expect(t, err.Error(), "Restore the client Kim Reed first.")
}

//
// TestCopyName01 - the first free number, and a long name that is cut by letters and not by bytes.
//
func TestCopyName01(t *testing.T) {
	taken := map[string]bool{"website (copy)": true, "website (copy 2)": true}
	st.Expect(t, copyName("Website", map[string]bool{}), "Website (copy)")
	st.Expect(t, copyName("Website", taken), "Website (copy 3)")

	long := strings.Repeat("é", 100)
	name := copyName(long, map[string]bool{})
	st.Expect(t, name, strings.Repeat("é", 93)+" (copy)")
	st.Expect(t, copyName(long, map[string]bool{name: true}), strings.Repeat("é", 91)+" (copy 2)")
}

//
// TestDeleteProjectByAccountAndId01 - a project goes with its rows in the other tables, and keeps the client and the
// tasks. Time stops it, unless it was deleted, and is never deleted itself.
//
func TestDeleteProjectByAccountAndId01(t *testing.T) {
	s := newProjectTest(t)
	draft := s.draft("Website")
	draft.Members = []ProjectMemberInput{{UserId: s.owner.Id, RateCents: cents(0)}}
	project := s.create(draft)
	other := s.create(s.draft("Other"))
	entry := s.time(project.Id, s.design.Id, nil)

	err := s.db.DeleteProjectByAccountAndId(33, project.Id)
	expectRefusal(t, err, 409, "in_use")
	st.Expect(t, err.Error(), "This project has tracked time or invoices, so it can only be archived.")
	st.Expect(t, err.(*apperr.Error).Details, map[string]interface{}{"time_entries": 1, "invoices": 0})
	st.Expect(t, s.rows(project.Id), "[1 2 1 1]")

	st.Assert(t, s.db.New().Delete(&entry).Error, nil)
	st.Expect(t, s.db.DeleteProjectByAccountAndId(33, project.Id), nil)
	st.Expect(t, s.rows(project.Id), "[0 0 0 1]")
	st.Expect(t, s.rows(other.Id), "[1 2 0 0]")
	st.Expect(t, loadContact(t, s.db, s.acme.Id).IsClient, true)
	st.Expect(t, taskNames(t, s.db, 33), "Design, Meetings, Writing")
	expectRefusal(t, s.db.DeleteProjectByAccountAndId(33, project.Id), 404, "not_found")
}

//
// TestCheckTrackable01 - each answer to "may somebody track here?".
//
func TestCheckTrackable01(t *testing.T) {
	s := newProjectTest(t)
	project, old, theirs := s.create(s.draft("Website")), s.create(s.draft("Old")), s.project34("Theirs")
	st.Assert(t, s.db.ArchiveProject(33, old.Id), nil)

	st.Expect(t, s.db.CheckTrackable(33, project.Id, s.design.Id), nil)
	expectProblem(t, s.db.CheckTrackable(33, 9999, s.design.Id), map[string]string{"project_id": "Project not found."})
	expectProblem(t, s.db.CheckTrackable(33, theirs.Id, s.design.Id), map[string]string{"project_id": "Project not found."})
	expectRefusal(t, s.db.CheckTrackable(33, old.Id, 9999), 409, "project_archived")
	expectProblem(t, s.db.CheckTrackable(33, project.Id, 9999), map[string]string{"task_id": "Task not found."})

	err := s.db.CheckTrackable(33, project.Id, s.writing.Id)
	expectRefusal(t, err, 422, "task_not_on_project")
	st.Expect(t, err.Error(), "This task is not on this project.")

	st.Assert(t, s.db.ArchiveTask(33, s.design.Id), nil)
	err = s.db.CheckTrackable(33, project.Id, s.design.Id)
	expectRefusal(t, err, 409, "task_archived")
	st.Expect(t, err.Error(), "This task is archived. Restore it first.")
}

// queryCounter counts the statements that GORM runs.
type queryCounter struct {
	count int
}

//
// Print is called by GORM for each statement.
//
func (q *queryCounter) Print(values ...interface{}) {
	q.count++
}

//
// TestQueryProjects01 - the figures of a row: the size of each kind of budget, the active tasks and the time of the
// month. A page of many projects runs as many statements as a page of one.
//
func TestQueryProjects01(t *testing.T) {
	s := newProjectTest(t)
	sam := s.person("sam")
	query := ProjectQuery{Status: "active", Today: "2027-02-28", Order: "projects.id", Sort: "ASC", Page: 1, Limit: 50}

	// list returns the rows of a query, and the number of statements that it took.
	list := func(query ProjectQuery) ([]ProjectRow, int) {
		counter := &queryCounter{}
		s.db.DB.SetLogger(counter)
		s.db.DB.LogMode(true)
		defer s.db.DB.LogMode(false)

		rows, _, err := s.db.QueryProjects(33, query)
		st.Assert(t, err, nil)

		return rows, counter.count
	}

	_, none := list(query)
	first := s.create(s.draft("First"))
	rows, one := list(query)
	st.Expect(t, len(rows), 1)
	st.Expect(t, none > 0 && one > none, true)
	st.Expect(t, rows[0].Client, ClientRef{Id: s.acme.Id, Name: "Acme Studio"})

	budgets := map[string]string{
		BudgetByNone:         "0 0",
		BudgetByProjectHours: "500 0",
		BudgetByProjectFees:  "0 600",
		BudgetByTaskHours:    "15 0",
		BudgetByTaskFees:     "0 70",
		BudgetByPersonHours:  "3000 0",
	}
	ids := map[uint]string{}
	no := false

	for budgetBy, size := range budgets {
		draft := s.draft(budgetBy)
		draft.Project.BudgetBy, draft.Project.BudgetSeconds, draft.Project.BudgetCents = budgetBy, 500, 600
		draft.Tasks = []ProjectTaskInput{
			{TaskId: s.design.Id, BudgetSeconds: cents(10), BudgetCents: cents(70)},
			{TaskId: s.meetings.Id, Billable: &no, BudgetSeconds: cents(5), BudgetCents: cents(7)},
			{TaskId: s.writing.Id, BudgetSeconds: cents(100), BudgetCents: cents(100)},
		}
		draft.Members = []ProjectMemberInput{{UserId: sam.Id, BudgetSeconds: cents(1000)}, {UserId: s.owner.Id, BudgetSeconds: cents(2000)}}
		ids[s.create(draft).Id] = size
	}

	// Writing does not count: it was removed, or it is archived in the business.
	for id := range ids {
		s.time(id, s.writing.Id, func(e *TimeEntry) { e.Date = "2027-01-31" })
	}

	st.Assert(t, s.db.New().Model(&ProjectTask{}).Where("task_id = ? AND project_id % 2 = 0", s.writing.Id).UpdateColumn("archived_at", time.Now()).Error, nil)
	st.Assert(t, s.db.ArchiveTask(33, s.writing.Id), nil)

	rows, many := list(query)
	st.Expect(t, len(rows), 7)
	st.Expect(t, many, one)

	for _, row := range rows[1:] {
		st.Expect(t, fmt.Sprint(row.BudgetSize.Seconds, row.BudgetSize.Cents), ids[row.Id])
		st.Expect(t, row.ActiveTaskCount, 2)
		st.Expect(t, row.MonthSeconds, int64(0))
	}

	// The whole month counts, from its first to its last day, whoever tracked it and billable or not.
	for _, date := range []day.Day{"2027-01-31", "2027-02-01", "2027-02-28", "2027-03-01"} {
		s.time(first.Id, s.design.Id, func(e *TimeEntry) {
			e.Date, e.Seconds, e.RoundedSeconds, e.Billable = date, 850, 900, date != "2027-02-01"
		})
	}

	deleted := s.time(first.Id, s.design.Id, func(e *TimeEntry) { e.Date = "2027-02-10" })
	st.Assert(t, s.db.New().Delete(&deleted).Error, nil)

	for today, seconds := range map[day.Day]int64{"2027-02-01": 1800, "2027-02-28": 1800, "2027-03-31": 900, "2027-04-01": 0} {
		query.Today = today
		rows, _ = list(query)
		st.Expect(t, rows[0].MonthSeconds, seconds)
	}
}

//
// TestQueryProjects02 - a budget in money of a fixed fee is the fee, unless it has an amount of its own.
//
func TestQueryProjects02(t *testing.T) {
	s := newProjectTest(t)

	for name, amount := range map[string]int64{"Fee": 0, "Own": 100} {
		draft := s.draft(name)
		draft.Project.Type, draft.Project.FeeCents = ProjectFixedFee, 500000
		draft.Project.BudgetBy, draft.Project.BudgetCents = BudgetByProjectFees, amount
		s.create(draft)
	}

	rows, count, err := s.db.QueryProjects(33, ProjectQuery{Status: "all", Today: "2027-02-01", Order: "projects.name", Sort: "ASC", Page: 1, Limit: 50})
	st.Expect(t, err, nil)
	st.Expect(t, count, 2)
	st.Expect(t, rows[0].BudgetSize.Cents, int64(500000))
	st.Expect(t, rows[1].BudgetSize.Cents, int64(100))
}

//
// TestProjectWithInvoice01 - a line for a project keeps it from a delete and from another client, also without tracked
// time. Each invoice counts once.
//
func TestProjectWithInvoice01(t *testing.T) {
	s := newInvoiceTest(t)
	line := InvoiceLineInput{Description: new("Work"), ProjectId: &s.website.Id}
	invoice := s.bill(func(i *InvoiceInput) { i.Lines = []InvoiceLineInput{line, line} })

	use, err := s.db.GetProjectUse(33, s.website.Id)
	st.Expect(t, err, nil)
	st.Expect(t, use, ProjectUse{Invoices: 1})
	use, err = s.db.GetProjectUse(34, s.website.Id)
	st.Expect(t, err, nil)
	st.Expect(t, use, ProjectUse{})

	expectRefusal(t, s.db.DeleteProjectByAccountAndId(33, s.website.Id), 409, "in_use")
	moved := ProjectDraft{Project: s.website}
	moved.Project.ContactId = addContact(t, s.db, Contact{Name: "Northwind"}).Id
	expectRefusal(t, s.db.UpdateProject(moved), 409, "has_invoices")

	st.Expect(t, s.db.DeleteInvoice(33, invoice.Id), nil)
	st.Expect(t, s.db.DeleteProjectByAccountAndId(33, s.website.Id), nil)
}

/* End File */
