//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package cron

import (
	"regexp"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/fakestripe"
	"app.skyclerk.com/backend/library/mailer"
	"app.skyclerk.com/backend/library/stripe"
	"app.skyclerk.com/backend/models"
)

//
// findJob returns the job with this name from the real list.
//
func findJob(t *testing.T, name string) Job {
	for _, job := range Jobs() {
		if job.Name == name {
			return job
		}
	}

	t.Fatal("no job " + name)

	return Job{}
}

//
// TestJobs01 - every job has a name that is a good key and an interval that the timer and the cleaning allow.
//
func TestJobs01(t *testing.T) {
	kebab := regexp.MustCompile(`^[a-z]+(-[a-z]+)*$`)
	seen := map[string]bool{}

	for _, job := range Jobs() {
		st.Expect(t, seen[job.Name], false)
		st.Expect(t, kebab.MatchString(job.Name), true)
		st.Expect(t, len(job.Name) <= 50, true)
		st.Expect(t, job.Every >= time.Minute, true)
		st.Expect(t, job.Run != nil, true)

		// The cleaning must not delete the run from which the interval counts.
		st.Expect(t, job.Every < keepJobRunsDays*24*time.Hour, true)

		seen[job.Name] = true
	}
}

//
// TestJobs02 - how often the jobs run.
//
func TestJobs02(t *testing.T) {
	st.Expect(t, findJob(t, "expire-trials").Every, 50*time.Minute)
	st.Expect(t, findJob(t, "send-emails").Every, 5*time.Minute)
	st.Expect(t, findJob(t, "stripe-import").Every, 30*time.Minute)
	st.Expect(t, findJob(t, "read-receipts").Every, 5*time.Minute)
	st.Expect(t, findJob(t, "clean-job-runs").Every, 24*time.Hour)
}

//
// TestJobs03 - the real list runs as a whole and leaves one row for each job.
//
func TestJobs03(t *testing.T) {
	runner, clock := newTestRunner(t, Jobs()...)

	trial := models.Billing{Status: "Trial", TrialExpire: time.Now().Add(-time.Hour)}
	st.Expect(t, runner.db.New().Create(&trial).Error, nil)

	for _, result := range runner.RunDue(longWait) {
		st.Expect(t, result.Status, StatusOk)
		st.Expect(t, len(jobRuns(t, runner, result.Job)), 1)
	}

	st.Expect(t, runner.db.New().First(&trial, trial.Id).Error, nil)
	st.Expect(t, trial.Status, "Expired")

	// Half an hour later the emails, the import and the receipts are due again, and the other two are not.
	clock.Move(30 * time.Minute)
	statuses := []string{}

	for _, result := range runner.RunDue(longWait) {
		statuses = append(statuses, result.Status)
	}

	st.Expect(t, statuses, []string{StatusSkipped, StatusOk, StatusOk, StatusOk, StatusSkipped})
}

//
// TestJobs04 - the Stripe import brings in the charges of a connected account.
//
func TestJobs04(t *testing.T) {
	runner, _ := newTestRunner(t, findJob(t, "stripe-import"))

	fake := fakestripe.New(t)
	t.Cleanup(stripe.UseServer(fake.URL))
	fake.AddCustomer("acct_1", fakestripe.Customer{Id: "cus_1", Email: "jane@example.com"})
	fake.AddCharge("acct_1", fakestripe.Charge{Id: "ch_1", Customer: "cus_1", Amount: 1500, Fee: 74, Currency: "usd", Status: "succeeded", Created: 1487817600})

	connection := models.ConnectedAccounts{AccountID: 33, Connection: "Stripe", StripeUserID: "acct_1", StripeScope: "read_only"}
	st.Expect(t, runner.db.New().Create(&connection).Error, nil)

	st.Expect(t, runner.RunDue(longWait)[0].Status, StatusOk)

	// The charge and its fee.
	count := 0
	st.Expect(t, runner.db.New().Model(&models.Ledger{}).Where("LedgerAccountId = ?", 33).Count(&count).Error, nil)
	st.Expect(t, count, 2)
}

//
// TestJobs05 - the job sends an email that waits, and says how many in job_runs.
//
func TestJobs05(t *testing.T) {
	runner, clock := newTestRunner(t, findJob(t, "send-emails"))
	mail := mailer.UseStandIn(t)

	message := models.EmailMessage{AccountId: 33, To: "ana@acme.example", Subject: "Invoice", Attachments: "[]", Headers: "{}", Status: models.EmailQueued, NextAttemptAt: clock.Now()}
	st.Assert(t, runner.db.CreateEmailMessage(&message), nil)

	st.Expect(t, runner.RunDue(longWait), []Result{{Job: "send-emails", Status: "ok", Detail: "sent 1"}})
	st.Expect(t, len(mail.Sent()), 1)
}

//
// TestCleanJobRuns01 - a run of 31 days ago goes, and one of 29 days ago stays.
//
func TestCleanJobRuns01(t *testing.T) {
	runner, clock := newTestRunner(t, findJob(t, "clean-job-runs"))

	runner.db.StartJobRun("send-emails", clock.Now().AddDate(0, 0, -31))
	kept, _ := runner.db.StartJobRun("send-emails", clock.Now().AddDate(0, 0, -29))

	st.Expect(t, runner.RunDue(longWait), []Result{{Job: "clean-job-runs", Status: "ok", Detail: "deleted 1"}})

	rows := jobRuns(t, runner, "send-emails")
	st.Expect(t, len(rows), 1)
	st.Expect(t, rows[0].Id, kept.Id)
	st.Expect(t, len(jobRuns(t, runner, "clean-job-runs")), 1)
}

/* End File */
