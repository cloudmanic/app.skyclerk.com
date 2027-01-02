//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"bufio"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/models"
)

const (
	noTimer     = `{"timer":null,"warn_at":null,"server_time":"2027-03-02T18:10:00Z"}`
	resumeToday = `{"date":"2027-03-02"}`
	resumeUuid  = "c0a4e1b2-5a0e-4a55-8b57-1f3f3f0f6f21"
)

// timerTest is the business of timeTest at a moment that only the test moves.
type timerTest struct {
	*timeTest
	now time.Time
}

//
// newTimerTest stops the clock of the server at 18:10 on March 2, 2027.
//
func newTimerTest(t *testing.T) *timerTest {
	s := &timerTest{timeTest: newTimeTest(t), now: time.Date(2027, 3, 2, 18, 10, 0, 0, time.UTC)}
	s.api.clock = func() time.Time { return s.now }

	return s
}

//
// work returns the body of a start on Design. The fields come last, so they replace the ones before.
//
func (s *timerTest) work(fields string) string {
	return fmt.Sprintf(`{"project_id":%d,"task_id":%d,"date":"2027-03-02","notes":"Contact page"%s}`, s.project, s.design, fields)
}

//
// start starts a timer, which must work, and returns the whole reply.
//
func (s *timerTest) start(user models.User, fields string) gjson.Result {
	s.t.Helper()

	return s.ask(user, 201, "POST", "/timer/start", s.work(fields))
}

//
// poll asks for the timer of a person with the ETag that they have.
//
func (s *timerTest) poll(user models.User, tag string) *httptest.ResponseRecorder {
	req, _ := http.NewRequest("GET", "/api/v3/33/timer", nil)
	req.Header.Set("Authorization", "Bearer "+s.tokens[user.Id])
	req.Header.Set("If-None-Match", tag)
	w := httptest.NewRecorder()
	s.router.ServeHTTP(w, req)

	return w
}

//
// count returns how many entries of a person there are, and how many of them run.
//
func (s *timerTest) count(user models.User) [2]int {
	all, running := 0, 0
	rows := s.db.New().Model(&models.TimeEntry{}).Where("account_id = 33 AND user_id = ?", user.Id)
	st.Assert(s.t, rows.Count(&all).Error, nil)
	st.Assert(s.t, rows.Where("timer_started_at IS NOT NULL").Count(&running).Error, nil)

	return [2]int{all, running}
}

//
// atMoment writes a moment as a field of a request.
//
func atMoment(field string, moment time.Time) string {
	return fmt.Sprintf(`,"%s":"%s"`, field, moment.Format(time.RFC3339Nano))
}

//
// TestStartTimer01 - the whole reply. The entry in it is the same as the entry by itself and the timer.
//
func TestStartTimer01(t *testing.T) {
	s := newTimerTest(t)
	st.Expect(t, s.ask(s.owner, 200, "GET", "/timer", "").Raw, noTimer)

	reply := s.start(s.owner, `,"client_uuid":"`+timeUuid+`","started_at":null,"external":null,"id":9,"user_id":9,"seconds":600,"rate_cents":1`)
	entry := reply.Get("started")
	st.Expect(t, reply.Raw, `{"started":`+entry.Raw+`,"stopped":null,"warn_at":"2027-03-03T04:10:00Z","server_time":"2027-03-02T18:10:00Z"}`)
	st.Expect(t, entry.Raw, fmt.Sprintf(`{"id":%d,"client_uuid":"%s","date":"2027-03-02","user":{"id":%d,"name":"Olive Owner"},"client":{"id":%d,"name":"Acme Studio"},`+
		`"project":{"id":%d,"name":"Website refresh","code":"WEB-01"},"task":{"id":%d,"name":"Design"},"seconds":0,"hours":0,"rounded_seconds":0,`+
		`"notes":"Contact page","is_running":true,"timer_started_at":"2027-03-02T18:10:00Z","running_seconds":0,"stopped_at_limit":false,`+
		`"started_at":"2027-03-02T18:10:00Z","ended_at":null,"billable":true,"rate_cents":9500,"rate_source":"project","amount_cents":0,"is_billed":false,`+
		`"invoice":null,"approval_status":"unsubmitted","is_locked":false,"lock_code":null,"locked_reason":null,"edit_level":"all","external":null,`+
		`"created_at":"%s","updated_at":"%s","deleted_at":null}`,
		entry.Get("id").Uint(), timeUuid, s.owner.Id, s.acme.Id, s.project, s.design, entry.Get("created_at"), entry.Get("updated_at")))

	st.Expect(t, s.ask(s.owner, 200, "GET", entryPath(uint(entry.Get("id").Uint())), "").Raw, entry.Raw)
	st.Expect(t, s.ask(s.owner, 200, "GET", "/timer", "").Raw, `{"timer":`+entry.Raw+`,"warn_at":"2027-03-03T04:10:00Z","server_time":"2027-03-02T18:10:00Z"}`)
}

//
// TestStartTimer02 - the reply has both entries, also when the old one is on another day.
//
func TestStartTimer02(t *testing.T) {
	s := newTimerTest(t)
	old := s.start(s.owner, `,"date":"2027-03-01"`).Get("started.id").Uint()
	s.now = s.now.Add(90 * time.Minute)
	reply := s.start(s.owner, "")

	st.Expect(t, reply.Get("stopped.id").Uint(), old)
	st.Expect(t, reply.Get("stopped.date").String(), "2027-03-01")
	st.Expect(t, reply.Get("stopped.seconds").Int(), int64(5400))
	st.Expect(t, reply.Get("stopped.amount_cents").Int(), int64(14250))
	st.Expect(t, reply.Get("stopped.is_running").Bool(), false)
	st.Expect(t, reply.Get("stopped.timer_started_at").Raw, "null")
	st.Expect(t, reply.Get("stopped.ended_at").String(), "2027-03-02T19:40:00Z")
	st.Expect(t, reply.Get("stopped").Raw, s.ask(s.owner, 200, "GET", entryPath(uint(old)), "").Raw)
	st.Expect(t, s.count(s.owner), [2]int{2, 1})
}

//
// TestStartTimer03 - each refusal has its own answer, and the old timer goes on.
//
func TestStartTimer03(t *testing.T) {
	s := newTimerTest(t)
	archived := s.add("Brand guide", "")
	s.send(200, "POST", fmt.Sprintf("/projects/%d/archive", archived), "")
	s.close("2027-02-28")
	running := s.row(uint(s.start(s.owner, "").Get("started.id").Uint()))
	s.now = s.now.Add(time.Hour)

	for _, row := range []struct {
		status int
		fields string
		code   string
	}{
		{409, fmt.Sprintf(`,"project_id":%d`, archived), "project_archived"},
		{422, fmt.Sprintf(`,"task_id":%d`, s.writing), "task_not_on_project"},
		{409, `,"date":"2027-02-28"`, "locked"},
		{400, `,"project_id":"x"`, "invalid_json"},
		{400, `,"started_at":"yesterday"`, "invalid_json"},
	} {
		st.Expect(t, s.ask(s.owner, row.status, "POST", "/timer/start", s.work(row.fields)).Get("code").String(), row.code)
	}

	for fields, want := range map[string]string{
		`,"project_id":null`:   `"project_id":"Choose a project."`,
		`,"task_id":null`:      `"task_id":"Choose a task."`,
		`,"project_id":999999`: `"project_id":"Project not found."`,
		`,"date":null`:         `"date":"The date field is required."`,
		`,"date":"2027-02-30"`: `"date":"Use a date such as 2027-03-02."`,
		`,"client_uuid":"x"`:   `"client_uuid":"The client_uuid field must be a UUID."`,
		atMoment("started_at", s.now.Add(10*time.Minute)): `"started_at":"A timer cannot start in the future."`,
		atMoment("started_at", s.now.Add(-25*time.Hour)):  `"started_at":"A timer can start at most 24 hours ago."`,
		`,"notes":"` + strings.Repeat("a", 2001) + `"`:    `"notes":"Notes can have up to 2,000 characters."`,
	} {
		reply := s.ask(s.owner, 400, "POST", "/timer/start", s.work(fields))
		st.Expect(t, reply.Get("code").String(), "validation_failed")
		st.Expect(t, reply.Get("errors").Raw, "{"+want+"}")
	}

	st.Expect(t, s.ask(s.owner, 400, "POST", "/timer/start", "").Get("code").String(), "invalid_json")
	st.Expect(t, s.row(running.Id), running)
	st.Expect(t, s.count(s.owner), [2]int{1, 1})
}

//
// TestStartTimer04 - twenty starts at once of one person, and twenty of another, all answer 201. One timer of each runs.
//
func TestStartTimer04(t *testing.T) {
	s := newTimerTest(t)
	codes, group := [40]int{}, sync.WaitGroup{}

	for number := range codes {
		group.Go(func() {
			codes[number] = s.call([]models.User{s.owner, s.member}[number%2], "POST", "/33/timer/start", s.work("")).Code
		})
	}

	group.Wait()

	for _, code := range codes {
		st.Expect(t, code, 201)
	}

	st.Expect(t, s.count(s.owner), [2]int{20, 1})
	st.Expect(t, s.count(s.member), [2]int{20, 1})
}

//
// TestStartTimer05 - twenty copies of one start at once make one entry, with one 201.
//
func TestStartTimer05(t *testing.T) {
	s := newTimerTest(t)
	replies, group := [20]*httptest.ResponseRecorder{}, sync.WaitGroup{}

	for number := range replies {
		group.Go(func() {
			replies[number] = s.call(s.owner, "POST", "/33/timer/start", s.work(`,"client_uuid":"`+timeUuid+`"`))
		})
	}

	group.Wait()
	counts := map[int]int{}

	for _, w := range replies {
		counts[w.Code]++
		st.Expect(t, gjson.Get(w.Body.String(), "stopped").Raw, "null")
	}

	st.Expect(t, counts, map[int]int{201: 1, 200: 19})
	st.Expect(t, s.count(s.owner), [2]int{1, 1})
}

//
// TestStartTimer06 - a repeat shows the entry as it is now. One that was stopped does not start again.
//
func TestStartTimer06(t *testing.T) {
	s := newTimerTest(t)
	body := s.work(`,"client_uuid":"` + timeUuid + `"`)
	first := s.ask(s.owner, 201, "POST", "/timer/start", body)
	st.Expect(t, s.ask(s.owner, 200, "POST", "/timer/start", body).Raw, first.Raw)

	s.now = s.now.Add(time.Minute)
	s.ask(s.owner, 200, "POST", "/timer/stop", "")
	again := s.ask(s.owner, 200, "POST", "/timer/start", body)
	st.Expect(t, again.Get("started.id").Uint(), first.Get("started.id").Uint())
	st.Expect(t, again.Get("started.is_running").Bool(), false)
	st.Expect(t, again.Get("started.seconds").Int(), int64(60))
	st.Expect(t, again.Get("stopped").Raw, "null")
	st.Expect(t, again.Get("warn_at").Raw, "null")
	st.Expect(t, s.count(s.owner), [2]int{1, 0})
}

//
// TestStopTimer01 - the whole reply, and then a second press. The body can be left out.
//
func TestStopTimer01(t *testing.T) {
	s := newTimerTest(t)
	id := s.start(s.owner, "").Get("started.id").Uint()
	s.now = s.now.Add(2554*time.Second + 700*time.Millisecond)

	reply := s.ask(s.owner, 200, "POST", "/timer/stop", fmt.Sprintf(`{"entry_id":%d,"stopped_at":null}`, id))
	entry := reply.Get("stopped")
	st.Expect(t, reply.Raw, `{"stopped":`+entry.Raw+`,"timer":null,"server_time":"2027-03-02T18:52:34Z"}`)
	st.Expect(t, entry.Raw, s.ask(s.owner, 200, "GET", entryPath(uint(id)), "").Raw)
	st.Expect(t, entry.Get("seconds").Int(), int64(2554))
	st.Expect(t, entry.Get("running_seconds").Int(), int64(0))
	st.Expect(t, entry.Get("is_running").Bool(), false)
	st.Expect(t, entry.Get("ended_at").String(), "2027-03-02T18:52:34Z")

	for _, body := range []string{"", " \n", "{}", fmt.Sprintf(`{"entry_id":%d}`, id), fmt.Sprintf(`{"entry_id":%d%s}`, id, atMoment("stopped_at", s.now.Add(time.Hour)))} {
		st.Expect(t, s.ask(s.owner, 200, "POST", "/timer/stop", body).Raw, `{"stopped":null,"timer":null,"server_time":"2027-03-02T18:52:34Z"}`)
	}

	st.Expect(t, s.row(uint(id)).Seconds, int64(2554))
	st.Expect(t, s.ask(s.owner, 400, "POST", "/timer/stop", "{").Get("code").String(), "invalid_json")

	// A request without any body at all has none to read.
	req, _ := http.NewRequest("POST", "/api/v3/33/timer/stop", nil)
	req.Header.Set("Authorization", "Bearer "+s.tokens[s.owner.Id])
	w := httptest.NewRecorder()
	s.router.ServeHTTP(w, req)
	st.Expect(t, w.Code, 200)
}

//
// TestStopTimer02 - an old screen stops nothing and hears what runs.
//
func TestStopTimer02(t *testing.T) {
	s := newTimerTest(t)
	old := s.start(s.owner, "").Get("started.id").Uint()
	timer := s.start(s.owner, "").Get("started")
	reply := s.ask(s.owner, 200, "POST", "/timer/stop", fmt.Sprintf(`{"entry_id":%d}`, old))
	st.Expect(t, reply.Raw, `{"stopped":null,"timer":`+timer.Raw+`,"server_time":"2027-03-02T18:10:00Z"}`)
	st.Expect(t, s.count(s.owner), [2]int{2, 1})
}

//
// TestStopTimer03 - a moment that somebody sends, and the two that are wrong.
//
func TestStopTimer03(t *testing.T) {
	s := newTimerTest(t)
	s.start(s.owner, "")
	began := s.now
	s.now = s.now.Add(time.Hour)

	for sent, message := range map[time.Duration]string{-time.Minute: "A timer cannot stop before it started.", 70 * time.Minute: "A timer cannot stop in the future."} {
		reply := s.ask(s.owner, 400, "POST", "/timer/stop", `{"user_id":null`+atMoment("stopped_at", began.Add(sent))+`}`)
		st.Expect(t, reply.Get("errors").Raw, `{"stopped_at":"`+message+`"}`)
	}

	// The zone of the client does not matter.
	moment := began.Add(20 * time.Minute).In(time.FixedZone("", -8*3600))
	reply := s.ask(s.owner, 200, "POST", "/timer/stop", `{"user_id":null`+atMoment("stopped_at", moment)+`}`)
	st.Expect(t, reply.Get("stopped.seconds").Int(), int64(1200))
	st.Expect(t, reply.Get("stopped.ended_at").String(), "2027-03-02T18:30:00Z")
}

//
// TestTimerOthers01 - a member can only reach their own timer. An admin can see and stop the one of somebody else, and
// cannot go on with it or confirm it.
//
func TestTimerOthers01(t *testing.T) {
	s := newTimerTest(t)
	id := s.start(s.owner, "").Get("started.id").Uint()
	owner, member := fmt.Sprint(s.owner.Id), fmt.Sprint(s.member.Id)

	st.Expect(t, s.ask(s.member, 403, "GET", "/timer?user_id="+owner, "").Raw, onlyOwnTime)
	st.Expect(t, s.ask(s.member, 403, "POST", "/timer/stop", `{"user_id":`+owner+`}`).Raw, onlyOwnTime)
	st.Expect(t, s.ask(s.member, 404, "POST", entryPath(uint(id))+"/resume", resumeToday).Raw, noSuchTime)
	st.Expect(t, s.ask(s.member, 404, "POST", "/timer/confirm", fmt.Sprintf(`{"entry_id":%d}`, id)).Raw, noSuchTime)
	st.Expect(t, s.ask(s.member, 200, "GET", "/timer?user_id="+member, "").Raw, noTimer)
	st.Expect(t, s.ask(s.member, 200, "POST", "/timer/stop", `{"user_id":`+member+`}`).Get("stopped").Raw, "null")
	st.Expect(t, s.count(s.owner), [2]int{1, 1})

	admin := s.roleTest.admin
	st.Expect(t, s.ask(admin, 200, "GET", "/timer", "").Raw, noTimer)
	st.Expect(t, s.ask(admin, 200, "GET", "/timer?user_id="+owner, "").Get("timer.id").Uint(), id)
	st.Expect(t, s.ask(admin, 200, "GET", "/timer?user_id=999999", "").Raw, noTimer)
	st.Expect(t, s.ask(admin, 403, "POST", entryPath(uint(id))+"/resume", resumeToday).Raw, `{"code":"forbidden","error":"You can only start your own timer."}`)
	st.Expect(t, s.ask(admin, 403, "POST", "/timer/confirm", fmt.Sprintf(`{"entry_id":%d}`, id)).Get("code").String(), "forbidden")
	st.Expect(t, s.ask(admin, 200, "POST", "/timer/stop", `{"user_id":`+owner+`}`).Get("stopped.id").Uint(), id)
	st.Expect(t, s.count(s.owner), [2]int{1, 0})

	for _, value := range []string{"all", "1,2", "-1", "x", "99999999999"} {
		st.Expect(t, s.ask(admin, 400, "GET", "/timer?user_id="+value, "").Raw, `{"code":"invalid_parameter","error":"The user_id parameter must be one id."}`)
	}
}

//
// TestTimerMember01 - no reply about a timer has money for a member, whose hour is worth 95.00.
//
func TestTimerMember01(t *testing.T) {
	s := newTimerTest(t)
	s.setRates(s.member, 12345, 6789)
	first := s.start(s.member, `,"client_uuid":"`+timeUuid+`"`)
	id := uint(first.Get("started.id").Uint())
	s.now = s.now.Add(90 * time.Minute)
	second := s.start(s.member, "")
	confirmed := s.ask(s.member, 200, "POST", "/timer/confirm", fmt.Sprintf(`{"entry_id":%d}`, second.Get("started.id").Uint()))
	s.now = s.now.Add(90 * time.Minute)

	entries := []gjson.Result{
		first.Get("started"), second.Get("started"), second.Get("stopped"), confirmed.Get("timer"),
		s.ask(s.member, 200, "POST", "/timer/start", s.work(`,"client_uuid":"`+timeUuid+`"`)).Get("started"),
		s.ask(s.member, 200, "GET", "/timer", "").Get("timer"),
		s.ask(s.member, 200, "POST", "/timer/stop", fmt.Sprintf(`{"entry_id":%d}`, id)).Get("timer"),
	}

	resumed := s.ask(s.member, 200, "POST", entryPath(id)+"/resume", resumeToday)
	third := s.start(s.member, "")
	s.now = s.now.Add(90 * time.Minute)
	copied := s.ask(s.member, 201, "POST", entryPath(id)+"/resume", `{"date":"2027-03-03"}`)
	s.now = s.now.Add(90 * time.Minute)
	entries = append(entries, resumed.Get("started"), resumed.Get("stopped"), third.Get("stopped"), copied.Get("started"), copied.Get("stopped"))
	boot := s.ask(s.member, 200, "GET", "/time-bootstrap?date=2027-03-02", "")
	entries = append(entries, boot.Get("timer"), boot.Get("entries.0"), boot.Get("entries.1"))
	entries = append(entries, s.ask(s.member, 200, "POST", "/timer/stop", "").Get("stopped"))

	for number, entry := range entries {
		if entry.Get("id").Uint() == 0 {
			t.Errorf("reply %d has no entry", number)
		}

		for _, field := range []string{"rate_cents", "rate_source", "amount_cents", "invoice"} {
			if entry.Get(field).Raw != "null" {
				t.Errorf("reply %d shows a member the field %s", number, field)
			}
		}
	}

	for _, secret := range []string{"cost", "9500", "14250", "12345", "6789"} {
		st.Expect(t, strings.Contains(boot.Raw, secret), false)
	}
}

//
// TestResumeTimeEntry01 - the entry of today goes on, and the reply has the timer that made place.
//
func TestResumeTimeEntry01(t *testing.T) {
	s := newTimerTest(t)
	id := s.start(s.owner, "").Get("started.id").Uint()
	s.now = s.now.Add(time.Hour)
	other := s.start(s.owner, "").Get("started.id").Uint()
	s.now = s.now.Add(time.Hour)

	reply := s.ask(s.owner, 200, "POST", entryPath(uint(id))+"/resume", resumeToday)
	started, stopped := reply.Get("started"), reply.Get("stopped")
	st.Expect(t, reply.Raw, `{"mode":"continued","started":`+started.Raw+`,"stopped":`+stopped.Raw+`,"warn_at":"2027-03-03T06:10:00Z","server_time":"2027-03-02T20:10:00Z"}`)
	st.Expect(t, started.Get("id").Uint(), id)
	st.Expect(t, started.Get("seconds").Int(), int64(3600))
	st.Expect(t, started.Get("timer_started_at").String(), "2027-03-02T20:10:00Z")
	st.Expect(t, started.Get("started_at").String(), "2027-03-02T18:10:00Z")
	st.Expect(t, stopped.Get("id").Uint(), other)

	again := s.ask(s.owner, 200, "POST", entryPath(uint(id))+"/resume", resumeToday)
	st.Expect(t, again.Get("mode").String(), "continued")
	st.Expect(t, again.Get("started").Raw, started.Raw)
	st.Expect(t, again.Get("stopped").Raw, "null")
}

//
// TestResumeTimeEntry02 - time of another day goes on in a new entry. A repeat with the same client_uuid makes no other.
//
func TestResumeTimeEntry02(t *testing.T) {
	s := newTimerTest(t)
	old := s.record(s.owner, `,"date":"2027-03-01"`)
	before := s.row(old)
	body := `{"date":"2027-03-02","client_uuid":"` + resumeUuid + `"}`

	reply := s.ask(s.owner, 201, "POST", entryPath(old)+"/resume", body)
	st.Expect(t, reply.Get("mode").String(), "copied")
	st.Expect(t, reply.Get("stopped").Raw, "null")
	st.Expect(t, reply.Get("started.client_uuid").String(), resumeUuid)
	st.Expect(t, reply.Get("started.date").String(), "2027-03-02")
	st.Expect(t, reply.Get("started.notes").String(), "Home page")
	st.Expect(t, reply.Get("started.seconds").Int(), int64(0))
	st.Expect(t, s.ask(s.owner, 200, "POST", entryPath(old)+"/resume", body).Raw, reply.Raw)
	st.Expect(t, s.row(old), before)
	st.Expect(t, s.count(s.owner), [2]int{2, 1})

	for sent, want := range map[string]string{
		"{}":                    `{"date":"The date field is required."}`,
		`{"date":""}`:           `{"date":"The date field is required."}`,
		`{"date":"2027-02-30"}`: `{"date":"Use a date such as 2027-03-02."}`,
		`{"date":"2027-03-02","client_uuid":"x"}`: `{"client_uuid":"The client_uuid field must be a UUID."}`,
	} {
		st.Expect(t, s.ask(s.owner, 400, "POST", entryPath(old)+"/resume", sent).Get("errors").Raw, want)
	}

	st.Expect(t, s.ask(s.owner, 404, "POST", "/time-entries/999999/resume", resumeToday).Raw, noSuchTime)
	s.ask(s.owner, 200, "POST", "/timer/stop", "")
	s.send(200, "POST", fmt.Sprintf("/projects/%d/archive", s.project), "")
	st.Expect(t, s.ask(s.owner, 409, "POST", entryPath(old)+"/resume", resumeToday).Get("code").String(), "project_archived")
	st.Expect(t, s.count(s.owner), [2]int{2, 0})
}

//
// TestGetTimer01 - a run of 30 hours shows a day and is not changed by looking at it. The stop then cuts it, and the next
// change takes the mark away.
//
func TestGetTimer01(t *testing.T) {
	s := newTimerTest(t)
	id := uint(s.start(s.owner, "").Get("started.id").Uint())
	s.change(id, map[string]interface{}{"seconds": 1800})
	before := s.row(id)

	s.now = s.now.Add(754 * time.Second)
	st.Expect(t, s.ask(s.owner, 200, "GET", "/timer", "").Get("timer.running_seconds").Int(), int64(754))
	s.now = s.now.Add(30 * time.Hour)
	timer := s.ask(s.owner, 200, "GET", "/timer", "").Get("timer")
	st.Expect(t, timer.Get("seconds").Int(), int64(1800))
	st.Expect(t, timer.Get("running_seconds").Int(), int64(84600))
	st.Expect(t, timer.Get("is_running").Bool(), true)
	st.Expect(t, timer.Get("stopped_at_limit").Bool(), false)
	st.Expect(t, s.row(id), before)

	stopped := s.ask(s.owner, 200, "POST", "/timer/stop", "").Get("stopped")
	st.Expect(t, stopped.Get("seconds").Int(), int64(86400))
	st.Expect(t, stopped.Get("stopped_at_limit").Bool(), true)
	st.Expect(t, stopped.Get("ended_at").String(), "2027-03-03T17:40:00Z")
	st.Expect(t, stopped.Get("notes").String(), "Contact page")
	st.Expect(t, s.ask(s.owner, 200, "PUT", entryPath(id), s.body("")).Get("stopped_at_limit").Bool(), false)
}

//
// TestGetTimer02 - the same ETag while only the time passes, and another one after every change.
//
func TestGetTimer02(t *testing.T) {
	s := newTimerTest(t)
	seen := map[string]bool{}
	tag := ""

	// changed checks that the client has to read the reply again, once, and not for the time that passes.
	changed := func(what string) {
		t.Helper()
		w := s.poll(s.owner, tag)
		tag = w.Header().Get("ETag")

		if w.Code != 200 || seen[tag] {
			t.Errorf("%s answers %d with the ETag %s", what, w.Code, tag)
		}

		st.Expect(t, w.Header().Get("Cache-Control"), "no-store")
		seen[tag] = true
		s.now = s.now.Add(time.Minute)
		w = s.poll(s.owner, tag)
		st.Expect(t, w.Code, 304)
		st.Expect(t, w.Body.Len(), 0)
		st.Expect(t, w.Header().Get("ETag"), tag)
		st.Expect(t, w.Header().Get("Cache-Control"), "no-store")
	}

	changed("nothing")
	id := uint(s.start(s.owner, "").Get("started.id").Uint())
	changed("a start")
	s.ask(s.owner, 200, "PUT", entryPath(id), s.body(`,"seconds":0,"notes":"Changed"`))
	changed("new notes")
	settings, err := s.db.GetTimeSettings(33)
	st.Assert(t, err, nil)
	settings.LongTimerHours = 4
	st.Assert(t, s.db.New().Save(&settings).Error, nil)
	changed("another limit")
	s.ask(s.owner, 200, "POST", "/timer/confirm", fmt.Sprintf(`{"entry_id":%d}`, id))
	changed("a confirmation")
	s.start(s.owner, "")
	changed("another start")
	s.ask(s.owner, 200, "POST", "/timer/stop", "")
	delete(seen, s.poll(s.owner, "").Header().Get("ETag")) // No timer is the same state as at the beginning
	changed("a stop")

	st.Expect(t, s.poll(s.owner, `"old", `+tag).Code, 304)
}

//
// TestGetTimer03 - over a real connection with the real middleware, a poll that is a 304 has nothing after its headers,
// also for a client that takes gzip. Its ETag comes through as well.
//
func TestGetTimer03(t *testing.T) {
	s := newTimerTest(t)
	s.start(s.member, "")
	router := gin.New()
	s.api.addMiddleware(router)
	s.api.DoRoutes(router)
	server := httptest.NewServer(router)
	defer server.Close()

	// fetch returns the reply and the bytes that came after its headers.
	fetch := func(tag string) (*http.Response, []byte) {
		conn, err := net.Dial("tcp", server.Listener.Addr().String())
		st.Assert(t, err, nil)
		defer conn.Close()
		conn.SetDeadline(time.Now().Add(10 * time.Second))
		fmt.Fprintf(conn, "GET /api/v3/33/timer HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nAccept-Encoding: gzip\r\nAuthorization: Bearer %s\r\nIf-None-Match: %s\r\n\r\n",
			s.tokens[s.member.Id], tag)

		reader := bufio.NewReader(conn)
		reply, err := http.ReadResponse(reader, nil)
		st.Assert(t, err, nil)

		// http.ReadResponse does not read a body after a 304, so any byte of one is still in the reader.
		rest, err := io.ReadAll(reader)
		st.Assert(t, err, nil)

		return reply, rest
	}

	reply, rest := fetch(`"old"`)
	st.Expect(t, reply.StatusCode, 200)
	st.Expect(t, reply.Header.Get("Content-Encoding"), "gzip")
	st.Expect(t, len(rest) > 0, true)
	tag := reply.Header.Get("ETag")
	st.Expect(t, strings.HasPrefix(tag, `W/"`), true)

	s.now = s.now.Add(time.Minute)
	reply, rest = fetch(tag)
	st.Expect(t, reply.StatusCode, 304)
	st.Expect(t, reply.Header.Get("ETag"), tag)
	st.Expect(t, reply.Header.Get("Content-Encoding"), "")
	st.Expect(t, string(rest), "")
}

//
// TestConfirmTimer01 - warn_at with each setting, until the person says that the run is right. A new start asks again.
//
func TestConfirmTimer01(t *testing.T) {
	s := newTimerTest(t)
	entry := s.start(s.owner, "").Get("started")
	id := uint(entry.Get("id").Uint())
	confirm := fmt.Sprintf(`{"entry_id":%d}`, id)

	// limit changes the settings and returns the new warn_at.
	limit := func(hours int, enabled bool) string {
		settings, err := s.db.GetTimeSettings(33)
		st.Assert(t, err, nil)
		settings.LongTimerHours, settings.LongTimerEnabled = hours, enabled
		st.Assert(t, s.db.New().Save(&settings).Error, nil)

		return s.ask(s.owner, 200, "GET", "/timer", "").Get("warn_at").Raw
	}

	st.Expect(t, s.ask(s.owner, 200, "GET", "/timer", "").Get("warn_at").String(), "2027-03-03T04:10:00Z")
	st.Expect(t, limit(4, true), `"2027-03-02T22:10:00Z"`)
	st.Expect(t, limit(4, false), "null")
	st.Expect(t, limit(10, true), `"2027-03-03T04:10:00Z"`)

	s.now = s.now.Add(11 * time.Hour)
	reply := s.ask(s.owner, 200, "POST", "/timer/confirm", confirm)
	st.Expect(t, reply.Raw, `{"timer":`+reply.Get("timer").Raw+`,"warn_at":null,"server_time":"2027-03-03T05:10:00Z"}`)
	st.Expect(t, reply.Get("timer.is_running").Bool(), true)
	st.Expect(t, s.ask(s.owner, 200, "POST", "/timer/confirm", confirm).Raw, reply.Raw)
	st.Expect(t, s.ask(s.owner, 200, "GET", "/timer", "").Raw, reply.Raw)

	s.ask(s.owner, 200, "POST", "/timer/stop", "")
	st.Expect(t, s.ask(s.owner, 200, "POST", "/timer/confirm", confirm).Get("timer").Raw, "null")
	st.Expect(t, s.ask(s.owner, 200, "POST", entryPath(id)+"/resume", resumeToday).Get("warn_at").String(), "2027-03-03T15:10:00Z")

	st.Expect(t, s.ask(s.owner, 400, "POST", "/timer/confirm", "{}").Get("errors").Raw, `{"entry_id":"The entry_id field is required."}`)
	st.Expect(t, s.ask(s.owner, 404, "POST", "/timer/confirm", `{"entry_id":999999}`).Raw, noSuchTime)
}

//
// TestRunningUpdate01 - a change of the notes of a running entry loses no time, with the seconds that the client got.
//
func TestRunningUpdate01(t *testing.T) {
	s := newTimerTest(t)
	entry := s.start(s.owner, "").Get("started")
	id := uint(entry.Get("id").Uint())
	s.now = s.now.Add(10 * time.Minute)

	reply := s.ask(s.owner, 200, "PUT", entryPath(id), s.body(`,"seconds":0,"notes":"Changed","base_updated_at":"`+entry.Get("updated_at").String()+`"`))
	st.Expect(t, reply.Get("notes").String(), "Changed")
	st.Expect(t, reply.Get("is_running").Bool(), true)
	st.Expect(t, reply.Get("timer_started_at").String(), "2027-03-02T18:10:00Z")
	st.Expect(t, reply.Get("running_seconds").Int(), int64(600))

	s.now = s.now.Add(10 * time.Minute)
	st.Expect(t, s.ask(s.owner, 200, "POST", "/timer/stop", "").Get("stopped.seconds").Int(), int64(1200))

	// Somebody stopped the timer elsewhere. The old copy would wipe the time of the run.
	late := s.ask(s.owner, 409, "PUT", entryPath(id), s.body(`,"seconds":0,"notes":"Late","base_updated_at":"`+reply.Get("updated_at").String()+`"`))
	st.Expect(t, late.Get("code").String(), "changed_elsewhere")
	st.Expect(t, late.Get("details.entry.seconds").Int(), int64(1200))
	st.Expect(t, s.row(id).Notes, "Changed")
}

//
// TestRunningUpdate02 - the person sets the time so far to more and to less than what was counted, and the timer goes on.
//
func TestRunningUpdate02(t *testing.T) {
	s := newTimerTest(t)
	id := uint(s.start(s.owner, "").Get("started.id").Uint())
	s.change(id, map[string]interface{}{"seconds": 1800})
	s.now = s.now.Add(time.Hour)

	more := s.ask(s.owner, 200, "PUT", entryPath(id), s.body(`,"seconds":1800`+atMoment("timer_started_at", s.now.Add(-600*time.Second))))
	st.Expect(t, more.Get("seconds").Int()+more.Get("running_seconds").Int(), int64(2400))
	st.Expect(t, more.Get("started_at").String(), "2027-03-02T18:10:00Z")
	less := s.ask(s.owner, 200, "PUT", entryPath(id), s.body(`,"seconds":900`+atMoment("timer_started_at", s.now)))
	st.Expect(t, less.Get("seconds").Int()+less.Get("running_seconds").Int(), int64(900))
	st.Expect(t, less.Get("is_running").Bool(), true)

	for fields, message := range map[string]string{
		`,"timer_started_at":null`:                             "Use /timer/stop to stop a timer.",
		atMoment("timer_started_at", s.now.Add(3*time.Minute)): "A timer cannot start in the future.",
		atMoment("timer_started_at", s.now.Add(-25*time.Hour)): "A timer can start at most 24 hours ago.",
	} {
		reply := s.ask(s.owner, 400, "PUT", entryPath(id), s.body(`,"seconds":900`+fields))
		st.Expect(t, reply.Get("errors").Raw, `{"timer_started_at":"`+message+`"}`)
	}

	st.Expect(t, s.ask(s.owner, 400, "PUT", entryPath(id), s.body(`,"timer_started_at":"noon"`)).Get("code").String(), "invalid_json")
	s.now = s.now.Add(time.Minute)
	stopped := s.ask(s.owner, 200, "POST", "/timer/stop", "").Get("stopped")
	st.Expect(t, stopped.Get("seconds").Int(), int64(960))

	for _, value := range []string{"null", `"2027-03-02T18:10:00Z"`} {
		reply := s.ask(s.owner, 400, "PUT", entryPath(id), s.body(`,"timer_started_at":`+value))
		st.Expect(t, reply.Get("errors").Raw, `{"timer_started_at":"This entry has no running timer."}`)
	}
}

//
// TestTimerClosedDay01 - a timer on a day that was closed since stops as any other. Going on with it makes time of today.
//
func TestTimerClosedDay01(t *testing.T) {
	s := newTimerTest(t)
	id := uint(s.start(s.member, `,"date":"2027-03-01"`).Get("started.id").Uint())
	s.close("2027-03-01")
	s.now = s.now.Add(time.Hour)
	stopped := s.ask(s.member, 200, "POST", "/timer/stop", "").Get("stopped")
	st.Expect(t, stopped.Get("seconds").Int(), int64(3600))
	st.Expect(t, stopped.Get("lock_code").String(), "closed_period")
	st.Expect(t, s.ask(s.member, 409, "POST", entryPath(id)+"/resume", `{"date":"2027-03-01"}`).Get("code").String(), "locked")
	st.Expect(t, s.ask(s.member, 201, "POST", entryPath(id)+"/resume", resumeToday).Get("mode").String(), "copied")
}

//
// TestTimerOtherBusiness01 - the timers of one person in two businesses do not know about each other.
//
func TestTimerOtherBusiness01(t *testing.T) {
	s := newTimerTest(t)
	s.business(34, s.owner)
	id := uint(s.start(s.owner, "").Get("started.id").Uint())

	// other calls business 34 as the same owner.
	other := func(method string, path string, body string) *httptest.ResponseRecorder {
		return s.call(s.owner, method, "/34"+path, body)
	}

	st.Expect(t, other("GET", "/timer", "").Body.String(), noTimer)
	st.Expect(t, gjson.Get(other("POST", "/timer/stop", "").Body.String(), "stopped").Raw, "null")
	st.Expect(t, other("POST", entryPath(id)+"/resume", resumeToday).Code, 404)
	st.Expect(t, other("POST", "/timer/confirm", fmt.Sprintf(`{"entry_id":%d}`, id)).Code, 404)
	st.Expect(t, other("POST", "/timer/start", s.work("")).Code, 400)
	st.Expect(t, s.count(s.owner), [2]int{1, 1})
}

//
// TestTimerFaults01 - a fault of the database is a 500 on every call, and never an answer that says nothing runs.
//
func TestTimerFaults01(t *testing.T) {
	for _, table := range []string{"time_settings", "account_members"} {
		s := newTimerTest(t)
		id := uint(s.start(s.owner, "").Get("started.id").Uint())
		running := s.row(id)
		st.Assert(t, s.db.New().Exec("DROP TABLE "+table).Error, nil)

		for _, call := range [][]string{
			{"GET", "/timer", ""}, {"POST", "/timer/start", s.work("")}, {"POST", "/timer/stop", ""},
			{"POST", entryPath(id) + "/resume", `{"date":"2027-03-03"}`}, {"POST", "/timer/confirm", fmt.Sprintf(`{"entry_id":%d}`, id)},
		} {
			if call[1] == "/timer/confirm" {
				st.Expect(t, s.row(id), running) // None of the others got as far as a change
			}

			st.Expect(t, s.ask(s.owner, 500, call[0], call[1], call[2]).Get("code").String(), "server_error")
		}
	}
}

/* End File */
