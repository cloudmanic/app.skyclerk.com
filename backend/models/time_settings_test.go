//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/duration"
)

//
// choices returns settings that somebody can send.
//
func choices(format string, mode string, minutes int, warns bool, hours int) TimeSettingsInput {
	return TimeSettingsInput{TimeFormat: &format, RoundingMode: &mode, RoundingMinutes: &minutes, LongTimerEnabled: &warns, LongTimerHours: &hours}
}

//
// stored reads an entry of any business, also a deleted one.
//
func (s *projectTest) stored(id uint) TimeEntry {
	entry := TimeEntry{}
	st.Assert(s.t, s.db.New().Unscoped().First(&entry, id).Error, nil)

	return entry
}

//
// rounding returns the defaults with another rounding.
//
func rounding(mode string, minutes int) TimeSettingsInput {
	return choices(TimeFormatClock, mode, minutes, true, 10)
}

//
// TestGetTimeSettings01 - a business without a row has the defaults, and asking does not make a row.
//
func TestGetTimeSettings01(t *testing.T) {
	db := newTaskTestDB(t)
	st.Assert(t, db.New().Create(&TimeSettings{AccountId: 34, TimeFormat: TimeFormatDecimal}).Error, nil)

	settings, err := db.GetTimeSettings(33)
	st.Expect(t, err, nil)
	st.Expect(t, settings, TimeSettings{
		AccountId:        33,
		TimeFormat:       "hhmm",
		TimerMode:        "duration",
		RoundingMode:     "none",
		RoundingMinutes:  15,
		LongTimerEnabled: true,
		LongTimerHours:   10,
	})

	count := 0
	st.Expect(t, db.New().Model(&TimeSettings{}).Count(&count).Error, nil)
	st.Expect(t, count, 1)
}

//
// TestGetTimeSettings02 - a row comes back as it was stored, also a false. A business has one row at most.
//
func TestGetTimeSettings02(t *testing.T) {
	db := newTaskTestDB(t)
	stored := TimeSettings{AccountId: 33, TimeFormat: TimeFormatDecimal, TimerMode: TimerModeStartEnd, RoundingMode: RoundingUp,
		RoundingMinutes: 6, LongTimerEnabled: false, LongTimerHours: 23, LockDate: "2027-02-28"}
	st.Assert(t, db.New().Create(&stored).Error, nil)

	settings, err := db.GetTimeSettings(33)
	st.Expect(t, err, nil)
	st.Expect(t, settings.Id, stored.Id)
	st.Expect(t, settings.TimeFormat, "decimal")
	st.Expect(t, settings.TimerMode, "start_end")
	st.Expect(t, settings.RoundingMode, "up")
	st.Expect(t, settings.RoundingMinutes, 6)
	st.Expect(t, settings.LongTimerEnabled, false)
	st.Expect(t, settings.LongTimerHours, 23)
	st.Expect(t, settings.LockDate, day.Day("2027-02-28"))

	st.Reject(t, db.New().Create(&TimeSettings{AccountId: 33}).Error, nil)
}

//
// TestGetTimeSettings03 - a database that fails is an error, and does not look like a business without a row.
//
func TestGetTimeSettings03(t *testing.T) {
	db := newTaskTestDB(t)
	st.Assert(t, db.New().Exec("ALTER TABLE time_settings RENAME TO gone").Error, nil)

	_, err := db.GetTimeSettings(33)
	st.Reject(t, err, nil)
}

//
// TestValidateTimeSettings01 - every value that the app knows passes, and a 0 or a blank text is not taken for a missing
// value.
//
func TestValidateTimeSettings01(t *testing.T) {
	for _, mode := range []string{RoundingNone, RoundingNearest, RoundingUp} {
		for _, minutes := range []int{6, 15, 30} {
			for _, hours := range []int{1, 10, 23} {
				input := choices(TimeFormatDecimal, mode, minutes, false, hours)
				st.Expect(t, input.Validate(nil, "update", 1, 33, 0), nil)
			}
		}
	}

	input := choices("", "", 0, true, 0)
	err := input.Validate(nil, "update", 1, 33, 0)
	st.Expect(t, err.Error(), "long_timer_hours: Type a number from 1 to 23.; rounding_minutes: Choose 6, 15 or 30 minutes.; "+
		"rounding_mode: Choose none, nearest or up.; time_format: Choose hhmm or decimal..")
}

//
// TestUpdateTimeSettings01 - the first save makes the row, also with nothing but defaults, and the next one changes it. A
// false is stored as a false. What is not chosen here stays, and so does every other business.
//
func TestUpdateTimeSettings01(t *testing.T) {
	db := newTaskTestDB(t)
	first, rounded, err := db.UpdateTimeSettings(33, rounding(RoundingNone, 15))
	st.Assert(t, err, nil)
	st.Expect(t, rounded, int64(0))
	st.Reject(t, first.Id, uint(0))
	st.Assert(t, db.New().Model(&first).Updates(map[string]interface{}{"lock_date": "2027-02-28", "timer_mode": TimerModeStartEnd}).Error, nil)

	second, rounded, err := db.UpdateTimeSettings(33, choices(TimeFormatDecimal, RoundingUp, 30, false, 23))
	st.Assert(t, err, nil)
	st.Expect(t, rounded, int64(0))

	stored, err := db.GetTimeSettings(33)
	st.Assert(t, err, nil)
	st.Expect(t, stored.UpdatedAt.Equal(second.UpdatedAt), true)
	st.Expect(t, stored.UpdatedAt.After(first.UpdatedAt), true)
	st.Expect(t, stored, TimeSettings{Id: first.Id, CreatedAt: stored.CreatedAt, UpdatedAt: stored.UpdatedAt, AccountId: 33, TimeFormat: "decimal",
		TimerMode: "start_end", RoundingMode: "up", RoundingMinutes: 30, LongTimerEnabled: false, LongTimerHours: 23, LockDate: "2027-02-28"})

	other, err := db.GetTimeSettings(34)
	st.Expect(t, err, nil)
	st.Expect(t, other, defaultTimeSettings(34))

	// The first save can be the one that turns the warning off.
	_, _, err = db.UpdateTimeSettings(34, choices(TimeFormatClock, RoundingNone, 15, false, 10))
	st.Assert(t, err, nil)
	other, err = db.GetTimeSettings(34)
	st.Expect(t, err, nil)
	st.Expect(t, other.LongTimerEnabled, false)
}

//
// TestUpdateTimeSettings02 - a repeat writes nothing.
//
func TestUpdateTimeSettings02(t *testing.T) {
	db := newTaskTestDB(t)
	first, _, err := db.UpdateTimeSettings(33, rounding(RoundingUp, 6))
	st.Assert(t, err, nil)
	_, rounded, err := db.UpdateTimeSettings(33, rounding(RoundingUp, 6))
	st.Expect(t, err, nil)
	st.Expect(t, rounded, int64(0))

	stored, err := db.GetTimeSettings(33)
	st.Expect(t, err, nil)
	st.Expect(t, stored.UpdatedAt.Equal(first.UpdatedAt), true)
}

//
// TestUpdateTimeSettings03 - twenty first saves at once all work, and the business has one row.
//
func TestUpdateTimeSettings03(t *testing.T) {
	db := newTaskTestDB(t)
	problems, group := [20]error{}, sync.WaitGroup{}

	for number := range problems {
		group.Go(func() {
			_, _, problems[number] = db.UpdateTimeSettings(33, choices(TimeFormatDecimal, RoundingUp, 15, true, number+1))
		})
	}

	group.Wait()
	st.Expect(t, problems, [20]error{})

	count := 0
	st.Expect(t, db.New().Model(&TimeSettings{}).Where("account_id = 33").Count(&count).Error, nil)
	st.Expect(t, count, 1)
}

//
// TestUpdateTimeSettings04 - for every length that an entry can have, each rounding in SQL is the same as duration.Round.
//
func TestUpdateTimeSettings04(t *testing.T) {
	db := newTaskTestDB(t)
	st.Assert(t, db.New().Exec(`WITH RECURSIVE lengths(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM lengths WHERE n < 86400)
		INSERT INTO time_entries (created_at, updated_at, account_id, user_id, project_id, task_id, seconds, rounded_seconds)
		SELECT '2027-03-02', '2027-03-02', 33, 1, 2, 3, n, n FROM lengths`).Error, nil)

	for _, mode := range []string{RoundingNearest, RoundingUp, RoundingNone} {
		for _, minutes := range []int{6, 15, 30} {
			_, _, err := db.UpdateTimeSettings(33, rounding(mode, minutes))
			st.Assert(t, err, nil)

			rows, err := db.New().Table("time_entries").Select("seconds, rounded_seconds").Rows()
			st.Assert(t, err, nil)
			seen, wrong := 0, []string{}

			for rows.Next() {
				var seconds, rounded int64
				st.Assert(t, rows.Scan(&seconds, &rounded), nil)
				seen++

				if want := duration.Round(seconds, mode, minutes); rounded != want && len(wrong) < 3 {
					wrong = append(wrong, fmt.Sprintf("%d %s %d is %d and not %d", seconds, mode, minutes, rounded, want))
				}
			}

			st.Assert(t, rows.Close(), nil)
			st.Expect(t, seen, MaxEntrySeconds+1)
			st.Expect(t, wrong, []string{})
		}
	}
}

//
// TestUpdateTimeSettings05 - everything that is not billed is rounded again, also time that is approved, closed or on an
// archived project, and time with a timer. Nothing but the rounded time and updated_at changes.
//
func TestUpdateTimeSettings05(t *testing.T) {
	s := newProjectTest(t)
	project, now, old := s.create(s.draft("Website refresh")), time.Now(), time.Now().Add(-time.Hour)
	s.settings(func(settings *TimeSettings) { settings.LockDate = "2027-03-31" })

	// Each is 1:08, which counts as 1:15 afterwards.
	track := func(change func(e *TimeEntry)) uint {
		entry := TimeEntry{AccountId: 33, UserId: s.owner.Id, ProjectId: project.Id, TaskId: s.design.Id, Date: "2027-03-02",
			Seconds: 4080, RoundedSeconds: 4080, Billable: true, RateCents: 4200, UpdatedAt: old}
		change(&entry)
		st.Assert(t, s.db.New().Create(&entry).Error, nil)

		return entry.Id
	}

	rounds := map[string]uint{
		"plain":        track(func(e *TimeEntry) {}),
		"approved":     track(func(e *TimeEntry) { e.ApprovalStatus = ApprovalApproved }),
		"timer":        track(func(e *TimeEntry) { e.TimerStartedAt = &now }),
		"not billable": track(func(e *TimeEntry) { e.Billable = false }),
	}
	stays := map[string]uint{
		"invoiced":         track(func(e *TimeEntry) { e.InvoiceId = 31 }),
		"billed by hand":   track(func(e *TimeEntry) { e.BilledManually = true }),
		"deleted":          track(func(e *TimeEntry) { e.DeletedAt = &now }),
		"other business":   track(func(e *TimeEntry) { e.AccountId = 34 }),
		"the same already": track(func(e *TimeEntry) { e.Seconds, e.RoundedSeconds = 4500, 4500 }),
	}
	st.Assert(t, s.db.New().Exec("UPDATE projects SET archived_at = ?", now).Error, nil)
	before := map[uint]TimeEntry{}

	for _, group := range []map[string]uint{rounds, stays} {
		for _, id := range group {
			before[id] = s.stored(id)
		}
	}

	_, rounded, err := s.db.UpdateTimeSettings(33, rounding(RoundingNearest, 15))
	st.Assert(t, err, nil)
	st.Expect(t, rounded, int64(4))

	for name, id := range rounds {
		entry, want := s.stored(id), before[id]

		if entry.RoundedSeconds != 4500 || !entry.UpdatedAt.After(now) {
			t.Errorf("%s has %d rounded seconds since %s", name, entry.RoundedSeconds, entry.UpdatedAt)
		}

		want.RoundedSeconds, want.UpdatedAt = entry.RoundedSeconds, entry.UpdatedAt
		st.Expect(t, entry, want)
	}

	for _, id := range stays {
		st.Expect(t, s.stored(id), before[id])
	}

	// Without rounding they are worth the exact time again.
	_, rounded, err = s.db.UpdateTimeSettings(33, rounding(RoundingNone, 15))
	st.Assert(t, err, nil)
	st.Expect(t, rounded, int64(4))

	for _, id := range rounds {
		st.Expect(t, s.stored(id).RoundedSeconds, int64(4080))
	}
}

//
// TestUpdateTimeSettings06 - time that came off an invoice can have an older rounding. Only another rounding touches it,
// and neither another format nor a step that is not in use.
//
func TestUpdateTimeSettings06(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website refresh"))
	entry := s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.Seconds, e.RoundedSeconds = 4080, 5400 })

	for _, row := range []struct {
		input   TimeSettingsInput
		rounded int64
	}{
		{choices(TimeFormatDecimal, RoundingNone, 15, true, 10), 0},
		{choices(TimeFormatDecimal, RoundingNone, 30, false, 12), 0},
		{choices(TimeFormatDecimal, RoundingUp, 6, false, 12), 1},
		{choices(TimeFormatClock, RoundingUp, 6, true, 12), 0},
		{choices(TimeFormatClock, RoundingUp, 15, true, 12), 1},
		{choices(TimeFormatClock, RoundingNearest, 15, true, 12), 0}, // 1:08 is 1:15 in both
	} {
		_, rounded, err := s.db.UpdateTimeSettings(33, row.input)
		st.Assert(t, err, nil)
		st.Expect(t, rounded, row.rounded)
	}

	st.Expect(t, s.entry(entry.Id).RoundedSeconds, int64(4500))
}

//
// TestUpdateTimeSettings07 - when the time cannot be rounded, the settings are not saved either.
//
func TestUpdateTimeSettings07(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website refresh"))
	s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.Seconds, e.RoundedSeconds = 4080, 4080 })
	st.Assert(t, s.db.New().Exec("CREATE TRIGGER no_change BEFORE UPDATE ON time_entries BEGIN SELECT RAISE(ABORT, 'no'); END").Error, nil)

	_, _, err := s.db.UpdateTimeSettings(33, rounding(RoundingUp, 15))
	st.Reject(t, err, nil)

	settings, err := s.db.GetTimeSettings(33)
	st.Expect(t, err, nil)
	st.Expect(t, settings, defaultTimeSettings(33))
}

//
// TestUpdateTimeSettings08 - time that is added while the rounding changes never keeps the old rounding.
//
func TestUpdateTimeSettings08(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website refresh"))
	problems, group := [21]error{}, sync.WaitGroup{}

	for number := range problems {
		group.Go(func() {
			if number == 10 {
				_, _, problems[number] = s.db.UpdateTimeSettings(33, rounding(RoundingUp, 15))
				return
			}

			input := hours(project.Id, s.design.Id)
			input.Seconds = cents(4080)
			_, _, problems[number] = s.db.CreateTimeEntry(33, s.asOwner(), input)
		})
	}

	group.Wait()
	st.Assert(t, errors.Join(problems[:]...), nil)

	count := 0
	st.Expect(t, s.db.New().Model(&TimeEntry{}).Where("seconds = 4080 AND rounded_seconds = 4500").Count(&count).Error, nil)
	st.Expect(t, count, 20)
}

//
// TestIsClosed01 - the lock date itself is closed, and the day after it is open. Without a lock date nothing is closed.
//
func TestIsClosed01(t *testing.T) {
	settings := TimeSettings{LockDate: "2027-02-28"}

	for date, closed := range map[day.Day]bool{"2027-02-27": true, "2027-02-28": true, "2027-03-01": false, "2026-12-31": true} {
		st.Expect(t, settings.IsClosed(date), closed)
		st.Expect(t, TimeSettings{}.IsClosed(date), false)
	}
}

/* End File */
