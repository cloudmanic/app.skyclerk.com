//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package cron

import (
	"fmt"
	"runtime/debug"
	"sync"
	"time"

	"app.skyclerk.com/backend/models"
	"app.skyclerk.com/backend/services"
)

// What can happen to a job in one call of RunDue.
const (
	StatusOk      = "ok"
	StatusFailed  = "failed"
	StatusSkipped = "skipped" // its interval has not passed
	StatusRunning = "running" // it was busy already, or it was not ready in time
)

// stuckAfter is how long a run may take before the log says so. Reading the most receipts that one run takes stays
// far below it.
const stuckAfter = 3 * time.Hour

// Result says what happened to one job in one call of RunDue. The detail of a failed job is the error, which
// is only for us.
type Result struct {
	Job    string `json:"job"`
	Status string `json:"status"`
	Detail string `json:"detail"`
}

// Runner starts jobs. One Runner is shared by the timer and the endpoint, so they cannot overlap.
//
// The locks are in memory, which is enough because one process serves all requests. A run that never
// finished does not block its job: a restart clears the locks.
type Runner struct {
	db    models.Datastore
	jobs  []Job
	locks []sync.Mutex     // one for each job, at the same place
	now   func() time.Time // the clock, which a test replaces
}

//
// NewRunner returns a runner for these jobs.
//
func NewRunner(db models.Datastore, jobs []Job) *Runner {
	return &Runner{db: db, jobs: jobs, locks: make([]sync.Mutex, len(jobs)), now: time.Now}
}

//
// RunDue runs every job whose interval has passed, one after the other. It returns after wait at the latest; a
// job that is still busy then goes on in the background, and so do the jobs after it.
//
func (r *Runner) RunDue(wait time.Duration) []Result {
	type finished struct {
		index  int
		result Result
	}

	results := make([]Result, len(r.jobs))

	for i, job := range r.jobs {
		results[i] = Result{Job: job.Name, Status: StatusRunning}
	}

	// There is room for every result, so the jobs never wait for a caller that is gone.
	done := make(chan finished, len(r.jobs))

	go func() {
		defer close(done)

		for i := range r.jobs {
			done <- finished{index: i, result: r.runIfDue(i)}
		}
	}()

	timeout := time.After(wait)

	for {
		select {
		case one, more := <-done:
			if !more {
				return results
			}

			results[one.index] = one.result

		case <-timeout:
			return results
		}
	}
}

//
// runIfDue runs one job if nobody else runs it and its interval has passed. It holds the lock from the question
// "when did it last run" to the end of the run, so that two calls cannot both find it due.
//
func (r *Runner) runIfDue(index int) Result {
	job := r.jobs[index]

	// Round drops Go's monotonic clock, which stands still while the machine sleeps.
	now := r.now().Round(0)

	if !r.locks[index].TryLock() {
		r.warnWhenStuck(job, now)

		return Result{Job: job.Name, Status: StatusRunning}
	}

	defer r.locks[index].Unlock()

	// The interval counts from the start of the last run, also when that run failed or never finished.
	if last, found := r.db.GetLastJobRun(job.Name); found && last.StartedAt.Add(job.Every).After(now) {
		return Result{Job: job.Name, Status: StatusSkipped}
	}

	// The timer comes just after a whole second, each time a little sooner or later. Without the rounding a job
	// would often miss the turn on which its interval ends, and wait for the next.
	run, err := r.db.StartJobRun(job.Name, now.Truncate(time.Second))

	// Without a row nothing would keep the job from starting again at every call.
	if err != nil {
		return r.failed(job, fmt.Errorf("the start was not recorded: %w", err))
	}

	detail, err := r.call(job, now)
	result := Result{Job: job.Name, Status: StatusOk, Detail: detail}

	if err != nil {
		result = r.failed(job, err)
	}

	if err := r.db.FinishJobRun(run.Id, r.now().Round(0), result.Status == StatusOk, result.Detail); err != nil {
		services.Critical(fmt.Errorf("the end of job %s was not recorded: %w", job.Name, err))
	}

	return result
}

//
// warnWhenStuck logs a job that has been busy for very long. Such a job keeps its lock and never runs again until
// the server restarts, and nothing else would show it.
//
func (r *Runner) warnWhenStuck(job Job, now time.Time) {
	if last, found := r.db.GetLastJobRun(job.Name); found && last.FinishedAt == nil && now.Sub(last.StartedAt) > stuckAfter {
		services.Critical(fmt.Errorf("job %s has been busy since %s", job.Name, last.StartedAt.Format(time.RFC3339)))
	}
}

//
// call runs the work of a job. A panic becomes an error, so that it stops neither the server nor the jobs after it.
//
func (r *Runner) call(job Job, now time.Time) (detail string, err error) {
	defer func() {
		if problem := recover(); problem != nil {
			services.InfoMsg("Job " + job.Name + " panicked at:\n" + string(debug.Stack()))
			detail, err = "", fmt.Errorf("panic: %v", problem)
		}
	}()

	return job.Run(r.db, now)
}

//
// failed logs why a job failed and returns its result.
//
func (r *Runner) failed(job Job, err error) Result {
	services.Critical(fmt.Errorf("job %s failed: %w", job.Name, err))

	return Result{Job: job.Name, Status: StatusFailed, Detail: err.Error()}
}

/* End File */
