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

	"github.com/jinzhu/gorm"
	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/day"
)

// teaTime is the moment that most tests call now.
var teaTime = time.Date(2027, 3, 2, 16, 0, 0, 0, time.UTC)

//
// startOf returns the body of a timer on a task of a project.
//
func startOf(projectId uint, taskId uint) TimerStart {
	return TimerStart{ProjectId: &projectId, TaskId: &taskId, Date: text("2027-03-02"), Notes: text("Contact page")}
}

//
// run starts a timer of the owner, which must work.
//
func (s *projectTest) run(input TimerStart, now time.Time) TimerChange {
	s.t.Helper()
	change, err := s.db.StartTimer(33, s.asOwner(), input, now)
	st.Assert(s.t, err, nil)

	return change
}

//
// runningIds returns the entries of business 33 that run now.
//
func (s *projectTest) runningIds() []uint {
	ids := []uint{}
	st.Assert(s.t, s.db.New().Model(&TimeEntry{}).Where("account_id = 33 AND timer_started_at IS NOT NULL").Order("id").Pluck("id", &ids).Error, nil)

	return ids
}

//
// set writes columns of an entry as another part of the app would.
//
func (s *projectTest) set(id uint, columns map[string]interface{}) {
	st.Assert(s.t, s.db.New().Model(&TimeEntry{}).Where("id = ?", id).Updates(columns).Error, nil)
}

//
// TestWarnAt01 - the limit of the business counts from the start of the run. Nobody is warned about a timer that they
// said is right.
//
func TestWarnAt01(t *testing.T) {
	entry, settings := TimeEntry{TimerStartedAt: &teaTime, Seconds: 7200}, defaultTimeSettings(33)
	st.Expect(t, *settings.WarnAt(entry), teaTime.Add(10*time.Hour))

	settings.LongTimerHours = 4
	st.Expect(t, *settings.WarnAt(entry), teaTime.Add(4*time.Hour))
	st.Expect(t, settings.WarnAt(TimeEntry{}) == nil, true)
	st.Expect(t, settings.WarnAt(TimeEntry{TimerStartedAt: &teaTime, LongTimerConfirmedAt: &teaTime}) == nil, true)

	settings.LongTimerEnabled = false
	st.Expect(t, settings.WarnAt(entry) == nil, true)
}

//
// TestGetRunningTimer01 - only the timer of this person in this business, straight out of the index.
//
func TestGetRunningTimer01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	sam := s.person("sam")
	s.time(project.Id, s.design.Id, nil)
	timer := s.timer(project.Id, s.design.Id, s.owner.Id)
	deleted := s.timer(project.Id, s.design.Id, sam.Id)
	st.Assert(t, s.db.New().Delete(&deleted).Error, nil)

	found, err := s.db.GetRunningTimer(33, s.owner.Id)
	st.Assert(t, err, nil)
	st.Expect(t, *found, timer)

	for _, who := range [][2]uint{{33, sam.Id}, {34, s.owner.Id}, {33, 9999}} {
		found, err := s.db.GetRunningTimer(who[0], who[1])
		st.Expect(t, err, nil)
		st.Expect(t, found == nil, true)
	}

	plan := []struct{ Detail string }{}
	sql := `EXPLAIN QUERY PLAN SELECT * FROM time_entries WHERE time_entries.deleted_at IS NULL AND ((account_id = 33 AND user_id = 1 AND timer_started_at IS NOT NULL)) ORDER BY time_entries.id LIMIT 1`
	st.Assert(t, s.db.New().Raw(sql).Scan(&plan).Error, nil)
	st.Assert(t, len(plan) > 0, true)
	st.Expect(t, strings.Contains(plan[0].Detail, "idx_time_entries_one_timer"), true)

	st.Assert(t, s.db.New().DropTable(&TimeEntry{}).Error, nil)
	_, err = s.db.GetRunningTimer(33, s.owner.Id)
	st.Reject(t, err, nil)
}

//
// TestGetTimerAndDay01 - the timer of any day and the entries of one day, of this person only. It is one statement, which
// does not walk all time of the person.
//
func TestGetTimerAndDay01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	sam := s.person("sam")
	on := func(date day.Day) func(e *TimeEntry) { return func(e *TimeEntry) { e.Date = date } }
	first, second := s.time(project.Id, s.design.Id, on("2027-03-02")), s.time(project.Id, s.design.Id, on("2027-03-02"))
	s.time(project.Id, s.design.Id, on("2027-03-01"))
	deleted := s.time(project.Id, s.design.Id, on("2027-03-02"))
	st.Assert(t, s.db.New().Delete(&deleted).Error, nil)
	s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.Date, e.UserId = "2027-03-02", sam.Id })
	s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.Date, e.AccountId = "2027-03-02", 34 })
	s.timer(project.Id, s.design.Id, sam.Id)

	running, entries, err := s.db.GetTimerAndDay(33, s.owner.Id, "2027-03-02")
	st.Assert(t, err, nil)
	st.Expect(t, running == nil, true)
	st.Expect(t, entries, []TimeEntry{first, second})

	timer := s.timer(project.Id, s.design.Id, s.owner.Id)
	s.set(timer.Id, map[string]interface{}{"date": "2027-02-27"})
	statements := s.watchSql()
	running, entries, err = s.db.GetTimerAndDay(33, s.owner.Id, "2027-03-02")
	s.db.LogMode(false)
	st.Assert(t, err, nil)
	st.Expect(t, *running, s.entry(timer.Id))
	st.Expect(t, entries, []TimeEntry{first, second})
	st.Assert(t, len(statements.sql), 1)

	plan, indexes := []struct{ Detail string }{}, ""
	st.Assert(t, s.db.New().Raw("EXPLAIN QUERY PLAN "+statements.sql[0], statements.values[0]...).Scan(&plan).Error, nil)

	for _, step := range plan {
		indexes += step.Detail + "; "
	}

	st.Expect(t, strings.Contains(indexes, "idx_time_entries_user_date (account_id=? AND user_id=? AND date=?)"), true)
	st.Expect(t, strings.Contains(indexes, "idx_time_entries_one_timer"), true)

	_, entries, err = s.db.GetTimerAndDay(33, 9999, "2027-03-02")
	st.Assert(t, err, nil)
	st.Expect(t, entries, []TimeEntry{})

	st.Assert(t, s.db.New().DropTable(&TimeEntry{}).Error, nil)
	_, _, err = s.db.GetTimerAndDay(33, s.owner.Id, "2027-03-02")
	st.Reject(t, err, nil)
}

//
// TestStartTimer01 - a new entry of 0 seconds with its price and its cost, that runs since now. Its moments are stored in
// UTC and in whole seconds, whatever clock they come from.
//
func TestStartTimer01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	st.Assert(t, s.db.New().Model(&AccountMember{}).Where("account_id = 33").Update("cost_rate_cents", 3300).Error, nil)
	feed := len(s.activities())

	input := startOf(project.Id, s.design.Id)
	input.Notes, input.ClientUuid = text(" Contact page\n"), text(strings.ToUpper(entryUuid))
	input.External = ExternalChange{Sent: true, Item: &ExternalItem{Service: "github.com", Id: "482"}}
	change := s.run(input, teaTime.Add(999*time.Millisecond).In(time.FixedZone("", -8*3600)))

	st.Expect(t, change.Created, true)
	st.Expect(t, change.Copied, false)
	st.Expect(t, change.Stopped == nil, true)
	st.Expect(t, change.Started, s.entry(change.Started.Id))
	entry := change.Started
	st.Expect(t, entry.TimerStartedAt.Equal(teaTime), true)
	st.Expect(t, entry.StartedAt.Equal(teaTime), true)
	st.Expect(t, entry, TimeEntry{
		Id: entry.Id, AccountId: 33, CreatedAt: entry.CreatedAt, UpdatedAt: entry.UpdatedAt, UserId: s.owner.Id, ProjectId: project.Id, TaskId: s.design.Id,
		Date: "2027-03-02", Notes: "Contact page", TimerStartedAt: entry.TimerStartedAt, StartedAt: entry.StartedAt, Billable: true, RateCents: 11000,
		RateSource: "project", CostRateCents: 3300, ApprovalStatus: ApprovalUnsubmitted, ExternalService: "github.com", ExternalId: "482", ClientUuid: text(entryUuid),
	})

	stored := []struct{ Timer, Started string }{}
	sql := "SELECT CAST(timer_started_at AS TEXT) || '' AS timer, CAST(started_at AS TEXT) || '' AS started FROM time_entries"
	st.Assert(t, s.db.New().Raw(sql).Scan(&stored).Error, nil)
	st.Expect(t, stored, []struct{ Timer, Started string }{{"2027-03-02 16:00:00+00:00", "2027-03-02 16:00:00+00:00"}})
	st.Expect(t, len(s.activities()), feed)
}

//
// TestStartTimer02 - the timer that ran stops with its time, whatever day it is on. Another person and another business
// have their own timers.
//
func TestStartTimer02(t *testing.T) {
	s := newProjectTest(t)
	project, theirs := s.create(s.draft("Website")), s.project34("Poster")
	sam := s.person("sam")
	s.settings(func(settings *TimeSettings) { settings.RoundingMode, settings.RoundingMinutes = RoundingUp, 15 })

	first := startOf(project.Id, s.design.Id)
	first.Date = text("2027-03-01")
	old := s.run(first, teaTime).Started

	colleague, err := s.db.StartTimer(33, TimeCaller{UserId: sam.Id, Role: RoleMember}, startOf(project.Id, s.design.Id), teaTime)
	st.Assert(t, err, nil)
	tasks := []ProjectTask{}
	st.Assert(t, s.db.New().Where("project_id = ?", theirs.Id).Find(&tasks).Error, nil)
	other, err := s.db.StartTimer(34, s.asOwner(), startOf(theirs.Id, tasks[0].TaskId), teaTime)
	st.Assert(t, err, nil)
	st.Expect(t, other.Stopped == nil && colleague.Stopped == nil, true)

	change := s.run(startOf(project.Id, s.meetings.Id), teaTime.Add(5401*time.Second))
	st.Assert(t, change.Stopped != nil, true)
	st.Expect(t, *change.Stopped, s.entry(old.Id))
	st.Expect(t, change.Stopped.Date, day.Day("2027-03-01"))
	st.Expect(t, change.Stopped.Seconds, int64(5401))
	st.Expect(t, change.Stopped.RoundedSeconds, int64(6300))
	st.Expect(t, change.Stopped.TimerStartedAt == nil, true)
	st.Expect(t, change.Stopped.StartedAt.Equal(teaTime), true)
	st.Expect(t, change.Stopped.EndedAt.Equal(teaTime.Add(5401*time.Second)), true)
	st.Expect(t, change.Stopped.StoppedAtLimit, false)
	st.Expect(t, change.Stopped.UpdatedAt.After(old.UpdatedAt), true)

	st.Expect(t, s.runningIds(), []uint{colleague.Started.Id, change.Started.Id})
	st.Expect(t, s.entry(other.Started.Id).TimerStartedAt != nil, true)
}

//
// TestStartTimer03 - whatever refuses a start leaves the old timer running as it was, and stores nothing.
//
func TestStartTimer03(t *testing.T) {
	s := newProjectTest(t)
	project, archived := s.create(s.draft("Website")), s.create(s.draft("Brand guide"))
	st.Assert(t, s.db.ArchiveProject(33, archived.Id), nil)
	old := s.run(startOf(project.Id, s.design.Id), teaTime).Started
	s.settings(func(settings *TimeSettings) { settings.LockDate = "2027-02-28" })
	later := teaTime.Add(time.Hour)

	expectOld := func() {
		t.Helper()
		st.Expect(t, s.entry(old.Id), old)
		st.Expect(t, s.rows(project.Id), "[1 2 0 1]")
	}

	_, err := s.db.StartTimer(33, s.asOwner(), startOf(archived.Id, s.design.Id), later)
	expectRefusal(t, err, 409, "project_archived")
	expectOld()

	_, err = s.db.StartTimer(33, s.asOwner(), startOf(project.Id, s.writing.Id), later)
	expectRefusal(t, err, 422, "task_not_on_project")
	expectOld()

	closed := startOf(project.Id, s.design.Id)
	closed.Date = text("2027-02-28")
	_, err = s.db.StartTimer(33, s.asOwner(), closed, later)
	expectRefusal(t, err, 409, "locked")
	expectOld()

	st.Assert(t, s.db.ArchiveTask(33, s.writing.Id), nil)
	_, err = s.db.StartTimer(33, s.asOwner(), startOf(project.Id, s.writing.Id), later)
	expectRefusal(t, err, 409, "task_archived")
	expectOld()

	_, err = s.db.StartTimer(33, s.asOwner(), TimerStart{ClientUuid: text("nonsense")}, later)
	expectProblem(t, err, map[string]string{"project_id": "Choose a project.", "task_id": "Choose a task.", "date": "The date field is required.",
		"client_uuid": "The client_uuid field must be a UUID."})
	expectOld()

	// The old timer has stopped already when the new row fails, and the transaction takes that back.
	failWrites(t, s.db, "INSERT ON time_entries")
	_, err = s.db.StartTimer(33, s.asOwner(), startOf(project.Id, s.design.Id), later)
	st.Reject(t, err, nil)
	expectOld()
}

//
// TestStartTimer04 - a start in the past. The old timer stops where the new one begins, and one that began later stops now.
//
func TestStartTimer04(t *testing.T) {
	for _, row := range []struct {
		oldBegan time.Duration // Before now
		seconds  int64
		ended    time.Duration
	}{
		{time.Hour, 1800, 30 * time.Minute},
		{10 * time.Minute, 600, 0},
		{30 * time.Minute, 0, 30 * time.Minute},
	} {
		s := newProjectTest(t)
		project := s.create(s.draft("Website"))
		s.run(startOf(project.Id, s.design.Id), teaTime.Add(-row.oldBegan))

		input, halfAnHourAgo := startOf(project.Id, s.meetings.Id), teaTime.Add(-30*time.Minute)
		input.StartedAt = &halfAnHourAgo
		change := s.run(input, teaTime)

		st.Expect(t, change.Stopped.Seconds, row.seconds)
		st.Expect(t, change.Stopped.EndedAt.Equal(teaTime.Add(-row.ended)), true)
		st.Expect(t, change.Started.Seconds, int64(0))
		st.Expect(t, change.Started.TimerStartedAt.Equal(halfAnHourAgo), true)
		st.Expect(t, change.Started.StartedAt.Equal(halfAnHourAgo), true)
		st.Expect(t, s.runningIds(), []uint{change.Started.Id})
	}
}

//
// TestStartTimer05 - how far a started_at may be from now. A clock that is a little fast counts as now.
//
func TestStartTimer05(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))

	for _, row := range []struct {
		sent    time.Duration
		started time.Duration
		problem string
	}{
		{0, 0, ""},
		{time.Minute, 0, ""},
		{2 * time.Minute, 0, ""},
		{2*time.Minute + time.Second, 0, "A timer cannot start in the future."},
		{10 * time.Minute, 0, "A timer cannot start in the future."},
		{-1500 * time.Millisecond, -2 * time.Second, ""},
		{-24 * time.Hour, -24 * time.Hour, ""},
		{-24*time.Hour - time.Second, 0, "A timer can start at most 24 hours ago."},
	} {
		input, sent := startOf(project.Id, s.design.Id), teaTime.Add(row.sent)
		input.StartedAt = &sent
		change, err := s.db.StartTimer(33, s.asOwner(), input, teaTime.Add(700*time.Millisecond))

		if len(row.problem) > 0 {
			expectProblem(t, err, map[string]string{"started_at": row.problem})
			continue
		}

		st.Assert(t, err, nil)
		st.Expect(t, change.Started.TimerStartedAt.Equal(teaTime.Add(row.started)), true)
	}
}

//
// TestStartTimer06 - a repeat gives the entry as it is now and changes nothing: not the timer that runs since, and not an
// entry that was stopped or deleted. A member learns nothing about the entry of somebody else.
//
func TestStartTimer06(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	input := startOf(project.Id, s.design.Id)
	input.ClientUuid = text(entryUuid)
	first := s.run(input, teaTime)
	again := s.run(input, teaTime.Add(time.Hour))
	st.Expect(t, again, TimerChange{Started: first.Started})

	// The rest of the body does not count, so what has become wrong in it is no error.
	second := s.run(startOf(project.Id, s.meetings.Id), teaTime.Add(2*time.Hour))
	again = s.run(TimerStart{ClientUuid: text(entryUuid)}, teaTime.Add(3*time.Hour))
	st.Expect(t, again, TimerChange{Started: s.entry(first.Started.Id)})
	st.Expect(t, again.Started.Seconds, int64(7200))
	st.Expect(t, again.Started.TimerStartedAt == nil, true)
	st.Expect(t, s.entry(second.Started.Id), second.Started)

	st.Assert(t, s.db.DeleteTimeEntry(33, s.asOwner(), first.Started.Id), nil)
	again = s.run(input, teaTime.Add(4*time.Hour))
	st.Expect(t, again.Started.DeletedAt != nil, true)
	st.Expect(t, s.runningIds(), []uint{second.Started.Id})
	st.Expect(t, s.rows(project.Id), "[1 2 0 2]")

	sam := s.person("sam")
	_, err := s.db.StartTimer(33, TimeCaller{UserId: sam.Id, Role: RoleMember}, input, teaTime)
	expectRefusal(t, err, 409, "client_uuid_in_use")
}

//
// TestStartTimer07 - twenty starts of one person and twenty of another at the same moment all work. Each person has one
// timer, and each of the other entries was stopped by exactly one start.
//
func TestStartTimer07(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	sam := s.person("sam")
	callers := []TimeCaller{s.asOwner(), {UserId: sam.Id, Role: RoleMember}}
	changes, problems := [40]TimerChange{}, [40]error{}
	gate, group := make(chan bool), sync.WaitGroup{}

	for number := range changes {
		group.Go(func() {
			<-gate
			now := teaTime.Add(time.Duration(number) * 100 * time.Millisecond)
			changes[number], problems[number] = s.db.StartTimer(33, callers[number%2], startOf(project.Id, s.design.Id), now)
		})
	}

	close(gate)
	group.Wait()
	stopped := map[uint]int{}

	for number, change := range changes {
		st.Assert(t, problems[number], nil)
		st.Expect(t, change.Created, true)

		if change.Stopped != nil {
			st.Expect(t, change.Stopped.UserId, callers[number%2].UserId)
			st.Expect(t, change.Stopped.Seconds <= 4, true)
			stopped[change.Stopped.Id]++
		}
	}

	entries := []TimeEntry{}
	st.Assert(t, s.db.New().Find(&entries).Error, nil)
	st.Expect(t, len(entries), 40)
	running := map[uint]int{}

	for _, entry := range entries {
		if entry.TimerStartedAt != nil {
			running[entry.UserId]++
			st.Expect(t, stopped[entry.Id], 0)
		} else {
			st.Expect(t, stopped[entry.Id], 1)
			st.Expect(t, entry.EndedAt.Before(*entry.StartedAt), false)
		}
	}

	st.Expect(t, running, map[uint]int{s.owner.Id: 1, sam.Id: 1})
}

//
// TestStartTimer08 - when another timer gets past the check all the same, the index refuses the new one. The start then
// looks again and works. When that keeps happening it gives up, and the old timer goes on.
//
func TestStartTimer08(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	old := s.run(startOf(project.Id, s.design.Id), teaTime).Started
	times, tries := 1, 0

	// A row that nobody saw is there right before the insert, as many times as the test wants.
	s.db.Callback().Create().Before("gorm:create").Register("test:second_timer", func(scope *gorm.Scope) {
		if scope.TableName() != "time_entries" {
			return
		}

		tries++

		if tries > times {
			return
		}

		_, err := scope.SQLDB().Exec(`INSERT INTO time_entries (account_id, user_id, project_id, task_id, created_at, updated_at, timer_started_at)
			VALUES (33, ?, 1, 1, ?, ?, ?)`, s.owner.Id, teaTime, teaTime, teaTime)
		st.Assert(t, err, nil)
	})

	defer s.db.Callback().Create().Remove("test:second_timer")
	change := s.run(startOf(project.Id, s.design.Id), teaTime.Add(time.Hour))
	st.Expect(t, tries, 2)
	st.Expect(t, change.Stopped.Id, old.Id)
	st.Expect(t, change.Stopped.Seconds, int64(3600))
	st.Expect(t, s.runningIds(), []uint{change.Started.Id})

	times, tries = 9, 0
	_, err := s.db.StartTimer(33, s.asOwner(), startOf(project.Id, s.design.Id), teaTime.Add(2*time.Hour))
	st.Expect(t, isSecondTimer(err), true)
	st.Expect(t, tries, 2)
	st.Expect(t, s.entry(change.Started.Id), change.Started)
}

//
// TestStartTimer09 - somebody who was archived while their request was on its way starts nothing, because nobody could
// stop that timer.
//
func TestStartTimer09(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	sam := s.person("sam")
	caller := TimeCaller{UserId: sam.Id, Role: RoleMember}
	change, err := s.db.StartTimer(33, caller, startOf(project.Id, s.design.Id), time.Now())
	st.Assert(t, err, nil)
	st.Assert(t, s.db.ArchiveMember(33, sam.Id), nil)

	_, err = s.db.StartTimer(33, caller, startOf(project.Id, s.design.Id), time.Now())
	expectRefusal(t, err, 403, "forbidden")
	_, err = s.db.ResumeTimeEntry(33, caller, change.Started.Id, TimerResume{Date: text("2027-03-02")}, time.Now())
	expectRefusal(t, err, 403, "forbidden")
	st.Expect(t, s.runningIds(), []uint{})
}

//
// TestResumeTimeEntry01 - an entry of today runs again from where it was, with the price it had. What was about its last
// run is gone.
//
func TestResumeTimeEntry01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	entry := s.run(startOf(project.Id, s.design.Id), teaTime).Started
	_, err := s.db.EndTimer(33, s.owner.Id, teaTime.Add(time.Hour))
	st.Assert(t, err, nil)
	s.set(entry.Id, map[string]interface{}{"stopped_at_limit": true, "long_timer_notified_at": teaTime, "long_timer_confirmed_at": teaTime})
	s.update(project.Id, func(d *ProjectDraft) { d.Project.RateCents = 20000 })
	other := s.run(startOf(project.Id, s.meetings.Id), teaTime.Add(2*time.Hour)).Started

	// The client_uuid is for a new entry only.
	change, err := s.db.ResumeTimeEntry(33, s.asOwner(), entry.Id, TimerResume{Date: text("2027-03-02"), ClientUuid: text(entryUuid)}, teaTime.Add(3*time.Hour))
	st.Assert(t, err, nil)
	st.Expect(t, change.Created || change.Copied, false)
	st.Expect(t, change.Stopped.Id, other.Id)
	st.Expect(t, change.Stopped.Seconds, int64(3600))
	started := change.Started
	st.Expect(t, started, s.entry(entry.Id))
	st.Expect(t, started.Seconds, int64(3600))
	st.Expect(t, started.TimerStartedAt.Equal(teaTime.Add(3*time.Hour)), true)
	st.Expect(t, started.StartedAt.Equal(teaTime), true)
	st.Expect(t, started.EndedAt == nil && started.LongTimerNotifiedAt == nil && started.LongTimerConfirmedAt == nil && started.ClientUuid == nil, true)
	st.Expect(t, started.StoppedAtLimit, false)
	st.Expect(t, s.price(entry.Id), "true 11000 project")

	// A second press changes nothing, and neither does one for another day.
	for _, date := range []string{"2027-03-02", "2027-03-03"} {
		again, err := s.db.ResumeTimeEntry(33, s.asOwner(), entry.Id, TimerResume{Date: &date}, teaTime.Add(4*time.Hour))
		st.Expect(t, err, nil)
		st.Expect(t, again, TimerChange{Started: started})
	}

	stopped, err := s.db.EndTimer(33, s.owner.Id, teaTime.Add(5*time.Hour))
	st.Assert(t, err, nil)
	st.Expect(t, stopped.Seconds, int64(3*3600))

	// Time that was typed has no start until somebody goes on with it.
	typed := s.add(hours(project.Id, s.design.Id))
	change, err = s.db.ResumeTimeEntry(33, s.asOwner(), typed.Id, TimerResume{Date: text("2027-03-02")}, teaTime)
	st.Assert(t, err, nil)
	st.Expect(t, change.Started.Id, typed.Id)
	st.Expect(t, change.Started.StartedAt.Equal(teaTime), true)
}

//
// TestResumeTimeEntry02 - time of another day, time that is locked and an entry that is full stay as they are. A new entry
// with the same work and the price of now runs instead.
//
func TestResumeTimeEntry02(t *testing.T) {
	for _, columns := range []map[string]interface{}{
		{"date": "2027-03-01"}, {"date": "2027-03-03"}, {"invoice_id": 31}, {"billed_manually": true}, {"approval_status": ApprovalApproved}, {"seconds": MaxEntrySeconds},
	} {
		s := newProjectTest(t)
		project := s.create(s.draft("Website"))
		input := hours(project.Id, s.design.Id)
		input.ClientUuid, input.External = text(uuidOne), ExternalChange{Sent: true, Item: &ExternalItem{Service: "github.com", Id: "482", GroupId: "hilltop/site", Permalink: "https://github.com"}}
		old := s.add(input)
		s.set(old.Id, columns)
		old = s.entry(old.Id)
		s.update(project.Id, func(d *ProjectDraft) { d.Project.RateCents = 20000 })
		running := s.run(startOf(project.Id, s.meetings.Id), teaTime).Started

		resume := TimerResume{Date: text("2027-03-02"), ClientUuid: text(entryUuid)}
		change, err := s.db.ResumeTimeEntry(33, s.asOwner(), old.Id, resume, teaTime.Add(time.Hour))
		st.Assert(t, err, nil)
		st.Expect(t, change.Created && change.Copied, true)
		st.Expect(t, change.Stopped.Id, running.Id)
		st.Expect(t, s.entry(old.Id), old)
		entry := change.Started
		st.Expect(t, entry, s.entry(entry.Id))
		st.Expect(t, entry.TimerStartedAt.Equal(teaTime.Add(time.Hour)), true)
		st.Expect(t, entry, TimeEntry{
			Id: entry.Id, AccountId: 33, CreatedAt: entry.CreatedAt, UpdatedAt: entry.UpdatedAt, UserId: s.owner.Id, ProjectId: project.Id, TaskId: s.design.Id,
			Date: "2027-03-02", Notes: "Home page", TimerStartedAt: entry.TimerStartedAt, StartedAt: entry.TimerStartedAt, Billable: true, RateCents: 20000,
			RateSource: "project", ApprovalStatus: ApprovalUnsubmitted, ExternalService: "github.com", ExternalId: "482", ExternalGroupId: "hilltop/site",
			ExternalPermalink: "https://github.com", ClientUuid: text(entryUuid),
		})

		// A repeat gives the same entry, also when it was stopped or the old one is gone.
		again, err := s.db.ResumeTimeEntry(33, s.asOwner(), old.Id, resume, teaTime.Add(2*time.Hour))
		st.Expect(t, err, nil)
		st.Expect(t, again, TimerChange{Started: entry, Copied: true})
		_, err = s.db.EndTimer(33, s.owner.Id, teaTime.Add(3*time.Hour))
		st.Assert(t, err, nil)
		s.set(old.Id, map[string]interface{}{"deleted_at": teaTime})
		again, err = s.db.ResumeTimeEntry(33, s.asOwner(), old.Id, resume, teaTime.Add(4*time.Hour))
		st.Expect(t, err, nil)
		st.Expect(t, again, TimerChange{Started: s.entry(entry.Id), Copied: true})
		st.Expect(t, again.Started.Seconds, int64(7200))
		st.Expect(t, s.runningIds(), []uint{})
		st.Expect(t, s.rows(project.Id), "[1 2 0 3]")
	}
}

//
// TestResumeTimeEntry03 - a resume that is refused changes nothing and leaves the timer running.
//
func TestResumeTimeEntry03(t *testing.T) {
	s := newProjectTest(t)
	project, archived, theirs := s.create(s.draft("Website")), s.create(s.draft("Brand guide")), s.project34("Poster")
	sam := s.person("sam")
	running := s.run(startOf(project.Id, s.design.Id), teaTime).Started
	today := TimerResume{Date: text("2027-03-02")}

	refused := func(id uint, input TimerResume, status int, code string) {
		t.Helper()
		before := s.entry(id)
		_, err := s.db.ResumeTimeEntry(33, s.asOwner(), id, input, teaTime.Add(time.Hour))
		expectRefusal(t, err, status, code)
		st.Expect(t, s.entry(id), before)
		st.Expect(t, s.entry(running.Id), running)
	}

	// The task left the project, which is no lock. It may get no new time, on this entry or on a new one.
	gone := s.add(hours(project.Id, s.meetings.Id))
	st.Assert(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.design.Id}}), nil)
	refused(gone.Id, today, 422, "task_not_on_project")
	refused(gone.Id, TimerResume{Date: text("2027-03-03")}, 422, "task_not_on_project")

	old := s.add(hours(archived.Id, s.design.Id))
	st.Assert(t, s.db.ArchiveProject(33, archived.Id), nil)
	refused(old.Id, today, 409, "project_archived")

	refused(s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.UserId = sam.Id }).Id, today, 403, "forbidden")
	refused(s.time(theirs.Id, s.design.Id, func(e *TimeEntry) { e.AccountId = 34 }).Id, today, 404, "not_found")
	deleted := s.add(hours(project.Id, s.design.Id))
	st.Assert(t, s.db.DeleteTimeEntry(33, s.asOwner(), deleted.Id), nil)
	refused(deleted.Id, today, 404, "not_found")

	entry := s.add(hours(project.Id, s.design.Id))
	refused(entry.Id, TimerResume{}, 400, "validation_failed")
	refused(entry.Id, TimerResume{Date: text("2027-02-30")}, 400, "validation_failed")
	refused(entry.Id, TimerResume{Date: text("2027-03-02"), ClientUuid: text("nonsense")}, 400, "validation_failed")

	// The day was closed since, so neither this entry nor a new one can have its time.
	s.settings(func(settings *TimeSettings) { settings.LockDate = "2027-03-02" })
	refused(entry.Id, today, 409, "locked")

	_, err := s.db.ResumeTimeEntry(33, TimeCaller{UserId: sam.Id, Role: RoleMember}, entry.Id, today, teaTime)
	expectRefusal(t, err, 404, "not_found")
}

//
// TestStopTimer01 - the time is exact, a second stop does nothing, and a stop that is meant for another entry shows the
// timer that runs.
//
func TestStopTimer01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	old := s.run(startOf(project.Id, s.design.Id), teaTime).Started
	timer := s.run(startOf(project.Id, s.design.Id), teaTime.Add(time.Hour)).Started
	later := teaTime.Add(time.Hour + 2554*time.Second + 900*time.Millisecond)

	stopped, running, err := s.db.StopTimer(33, s.asOwner(), TimerStop{EntryId: &old.Id}, later)
	st.Expect(t, err, nil)
	st.Expect(t, stopped == nil, true)
	st.Expect(t, *running, timer)
	st.Expect(t, s.entry(timer.Id), timer)

	stopped, running, err = s.db.StopTimer(33, s.asOwner(), TimerStop{EntryId: &timer.Id}, later)
	st.Expect(t, err, nil)
	st.Expect(t, running == nil, true)
	st.Expect(t, *stopped, s.entry(timer.Id))
	st.Expect(t, stopped.Seconds, int64(2554))
	st.Expect(t, stopped.EndedAt.Equal(teaTime.Add(time.Hour+2554*time.Second)), true)

	// A moment that was fine the first time is no error the second time.
	wrong := teaTime.Add(-time.Hour)
	stopped, running, err = s.db.StopTimer(33, s.asOwner(), TimerStop{EntryId: &timer.Id, StoppedAt: &wrong}, later)
	st.Expect(t, err, nil)
	st.Expect(t, stopped == nil && running == nil, true)
	st.Expect(t, s.entry(timer.Id).Seconds, int64(2554))
}

//
// TestStopTimer02 - a stop at another moment than now.
//
func TestStopTimer02(t *testing.T) {
	for _, row := range []struct {
		sent    time.Duration // After the start. The stop is asked for an hour after it
		seconds int64
		problem string
	}{
		{30 * time.Minute, 1800, ""},
		{0, 0, ""},
		{999 * time.Millisecond, 0, ""},
		{-time.Second, 0, "A timer cannot stop before it started."},
		{61 * time.Minute, 3600, ""},
		{62 * time.Minute, 3600, ""},
		{62*time.Minute + time.Second, 0, "A timer cannot stop in the future."},
		{70 * time.Minute, 0, "A timer cannot stop in the future."},
	} {
		s := newProjectTest(t)
		timer := s.run(startOf(s.create(s.draft("Website")).Id, s.design.Id), teaTime).Started
		moment := teaTime.Add(row.sent)
		stopped, _, err := s.db.StopTimer(33, s.asOwner(), TimerStop{StoppedAt: &moment}, teaTime.Add(time.Hour))

		if len(row.problem) > 0 {
			expectProblem(t, err, map[string]string{"stopped_at": row.problem})
			st.Expect(t, s.entry(timer.Id), timer)
			continue
		}

		st.Assert(t, err, nil)
		st.Expect(t, stopped.Seconds, row.seconds)
		st.Expect(t, stopped.EndedAt.Equal(teaTime.Add(time.Duration(row.seconds)*time.Second)), true)
	}
}

//
// TestStopTimer03 - an owner and an admin can stop the timer of somebody else, and a member cannot.
//
func TestStopTimer03(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	sam, kim := s.person("sam"), s.person("kim")
	timer := s.timer(project.Id, s.design.Id, sam.Id)
	mine := s.timer(project.Id, s.design.Id, kim.Id)

	_, _, err := s.db.StopTimer(33, TimeCaller{UserId: kim.Id, Role: RoleMember}, TimerStop{UserId: &sam.Id}, time.Now())
	expectRefusal(t, err, 403, "forbidden")
	st.Expect(t, s.entry(timer.Id), timer)

	stopped, _, err := s.db.StopTimer(33, TimeCaller{UserId: kim.Id, Role: RoleAdmin}, TimerStop{UserId: &sam.Id}, time.Now())
	st.Expect(t, err, nil)
	st.Expect(t, stopped.Id, timer.Id)
	st.Expect(t, s.runningIds(), []uint{mine.Id})

	// Not in another business, where the same person is the owner.
	stopped, running, err := s.db.StopTimer(34, s.asOwner(), TimerStop{UserId: &kim.Id}, time.Now())
	st.Expect(t, err, nil)
	st.Expect(t, stopped == nil && running == nil, true)
	st.Expect(t, s.runningIds(), []uint{mine.Id})
}

//
// TestStopTimer04 - twenty stops at once count the time once.
//
func TestStopTimer04(t *testing.T) {
	s := newProjectTest(t)
	timer := s.run(startOf(s.create(s.draft("Website")).Id, s.design.Id), teaTime).Started
	stops, group := [20]*TimeEntry{}, sync.WaitGroup{}

	for number := range stops {
		group.Go(func() {
			stopped, _, err := s.db.StopTimer(33, s.asOwner(), TimerStop{}, teaTime.Add(time.Hour))
			st.Expect(t, err, nil)
			stops[number] = stopped
		})
	}

	group.Wait()
	count := 0

	for _, stopped := range stops {
		if stopped != nil {
			count++
		}
	}

	st.Expect(t, count, 1)
	st.Expect(t, s.entry(timer.Id).Seconds, int64(3600))
}

//
// TestEndTimer01 - an entry never holds more than a day. One that is cut off ends where the day was full, and is marked.
//
func TestEndTimer01(t *testing.T) {
	for _, row := range []struct {
		stored  int64
		ran     time.Duration
		seconds int64
		ended   time.Duration
		limit   bool
	}{
		{0, 30 * time.Hour, 86400, 24 * time.Hour, true},
		{0, 24 * time.Hour, 86400, 24 * time.Hour, false},
		{0, 24*time.Hour + time.Second, 86400, 24 * time.Hour, true},
		{72000, 5 * time.Hour, 86400, 4 * time.Hour, true},
		{72000, time.Hour, 75600, time.Hour, false},
		{600, 1999 * time.Millisecond, 601, time.Second, false},
		{600, 0, 600, 0, false},
		{600, -time.Hour, 600, 0, false},
		{86400, time.Hour, 86400, 0, true},
	} {
		s := newProjectTest(t)
		timer := s.time(s.create(s.draft("Website")).Id, s.design.Id, func(e *TimeEntry) { e.Seconds, e.TimerStartedAt = row.stored, &teaTime })
		stopped, err := s.db.EndTimer(33, s.owner.Id, teaTime.Add(row.ran))
		st.Assert(t, err, nil)
		st.Expect(t, *stopped, s.entry(timer.Id))
		st.Expect(t, stopped.Seconds, row.seconds)
		st.Expect(t, stopped.RoundedSeconds, row.seconds)
		st.Expect(t, stopped.EndedAt.Equal(teaTime.Add(row.ended)), true)
		st.Expect(t, stopped.StoppedAtLimit, row.limit)
		st.Expect(t, stopped.TimerStartedAt == nil, true)
	}
}

//
// TestEndTimer02 - a run over midnight stays on its day, and a timer stops whatever locks its entry by now. Its price stays.
//
func TestEndTimer02(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	timer := s.run(startOf(project.Id, s.design.Id), time.Date(2027, 3, 2, 23, 30, 0, 0, time.UTC)).Started
	s.update(project.Id, func(d *ProjectDraft) { d.Project.RateCents = 20000 })
	s.settings(func(settings *TimeSettings) { settings.LockDate = "2027-03-31" })
	s.set(timer.Id, map[string]interface{}{"approval_status": ApprovalApproved})

	stopped, err := s.db.EndTimer(33, s.owner.Id, time.Date(2027, 3, 3, 1, 0, 0, 0, time.UTC))
	st.Assert(t, err, nil)
	st.Expect(t, stopped.Date, day.Day("2027-03-02"))
	st.Expect(t, stopped.Seconds, int64(5400))
	st.Expect(t, s.price(timer.Id), "true 11000 project")

	stopped, err = s.db.EndTimer(33, s.owner.Id, teaTime)
	st.Expect(t, err, nil)
	st.Expect(t, stopped == nil, true)

	st.Assert(t, s.db.New().DropTable(&TimeEntry{}).Error, nil)
	_, err = s.db.EndTimer(33, s.owner.Id, teaTime)
	st.Reject(t, err, nil)
}

//
// TestConfirmTimer01 - only the owner of the timer can say that it is right, and once is enough. A new start asks again.
//
func TestConfirmTimer01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	sam := s.person("sam")
	timer := s.run(startOf(project.Id, s.design.Id), teaTime).Started

	st.Expect(t, s.db.ConfirmTimer(33, s.asOwner(), timer.Id, teaTime.Add(11*time.Hour)), nil)
	confirmed := s.entry(timer.Id)
	st.Expect(t, confirmed.LongTimerConfirmedAt.Equal(teaTime.Add(11*time.Hour)), true)
	st.Expect(t, confirmed.UpdatedAt.After(timer.UpdatedAt), true)
	st.Expect(t, confirmed.TimerStartedAt.Equal(teaTime), true)
	st.Expect(t, s.db.ConfirmTimer(33, s.asOwner(), timer.Id, teaTime.Add(12*time.Hour)), nil)
	st.Expect(t, s.entry(timer.Id), confirmed)

	_, err := s.db.EndTimer(33, s.owner.Id, teaTime.Add(13*time.Hour))
	st.Assert(t, err, nil)
	stopped := s.entry(timer.Id)
	change, err := s.db.ResumeTimeEntry(33, s.asOwner(), timer.Id, TimerResume{Date: text("2027-03-02")}, teaTime.Add(14*time.Hour))
	st.Assert(t, err, nil)
	st.Expect(t, change.Started.LongTimerConfirmedAt == nil, true)

	_, err = s.db.EndTimer(33, s.owner.Id, teaTime.Add(14*time.Hour))
	st.Assert(t, err, nil)
	st.Expect(t, s.db.ConfirmTimer(33, s.asOwner(), timer.Id, teaTime), nil)
	st.Expect(t, s.entry(timer.Id).LongTimerConfirmedAt == nil, true)
	st.Expect(t, s.entry(timer.Id).Seconds, stopped.Seconds)

	theirs := s.timer(project.Id, s.design.Id, sam.Id)
	expectRefusal(t, s.db.ConfirmTimer(33, s.asOwner(), theirs.Id, teaTime), 403, "forbidden")
	expectRefusal(t, s.db.ConfirmTimer(33, TimeCaller{UserId: 9999, Role: RoleMember}, theirs.Id, teaTime), 404, "not_found")
	expectRefusal(t, s.db.ConfirmTimer(34, s.asOwner(), theirs.Id, teaTime), 404, "not_found")
	expectRefusal(t, s.db.ConfirmTimer(33, s.asOwner(), 999999, teaTime), 404, "not_found")
	st.Expect(t, s.entry(theirs.Id), theirs)
}

//
// TestMoveTimer01 - a run that began at another moment. The start of the work moves with it while no other run has time,
// and never comes after it.
//
func TestMoveTimer01(t *testing.T) {
	now, yesterday := teaTime.Add(time.Hour), teaTime.Add(-30*time.Hour)

	for _, row := range []struct {
		seconds int64
		work    time.Duration // When the work began, before the run
		sent    time.Duration // After the run
		timer   time.Duration
		started time.Duration
		problem string
	}{
		{0, 0, 10 * time.Minute, 10 * time.Minute, 10 * time.Minute, ""},
		{0, 0, -10 * time.Minute, -10 * time.Minute, -10 * time.Minute, ""},
		{600, time.Hour, 10 * time.Minute, 10 * time.Minute, -time.Hour, ""},
		{600, time.Hour, -2 * time.Hour, -2 * time.Hour, -2 * time.Hour, ""},
		{600, time.Hour, 61 * time.Minute, time.Hour, -time.Hour, ""},
		{600, time.Hour, 63 * time.Minute, 0, -time.Hour, "A timer cannot start in the future."},
		{600, time.Hour, -24 * time.Hour, 0, -time.Hour, "A timer can start at most 24 hours ago."},
	} {
		run, work, sent := teaTime, teaTime.Add(-row.work), teaTime.Add(row.sent)
		entry := TimeEntry{Seconds: row.seconds, TimerStartedAt: &run, StartedAt: &work}
		st.Expect(t, entry.moveTimer(MomentChange{Sent: true, Moment: &sent}, now), row.problem)
		st.Expect(t, entry.TimerStartedAt.Equal(teaTime.Add(row.timer)), true)
		st.Expect(t, entry.StartedAt.Equal(teaTime.Add(row.started)), true)
	}

	// The same moment changes nothing, also after more than a day.
	same := yesterday.Add(300 * time.Millisecond)
	entry := TimeEntry{TimerStartedAt: &yesterday}
	st.Expect(t, entry.moveTimer(MomentChange{Sent: true, Moment: &same}, now), "")
	st.Expect(t, entry.TimerStartedAt == &yesterday && entry.StartedAt == nil, true)
	st.Expect(t, entry.moveTimer(MomentChange{}, now), "")
	st.Expect(t, entry.moveTimer(MomentChange{Sent: true}, now), "Use /timer/stop to stop a timer.")
	st.Expect(t, entry.TimerStartedAt == &yesterday, true)

	for _, change := range []MomentChange{{Sent: true}, {Sent: true, Moment: &same}} {
		entry := TimeEntry{}
		st.Expect(t, entry.moveTimer(change, now), "This entry has no running timer.")
		st.Expect(t, entry, TimeEntry{})
	}
}

//
// TestTimerDay01 - a whole day of starts, stops and resumes adds up to the time that passed, without a second lost or
// counted twice.
//
func TestTimerDay01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	now, ids := teaTime, []uint{}

	for number := range 12 {
		now = now.Add(time.Duration(137*number+1) * time.Second)

		if number%3 == 2 {
			_, err := s.db.ResumeTimeEntry(33, s.asOwner(), ids[number%len(ids)], TimerResume{Date: text("2027-03-02")}, now)
			st.Assert(t, err, nil)
		} else {
			ids = append(ids, s.run(startOf(project.Id, s.design.Id), now).Started.Id)
		}
	}

	_, _, err := s.db.StopTimer(33, s.asOwner(), TimerStop{}, now.Add(time.Minute))
	st.Assert(t, err, nil)
	totals, err := s.db.GetTimeTotals(33, TimeEntryFilter{}, GroupByPerson)
	st.Assert(t, err, nil)
	st.Expect(t, fmt.Sprint(totals.Total.Seconds), fmt.Sprint(int64(now.Add(time.Minute).Sub(teaTime.Add(time.Second))/time.Second)))
}

/* End File */
