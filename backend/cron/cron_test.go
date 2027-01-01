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

	// A slow job does not hold the timer.
	entries[0].Job.Run()
	<-started
	entries[0].Job.Run()
	entries[1].Job.Run()

	release <- true
	waitUntilFree(t, runner)
	st.Expect(t, len(jobRuns(t, runner, "slow")), 1)
}

/* End File */
