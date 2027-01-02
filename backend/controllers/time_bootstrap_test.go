//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"fmt"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/models"
)

const bootPath = "/time-bootstrap?date=2027-03-02"

//
// TestGetTimeBootstrap01 - the whole reply. Each part is the same as from its own endpoint.
//
func TestGetTimeBootstrap01(t *testing.T) {
	s := newTimerTest(t)
	st.Assert(t, s.db.New().Model(&models.Account{}).Where("id = 33").Updates(map[string]interface{}{
		"name": "Hilltop Studio", "currency": "EUR", "locale": "de-DE", "time_zone": "Europe/Berlin", "week_start": "sunday",
	}).Error, nil)

	archived := s.login("Ava", "Archived", "ava@hilltopstudio.example")
	s.join(33, archived, models.RoleMember)
	st.Assert(t, s.db.ArchiveMember(33, archived.Id), nil)

	second := s.record(s.owner, `,"notes":"Second"`)
	s.record(s.owner, `,"date":"2027-03-01"`)
	s.record(s.roleTest.admin, "")
	s.send(204, "DELETE", entryPath(s.record(s.owner, "")), "")
	s.start(s.owner, "")
	s.now = s.now.Add(754 * time.Second)

	reply := s.ask(s.owner, 200, "GET", bootPath, "")
	timer := s.ask(s.owner, 200, "GET", "/timer", "")
	entries := s.ask(s.owner, 200, "GET", "/time-entries?from=2027-03-02&to=2027-03-02&order=id&sort=asc", "")
	st.Expect(t, reply.Raw, fmt.Sprintf(`{"server_time":"2027-03-02T18:22:34Z","me":{"user_id":%d,"name":"Olive Owner","role":"owner"},`+
		`"business":{"id":33,"name":"Hilltop Studio","currency":"EUR","locale":"de-DE","time_zone":"Europe/Berlin","week_start":"sunday","active_members":3},`+
		`"settings":{"time_format":"hhmm","timer_mode":"duration","rounding_mode":"none","rounding_minutes":15,"long_timer_enabled":true,"long_timer_hours":10,`+
		`"lock_date":"","updated_at":null},"timer":%s,"warn_at":"2027-03-03T04:10:00Z","picker":%s,"entries":%s}`,
		s.owner.Id, timer.Get("timer").Raw, s.pick(s.owner, "").Body.String(), entries.Raw))
	st.Expect(t, reply.Get("entries.#").Int(), int64(2))
	st.Expect(t, reply.Get("entries.0.id").Uint(), uint64(second))
	st.Expect(t, reply.Get("entries.1.running_seconds").Int(), int64(754))
	st.Expect(t, s.call(s.owner, "GET", "/33"+bootPath, "").Header().Get("Cache-Control"), "no-store")
}

//
// TestGetTimeBootstrap02 - a business that has nothing yet, and settings that somebody changed. A member may call it too.
//
func TestGetTimeBootstrap02(t *testing.T) {
	s := newTimerTest(t)
	s.close("2027-01-31")
	reply := s.ask(s.member, 200, "GET", bootPath, "")
	st.Expect(t, reply.Get("me").Raw, fmt.Sprintf(`{"user_id":%d,"name":"Mia Member","role":"member"}`, s.member.Id))
	st.Expect(t, reply.Get("timer").Raw+reply.Get("warn_at").Raw+reply.Get("entries").Raw, "nullnull[]")
	st.Expect(t, reply.Get("picker").Raw, s.pick(s.member, "").Body.String())
	st.Expect(t, reply.Get("settings.lock_date").String(), "2027-01-31")

	settings, err := s.db.GetTimeSettings(33)
	st.Assert(t, err, nil)
	st.Expect(t, reply.Get("settings.updated_at").String(), settings.UpdatedAt.UTC().Format(time.RFC3339Nano))
}

//
// TestGetTimeBootstrap03 - a day is needed, because only the client knows what today is.
//
func TestGetTimeBootstrap03(t *testing.T) {
	s := newTimerTest(t)

	for query, message := range map[string]string{
		"": "The date parameter is required.", "?date=": "The date parameter is required.",
		"?date=2027-02-30": "The date parameter must be a date such as 2027-03-02.", "?date=today": "The date parameter must be a date such as 2027-03-02.",
	} {
		st.Expect(t, s.ask(s.owner, 400, "GET", "/time-bootstrap"+query, "").Raw, `{"code":"invalid_parameter","error":"`+message+`"}`)
	}
}

//
// TestGetTimeBootstrap04 - a day with more entries than a page of the list comes whole, the oldest first.
//
func TestGetTimeBootstrap04(t *testing.T) {
	s := newTimerTest(t)

	for range 130 {
		s.track(s.project, s.design, func(e *models.TimeEntry) { e.UserId, e.Date = s.owner.Id, "2027-03-02" })
	}

	entries := s.ask(s.owner, 200, "GET", bootPath, "").Get("entries").Array()
	st.Assert(t, len(entries), 130)
	st.Expect(t, entries[0].Get("id").Uint() < entries[129].Get("id").Uint(), true)

	// A timer of another day is the timer, and not one of the entries of this day.
	id := s.start(s.owner, `,"date":"2027-03-01"`).Get("started.id").Uint()
	reply := s.ask(s.owner, 200, "GET", bootPath, "")
	st.Expect(t, reply.Get("timer.id").Uint(), id)
	st.Expect(t, reply.Get("entries.#").Int(), int64(130))
}

//
// TestGetTimeBootstrap05 - a fault in any part is a 500, and never a reply in which that part looks empty.
//
func TestGetTimeBootstrap05(t *testing.T) {
	for _, table := range []string{"time_settings", "time_entries", "projects", "account_members"} {
		s := newTimerTest(t)
		st.Assert(t, s.db.New().Exec("DROP TABLE "+table).Error, nil)
		st.Expect(t, s.ask(s.owner, 500, "GET", bootPath, "").Get("code").String(), "server_error")
	}
}

/* End File */
