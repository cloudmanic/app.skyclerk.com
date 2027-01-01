//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package cron

import (
	"fmt"
	"time"

	"app.skyclerk.com/backend/cron/account"
	"app.skyclerk.com/backend/cron/sync"
	"app.skyclerk.com/backend/library/mailer"
	"app.skyclerk.com/backend/library/snapclerk"
	"app.skyclerk.com/backend/models"
)

// keepJobRunsDays is how long the record of a run is kept.
const keepJobRunsDays = 30

// Job is one kind of scheduled work. Run finds everything that is due at now and does it.
//
// The server sleeps without traffic, and it can stop in the middle of a run. So a job:
//   - asks what is due now, and never counts on the time of day or on a run yesterday;
//   - is safe to run twice: it claims a row on the row itself, and acts only when the claim changed it;
//   - never reads job_runs to decide which rows are done;
//   - goes on after an error in one row, and returns an error at the end that says how many failed;
//   - handles at most 200 rows in a run and leaves the rest for the next one;
//   - takes a day from the time zone of the business, with day.Today(zone, now);
//   - does not start a goroutine without its own recover, because the runner cannot catch a panic there.
type Job struct {
	Name string // stable, kebab-case; it is the key in job_runs

	// Every is the shortest time between two starts. The call that wakes the server comes every 15 minutes,
	// sometimes a few seconds early, so work for every call needs 10 minutes or less here.
	Every time.Duration

	// Run returns what it did, for job_runs: counts and ids, never names, email addresses or amounts. The
	// log of the call that wakes the server is public and shows it too.
	Run func(db models.Datastore, now time.Time) (detail string, err error)
}

//
// Jobs returns every scheduled job.
//
func Jobs() []Job {
	return []Job{
		{Name: "expire-trials", Every: 50 * time.Minute, Run: withoutResult(account.ExpireTrails)},
		{Name: "send-emails", Every: 5 * time.Minute, Run: mailer.RetryQueued},
		{Name: "stripe-import", Every: 30 * time.Minute, Run: withoutResult(sync.StripeSync)},
		{Name: "read-receipts", Every: 5 * time.Minute, Run: withoutResult(snapclerk.ReadPending)},
		{Name: "clean-job-runs", Every: 24 * time.Hour, Run: cleanJobRuns},
	}
}

//
// withoutResult makes a job of a function that logs its own errors and returns nothing.
//
func withoutResult(work func(db models.Datastore)) func(models.Datastore, time.Time) (string, error) {
	return func(db models.Datastore, now time.Time) (string, error) {
		work(db)

		return "", nil
	}
}

//
// cleanJobRuns deletes old records of runs, so that the table stays small.
//
func cleanJobRuns(db models.Datastore, now time.Time) (string, error) {
	count, err := db.DeleteJobRunsBefore(now.AddDate(0, 0, -keepJobRunsDays))

	if err != nil {
		return "", err
	}

	return fmt.Sprintf("deleted %d", count), nil
}

/* End File */
