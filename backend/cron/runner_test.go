//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package cron

import (
	"errors"
	"log"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/models"
)

// longWait is more than any job of these tests needs.
const longWait = 10 * time.Second

// testClock is a clock that moves only when a test moves it.
type testClock struct {
	mutex sync.Mutex
	now   time.Time
}

//
// Now returns the time of the clock.
//
func (c *testClock) Now() time.Time {
	c.mutex.Lock()
	defer c.mutex.Unlock()

	return c.now
}

//
// Move moves the clock forward.
//
func (c *testClock) Move(by time.Duration) {
	c.mutex.Lock()
	defer c.mutex.Unlock()

	c.now = c.now.Add(by)
}

//
// newTestRunner returns a runner with its own database and a clock that the test moves.
//
func newTestRunner(t *testing.T, jobs ...Job) (*Runner, *testClock) {
	db, dbName, err := models.NewTestDB("")

	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { models.TestingTearDown(db, dbName) })

	clock := &testClock{now: time.Date(2027, 3, 6, 15, 15, 2, 0, time.UTC)}
	runner := NewRunner(db, jobs)
	runner.now = clock.Now

	return runner, clock
}

//
// fakeJob returns a job for every ten minutes that only counts how often it ran. Read the count when no run is busy.
//
func fakeJob(name string) (Job, *int) {
	count := 0

	return Job{Name: name, Every: 10 * time.Minute, Run: func(db models.Datastore, now time.Time) (string, error) {
		count++

		return "2 emails sent", nil
	}}, &count
}

//
// slowJob returns a job that says when it starts and then waits until the test lets it go.
//
func slowJob(name string) (Job, chan bool, chan bool) {
	started, release := make(chan bool, 10), make(chan bool)

	return Job{Name: name, Every: 10 * time.Minute, Run: func(db models.Datastore, now time.Time) (string, error) {
		started <- true
		<-release

		return "done", nil
	}}, started, release
}

//
// jobRuns returns every row of a job, the oldest first.
//
func jobRuns(t *testing.T, r *Runner, job string) []models.JobRun {
	rows := []models.JobRun{}
	st.Expect(t, r.db.New().Where("job = ?", job).Order("id").Find(&rows).Error, nil)

	return rows
}

//
// waitUntilFree waits until nobody runs the first job of the runner.
//
func waitUntilFree(t *testing.T, r *Runner) {
	for deadline := time.Now().Add(longWait); time.Now().Before(deadline); time.Sleep(time.Millisecond) {
		if r.locks[0].TryLock() {
			r.locks[0].Unlock()
			return
		}
	}

	t.Fatal("the job did not end")
}

//
// TestRunDue01 - a job starts when it never ran, not again inside its interval, and again when it has passed.
//
func TestRunDue01(t *testing.T) {
	job, count := fakeJob("send-emails")
	runner, clock := newTestRunner(t, job)
	first := clock.Now()

	st.Expect(t, runner.RunDue(longWait), []Result{{Job: "send-emails", Status: "ok", Detail: "2 emails sent"}})
	st.Expect(t, *count, 1)

	clock.Move(10*time.Minute - time.Second)
	st.Expect(t, runner.RunDue(longWait), []Result{{Job: "send-emails", Status: "skipped", Detail: ""}})
	st.Expect(t, *count, 1)

	clock.Move(time.Second)
	st.Expect(t, runner.RunDue(longWait)[0].Status, "ok")
	st.Expect(t, *count, 2)

	rows := jobRuns(t, runner, "send-emails")
	st.Expect(t, len(rows), 2)
	st.Expect(t, rows[0].StartedAt.Equal(first), true)
	st.Expect(t, rows[0].FinishedAt.Equal(first), true)
	st.Expect(t, rows[0].Ok, true)
	st.Expect(t, rows[0].Detail, "2 emails sent")
	st.Expect(t, rows[1].StartedAt.Equal(first.Add(10*time.Minute)), true)
}

//
// TestRunDue02 - the timer comes just after a whole second, sometimes sooner than the time before. A job does not
// miss its turn for that.
//
func TestRunDue02(t *testing.T) {
	job, count := fakeJob("send-emails")
	runner, clock := newTestRunner(t, job)

	clock.Move(900 * time.Microsecond)
	runner.RunDue(longWait)

	clock.Move(10*time.Minute - 500*time.Microsecond)
	st.Expect(t, runner.RunDue(longWait)[0].Status, "ok")
	st.Expect(t, *count, 2)
}

//
// TestRunDue03 - a job that fails or panics is recorded as failed, the jobs after it still run, and it is tried
// again at its next interval and not at once.
//
func TestRunDue03(t *testing.T) {
	failing := Job{Name: "failing", Every: 10 * time.Minute, Run: func(db models.Datastore, now time.Time) (string, error) {
		return "", errors.New("1 of 3 emails failed")
	}}
	panicking := Job{Name: "panicking", Every: 10 * time.Minute, Run: func(db models.Datastore, now time.Time) (string, error) {
		var nobody *models.User

		return nobody.Email, nil
	}}
	last, count := fakeJob("last")
	runner, clock := newTestRunner(t, failing, panicking, last)

	results := runner.RunDue(longWait)
	st.Expect(t, results[0], Result{Job: "failing", Status: "failed", Detail: "1 of 3 emails failed"})
	st.Expect(t, results[1], Result{Job: "panicking", Status: "failed", Detail: "panic: runtime error: invalid memory address or nil pointer dereference"})
	st.Expect(t, results[2].Status, "ok")
	st.Expect(t, *count, 1)

	for _, result := range results[:2] {
		rows := jobRuns(t, runner, result.Job)
		st.Expect(t, len(rows), 1)
		st.Expect(t, rows[0].Ok, false)
		st.Expect(t, rows[0].FinishedAt != nil, true)
		st.Expect(t, rows[0].Detail, result.Detail)
	}

	clock.Move(time.Minute)
	st.Expect(t, runner.RunDue(longWait)[1].Status, "skipped")

	// A panic gives the lock back, or the job would never run again.
	clock.Move(9 * time.Minute)
	st.Expect(t, runner.RunDue(longWait)[1].Status, "failed")
}

//
// TestRunDue04 - while a slow job runs, every other call reports it as running and does not start it, also when
// its interval passes in the meantime. The other jobs go on.
//
func TestRunDue04(t *testing.T) {
	slow, started, release := slowJob("slow")
	other, count := fakeJob("other")
	runner, clock := newTestRunner(t, slow, other)

	first := make(chan []Result)
	go func() { first <- runner.RunDue(longWait) }()
	<-started

	st.Expect(t, runner.RunDue(longWait), []Result{
		{Job: "slow", Status: "running", Detail: ""},
		{Job: "other", Status: "ok", Detail: "2 emails sent"},
	})

	clock.Move(time.Hour)
	st.Expect(t, runner.RunDue(longWait)[0].Status, "running")

	release <- true
	results := <-first
	st.Expect(t, results[0], Result{Job: "slow", Status: "ok", Detail: "done"})
	st.Expect(t, results[1].Status, "skipped")
	st.Expect(t, len(started), 0)
	st.Expect(t, len(jobRuns(t, runner, "slow")), 1)
	st.Expect(t, *count, 2)
}

//
// TestRunDue05 - of many calls at the same moment one starts the job.
//
func TestRunDue05(t *testing.T) {
	job, count := fakeJob("send-emails")
	runner, _ := newTestRunner(t, job)

	calls := sync.WaitGroup{}

	for i := 0; i < 20; i++ {
		calls.Add(1)

		go func() {
			defer calls.Done()
			runner.RunDue(longWait)
		}()
	}

	calls.Wait()

	st.Expect(t, *count, 1)
	st.Expect(t, len(jobRuns(t, runner, "send-emails")), 1)
}

//
// TestRunDue06 - a caller that waits long enough for nothing gets its answer, and the jobs end without it.
//
func TestRunDue06(t *testing.T) {
	slow, started, release := slowJob("slow")
	other, count := fakeJob("other")
	runner, clock := newTestRunner(t, slow, other)

	st.Expect(t, runner.RunDue(10*time.Millisecond), []Result{
		{Job: "slow", Status: "running", Detail: ""},
		{Job: "other", Status: "running", Detail: ""},
	})

	<-started
	rows := jobRuns(t, runner, "slow")
	st.Expect(t, len(rows), 1)
	st.Expect(t, rows[0].FinishedAt == nil, true)
	st.Expect(t, rows[0].Ok, false)

	clock.Move(5 * time.Second)
	release <- true
	waitUntilFree(t, runner)

	rows = jobRuns(t, runner, "slow")
	st.Expect(t, len(rows), 1)
	st.Expect(t, rows[0].FinishedAt.Equal(clock.Now()), true)
	st.Expect(t, rows[0].Ok, true)
	st.Expect(t, rows[0].Detail, "done")

	// The job after it has its turn too. Its row comes first, and its lock is free when it is done.
	for deadline := time.Now().Add(longWait); len(jobRuns(t, runner, "other")) == 0 && time.Now().Before(deadline); {
		time.Sleep(time.Millisecond)
	}

	runner.locks[1].Lock()
	defer runner.locks[1].Unlock()
	st.Expect(t, *count, 1)
}

//
// TestRunDue07 - a run that never ended, because the server stopped, blocks its job only for the interval.
//
func TestRunDue07(t *testing.T) {
	job, count := fakeJob("send-emails")
	runner, clock := newTestRunner(t, job)

	_, err := runner.db.StartJobRun("send-emails", clock.Now())
	st.Expect(t, err, nil)

	st.Expect(t, runner.RunDue(longWait)[0].Status, "skipped")

	clock.Move(10 * time.Minute)
	st.Expect(t, runner.RunDue(longWait)[0].Status, "ok")
	st.Expect(t, *count, 1)

	rows := jobRuns(t, runner, "send-emails")
	st.Expect(t, len(rows), 2)
	st.Expect(t, rows[0].FinishedAt == nil, true)
}

//
// TestRunDue08 - after three days of sleep a job runs once, not once for every missed interval.
//
func TestRunDue08(t *testing.T) {
	job, count := fakeJob("send-emails")
	runner, clock := newTestRunner(t, job)

	runner.RunDue(longWait)
	clock.Move(72 * time.Hour)

	st.Expect(t, runner.RunDue(longWait)[0].Status, "ok")
	st.Expect(t, runner.RunDue(longWait)[0].Status, "skipped")
	st.Expect(t, *count, 2)
}

//
// TestRunDue09 - a job whose start cannot be written down does not run, because nothing would then keep it from
// running at every call.
//
func TestRunDue09(t *testing.T) {
	job, count := fakeJob("send-emails")
	runner, _ := newTestRunner(t, job)
	st.Expect(t, runner.db.New().DropTable(&models.JobRun{}).Error, nil)

	result := runner.RunDue(longWait)[0]
	st.Expect(t, result.Status, "failed")
	st.Expect(t, *count, 0)
}

//
// TestRunDue10 - a job that hangs shows up in the log, because it would stay "running" until a restart. One that
// only takes long does not.
//
func TestRunDue10(t *testing.T) {
	slow, started, release := slowJob("slow")
	runner, clock := newTestRunner(t, slow)

	logged := strings.Builder{}
	log.SetOutput(&logged)
	defer log.SetOutput(os.Stderr)

	runner.RunDue(0)
	<-started

	clock.Move(stuckAfter)
	st.Expect(t, runner.RunDue(longWait)[0].Status, "running")
	st.Expect(t, logged.String(), "")

	clock.Move(time.Second)
	st.Expect(t, runner.RunDue(longWait)[0].Status, "running")
	st.Expect(t, strings.Contains(logged.String(), "job slow has been busy since 2027-03-06T15:15:02Z"), true)

	release <- true
	waitUntilFree(t, runner)
}

/* End File */
