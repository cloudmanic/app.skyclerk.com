//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"time"

	"app.skyclerk.com/backend/library/day"
)

// How hours look.
const (
	TimeFormatClock   = "hhmm"    // 1:30
	TimeFormatDecimal = "decimal" // 1.50
)

// How somebody types time.
const (
	TimerModeDuration = "duration"
	TimerModeStartEnd = "start_end"
)

// How the time of an entry is rounded for everything about money.
const (
	RoundingNone    = "none"
	RoundingNearest = "nearest"
	RoundingUp      = "up"
)

// TimeSettings are the choices of a business about its time. Read them with GetTimeSettings, because most businesses
// have no row.
//
// The defaults are in defaultTimeSettings and not in the tags, because GORM would then store true for a
// LongTimerEnabled that says false.
type TimeSettings struct {
	Id               uint      `gorm:"primary_key" json:"id"`
	CreatedAt        time.Time `sql:"not null" json:"created_at"`
	UpdatedAt        time.Time `sql:"not null" json:"updated_at"`
	AccountId        uint      `sql:"not null" gorm:"unique_index" json:"account_id"`
	TimeFormat       string    `sql:"not null" gorm:"type:varchar(10)" json:"time_format"`
	TimerMode        string    `sql:"not null" gorm:"type:varchar(10)" json:"timer_mode"`
	RoundingMode     string    `sql:"not null" gorm:"type:varchar(10)" json:"rounding_mode"`
	RoundingMinutes  int       `sql:"not null" json:"rounding_minutes"` // 6, 15 or 30
	LongTimerEnabled bool      `sql:"not null" json:"long_timer_enabled"`
	LongTimerHours   int       `sql:"not null" json:"long_timer_hours"`               // 1 to 23
	LockDate         day.Day   `sql:"not null;type:TEXT;default:''" json:"lock_date"` // Time up to and including this day is closed. Blank = nothing is
}

//
// GetTimeSettings returns the time settings of a business. A business that never changed them has no row and gets the
// defaults, with an Id of 0.
//
func (t *DB) GetTimeSettings(accountId uint) (TimeSettings, error) {
	settings := TimeSettings{}
	result := t.New().Where("account_id = ?", accountId).First(&settings)

	if result.RecordNotFound() {
		return defaultTimeSettings(accountId), nil
	}

	return settings, result.Error
}

//
// IsClosed says whether the time of a day may no longer change.
//
func (s TimeSettings) IsClosed(date day.Day) bool {
	return !s.LockDate.IsZero() && !date.After(s.LockDate)
}

// ------------------ Helper Functions --------------------- //

//
// defaultTimeSettings are the settings of a business that never chose any.
//
func defaultTimeSettings(accountId uint) TimeSettings {
	return TimeSettings{
		AccountId:        accountId,
		TimeFormat:       TimeFormatClock,
		TimerMode:        TimerModeDuration,
		RoundingMode:     RoundingNone,
		RoundingMinutes:  15,
		LongTimerEnabled: true,
		LongTimerHours:   10,
	}
}

/* End File */
