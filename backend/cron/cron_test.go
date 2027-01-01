//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package cron

import (
	"testing"
	"time"

	"github.com/nbio/st"
	"github.com/robfig/cron"
)

//
// TestStart01 - what is due runs at the start of the server, and not first when the timer comes.
//
func TestStart01(t *testing.T) {
	job, started, release := slowJob("slow")
	runner, _ := newTestRunner(t, job)

	// It never returns. Its timer first comes long after this test.
	go Start(runner.db, runner)

	select {
	case <-started:
	case <-time.After(longWait / 2):
		t.Fatal("the job did not start")
	}

	release <- true
	waitUntilFree(t, runner)
}

//
// TestNewTimer01 - every minute the timer has the runner start what is due, and every ten seconds it pings the
// database.
//
func TestNewTimer01(t *testing.T) {
	job, started, release := slowJob("slow")
	runner, _ := newTestRunner(t, job)

	entries := newTimer(runner.db, runner).Entries()
	st.Expect(t, len(entries), 2)
	st.Expect(t, entries[0].Schedule, cron.Every(time.Minute))
	st.Expect(t, entries[1].Schedule, cron.Every(10*time.Second))

	// Asking again while a job is busy does not start it again.
	entries[0].Job.Run()
	<-started
	entries[0].Job.Run()
	entries[1].Job.Run()

	release <- true
	waitUntilFree(t, runner)
	st.Expect(t, len(jobRuns(t, runner, "slow")), 1)
}

/* End File */
