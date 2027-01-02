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
	if !isSecret("CRON_SECRET", c.GetHeader("X-Cron-Secret")) {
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
// isSecret says whether the value is the secret that the server has in this setting. Without a secret on the server
// nothing is.
//
func isSecret(setting string, value string) bool {
	secret := os.Getenv(setting)

	return len(secret) > 0 && sameText(secret, value)
}

//
// sameText compares two texts in a time that tells nothing about them. The sums have the same length for every value.
//
func sameText(one string, other string) bool {
	oneSum := sha256.Sum256([]byte(one))
	otherSum := sha256.Sum256([]byte(other))

	return subtle.ConstantTimeCompare(oneSum[:], otherSum[:]) == 1
}

/* End File */
