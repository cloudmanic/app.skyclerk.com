//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/nbio/st"

	"app.skyclerk.com/backend/controllers/admin"
	"app.skyclerk.com/backend/cron"
)

// cronTestSecret is the secret of the server in these tests.
const cronTestSecret = "a-secret-of-at-least-32-characters"

// fakeJobRunner takes the place of the real runner and remembers how it was called.
type fakeJobRunner struct {
	results []cron.Result
	waits   []time.Duration
}

//
// RunDue returns the results that the test chose.
//
func (r *fakeJobRunner) RunDue(wait time.Duration) []cron.Result {
	r.waits = append(r.waits, wait)

	return r.results
}

//
// cronTestRouter returns a router with every route of the real server, so that it also shows that they fit
// together, and with a stand-in for the runner.
//
func cronTestRouter(runner *fakeJobRunner) *gin.Engine {
	c := &Controller{}
	c.SetJobRunner(runner)

	gin.SetMode("release")
	r := gin.New()
	r.Use(c.ParamValidateMiddleware())
	c.DoRoutes(r)

	a := &admin.Controller{}
	a.DoRoutes(r)

	return r
}

//
// cronTick sends POST /cron/tick with this header, or without one when it is blank.
//
func cronTick(r *gin.Engine, secret string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, "/cron/tick", nil)

	if len(secret) > 0 {
		req.Header.Set("X-Cron-Secret", secret)
	}

	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	return w
}

//
// TestCronTick01 - without the right secret nothing runs, and a server without a secret refuses every call.
//
func TestCronTick01(t *testing.T) {
	cases := []struct {
		server string
		header string
	}{
		{cronTestSecret, ""},
		{cronTestSecret, "wrong"},
		{cronTestSecret, cronTestSecret + "x"},
		{cronTestSecret, cronTestSecret[1:]},
		{cronTestSecret, strings.ToUpper(cronTestSecret)},
		{"", ""},
		{"", cronTestSecret},
	}

	runner := &fakeJobRunner{}
	r := cronTestRouter(runner)

	for _, row := range cases {
		t.Setenv("CRON_SECRET", row.server)

		w := cronTick(r, row.header)
		st.Expect(t, w.Code, 401)
		st.Expect(t, w.Body.String(), `{"code":"unauthorized","error":"Not allowed."}`)
	}

	st.Expect(t, len(runner.waits), 0)
}

//
// TestCronTick02 - the right secret runs what is due and says what happened, without the text of an error.
//
func TestCronTick02(t *testing.T) {
	t.Setenv("CRON_SECRET", cronTestSecret)

	runner := &fakeJobRunner{results: []cron.Result{
		{Job: "expire-trials", Status: cron.StatusSkipped},
		{Job: "stripe-import", Status: cron.StatusFailed, Detail: "no such table: Ledger"},
		{Job: "read-receipts", Status: cron.StatusRunning},
		{Job: "clean-job-runs", Status: cron.StatusOk, Detail: "deleted 2"},
	}}

	before := time.Now().Truncate(time.Second)
	w := cronTick(cronTestRouter(runner), cronTestSecret)
	st.Expect(t, w.Code, 200)
	st.Expect(t, runner.waits, []time.Duration{50 * time.Second})

	reply := map[string]json.RawMessage{}
	st.Expect(t, json.Unmarshal(w.Body.Bytes(), &reply), nil)
	st.Expect(t, len(reply), 2)
	st.Expect(t, string(reply["jobs"]), `[`+
		`{"job":"expire-trials","status":"skipped","detail":""},`+
		`{"job":"stripe-import","status":"failed","detail":"See job_runs."},`+
		`{"job":"read-receipts","status":"running","detail":""},`+
		`{"job":"clean-job-runs","status":"ok","detail":"deleted 2"}]`)

	// The moment is in UTC and in whole seconds.
	ranAt, err := time.Parse(`"2006-01-02T15:04:05Z"`, string(reply["ran_at"]))
	st.Expect(t, err, nil)
	st.Expect(t, ranAt.Before(before), false)
	st.Expect(t, ranAt.After(time.Now()), false)
}

/* End File */
