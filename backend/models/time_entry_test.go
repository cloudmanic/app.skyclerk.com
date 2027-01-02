//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"cmp"
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
)

const entryUuid = "0b0f6f0e-6f0a-4f7e-9a51-3f1d2c7b8e10"

//
// asOwner is the owner as the caller.
//
func (s *projectTest) asOwner() TimeCaller {
	return TimeCaller{UserId: s.owner.Id, Role: RoleOwner}
}

//
// hours returns the body of finished time: an hour and a half on a task of a project.
//
func hours(projectId uint, taskId uint) TimeEntryInput {
	return TimeEntryInput{ProjectId: &projectId, TaskId: &taskId, Date: text("2027-03-02"), Seconds: cents(5400), Notes: text("Home page")}
}

//
// add stores time of the owner through CreateTimeEntry and reads it back.
//
func (s *projectTest) add(input TimeEntryInput) TimeEntry {
	s.t.Helper()
	entry, created, err := s.db.CreateTimeEntry(33, s.asOwner(), input)
	st.Assert(s.t, err, nil)
	st.Assert(s.t, created, true)

	return s.entry(entry.Id)
}

//
// settings stores the time settings of business 33.
//
func (s *projectTest) settings(change func(settings *TimeSettings)) {
	settings := defaultTimeSettings(33)
	change(&settings)
	st.Assert(s.t, s.db.New().Where("account_id = 33").Delete(&TimeSettings{}).Error, nil)
	st.Assert(s.t, s.db.New().Create(&settings).Error, nil)
}

//
// TestTimeEntry01 - a new entry keeps its false and 0, and GORM leaves a deleted one out by itself.
//
func TestTimeEntry01(t *testing.T) {
	db := newTaskTestDB(t)
	entry := TimeEntry{AccountId: 33, UserId: 1, ProjectId: 2, TaskId: 3, Date: "2027-03-02", Seconds: 3500, RoundedSeconds: 3600}
	st.Assert(t, db.New().Create(&entry).Error, nil)

	stored := TimeEntry{}
	st.Assert(t, db.New().First(&stored, entry.Id).Error, nil)
	st.Expect(t, string(stored.Date), "2027-03-02")
	st.Expect(t, stored.Seconds, int64(3500))
	st.Expect(t, stored.RoundedSeconds, int64(3600))
	st.Expect(t, stored.Billable, false)
	st.Expect(t, stored.BilledManually, false)
	st.Expect(t, stored.RateCents, int64(0))
	st.Expect(t, stored.InvoiceId, uint(0))
	st.Expect(t, stored.TimerStartedAt == nil, true)
	st.Expect(t, stored.DeletedAt == nil, true)

	st.Assert(t, db.New().Delete(&stored).Error, nil)

	count := 0
	st.Expect(t, db.New().Model(&TimeEntry{}).Count(&count).Error, nil)
	st.Expect(t, count, 0)
	st.Expect(t, db.New().Unscoped().Model(&TimeEntry{}).Count(&count).Error, nil)
	st.Expect(t, count, 1)
}

//
// TestTimeEntryColumns01 - a database with time and a feed from before these columns gets them, and its rows get the
// defaults.
//
func TestTimeEntryColumns01(t *testing.T) {
	path := filepath.Join(t.TempDir(), "books.db")
	t.Setenv("DB_PATH", path)

	old, err := sql.Open("sqlite3", path)
	st.Assert(t, err, nil)
	defer old.Close()

	for _, statement := range []string{
		`CREATE TABLE "time_entries" ("id" integer primary key autoincrement,"created_at" datetime NOT NULL,"updated_at" datetime NOT NULL,"deleted_at" datetime,
			"account_id" integer NOT NULL,"user_id" integer NOT NULL,"project_id" integer NOT NULL,"task_id" integer NOT NULL,"date" TEXT NOT NULL DEFAULT '',
			"seconds" bigint NOT NULL DEFAULT 0,"rounded_seconds" bigint NOT NULL DEFAULT 0,"timer_started_at" datetime,"billable" bool NOT NULL DEFAULT 0,
			"rate_cents" bigint NOT NULL DEFAULT 0,"invoice_id" integer NOT NULL DEFAULT 0,"billed_manually" bool NOT NULL DEFAULT 0)`,
		`INSERT INTO time_entries (id, created_at, updated_at, account_id, user_id, project_id, task_id, billable, rate_cents)
			VALUES (1, '2027-01-01', '2027-01-01', 33, 1, 2, 3, 1, 11000)`,
		`CREATE TABLE "activities" ("id" integer primary key autoincrement,"created_at" datetime,"updated_at" datetime,"account_id" integer NOT NULL,
			"user_id" integer NOT NULL,"action" varchar(255) NOT NULL DEFAULT 'other',"sub_action" varchar(255) NOT NULL DEFAULT 'other',"name" varchar(255) NOT NULL,
			"amount" DECIMAL(12,2) NOT NULL,"ledger_id" integer NOT NULL,"contact_id" integer NOT NULL,"label_id" integer NOT NULL,"category_id" integer NOT NULL,
			"snap_clerk_id" integer NOT NULL)`,
		`INSERT INTO activities (id, created_at, updated_at, account_id, user_id, name, amount, ledger_id, contact_id, label_id, category_id, snap_clerk_id)
			VALUES (1, '2027-01-01', '2027-01-01', 33, 1, 'Home Depot', -84.12, 912, 0, 0, 0, 0)`,
	} {
		_, err := old.Exec(statement)
		st.Assert(t, err, nil)
	}

	db, err := NewDB()
	st.Assert(t, err, nil)
	defer db.Close()

	entry, line := TimeEntry{}, Activity{}
	st.Assert(t, db.New().First(&entry, 1).Error, nil)
	st.Expect(t, entry.RateCents, int64(11000))
	st.Expect(t, entry.RateSource, "")
	st.Expect(t, entry.CostRateCents, int64(0))
	st.Expect(t, entry, TimeEntry{Id: 1, AccountId: 33, CreatedAt: entry.CreatedAt, UpdatedAt: entry.UpdatedAt, UserId: 1, ProjectId: 2, TaskId: 3,
		Billable: true, RateCents: 11000, ApprovalStatus: ApprovalUnsubmitted})
	st.Assert(t, db.New().First(&line, 1).Error, nil)
	st.Expect(t, line.LedgerId, uint(912))
	st.Expect(t, line.ProjectId, uint(0))
	st.Expect(t, db.New().Dialect().HasIndex("activities", "idx_activities_project_id"), true)
}

//
// TestFindTimers01 - only timers that run, in this business, that were not deleted. Somebody whose login is gone
// still has a timer.
//
func TestFindTimers01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	sam := addPerson(t, s.db, "sam")

	s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.Date = "2027-03-01" })
	deleted := s.timer(project.Id, s.design.Id, sam.Id)
	st.Assert(t, s.db.New().Delete(&deleted).Error, nil)
	first := s.timer(project.Id, s.design.Id, sam.Id)
	second := s.timer(project.Id, s.meetings.Id, 9999)
	s.time(project.Id, s.design.Id, func(e *TimeEntry) {
		now := time.Now()
		e.AccountId, e.TimerStartedAt = 34, &now
	})

	timers, err := findTimers(s.db, 33, "e.project_id = ?", project.Id)
	st.Expect(t, err, nil)
	st.Expect(t, timerRefs(timers), []TimerRef{
		{TimeEntryId: first.Id, User: UserRef{Id: sam.Id, Name: "sam Test"}, Date: "2027-03-02"},
		{TimeEntryId: second.Id, User: UserRef{Id: 9999}, Date: "2027-03-02"},
	})

	timers, err = findTimers(s.db, 33, "e.task_id = ?", s.writing.Id)
	st.Expect(t, err, nil)
	st.Expect(t, timerRefs(timers), []TimerRef{})
}

//
// TestTimeEntryUserIndex01 - the newest entries of one person come straight out of the index, without a sort.
//
func TestTimeEntryUserIndex01(t *testing.T) {
	db := newTaskTestDB(t)
	columns := []struct{ Name string }{}
	st.Assert(t, db.New().Raw("SELECT name FROM pragma_index_info('idx_time_entries_account_user') ORDER BY seqno").Scan(&columns).Error, nil)
	st.Expect(t, columns, []struct{ Name string }{{"account_id"}, {"user_id"}, {"id"}})

	plan := []struct{ Detail string }{}
	sql := "EXPLAIN QUERY PLAN SELECT project_id FROM time_entries WHERE account_id = 33 AND user_id = 1 AND deleted_at IS NULL ORDER BY id DESC LIMIT 200"
	st.Assert(t, db.New().Raw(sql).Scan(&plan).Error, nil)
	st.Assert(t, len(plan), 1)
	st.Expect(t, strings.Contains(plan[0].Detail, "idx_time_entries_account_user (account_id=? AND user_id=?)"), true)
}

//
// TestTimeEntryIndexes01 - the columns of each index are in the order that its queries need.
//
func TestTimeEntryIndexes01(t *testing.T) {
	db := newTaskTestDB(t)

	for name, columns := range map[string]string{
		"idx_time_entries_client_uuid":  "account_id client_uuid",
		"idx_time_entries_user_date":    "account_id user_id date",
		"idx_time_entries_project_date": "account_id project_id date",
		"idx_time_entries_account_date": "account_id date",
		"idx_time_entries_updated":      "account_id updated_at",
		"idx_time_entries_invoice_line": "invoice_line_id",
		"idx_time_entries_one_timer":    "account_id user_id",
	} {
		found := []string{}
		rows := []struct{ Name string }{}
		st.Assert(t, db.New().Raw("SELECT name FROM pragma_index_info('"+name+"') ORDER BY seqno").Scan(&rows).Error, nil)

		for _, row := range rows {
			found = append(found, row.Name)
		}

		st.Expect(t, strings.Join(found, " "), columns)
	}

	unique := []struct{ Name string }{}
	st.Assert(t, db.New().Raw(`SELECT name FROM pragma_index_list('time_entries') WHERE "unique" = 1 ORDER BY name`).Scan(&unique).Error, nil)
	st.Expect(t, unique, []struct{ Name string }{{"idx_time_entries_client_uuid"}, {"idx_time_entries_one_timer"}})
}

//
// TestOneTimerIndex01 - the database itself refuses a second timer of a person in a business. A timer that stopped or was
// deleted does not count, and neither does one of somebody else or in another business.
//
func TestOneTimerIndex01(t *testing.T) {
	db := newTaskTestDB(t)
	now := time.Now()

	// put stores a row past every function that would stop the other timer.
	put := func(accountId uint, userId uint, startedAt *time.Time, deletedAt *time.Time) error {
		return db.New().Create(&TimeEntry{AccountId: accountId, UserId: userId, ProjectId: 2, TaskId: 3, Date: "2027-03-02",
			TimerStartedAt: startedAt, DeletedAt: deletedAt}).Error
	}

	st.Expect(t, put(33, 1, &now, &now), nil)
	st.Expect(t, put(33, 1, nil, nil), nil)
	st.Expect(t, put(33, 1, &now, nil), nil)
	st.Expect(t, put(33, 1, nil, nil), nil)
	st.Expect(t, put(33, 1, &now, &now), nil)
	st.Expect(t, put(33, 2, &now, nil), nil)
	st.Expect(t, put(34, 1, &now, nil), nil)

	err := put(33, 1, &now, nil)
	st.Expect(t, isSecondTimer(err), true)
	st.Expect(t, IsDuplicateClientUuid(err), false)
	st.Expect(t, isSecondTimer(nil), false)
	st.Expect(t, isSecondTimer(errors.New("time_entries.account_id, time_entries.user_id")), false)

	// A stopped entry cannot start again beside it, and deleting the timer makes place.
	stopped, timer := TimeEntry{}, TimeEntry{}
	st.Assert(t, db.New().Where("account_id = 33 AND user_id = 1 AND timer_started_at IS NULL").First(&stopped).Error, nil)
	st.Expect(t, isSecondTimer(db.New().Model(&stopped).Update("timer_started_at", now).Error), true)
	st.Assert(t, db.New().Where("account_id = 33 AND user_id = 1 AND timer_started_at IS NOT NULL").First(&timer).Error, nil)
	st.Assert(t, db.New().Delete(&timer).Error, nil)
	st.Expect(t, db.New().Model(&stopped).Update("timer_started_at", now).Error, nil)

	// The other unique index is not mistaken for this one.
	uuid := entryUuid
	first := TimeEntry{AccountId: 33, UserId: 1, ProjectId: 2, TaskId: 3, Date: "2027-03-02", ClientUuid: &uuid}
	again := first
	st.Assert(t, db.New().Create(&first).Error, nil)
	err = db.New().Create(&again).Error
	st.Expect(t, IsDuplicateClientUuid(err), true)
	st.Expect(t, isSecondTimer(err), false)
}

//
// TestOneTimerIndex02 - a database that has time already gets the index, at every start again. One in which somebody has
// two timers does not start, because their hours would count twice.
//
func TestOneTimerIndex02(t *testing.T) {
	t.Setenv("DB_PATH", filepath.Join(t.TempDir(), "books.db"))
	db, err := NewDB()
	st.Assert(t, err, nil)
	defer db.Close()
	st.Assert(t, db.New().Exec("DROP INDEX idx_time_entries_one_timer").Error, nil)
	now := time.Now()

	for _, row := range []TimeEntry{{UserId: 1}, {UserId: 1}, {UserId: 1, TimerStartedAt: &now}, {UserId: 1, TimerStartedAt: &now, DeletedAt: &now}, {UserId: 2, TimerStartedAt: &now}} {
		row.AccountId, row.ProjectId, row.TaskId, row.Date = 33, 2, 3, "2027-03-02"
		st.Assert(t, db.New().Create(&row).Error, nil)
	}

	for range 2 {
		again, err := NewDB()
		st.Assert(t, err, nil)
		st.Expect(t, again.New().Dialect().HasIndex("time_entries", "idx_time_entries_one_timer"), true)
		st.Assert(t, again.Close(), nil)
	}

	st.Assert(t, db.New().Exec("DROP INDEX idx_time_entries_one_timer").Error, nil)
	st.Assert(t, db.New().Model(&TimeEntry{}).Where("id = 1").Update("timer_started_at", now).Error, nil)
	_, err = NewDB()
	st.Reject(t, err, nil)
}

//
// TestLockOf01 - each reason has its code, its sentence and what each person may still do.
//
func TestLockOf01(t *testing.T) {
	now := time.Now()

	for _, row := range []struct {
		change          func(entry *TimeEntry, project *Project, task *Task, settings *TimeSettings)
		code            string
		reason          string
		manager, member string
	}{
		{func(e *TimeEntry, p *Project, k *Task, s *TimeSettings) {}, "", "", "all", "all"},
		{func(e *TimeEntry, p *Project, k *Task, s *TimeSettings) { e.InvoiceId = 31 }, "invoiced", "This time has been invoiced.", "none", "none"},
		{func(e *TimeEntry, p *Project, k *Task, s *TimeSettings) { e.BilledManually = true }, "billed_by_hand", "This time is marked as billed.", "limited", "none"},
		{func(e *TimeEntry, p *Project, k *Task, s *TimeSettings) { e.ApprovalStatus = ApprovalApproved }, "approved", "This time has been approved.", "limited", "none"},
		{func(e *TimeEntry, p *Project, k *Task, s *TimeSettings) { e.ApprovalStatus = ApprovalSubmitted }, "", "", "all", "all"},
		{func(e *TimeEntry, p *Project, k *Task, s *TimeSettings) { s.LockDate = "2027-03-02" }, "closed_period", "Time up to Mar 2, 2027 is closed.", "limited", "none"},
		{func(e *TimeEntry, p *Project, k *Task, s *TimeSettings) { s.LockDate = "2027-03-01" }, "", "", "all", "all"},
		{func(e *TimeEntry, p *Project, k *Task, s *TimeSettings) { p.ArchivedAt = &now }, "project_archived", "Website refresh is archived.", "limited", "none"},
		{func(e *TimeEntry, p *Project, k *Task, s *TimeSettings) { k.ArchivedAt = &now }, "task_archived", "Design is archived.", "limited", "none"},
		{func(e *TimeEntry, p *Project, k *Task, s *TimeSettings) { e.TimerStartedAt = &now }, "", "", "all", "all"},
		{func(e *TimeEntry, p *Project, k *Task, s *TimeSettings) { e.DeletedAt = &now }, "", "", "none", "none"},
	} {
		entry, project, task, settings := TimeEntry{UserId: 7, Date: "2027-03-02", ApprovalStatus: ApprovalUnsubmitted}, Project{Name: "Website refresh"}, Task{Name: "Design"}, TimeSettings{}
		row.change(&entry, &project, &task, &settings)

		// Managers reach the time of everybody. A role that is not known gets what a member gets.
		for _, who := range []struct {
			userId uint
			role   string
			level  string
		}{
			{1, RoleOwner, row.manager}, {1, RoleAdmin, row.manager}, {7, RoleOwner, row.manager},
			{7, RoleMember, row.member}, {7, "", row.member}, {8, RoleMember, "none"}, {8, "", "none"},
		} {
			lock := LockOf(entry, project, task, settings, who.userId, who.role)
			st.Expect(t, lock, TimeLock{Code: row.code, Reason: row.reason, EditLevel: who.level})
			st.Expect(t, lock.IsLocked(), len(row.code) > 0)
		}
	}
}

//
// TestLockOf02 - with more than one reason, the first of the table counts. Each round takes the first one away.
//
func TestLockOf02(t *testing.T) {
	now := time.Now()
	entry := TimeEntry{UserId: 7, Date: "2027-03-02", InvoiceId: 31, BilledManually: true, ApprovalStatus: ApprovalApproved}
	project, task, settings := Project{ArchivedAt: &now}, Task{ArchivedAt: &now}, TimeSettings{LockDate: "2027-03-02"}

	for _, round := range []struct {
		code string
		free func()
	}{
		{LockInvoiced, func() { entry.InvoiceId = 0 }},
		{LockBilledByHand, func() { entry.BilledManually = false }},
		{LockApproved, func() { entry.ApprovalStatus = ApprovalUnsubmitted }},
		{LockClosedPeriod, func() { settings.LockDate = "" }},
		{LockProjectArchived, func() { project.ArchivedAt = nil }},
		{LockTaskArchived, func() { task.ArchivedAt = nil }},
		{"", func() {}},
	} {
		st.Expect(t, LockOf(entry, project, task, settings, 7, RoleOwner).Code, round.code)
		round.free()
	}
}

//
// TestRunningSeconds01 - whole seconds since the start. Together with the stored time it never passes a day, and a
// clock that was set back gives 0.
//
func TestRunningSeconds01(t *testing.T) {
	start := time.Date(2027, 3, 2, 9, 0, 0, 0, time.UTC)
	st.Expect(t, TimeEntry{Seconds: 60}.RunningSeconds(start), int64(0))

	for _, row := range []struct {
		stored  int64
		after   time.Duration
		running int64
	}{
		{0, 0, 0},
		{0, 1999 * time.Millisecond, 1},
		{600, time.Hour, 3600},
		{0, 24 * time.Hour, 86400},
		{0, 100 * time.Hour, 86400},
		{600, 24 * time.Hour, 85800},
		{86400, time.Hour, 0},
		{0, -time.Hour, 0},
	} {
		entry := TimeEntry{Seconds: row.stored, TimerStartedAt: &start}
		st.Expect(t, entry.RunningSeconds(start.Add(row.after)), row.running)
	}
}

//
// TestCreateTimeEntry01 - new time has its price, its cost and its rounded time, and nothing in the feed.
//
func TestCreateTimeEntry01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	s.settings(func(settings *TimeSettings) { settings.RoundingMode, settings.RoundingMinutes = RoundingUp, 15 })
	st.Assert(t, s.db.New().Model(&AccountMember{}).Where("account_id = 33 AND user_id = ?", s.owner.Id).Update("cost_rate_cents", 3300).Error, nil)
	feed := len(s.activities())

	input := hours(project.Id, s.design.Id)
	input.Seconds, input.Notes = cents(5401), text("  Home page,\n\n second round \n")
	input.External = ExternalChange{Sent: true, Item: &ExternalItem{Service: " github.com ", Id: "482", GroupId: "hilltop/site", Permalink: "https://github.com/hilltop/site/issues/482"}}
	input.ClientUuid = text(strings.ToUpper(entryUuid))
	entry := s.add(input)

	st.Expect(t, entry, TimeEntry{
		Id: entry.Id, AccountId: 33, CreatedAt: entry.CreatedAt, UpdatedAt: entry.UpdatedAt, UserId: s.owner.Id, ProjectId: project.Id, TaskId: s.design.Id,
		Date: "2027-03-02", Seconds: 5401, RoundedSeconds: 6300, Notes: "Home page,\n\n second round",
		Billable: true, RateCents: 11000, RateSource: "project", CostRateCents: 3300, ApprovalStatus: ApprovalUnsubmitted,
		ExternalService: "github.com", ExternalId: "482", ExternalGroupId: "hilltop/site", ExternalPermalink: "https://github.com/hilltop/site/issues/482",
		ClientUuid: text(entryUuid),
	})
	st.Expect(t, entry.AmountCents(), int64(19250))
	st.Expect(t, len(s.activities()), feed)
}

//
// TestCreateTimeEntry02 - time that cannot be stored leaves nothing behind, and the error comes back.
//
func TestCreateTimeEntry02(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	failWrites(t, s.db, "INSERT ON time_entries")

	entry, created, err := s.db.CreateTimeEntry(33, s.asOwner(), hours(project.Id, s.design.Id))
	st.Reject(t, err, nil)
	st.Expect(t, created, false)
	st.Expect(t, entry, TimeEntry{})
}

//
// TestCreateTimeEntry03 - many copies of one request at the same moment make one entry, and every one of them gets it.
//
func TestCreateTimeEntry03(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	input := hours(project.Id, s.design.Id)
	input.ClientUuid = text(entryUuid)

	const copies = 20
	ids, made, problems := [copies]uint{}, [copies]bool{}, [copies]error{}
	group := sync.WaitGroup{}

	for number := range copies {
		group.Go(func() {
			entry, created, err := s.db.CreateTimeEntry(33, s.asOwner(), input)
			ids[number], made[number], problems[number] = entry.Id, created, err
		})
	}

	group.Wait()
	count, rows := 0, 0

	for number := range copies {
		st.Expect(t, problems[number], nil)
		st.Expect(t, ids[number], ids[0])

		if made[number] {
			count++
		}
	}

	st.Expect(t, count, 1)
	st.Expect(t, s.db.New().Model(&TimeEntry{}).Count(&rows).Error, nil)
	st.Expect(t, rows, 1)
}

//
// TestCreateTimeEntry04 - a repeat gives the entry as it is now, whatever else is in the body and whatever has changed
// since. The same client_uuid in another business is another entry.
//
func TestCreateTimeEntry04(t *testing.T) {
	s := newProjectTest(t)
	project, theirs := s.create(s.draft("Website")), s.project34("Theirs")
	input := hours(project.Id, s.design.Id)
	input.ClientUuid = text(entryUuid)
	first := s.add(input)

	repeat := func(input TimeEntryInput) TimeEntry {
		entry, created, err := s.db.CreateTimeEntry(33, s.asOwner(), input)
		st.Assert(t, err, nil)
		st.Expect(t, created, false)

		return entry
	}

	st.Expect(t, repeat(TimeEntryInput{ClientUuid: text(entryUuid), Seconds: cents(-5)}).Id, first.Id)
	st.Expect(t, s.entry(first.Id), first)

	// Also when the project was archived, and when the entry was deleted.
	st.Assert(t, s.db.ArchiveProject(33, project.Id), nil)
	st.Expect(t, repeat(input).Id, first.Id)
	st.Assert(t, s.db.DeleteTimeEntry(33, s.asOwner(), first.Id), nil)
	st.Reject(t, repeat(input).DeletedAt, nil)

	taskId := uint(0)
	st.Assert(t, s.db.New().Model(&ProjectTask{}).Where("project_id = ?", theirs.Id).Select("task_id").Row().Scan(&taskId), nil)
	other := hours(theirs.Id, taskId)
	other.ClientUuid = text(entryUuid)
	entry, created, err := s.db.CreateTimeEntry(34, s.asOwner(), other)
	st.Assert(t, err, nil)
	st.Expect(t, created, true)
	st.Reject(t, entry.Id, first.Id)
}

//
// TestUpdateTimeEntry01 - an entry keeps its price until its project or its task changes. Its cost never changes.
//
func TestUpdateTimeEntry01(t *testing.T) {
	s := newProjectTest(t)
	project, other := s.create(s.draft("Website")), s.create(s.draft("Brand guide"))
	entry := s.add(hours(project.Id, s.design.Id))
	st.Expect(t, s.price(entry.Id), "true 11000 project")

	s.update(project.Id, func(d *ProjectDraft) { d.Project.RateCents = 20000 })
	s.update(other.Id, func(d *ProjectDraft) { d.Project.RateCents = 30000 })
	st.Assert(t, s.db.New().Model(&AccountMember{}).Where("account_id = 33").Update("cost_rate_cents", 9900).Error, nil)

	input := hours(project.Id, s.design.Id)
	input.Notes, input.Date, input.Seconds = text("Fixed"), text("2027-03-03"), cents(60)
	st.Assert(t, s.db.UpdateTimeEntry(33, s.asOwner(), entry.Id, input, time.Now()), nil)
	st.Expect(t, s.price(entry.Id), "true 11000 project")

	input = hours(project.Id, s.meetings.Id)
	st.Assert(t, s.db.UpdateTimeEntry(33, s.asOwner(), entry.Id, input, time.Now()), nil)
	st.Expect(t, s.price(entry.Id), "true 20000 project")

	input = hours(other.Id, s.meetings.Id)
	st.Assert(t, s.db.UpdateTimeEntry(33, s.asOwner(), entry.Id, input, time.Now()), nil)
	st.Expect(t, s.price(entry.Id), "true 30000 project")
	st.Expect(t, s.entry(entry.Id).CostRateCents, int64(0))
}

//
// TestUpdateTimeEntry02 - the time and the notes of an entry can change after its task has left the project. A move to
// such a task is refused.
//
func TestUpdateTimeEntry02(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	entry, other := s.add(hours(project.Id, s.meetings.Id)), s.add(hours(project.Id, s.design.Id))
	st.Assert(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.design.Id}}), nil)

	input := hours(project.Id, s.meetings.Id)
	input.Notes, input.Seconds = text("Fixed"), cents(0)
	st.Expect(t, s.db.UpdateTimeEntry(33, s.asOwner(), entry.Id, input, time.Now()), nil)
	st.Expect(t, s.entry(entry.Id).Notes, "Fixed")
	st.Expect(t, s.entry(entry.Id).Seconds, int64(0))

	expectRefusal(t, s.db.UpdateTimeEntry(33, s.asOwner(), other.Id, input, time.Now()), 422, "task_not_on_project")
	st.Expect(t, s.entry(other.Id), other)
}

//
// TestUpdateTimeEntry03 - saving an entry as it is writes nothing, or every device would fetch it again. An entry that
// was cut off at the limit is written, because somebody has looked at it.
//
func TestUpdateTimeEntry03(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	entry := s.add(hours(project.Id, s.design.Id))

	st.Assert(t, s.db.UpdateTimeEntry(33, s.asOwner(), entry.Id, hours(project.Id, s.design.Id), time.Now()), nil)
	st.Expect(t, s.entry(entry.Id), entry)

	st.Assert(t, s.db.New().Model(&TimeEntry{}).Where("id = ?", entry.Id).UpdateColumn("stopped_at_limit", true).Error, nil)
	st.Assert(t, s.db.UpdateTimeEntry(33, s.asOwner(), entry.Id, hours(project.Id, s.design.Id), time.Now()), nil)
	after := s.entry(entry.Id)
	st.Expect(t, after.StoppedAtLimit, false)
	st.Expect(t, after.UpdatedAt.After(entry.UpdatedAt), true)
}

//
// TestUpdateTimeEntry04 - the rounding of now is used on every save, and an error keeps the old entry.
//
func TestUpdateTimeEntry04(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	entry := s.add(hours(project.Id, s.design.Id))
	s.settings(func(settings *TimeSettings) { settings.RoundingMode, settings.RoundingMinutes = RoundingNearest, 30 })

	input := hours(project.Id, s.design.Id)
	input.Seconds = cents(4600)
	st.Assert(t, s.db.UpdateTimeEntry(33, s.asOwner(), entry.Id, input, time.Now()), nil)
	entry = s.entry(entry.Id)
	st.Expect(t, entry.Seconds, int64(4600))
	st.Expect(t, entry.RoundedSeconds, int64(5400))

	failWrites(t, s.db, "UPDATE ON time_entries")
	input.Seconds = cents(60)
	st.Reject(t, s.db.UpdateTimeEntry(33, s.asOwner(), entry.Id, input, time.Now()), nil)
	st.Expect(t, s.entry(entry.Id), entry)
}

//
// TestSaveTimeEntry01 - the write itself never touches invoiced time, whatever the caller believed about it.
//
func TestSaveTimeEntry01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	entry := s.add(hours(project.Id, s.design.Id))
	st.Assert(t, s.db.New().Model(&TimeEntry{}).Where("id = ?", entry.Id).UpdateColumn("invoice_id", 31).Error, nil)
	invoiced := s.entry(entry.Id)

	st.Reject(t, saveTimeEntry(s.db, entry, map[string]interface{}{"notes": "Changed"}), nil)
	st.Reject(t, saveTimeEntry(s.db, entry, map[string]interface{}{"deleted_at": time.Now()}), nil)
	st.Expect(t, s.entry(entry.Id), invoiced)
}

//
// TestDeleteTimeEntry01 - the row stays with its moment of deletion and without its timer, and updated_at is newer. A
// second delete changes nothing.
//
func TestDeleteTimeEntry01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	timer := s.timer(project.Id, s.design.Id, s.owner.Id)

	st.Assert(t, s.db.DeleteTimeEntry(33, s.asOwner(), timer.Id), nil)
	deleted := s.entry(timer.Id)
	st.Assert(t, deleted.DeletedAt != nil, true)
	st.Expect(t, deleted.TimerStartedAt == nil, true)
	st.Expect(t, deleted.UpdatedAt.After(timer.UpdatedAt), true)

	st.Assert(t, s.db.DeleteTimeEntry(33, s.asOwner(), timer.Id), nil)
	st.Expect(t, s.entry(timer.Id), deleted)

	_, err := s.db.GetTimeEntry(33, s.asOwner(), timer.Id)
	expectRefusal(t, err, 404, "not_found")
	expectRefusal(t, s.db.UpdateTimeEntry(33, s.asOwner(), timer.Id, hours(project.Id, s.design.Id), time.Now()), 404, "not_found")
	expectRefusal(t, s.db.DeleteTimeEntry(34, s.asOwner(), timer.Id), 404, "not_found")
	expectRefusal(t, s.db.DeleteTimeEntry(33, TimeCaller{UserId: 9999, Role: RoleMember}, timer.Id), 404, "not_found")
}

//
// TestDescribeTimeEntries01 - the names beside time, also of what is gone.
//
func TestDescribeTimeEntries01(t *testing.T) {
	s := newProjectTest(t)
	nora := addContact(t, s.db, Contact{FirstName: "Nora", LastName: "Lind"})
	draft := s.draft("Portrait")
	draft.Project.ContactId, draft.Project.Code = nora.Id, "P-1"
	project := s.create(draft)
	theirs := s.project34("Theirs")
	sam := s.person("sam")
	st.Assert(t, s.db.New().Model(&AccountMember{}).Where("user_id = ?", sam.Id).Update("archived_at", time.Now()).Error, nil)

	entries := []TimeEntry{
		s.time(project.Id, s.design.Id, nil),
		s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.UserId = sam.Id }),
		s.time(998, 999, func(e *TimeEntry) { e.UserId = 997 }),
		s.time(theirs.Id, s.design.Id, nil), // Only names of this business are ever shown
	}

	details, err := s.db.DescribeTimeEntries(33, s.asOwner(), entries)
	st.Assert(t, err, nil)
	st.Assert(t, len(details), 4)

	names := []string{}

	for key, entry := range details {
		st.Expect(t, entry.TimeEntry, entries[key])
		names = append(names, fmt.Sprintf("%s, %s, %s %s, %s", entry.User.Name, entry.Client.Name, entry.Project.Name, entry.Project.Code, entry.Task.Name))
	}

	st.Expect(t, names, []string{
		PersonName(s.owner.FirstName, s.owner.LastName, s.owner.Email) + ", Nora Lind, Portrait P-1, Design",
		"sam Test, Nora Lind, Portrait P-1, Design",
		"Former member, Deleted client, Deleted project , Deleted task",
		PersonName(s.owner.FirstName, s.owner.LastName, s.owner.Email) + ", Deleted client, Deleted project , Design",
	})
	st.Expect(t, details[2].Project.Id, uint(998))
	st.Expect(t, details[2].Task.Id, uint(999))
	st.Expect(t, details[2].User.Id, uint(997))
	st.Expect(t, details[2].Client.Id, uint(0))
}

//
// TestDescribeTimeEntries02 - a page of many entries runs as many statements as a page of one.
//
func TestDescribeTimeEntries02(t *testing.T) {
	s := newProjectTest(t)
	count := func() int {
		entries, _, err := s.db.QueryTimeEntries(33, TimeEntryQuery{Order: "date", Sort: "DESC", Page: 1, Limit: 500})
		st.Assert(t, err, nil)

		counter := queryCounter{}
		s.db.SetLogger(&counter)
		s.db.LogMode(true)
		defer s.db.LogMode(false)

		details, err := s.db.DescribeTimeEntries(33, s.asOwner(), entries)
		st.Assert(t, err, nil)
		st.Expect(t, len(details), len(entries))

		return counter.count
	}

	s.add(hours(s.create(s.draft("First")).Id, s.design.Id))
	one := count()
	st.Expect(t, one > 0, true)

	for number := range 20 {
		draft := s.draft(fmt.Sprint("Project ", number))
		draft.Project.ContactId = addContact(t, s.db, Contact{Name: fmt.Sprint("Client ", number)}).Id
		project := s.create(draft)
		user := s.person(fmt.Sprint("person", number))
		s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.UserId = user.Id })
		s.time(project.Id, s.meetings.Id, nil)
	}

	st.Expect(t, count(), one)
}

//
// TestQueryTimeEntries01 - an empty list of ids gives nothing, where nil gives everything. Another business is never in
// the answer.
//
func TestQueryTimeEntries01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	s.time(project.Id, s.design.Id, nil)
	s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.AccountId = 34 })

	for _, row := range []struct {
		filter TimeEntryFilter
		count  int
	}{
		{TimeEntryFilter{}, 1},
		{TimeEntryFilter{UserIds: []uint{}}, 0},
		{TimeEntryFilter{ClientIds: []uint{}}, 0},
		{TimeEntryFilter{ProjectIds: []uint{}}, 0},
		{TimeEntryFilter{TaskIds: []uint{}}, 0},
		{TimeEntryFilter{ClientIds: []uint{s.acme.Id}}, 1},
	} {
		entries, count, err := s.db.QueryTimeEntries(33, TimeEntryQuery{TimeEntryFilter: row.filter, Order: "id", Sort: "ASC", Page: 1, Limit: 10})
		st.Assert(t, err, nil)
		st.Expect(t, count, row.count)
		st.Expect(t, len(entries), row.count)
	}

	// Without a limit all of them come.
	s.time(project.Id, s.design.Id, nil)
	entries, count, err := s.db.QueryTimeEntries(33, TimeEntryQuery{Order: "id", Sort: "ASC", Page: 1, Limit: -1})
	st.Assert(t, err, nil)
	st.Expect(t, []int{count, len(entries)}, []int{2, 2})
}

//
// TestGetTimeTotals01 - the amount in SQL is what the entries are worth one by one, also with half cents and with time
// that is not billable. Deleted time counts nowhere.
//
func TestGetTimeTotals01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	want := TimeSums{}

	for number := range int64(200) {
		entry := s.time(project.Id, s.design.Id, func(e *TimeEntry) {
			e.Seconds, e.RoundedSeconds, e.RateCents = 7*number, 9*number, 1000+137*number
			e.Billable = number%5 != 0
			e.Date = day.Day("2027-03-01").AddDays(int(number % 7))
		})

		want.Seconds += entry.Seconds
		want.RoundedSeconds += entry.RoundedSeconds
		want.AmountCents += entry.AmountCents()
		want.Entries++

		if entry.Billable {
			want.BillableSeconds += entry.Seconds
		}
	}

	gone := s.time(project.Id, s.design.Id, nil)
	st.Assert(t, s.db.DeleteTimeEntry(33, s.asOwner(), gone.Id), nil)
	s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.Date = "2027-03-08" })
	s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.AccountId = 34 })

	for groupBy, groups := range map[string]int{GroupByDay: 7, GroupByProject: 1, GroupByTask: 1, GroupByClient: 1, GroupByPerson: 1} {
		totals, err := s.db.GetTimeTotals(33, TimeEntryFilter{From: "2027-03-01", To: "2027-03-07"}, groupBy)
		st.Assert(t, err, nil)
		st.Expect(t, totals.Total, want)
		st.Expect(t, len(totals.Groups), groups)
	}

	_, err := s.db.GetTimeTotals(33, TimeEntryFilter{}, "week")
	st.Reject(t, err, nil)

	// A day needs a range, because the days without time are in the answer too.
	for _, filter := range []TimeEntryFilter{{}, {From: "2027-03-01"}, {To: "2027-03-07"}} {
		_, err = s.db.GetTimeTotals(33, filter, GroupByDay)
		st.Reject(t, err, nil)
		_, err = s.db.GetTimeTotals(33, filter, GroupByTask)
		st.Expect(t, err, nil)
	}
}

//
// TestGetTimeTotals02 - the projects of one client are one group. Groups are sorted by time, then by name, then by id,
// and time on a project that is gone is still counted.
//
func TestGetTimeTotals02(t *testing.T) {
	s := newProjectTest(t)
	beta := addContact(t, s.db, Contact{Name: "beta"})
	first, second := s.create(s.draft("Website")), s.create(s.draft("Brand guide"))
	draft := s.draft("Website")
	draft.Project.ContactId = beta.Id
	third := s.create(draft)

	s.time(first.Id, s.design.Id, nil)
	s.time(second.Id, s.design.Id, nil)
	s.timer(third.Id, s.design.Id, s.owner.Id)
	s.time(third.Id, s.meetings.Id, nil)
	s.time(998, s.design.Id, func(e *TimeEntry) { e.Seconds = 1 })

	read := func(groupBy string) []string {
		totals, err := s.db.GetTimeTotals(33, TimeEntryFilter{From: "2027-03-01", To: "2027-03-07"}, groupBy)
		st.Assert(t, err, nil)
		rows := []string{}

		for _, group := range totals.Groups {
			id, name := group.name()
			rows = append(rows, fmt.Sprint(id, " ", name, " ", group.Seconds, " ", group.Entries, " ", group.IsRunning))
		}

		return rows
	}

	st.Expect(t, read(GroupByClient), []string{
		fmt.Sprint(s.acme.Id, " Acme Studio 7200 2 false"),
		fmt.Sprint(beta.Id, " beta 7200 2 true"),
		"0 Deleted client 1 1 false",
	})
	st.Expect(t, read(GroupByProject), []string{
		fmt.Sprint(third.Id, " Website 7200 2 true"),
		fmt.Sprint(second.Id, " Brand guide 3600 1 false"),
		fmt.Sprint(first.Id, " Website 3600 1 false"),
		"998 Deleted project 1 1 false",
	})
}

//
// TestExternalProblem01 - only links to web pages pass, and each text has the length of its column.
//
func TestExternalProblem01(t *testing.T) {
	for link, allowed := range map[string]bool{
		"":                             true,
		"https://github.com/a/b":       true,
		"HTTP://example.com":           true,
		"javascript:alert(1)":          false,
		"ftp://example.com":            false,
		"github.com/a/b":               false,
		"//example.com":                false,
		"data:text/html,https://x.com": false,
	} {
		st.Expect(t, cmp.Or(ExternalItem{Permalink: link}.problem(), "fine") == "fine", allowed)
	}

	st.Expect(t, ExternalItem{Service: strings.Repeat("é", 50), Id: strings.Repeat("é", 200), GroupId: strings.Repeat("é", 200)}.problem(), "")

	for _, item := range []ExternalItem{
		{Service: strings.Repeat("a", 51)},
		{Id: strings.Repeat("a", 201)},
		{GroupId: strings.Repeat("a", 201)},
		{Permalink: "https://" + strings.Repeat("a", 493)},
	} {
		st.Expect(t, item.problem(), "The outside item is too long.")
	}
}

//
// TestOnlyOwnTime01 - a member who sends the client_uuid of somebody else learns nothing about that entry.
//
func TestOnlyOwnTime01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	sam := s.person("sam")
	input := hours(project.Id, s.design.Id)
	input.ClientUuid = text(entryUuid)
	s.add(input)

	entry, created, err := s.db.CreateTimeEntry(33, TimeCaller{UserId: sam.Id, Role: RoleMember}, input)
	expectRefusal(t, err, 409, "client_uuid_in_use")
	st.Expect(t, created, false)
	st.Expect(t, entry, TimeEntry{})

	var refusal *apperr.Error
	st.Assert(t, errors.As(err, &refusal), true)
	st.Expect(t, len(refusal.Details), 0)
}

//
// TestUpdateTimeEntry05 - another rounding never changes what billed or closed time is worth when only its notes change.
// Time that was typed again is rounded the new way.
//
func TestUpdateTimeEntry05(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))

	for _, lock := range []map[string]interface{}{{"billed_manually": true}, {"approval_status": ApprovalApproved}, {"date": "2027-01-31"}} {
		s.settings(func(settings *TimeSettings) {})
		input := hours(project.Id, s.design.Id)
		input.Seconds = cents(4000)
		entry := s.add(input)
		st.Assert(t, s.db.New().Model(&TimeEntry{}).Where("id = ?", entry.Id).Updates(lock).Error, nil)
		s.settings(func(settings *TimeSettings) { settings.RoundingMode, settings.LockDate = RoundingUp, "2027-01-31" })

		input.Notes, input.Date = text("Fixed"), text(string(s.entry(entry.Id).Date))
		st.Assert(t, s.db.UpdateTimeEntry(33, s.asOwner(), entry.Id, input, time.Now()), nil)
		st.Expect(t, s.entry(entry.Id).Notes, "Fixed")
		st.Expect(t, s.entry(entry.Id).RoundedSeconds, int64(4000))

		input.Seconds = cents(4001)
		st.Assert(t, s.db.UpdateTimeEntry(33, s.asOwner(), entry.Id, input, time.Now()), nil)
		st.Expect(t, s.entry(entry.Id).RoundedSeconds, int64(4500))
	}
}

//
// TestQueryTimeEntries02 - each list starts at the time of the business, of the person or of the invoice. Without that,
// a small business waits for the time of all the others.
//
func TestQueryTimeEntries02(t *testing.T) {
	s := newProjectTest(t)
	me := TimeEntryFilter{UserIds: []uint{s.owner.Id}}
	invoice, none := uint(31), uint(0)

	for _, row := range []struct {
		query TimeEntryQuery
		index string
	}{
		{TimeEntryQuery{Order: "id"}, "(account_id=?"},
		{TimeEntryQuery{Order: "date"}, "(account_id=?"},
		{TimeEntryQuery{Order: "seconds", IncludeDeleted: true}, "(account_id=?"},
		{TimeEntryQuery{Order: "date", TimeEntryFilter: me}, "(account_id=? AND user_id=?"},
		{TimeEntryQuery{Order: "date", TimeEntryFilter: me, InvoiceId: &none}, "(account_id=? AND user_id=?"},
		{TimeEntryQuery{Order: "date", InvoiceId: &invoice}, "(invoice_id=?)"},
		{TimeEntryQuery{Order: "date", TimeEntryFilter: me, InvoiceId: &invoice}, "(invoice_id=?)"},
		{TimeEntryQuery{Order: "date", InvoiceLineId: &invoice}, "(invoice_line_id=?)"},
	} {
		row.query.Sort, row.query.Page, row.query.Limit = "DESC", 1, 10
		statements := s.watchSql()
		_, _, err := s.db.QueryTimeEntries(33, row.query)
		s.db.LogMode(false)
		st.Assert(t, err, nil)
		st.Assert(t, len(statements.sql), 2) // The number of entries, and the page

		for key, sql := range statements.sql {
			plan := []struct{ Detail string }{}
			st.Assert(t, s.db.New().Raw("EXPLAIN QUERY PLAN "+sql, statements.values[key]...).Scan(&plan).Error, nil)
			st.Assert(t, len(plan) > 0, true)

			if !strings.Contains(plan[0].Detail, row.index) {
				t.Errorf("%s uses %s and not %s", sql, plan[0].Detail, row.index)
			}
		}
	}
}

// statementLog keeps the statements that GORM runs, with their values.
type statementLog struct {
	sql    []string
	values [][]interface{}
}

//
// Print is called by GORM for each statement.
//
func (l *statementLog) Print(values ...interface{}) {
	if values[0] == "sql" {
		l.sql, l.values = append(l.sql, values[3].(string)), append(l.values, values[4].([]interface{}))
	}
}

//
// watchSql keeps every statement from now on. Turn LogMode off again after it.
//
func (s *projectTest) watchSql() *statementLog {
	statements := &statementLog{}
	s.db.SetLogger(statements)
	s.db.LogMode(true)

	return statements
}

/* End File */
