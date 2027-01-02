//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"time"

	"app.skyclerk.com/backend/services"
)

// JobRun is the record of one run of a scheduled job. A run covers all businesses, so it has no account.
type JobRun struct {
	Id         uint       `gorm:"primary_key" json:"id"`
	Job        string     `sql:"not null" gorm:"type:varchar(50);index:idx_job_runs_job_started" json:"job"`
	StartedAt  time.Time  `sql:"not null" gorm:"index:idx_job_runs_job_started" json:"started_at"`
	FinishedAt *time.Time `json:"finished_at"` // NULL while it runs, or when the server stopped in the middle
	Ok         bool       `sql:"not null" json:"ok"`
	Detail     string     `sql:"not null;type:TEXT" json:"detail"` // Counts and ids only, never names, email addresses or amounts
}

//
// StartJobRun writes down that a job starts. SQLite compares times as text, so every time in this table
// is in UTC.
//
func (t *DB) StartJobRun(job string, now time.Time) (JobRun, error) {
	run := JobRun{Job: job, StartedAt: now.UTC()}

	err := t.New().Create(&run).Error

	return run, err
}

//
// FinishJobRun writes down how a run ended.
//
func (t *DB) FinishJobRun(id uint, now time.Time, ok bool, detail string) error {
	return t.New().Model(&JobRun{}).Where("id = ?", id).Updates(map[string]interface{}{
		"finished_at": now.UTC(),
		"ok":          ok,
		"detail":      detail,
	}).Error
}

//
// GetLastJobRun returns the newest run of a job, and false when it never ran.
//
func (t *DB) GetLastJobRun(job string) (JobRun, bool) {
	run := JobRun{}

	result := t.New().Where("job = ?", job).Order("started_at DESC, id DESC").First(&run)

	// A job that runs too early does no harm, and one that never runs does. So an error counts as "never ran".
	if result.Error != nil {
		if !result.RecordNotFound() {
			services.Critical(result.Error)
		}

		return JobRun{}, false
	}

	return run, true
}

//
// DeleteJobRunsBefore removes the runs that started before the moment, and returns how many there were.
//
func (t *DB) DeleteJobRunsBefore(moment time.Time) (int64, error) {
	result := t.New().Where("started_at < ?", moment.UTC()).Delete(&JobRun{})

	return result.RowsAffected, result.Error
}

/* End File */
