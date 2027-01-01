//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"crypto/sha256"
	"crypto/subtle"
	"net/http"
	"os"
	"time"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/cron"
	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/response"
)

// cronTickWait is how long a tick waits for the jobs that it starts. The open request keeps the machine awake
// while they work, and the proxy in front of the server closes a request that is silent for a minute.
const cronTickWait = 50 * time.Second

// JobRunner runs the scheduled jobs that are due.
type JobRunner interface {
	RunDue(wait time.Duration) []cron.Result
}

//
// SetJobRunner sets the runner that CronTick uses. It must be the one that the timer uses, because its locks
// keep a job from running twice at the same time.
//
func (t *Controller) SetJobRunner(runner JobRunner) {
	t.jobRunner = runner
}

//
// CronTick runs the scheduled jobs that are due. A call from outside wakes the server, whose own timer stands
// still while the machine sleeps.
//
func (t *Controller) CronTick(c *gin.Context) {
	if !isCronSecret(c.GetHeader("X-Cron-Secret")) {
		response.Fail(c, apperr.Unauthorized("Not allowed."))
		return
	}

	ranAt := time.Now().UTC().Truncate(time.Second)
	results := t.jobRunner.RunDue(cronTickWait)

	// The caller prints this reply in a public log, and an error can hold anything.
	for i := range results {
		if results[i].Status == cron.StatusFailed {
			results[i].Detail = "See job_runs."
		}
	}

	c.JSON(http.StatusOK, gin.H{"ran_at": ranAt, "jobs": results})
}

//
// isCronSecret says whether the value is the secret of the server. Without a secret on the server nothing is.
// The sums have the same length for every value, so the time this takes tells nothing about the secret.
//
func isCronSecret(value string) bool {
	secret := os.Getenv("CRON_SECRET")

	if len(secret) == 0 {
		return false
	}

	want := sha256.Sum256([]byte(secret))
	got := sha256.Sum256([]byte(value))

	return subtle.ConstantTimeCompare(want[:], got[:]) == 1
}

/* End File */
