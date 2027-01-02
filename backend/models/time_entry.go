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

// timeEntryUserIndex is for the newest entries of one person in a business. It is written as SQL because GORM puts
// the columns of an index in the order of the struct, where the id comes first.
const timeEntryUserIndex = "CREATE INDEX IF NOT EXISTS idx_time_entries_account_user ON time_entries (account_id, user_id, id)"

// TimeEntry is time that a person worked on a task of a project. It keeps the rate and the billable mark that it
// got when it was made, whatever happens to the project later.
//
// Because of DeletedAt, GORM leaves deleted entries out by itself, but not in raw SQL. Write "deleted_at IS NULL"
// there, or deleted time counts again.
type TimeEntry struct {
	Id             uint       `gorm:"primary_key" json:"id"`
	CreatedAt      time.Time  `sql:"not null" json:"created_at"`
	UpdatedAt      time.Time  `sql:"not null" json:"updated_at"`
	DeletedAt      *time.Time `gorm:"index" json:"deleted_at"`
	AccountId      uint       `sql:"not null" gorm:"index" json:"account_id"`
	UserId         uint       `sql:"not null" gorm:"index" json:"user_id"`
	ProjectId      uint       `sql:"not null" gorm:"index" json:"project_id"`
	TaskId         uint       `sql:"not null" gorm:"index" json:"task_id"`
	Date           day.Day    `sql:"not null;type:TEXT;default:''" json:"date"`
	Seconds        int64      `sql:"not null;default:0" json:"seconds"`
	RoundedSeconds int64      `sql:"not null;default:0" json:"rounded_seconds"`
	TimerStartedAt *time.Time `json:"timer_started_at"` // Set = a timer is running
	Billable       bool       `sql:"not null;default:0" json:"billable"`
	RateCents      int64      `sql:"not null;default:0" json:"rate_cents"`
	RateSource     string     `sql:"not null;default:''" gorm:"type:varchar(15)" json:"rate_source"` // Where RateCents came from, one of the sources in rates
	CostRateCents  int64      `sql:"not null;default:0" json:"cost_rate_cents"`                      // What an hour of this person cost the business then. No reply may show it to a member
	InvoiceId      uint       `sql:"not null;default:0" gorm:"index" json:"invoice_id"`              // 0 = on no invoice
	BilledManually bool       `sql:"not null;default:0" json:"billed_manually"`
}

// TimerRef is a running timer as a refusal shows it, so that the reader knows whom to ask to stop it.
type TimerRef struct {
	TimeEntryId uint    `json:"time_entry_id"`
	User        UserRef `json:"user"`
	Date        day.Day `json:"date"`
}

// timerRow is a running timer with the login of the person it belongs to.
type timerRow struct {
	Id        uint
	TaskId    uint
	UserId    uint
	Date      day.Day
	FirstName string
	LastName  string
	Email     string
}

// ------------------ Helper Functions --------------------- //

//
// findTimers returns the running timers of a business that match a condition on time_entries as "e", the oldest
// first. A timer of somebody whose login is gone is in it too, without a name.
//
func findTimers(db Datastore, accountId uint, where string, args ...interface{}) ([]timerRow, error) {
	sql := `SELECT e.id, e.task_id, e.user_id, e.date, u.first_name, u.last_name, u.email
		FROM time_entries e
		LEFT JOIN users u ON u.id = e.user_id
		WHERE e.account_id = ? AND e.deleted_at IS NULL AND e.timer_started_at IS NOT NULL AND ` + where + `
		ORDER BY e.id`

	timers := []timerRow{}
	err := db.New().Raw(sql, append([]interface{}{accountId}, args...)...).Scan(&timers).Error

	return timers, err
}

//
// timerRefs returns the timers as a refusal shows them.
//
func timerRefs(timers []timerRow) []TimerRef {
	refs := []TimerRef{}

	for _, timer := range timers {
		refs = append(refs, TimerRef{
			TimeEntryId: timer.Id,
			User:        UserRef{Id: timer.UserId, Name: PersonName(timer.FirstName, timer.LastName, timer.Email)},
			Date:        timer.Date,
		})
	}

	return refs
}

/* End File */
