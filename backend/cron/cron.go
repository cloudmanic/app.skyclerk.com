//
// Date: 5/31/2017
// Author(s): Spicer Matthews (spicer@options.cafe)
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package cron

import (
	"os"

	"github.com/robfig/cron"

	"app.skyclerk.com/backend/models"
	"app.skyclerk.com/backend/services"
)

//
// Start runs the jobs that are due now, and then keeps the timer going. It does not return.
//
func Start(db models.Datastore, runner *Runner) {
	// Lets get started
	services.InfoMsg("Cron Started: " + os.Getenv("APP_ENV"))

	// Stuff we do on start as well. Nobody reads the results here, so there is nothing to wait for.
	runner.RunDue(0)

	// Start cron service
	newTimer(db, runner).Run()
}

//
// newTimer returns the timer of the server, not started yet. The runner decides which jobs are due, so the
// timer only has to ask often enough.
//
func newTimer(db models.Datastore, runner *Runner) *cron.Cron {
	c := cron.New()

	// Scheduled jobs. See jobs.go.
	c.AddFunc("@every 1m", func() { runner.RunDue(0) })

	// System stuff.
	c.AddFunc("@every 10s", func() { DatabasePing(db) })

	return c
}

//
// DatabasePing is use this to keep the database alive.
//
func DatabasePing(db models.Datastore) {
	// Just run a query to make sure things are active.
	a := []models.Application{}
	db.New().Find(&a)
}

/* End File */
