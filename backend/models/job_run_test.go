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
// TestJobRun01 - a run starts without an end, and its end is written on the same row.
//
func TestJobRun01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	started := time.Date(2027, 3, 6, 15, 15, 2, 0, time.UTC)

	_, found := db.GetLastJobRun("send-emails")
	st.Expect(t, found, false)

	run, err := db.StartJobRun("send-emails", started)
	st.Expect(t, err, nil)
	st.Expect(t, run.Id > 0, true)

	last, found := db.GetLastJobRun("send-emails")
	st.Expect(t, found, true)
	st.Expect(t, last.Id, run.Id)
	st.Expect(t, last.Job, "send-emails")
	st.Expect(t, last.StartedAt.Equal(started), true)
	st.Expect(t, last.FinishedAt == nil, true)
	st.Expect(t, last.Ok, false)
	st.Expect(t, last.Detail, "")

	st.Expect(t, db.FinishJobRun(run.Id, started.Add(3*time.Second), true, "2 emails sent"), nil)

	last, _ = db.GetLastJobRun("send-emails")
	st.Expect(t, last.Id, run.Id)
	st.Expect(t, last.StartedAt.Equal(started), true)
	st.Expect(t, last.FinishedAt.Equal(started.Add(3*time.Second)), true)
	st.Expect(t, last.Ok, true)
	st.Expect(t, last.Detail, "2 emails sent")
}

//
// TestGetLastJobRun01 - the last run is the one that started last, whatever the zone of its time and the order
// of the rows. Runs of other jobs do not count.
//
func TestGetLastJobRun01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	noon := time.Date(2027, 3, 6, 12, 0, 0, 0, time.UTC)

	// 19:00 in Tokyo is two hours before noon in UTC, although its text is later.
	newest, _ := db.StartJobRun("send-emails", noon)
	db.StartJobRun("send-emails", noon.Add(-2*time.Hour).In(time.FixedZone("Tokyo", 9*3600)))
	db.StartJobRun("budget-alerts", noon.Add(time.Hour))

	last, found := db.GetLastJobRun("send-emails")
	st.Expect(t, found, true)
	st.Expect(t, last.Id, newest.Id)
}

//
// TestDeleteJobRunsBefore01 - only the runs that started before the moment go.
//
func TestDeleteJobRunsBefore01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	moment := time.Date(2027, 3, 6, 12, 0, 0, 0, time.UTC)

	db.StartJobRun("send-emails", moment.Add(-time.Hour))
	db.StartJobRun("budget-alerts", moment.Add(-time.Second))
	kept, _ := db.StartJobRun("send-emails", moment)

	// The same moment written in another zone.
	count, err := db.DeleteJobRunsBefore(moment.In(time.FixedZone("Tokyo", 9*3600)))
	st.Expect(t, err, nil)
	st.Expect(t, count, int64(2))

	rows := []JobRun{}
	st.Expect(t, db.New().Find(&rows).Error, nil)
	st.Expect(t, len(rows), 1)
	st.Expect(t, rows[0].Id, kept.Id)
}

//
// TestJobRunIndex01 - the index that finds the last run has both columns, in this order.
//
func TestJobRunIndex01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	columns := []string{}
	st.Expect(t, db.New().Raw("SELECT name FROM pragma_index_info('idx_job_runs_job_started') ORDER BY seqno").Pluck("name", &columns).Error, nil)
	st.Expect(t, columns, []string{"job", "started_at"})
}

/* End File */
