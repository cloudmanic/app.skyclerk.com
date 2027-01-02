//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/nbio/st"
)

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
	first := s.timer(project.Id, s.design.Id, sam.Id)
	second := s.timer(project.Id, s.meetings.Id, 9999)
	deleted := s.timer(project.Id, s.design.Id, sam.Id)
	st.Assert(t, s.db.New().Delete(&deleted).Error, nil)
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

/* End File */
