//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"slices"
	"time"

	validation "github.com/go-ozzo/ozzo-validation"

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

// roundUnbilledTime rounds all unbilled time of a business again, in the same way as duration.Round. Every number in it is
// whole, so SQLite drops the rest of the division. It writes only the rows that differ, because each one that it writes is
// loaded again by every device.
const roundUnbilledTime = `UPDATE time_entries
	SET rounded_seconds = ((seconds + ?) / ?) * ?, updated_at = ?
	WHERE account_id = ? AND deleted_at IS NULL AND invoice_id = 0 AND billed_manually = 0
		AND rounded_seconds <> ((seconds + ?) / ?) * ?`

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

// TimeSettingsInput are the choices as somebody sends them. The pointers tell a field that was left out from a 0 or a false.
type TimeSettingsInput struct {
	TimeFormat       *string `json:"time_format"`
	RoundingMode     *string `json:"rounding_mode"`
	RoundingMinutes  *int    `json:"rounding_minutes"`
	LongTimerEnabled *bool   `json:"long_timer_enabled"`
	LongTimerHours   *int    `json:"long_timer_hours"`
}

//
// Validate checks that every field is there and has a value that the app knows. The step and the hours are checked also
// while they are switched off, because switching them on again brings them back.
//
func (i *TimeSettingsInput) Validate(db Datastore, action string, userId uint, accountId uint, objId uint) error {
	return validation.ValidateStruct(i,
		validation.Field(&i.TimeFormat,
			validation.NotNil.Error("The time_format field is required."),
			oneOf(i.TimeFormat, "Choose hhmm or decimal.", TimeFormatClock, TimeFormatDecimal),
		),
		validation.Field(&i.RoundingMode,
			validation.NotNil.Error("The rounding_mode field is required."),
			oneOf(i.RoundingMode, "Choose none, nearest or up.", RoundingNone, RoundingNearest, RoundingUp),
		),
		validation.Field(&i.RoundingMinutes,
			validation.NotNil.Error("The rounding_minutes field is required."),
			oneOf(i.RoundingMinutes, "Choose 6, 15 or 30 minutes.", 6, 15, 30),
		),
		validation.Field(&i.LongTimerEnabled, validation.NotNil.Error("The long_timer_enabled field is required.")),
		validation.Field(&i.LongTimerHours,
			validation.NotNil.Error("The long_timer_hours field is required."),
			validation.By(func(value interface{}) error {
				if i.LongTimerHours != nil && (*i.LongTimerHours < 1 || *i.LongTimerHours > 23) {
					return errors.New("Type a number from 1 to 23.")
				}

				return nil
			}),
		),
	)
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
// UpdateTimeSettings saves settings that passed Validate, and returns them with the number of entries whose rounded time
// changed. Another rounding also counts for all time that is not billed yet, approved and closed time too. Both are in one
// transaction, so nobody can add time with the old rounding in between.
//
func (t *DB) UpdateTimeSettings(accountId uint, input TimeSettingsInput) (TimeSettings, int64, error) {
	settings, rounded := TimeSettings{}, int64(0)

	err := t.Transaction(func(tx Datastore) error {
		before, err := tx.GetTimeSettings(accountId)

		if err != nil {
			return err
		}

		settings = before
		settings.TimeFormat = *input.TimeFormat
		settings.RoundingMode = *input.RoundingMode
		settings.RoundingMinutes = *input.RoundingMinutes
		settings.LongTimerEnabled = *input.LongTimerEnabled
		settings.LongTimerHours = *input.LongTimerHours

		// A repeat writes nothing. The first save stores the row also when it has only defaults.
		if settings == before && before.Id != 0 {
			return nil
		}

		if err := tx.New().Save(&settings).Error; err != nil {
			return err
		}

		if settings.roundsLike(before) {
			return nil
		}

		rounded, err = roundUnbilled(tx, settings)

		return err
	})

	if err != nil {
		return TimeSettings{}, 0, err
	}

	return settings, rounded, nil
}

//
// IsClosed says whether the time of a day may no longer change.
//
func (s TimeSettings) IsClosed(date day.Day) bool {
	return !s.LockDate.IsZero() && !date.After(s.LockDate)
}

// ------------------ Helper Functions --------------------- //

//
// oneOf checks that a value that was sent is one of a few. The In of the validation package lets a 0 and a blank text
// through.
//
func oneOf[Value comparable](sent *Value, problem string, allowed ...Value) validation.Rule {
	return validation.By(func(value interface{}) error {
		if sent == nil || slices.Contains(allowed, *sent) {
			return nil
		}

		return errors.New(problem)
	})
}

//
// roundingStep returns the step of the rounding in seconds, and what to add to a time before it is divided by the step
// without a rest. No rounding is a step of one second.
//
func (s TimeSettings) roundingStep() (step int64, extra int64) {
	step = int64(s.RoundingMinutes) * 60

	switch s.RoundingMode {
	case RoundingNearest:
		return step, step / 2
	case RoundingUp:
		return step, step - 1
	default:
		return 1, 0
	}
}

//
// roundsLike says whether two settings round every time in the same way. The minutes do not count while rounding is off.
//
func (s TimeSettings) roundsLike(other TimeSettings) bool {
	step, extra := s.roundingStep()
	otherStep, otherExtra := other.roundingStep()

	return step == otherStep && extra == otherExtra
}

//
// roundUnbilled gives all unbilled time of a business the rounding of its settings, and returns how many entries changed.
// A timer that runs is rounded without the part that runs now, as it is stored.
//
func roundUnbilled(tx Datastore, settings TimeSettings) (int64, error) {
	step, extra := settings.roundingStep()
	changed := tx.New().Exec(roundUnbilledTime, extra, step, step, time.Now(), settings.AccountId, extra, step, step)

	return changed.RowsAffected, changed.Error
}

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
