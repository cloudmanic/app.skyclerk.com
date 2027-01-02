//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/library/duration"
	"app.skyclerk.com/backend/models"
)

const (
	settingsPath    = "/time-settings"
	defaultSettings = `{"time_format":"hhmm","timer_mode":"duration","rounding_mode":"none","rounding_minutes":15,"long_timer_enabled":true,` +
		`"long_timer_hours":10,"lock_date":"","updated_at":null}`
)

//
// settingsBody returns the defaults as a client sends them. The fields come last, so they replace the ones before.
//
func settingsBody(fields string) string {
	return `{"time_format":"hhmm","rounding_mode":"none","rounding_minutes":15,"long_timer_enabled":true,"long_timer_hours":10` + fields + `}`
}

//
// saveSettings saves settings as the owner, which must work, and returns the reply.
//
func (s *timeTest) saveSettings(fields string) gjson.Result {
	s.t.Helper()

	return s.ask(s.owner, 200, "PUT", settingsPath, settingsBody(fields))
}

//
// settingsRows counts the rows with settings of all businesses.
//
func (s *timeTest) settingsRows() int {
	count := 0
	st.Assert(s.t, s.db.New().Model(&models.TimeSettings{}).Count(&count).Error, nil)

	return count
}

//
// TestGetTimeSettings01 - a business without a row has the defaults, for every role. The start-up call has the same.
//
func TestGetTimeSettings01(t *testing.T) {
	s := newTimerTest(t)

	for _, user := range []models.User{s.owner, s.roleTest.admin, s.member} {
		st.Expect(t, s.ask(user, 200, "GET", settingsPath, "").Raw, defaultSettings)
	}

	st.Expect(t, s.settingsRows(), 0)

	s.saveSettings(`,"time_format":"decimal"`)
	stored := s.ask(s.member, 200, "GET", settingsPath, "")
	st.Expect(t, stored.Get("time_format").String(), "decimal")
	st.Expect(t, s.ask(s.member, 200, "GET", bootPath, "").Get("settings").Raw, stored.Raw)
}

//
// TestGetTimeSettings02 - a fault of the database is a 500, and never the defaults.
//
func TestGetTimeSettings02(t *testing.T) {
	s := newTimerTest(t)
	st.Assert(t, s.db.New().Exec("DROP TABLE time_settings").Error, nil)
	st.Expect(t, s.ask(s.owner, 500, "GET", settingsPath, "").Get("code").String(), "server_error")
	st.Expect(t, s.ask(s.owner, 500, "PUT", settingsPath, settingsBody("")).Get("code").String(), "server_error")
}

//
// TestUpdateTimeSettings01 - the owner and an admin save all five. The reply is the body of GET with the count, and the
// second save changes the same row.
//
func TestUpdateTimeSettings01(t *testing.T) {
	s := newTimerTest(t)
	first := s.ask(s.owner, 200, "PUT", settingsPath, settingsBody(""))
	st.Expect(t, first.Get("updated_at").Exists() && first.Get("updated_at").Type != gjson.Null, true)

	reply := s.ask(s.roleTest.admin, 200, "PUT", settingsPath,
		`{"time_format":"decimal","rounding_mode":"up","rounding_minutes":30,"long_timer_enabled":false,"long_timer_hours":23}`)
	st.Expect(t, reply.Raw, `{"time_format":"decimal","timer_mode":"duration","rounding_mode":"up","rounding_minutes":30,"long_timer_enabled":false,`+
		`"long_timer_hours":23,"lock_date":"","updated_at":`+reply.Get("updated_at").Raw+`,"rounded_entries":0}`)
	st.Expect(t, reply.Get("updated_at").Time().After(first.Get("updated_at").Time()), true)
	st.Expect(t, strings.TrimSuffix(s.ask(s.member, 200, "GET", settingsPath, "").Raw, "}")+`,"rounded_entries":0}`, reply.Raw)
	st.Expect(t, s.settingsRows(), 1)

	// The same again changes nothing, not even the moment.
	again := s.ask(s.owner, 200, "PUT", settingsPath, reply.Raw)
	st.Expect(t, again.Raw, reply.Raw)
}

//
// TestUpdateTimeSettings02 - each refusal. Nothing is stored after any of them.
//
func TestUpdateTimeSettings02(t *testing.T) {
	s := newTimerTest(t)

	for fields, want := range map[string]string{
		`,"time_format":"h:mm"`:      `{"time_format":"Choose hhmm or decimal."}`,
		`,"time_format":""`:          `{"time_format":"Choose hhmm or decimal."}`,
		`,"rounding_mode":"down"`:    `{"rounding_mode":"Choose none, nearest or up."}`,
		`,"rounding_minutes":10`:     `{"rounding_minutes":"Choose 6, 15 or 30 minutes."}`,
		`,"rounding_minutes":0`:      `{"rounding_minutes":"Choose 6, 15 or 30 minutes."}`,
		`,"long_timer_hours":0`:      `{"long_timer_hours":"Type a number from 1 to 23."}`,
		`,"long_timer_hours":24`:     `{"long_timer_hours":"Type a number from 1 to 23."}`,
		`,"long_timer_hours":-1`:     `{"long_timer_hours":"Type a number from 1 to 23."}`,
		`,"time_format":null`:        `{"time_format":"The time_format field is required."}`,
		`,"rounding_mode":null`:      `{"rounding_mode":"The rounding_mode field is required."}`,
		`,"rounding_minutes":null`:   `{"rounding_minutes":"The rounding_minutes field is required."}`,
		`,"long_timer_enabled":null`: `{"long_timer_enabled":"The long_timer_enabled field is required."}`,
		`,"long_timer_hours":null`:   `{"long_timer_hours":"The long_timer_hours field is required."}`,
		`,"rounding_mode":"up","rounding_minutes":7,"long_timer_enabled":false,"long_timer_hours":99`: `{"long_timer_hours":"Type a number from 1 to 23.","rounding_minutes":"Choose 6, 15 or 30 minutes."}`,
	} {
		reply := s.ask(s.owner, 400, "PUT", settingsPath, settingsBody(fields))
		st.Expect(t, reply.Get("code").String(), "validation_failed")
		st.Expect(t, reply.Get("errors").Raw, want)
	}

	st.Expect(t, len(s.ask(s.owner, 400, "PUT", settingsPath, "{}").Get("errors").Map()), 5)

	for _, body := range []string{"", settingsBody(`,"long_timer_enabled":"yes"`), settingsBody(`,"long_timer_hours":1.5`)} {
		st.Expect(t, s.ask(s.owner, 400, "PUT", settingsPath, body).Get("code").String(), "invalid_json")
	}

	st.Expect(t, s.ask(s.member, 403, "PUT", settingsPath, settingsBody("")).Raw, forbiddenReply)
	st.Expect(t, s.settingsRows(), 0)
}

//
// TestUpdateTimeSettings03 - a client may send back what it got. The lock date and the timer mode cannot be changed here.
//
func TestUpdateTimeSettings03(t *testing.T) {
	s := newTimerTest(t)
	s.close("2027-02-28")
	before := s.ask(s.owner, 200, "GET", settingsPath, "")
	reply := s.saveSettings(`,"time_format":"decimal","lock_date":"2027-03-31","timer_mode":"start_end","updated_at":"2020-01-01T00:00:00Z","account_id":34,"id":99`)

	for _, got := range []gjson.Result{reply, s.ask(s.owner, 200, "GET", settingsPath, "")} {
		st.Expect(t, got.Get("time_format").String(), "decimal")
		st.Expect(t, got.Get("lock_date").String(), "2027-02-28")
		st.Expect(t, got.Get("timer_mode").String(), "duration")
		st.Expect(t, got.Get("updated_at").Time().After(before.Get("updated_at").Time()), true)
	}

	// They are not even read, so a wrong one is no error.
	s.saveSettings(`,"lock_date":5,"timer_mode":null,"updated_at":"now"`)
	st.Expect(t, s.settingsRows(), 1)
}

//
// TestUpdateTimeSettings04 - a switch that is off is stored as off, also by the very first save.
//
func TestUpdateTimeSettings04(t *testing.T) {
	s := newTimerTest(t)
	st.Expect(t, s.saveSettings(`,"long_timer_enabled":false`).Get("long_timer_enabled").Raw, "false")
	st.Expect(t, s.ask(s.owner, 200, "GET", settingsPath, "").Get("long_timer_enabled").Raw, "false")
	st.Expect(t, s.saveSettings("").Get("long_timer_enabled").Raw, "true")
	st.Expect(t, s.saveSettings(`,"long_timer_enabled":false`).Get("long_timer_enabled").Raw, "false")
	st.Expect(t, s.ask(s.owner, 200, "GET", settingsPath, "").Get("long_timer_enabled").Raw, "false")
}

//
// TestUpdateTimeSettings05 - another rounding changes what unbilled time is worth, and a new updated_at brings it to other
// devices. Billed time, deleted time and the time of another business stay as they are.
//
func TestUpdateTimeSettings05(t *testing.T) {
	s := newTimerTest(t)
	eight := `,"seconds":4080` // 1:08
	open := s.record(s.owner, eight)
	before := s.ask(s.owner, 200, "GET", entryPath(open), "")
	st.Expect(t, before.Get("amount_cents").Int(), int64(10767))

	invoiced, billed, deleted := s.record(s.owner, eight), s.record(s.owner, eight), s.record(s.owner, eight)
	s.change(invoiced, map[string]interface{}{"invoice_id": 31})
	s.change(billed, map[string]interface{}{"billed_manually": true})
	s.ask(s.owner, 204, "DELETE", entryPath(deleted), "")
	other := s.track(s.project, s.design, func(e *models.TimeEntry) { e.AccountId, e.Seconds, e.RoundedSeconds = 34, 4080, 4080 }).Id
	stays := map[uint]models.TimeEntry{}

	for _, id := range []uint{invoiced, billed, deleted, other} {
		stays[id] = s.row(id)
	}

	reply := s.saveSettings(`,"rounding_mode":"nearest"`)
	st.Expect(t, reply.Get("rounded_entries").Raw, "1")

	after := s.ask(s.owner, 200, "GET", entryPath(open), "")
	st.Expect(t, after.Get("seconds").Int(), int64(4080))
	st.Expect(t, after.Get("rounded_seconds").Int(), int64(4500))
	st.Expect(t, after.Get("amount_cents").Int(), int64(11875))
	st.Expect(t, after.Get("updated_at").Time().After(before.Get("updated_at").Time()), true)
	st.Expect(t, s.ids(s.owner, "updated_since="+reply.Get("updated_at").String()), []uint{open})

	for id, want := range stays {
		st.Expect(t, s.row(id), want)
	}

	// The moment in the reply is the one that a change has to send back.
	s.ask(s.owner, 409, "PUT", entryPath(open), s.body(`,"base_updated_at":"`+before.Get("updated_at").String()+`"`))
	s.ask(s.owner, 200, "PUT", entryPath(open), s.body(`,"base_updated_at":"`+after.Get("updated_at").String()+`"`))

	st.Expect(t, s.saveSettings(`,"rounding_mode":"nearest"`).Get("rounded_entries").Raw, "0")
}

//
// TestUpdateTimeSettings06 - each mode and step gives unbilled time the same rounded time as new time gets.
//
func TestUpdateTimeSettings06(t *testing.T) {
	s := newTimerTest(t)
	ids := map[int64]uint{}

	for _, seconds := range []int64{0, 1, 180, 420, 450, 900, 3600, 3660, 86400} {
		ids[seconds] = s.record(s.owner, fmt.Sprintf(`,"seconds":%d`, seconds))
	}

	for _, mode := range []string{"nearest", "up", "none"} {
		for _, minutes := range []int{6, 15, 30} {
			s.saveSettings(fmt.Sprintf(`,"rounding_mode":"%s","rounding_minutes":%d`, mode, minutes))

			for seconds, id := range ids {
				if got, want := s.row(id), duration.Round(seconds, mode, minutes); got.RoundedSeconds != want || got.Seconds != seconds {
					t.Errorf("%d seconds, %s %d: rounded to %d and not to %d", seconds, mode, minutes, got.RoundedSeconds, want)
				}
			}
		}
	}
}

//
// TestUpdateTimeSettings07 - another way to show time touches no entry.
//
func TestUpdateTimeSettings07(t *testing.T) {
	s := newTimerTest(t)
	s.saveSettings(`,"rounding_mode":"up"`)
	before := s.row(s.record(s.owner, `,"seconds":4080`))
	st.Expect(t, before.RoundedSeconds, int64(4500))
	st.Expect(t, s.saveSettings(`,"rounding_mode":"up","time_format":"decimal"`).Get("rounded_entries").Raw, "0")
	st.Expect(t, s.row(before.Id), before)
}

//
// TestUpdateTimeSettings08 - a timer that runs follows the limit at once. Another rounding leaves it running, and rounds it
// when it stops.
//
func TestUpdateTimeSettings08(t *testing.T) {
	s := newTimerTest(t)
	st.Expect(t, s.start(s.member, "").Get("warn_at").String(), "2027-03-03T04:10:00Z")
	s.saveSettings(`,"long_timer_hours":2`)
	st.Expect(t, s.ask(s.member, 200, "GET", "/timer", "").Get("warn_at").String(), "2027-03-02T20:10:00Z")
	st.Expect(t, s.ask(s.member, 200, "GET", bootPath, "").Get("warn_at").String(), "2027-03-02T20:10:00Z")
	s.saveSettings(`,"long_timer_hours":2,"long_timer_enabled":false`)
	st.Expect(t, s.ask(s.member, 200, "GET", "/timer", "").Get("warn_at").Raw, "null")

	st.Expect(t, s.saveSettings(`,"rounding_mode":"up"`).Get("rounded_entries").Raw, "0")
	s.now = s.now.Add(68 * time.Minute)
	stopped := s.ask(s.member, 200, "POST", "/timer/stop", "{}").Get("stopped")
	st.Expect(t, stopped.Get("seconds").Int(), int64(4080))
	st.Expect(t, stopped.Get("rounded_seconds").Int(), int64(4500))
}

/* End File */
