//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"testing"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/day"
)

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
