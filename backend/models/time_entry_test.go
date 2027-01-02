//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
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

/* End File */
