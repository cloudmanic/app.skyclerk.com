//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package day

import (
	"encoding/json"
	"errors"
	"go/parser"
	"go/token"
	"path/filepath"
	"testing"
	"time"

	"github.com/jinzhu/gorm"
	_ "github.com/mattn/go-sqlite3"
	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
)

// dayTestRow is a table with a day, as later models have it.
type dayTestRow struct {
	Id   uint `gorm:"primary_key" json:"id"`
	Date Day  `sql:"not null;type:TEXT" json:"date"`
}

//
// zone loads a time zone, or stops the test.
//
func zone(t *testing.T, name string) *time.Location {
	loc, err := LoadZone(name)
	st.Assert(t, err, nil)

	return loc
}

//
// TestParse01 - only the exact form of a day that exists is read.
//
func TestParse01(t *testing.T) {
	for _, text := range []string{"2027-03-02", "2028-02-29", "2027-12-31", ""} {
		d, err := Parse(text)
		st.Expect(t, err, nil)
		st.Expect(t, d, Day(text))
		st.Expect(t, d.IsZero(), text == "")
	}

	for _, text := range []string{"2027-02-29", "2027-02-30", "2027-2-3", "2027-02-03T00:00:00Z", "2027-13-01", "2027-00-10", " 2027-03-02", "03/02/2027", "20270302", "2027-03-2x", "today"} {
		d, err := Parse(text)
		st.Expect(t, d, Day(""))

		var refusal *apperr.Error

		if !errors.As(err, &refusal) {
			t.Errorf("Parse(%q) gave %v; want a refusal", text, err)
			continue
		}

		st.Expect(t, refusal.Status, 400)
		st.Expect(t, refusal.Code, "invalid_date")
		st.Expect(t, refusal.Message, "Use a date such as 2027-03-02.")
	}
}

//
// TestToday01 - one moment is two different days on two sides of the world.
//
func TestToday01(t *testing.T) {
	now := time.Date(2027, 3, 2, 18, 0, 0, 0, time.UTC)

	auckland, err := Today("Pacific/Auckland", now)
	st.Expect(t, err, nil)
	st.Expect(t, auckland, Day("2027-03-03"))

	angeles, err := Today("America/Los_Angeles", now)
	st.Expect(t, err, nil)
	st.Expect(t, angeles, Day("2027-03-02"))

	nowhere, err := Today("", now)
	st.Reject(t, err, nil)
	st.Expect(t, nowhere, Day(""))

	// The zone that the moment itself carries does not matter.
	st.Expect(t, Of(now.In(zone(t, "Pacific/Auckland")), time.UTC), Day("2027-03-02"))
}

//
// TestLoadZone01 - a name of a zone is found, and what Go would read as UTC or the server's zone is refused.
//
func TestLoadZone01(t *testing.T) {
	loc, err := LoadZone("America/New_York")
	st.Assert(t, err, nil)
	st.Expect(t, loc.String(), "America/New_York")

	for _, name := range []string{"", "Local", "Mars/Base"} {
		loc, err := LoadZone(name)
		st.Reject(t, err, nil)
		st.Expect(t, loc == nil, true)
	}
}

//
// TestZoneData01 - the program carries its own time zone data. A test machine has zone files, so a missing
// import would only show in production.
//
func TestZoneData01(t *testing.T) {
	file, err := parser.ParseFile(token.NewFileSet(), "day.go", nil, parser.ImportsOnly)
	st.Assert(t, err, nil)

	found := false

	for _, row := range file.Imports {
		found = found || row.Path.Value == `"time/tzdata"`
	}

	st.Expect(t, found, true)
}

//
// TestCompare01 - days compare as they come in the calendar, and no day comes first.
//
func TestCompare01(t *testing.T) {
	st.Expect(t, Day("2027-03-02").Before("2027-03-10"), true)
	st.Expect(t, Day("2027-03-02").Before("2027-03-02"), false)
	st.Expect(t, Day("2027-03-02").After("2026-12-31"), true)
	st.Expect(t, Day("2027-03-02").After("2027-03-02"), false)
	st.Expect(t, Day("").Before("2027-03-02"), true)
	st.Expect(t, Day("2027-03-02").After(""), true)
}

//
// TestAdd01 - a clock change never adds or removes a day, and a short month gives its last day.
//
func TestAdd01(t *testing.T) {
	// Clocks change on March 14 and November 7 in the United States.
	st.Expect(t, Day("2027-03-13").AddDays(1), Day("2027-03-14"))
	st.Expect(t, Day("2027-03-13").AddDays(2), Day("2027-03-15"))
	st.Expect(t, Day("2027-11-08").AddDays(-2), Day("2027-11-06"))
	st.Expect(t, Day("2027-12-31").AddDays(1), Day("2028-01-01"))
	st.Expect(t, Day("2027-03-02").AddDays(0), Day("2027-03-02"))

	st.Expect(t, Day("2027-01-31").AddMonths(1), Day("2027-02-28"))
	st.Expect(t, Day("2028-01-31").AddMonths(1), Day("2028-02-29"))
	st.Expect(t, Day("2027-01-31").AddMonths(2), Day("2027-03-31"))
	st.Expect(t, Day("2027-01-31").AddMonths(3), Day("2027-04-30"))
	st.Expect(t, Day("2027-03-31").AddMonths(-1), Day("2027-02-28"))
	st.Expect(t, Day("2027-01-15").AddMonths(-1), Day("2026-12-15"))
	st.Expect(t, Day("2027-12-31").AddMonths(14), Day("2029-02-28"))

	st.Expect(t, Day("2027-03-01").DaysUntil("2027-03-31"), 30)
	st.Expect(t, Day("2027-03-31").DaysUntil("2027-03-01"), -30)
	st.Expect(t, Day("2027-03-02").DaysUntil("2027-03-02"), 0)
	st.Expect(t, Day("2027-01-01").DaysUntil("2028-01-01"), 365)
	st.Expect(t, Day("1600-01-01").DaysUntil("2000-01-01"), 146097)
}

//
// TestWeek01 - each of the seven weekdays, for weeks that start on Monday and on Sunday.
//
func TestWeek01(t *testing.T) {
	cases := []struct {
		day    Day
		name   time.Weekday
		monday Day
		sunday Day
	}{
		{"2027-02-28", time.Sunday, "2027-02-22", "2027-02-28"},
		{"2027-03-01", time.Monday, "2027-03-01", "2027-02-28"},
		{"2027-03-02", time.Tuesday, "2027-03-01", "2027-02-28"},
		{"2027-03-03", time.Wednesday, "2027-03-01", "2027-02-28"},
		{"2027-03-04", time.Thursday, "2027-03-01", "2027-02-28"},
		{"2027-03-05", time.Friday, "2027-03-01", "2027-02-28"},
		{"2027-03-06", time.Saturday, "2027-03-01", "2027-02-28"},
	}

	for _, row := range cases {
		st.Expect(t, row.day.Weekday(), row.name)
		st.Expect(t, row.day.StartOfWeek(time.Monday), row.monday)
		st.Expect(t, row.day.EndOfWeek(time.Monday), row.monday.AddDays(6))
		st.Expect(t, row.day.StartOfWeek(time.Sunday), row.sunday)
		st.Expect(t, row.day.EndOfWeek(time.Sunday), row.sunday.AddDays(6))
	}
}

//
// TestMonthBounds01 - the first and the last day of a month, also in February.
//
func TestMonthBounds01(t *testing.T) {
	cases := map[Day][2]Day{
		"2028-02-10": {"2028-02-01", "2028-02-29"},
		"2027-02-28": {"2027-02-01", "2027-02-28"},
		"2027-12-31": {"2027-12-01", "2027-12-31"},
		"2027-04-01": {"2027-04-01", "2027-04-30"},
		"9999-12-15": {"9999-12-01", "9999-12-31"},
	}

	for d, bounds := range cases {
		first, last := d.MonthBounds()
		st.Expect(t, first, bounds[0])
		st.Expect(t, last, bounds[1])
	}
}

//
// TestStart01 - a day starts at midnight, and at the clock change in a zone that skips midnight.
//
func TestStart01(t *testing.T) {
	cases := []struct {
		day   Day
		zone  string
		start string
	}{
		{"2027-03-02", "UTC", "2027-03-02T00:00:00Z"},
		{"2027-03-02", "America/Los_Angeles", "2027-03-02T00:00:00-08:00"},
		{"2027-03-14", "America/Los_Angeles", "2027-03-14T00:00:00-08:00"},
		{"2027-03-15", "America/Los_Angeles", "2027-03-15T00:00:00-07:00"},
		{"2027-03-02", "Pacific/Auckland", "2027-03-02T00:00:00+13:00"},
		{"2027-03-02", "Pacific/Kiritimati", "2027-03-02T00:00:00+14:00"},

		// The clock changes later on this day, which is still the day before in UTC.
		{"2027-09-26", "Pacific/Auckland", "2027-09-26T00:00:00+12:00"},

		// Midnight does not exist: the clock goes from 23:59:59 to 1:00.
		{"2024-09-08", "America/Santiago", "2024-09-08T01:00:00-03:00"},
		{"2024-04-26", "Africa/Cairo", "2024-04-26T01:00:00+03:00"},

		// Midnight comes twice: the clock goes from 0:59:59 back to 0:00.
		{"2024-11-03", "America/Havana", "2024-11-03T00:00:00-04:00"},
	}

	for _, row := range cases {
		loc := zone(t, row.zone)
		start := row.day.Start(loc)

		st.Expect(t, start.Format(time.RFC3339), row.start)
		st.Expect(t, Of(start, loc), row.day)
		st.Expect(t, Of(start.Add(-time.Second), loc), row.day.AddDays(-1))
	}
}

//
// TestFormat01 - a day prints in any layout.
//
func TestFormat01(t *testing.T) {
	st.Expect(t, Day("2027-03-02").Format("Jan 2, 2006"), "Mar 2, 2027")
	st.Expect(t, Day("2027-03-02").Format("Monday"), "Tuesday")
}

//
// TestNoDay01 - no day stays no day, whatever is done with it.
//
func TestNoDay01(t *testing.T) {
	none := Day("")
	first, last := none.MonthBounds()

	for _, d := range []Day{none.AddDays(1), none.AddMonths(1), none.StartOfWeek(time.Monday), none.EndOfWeek(time.Monday), first, last} {
		st.Expect(t, d, none)
	}

	st.Expect(t, none.Format("Jan 2, 2006"), "")
	st.Expect(t, none.Start(time.UTC).IsZero(), true)
	st.Expect(t, none.Weekday(), time.Sunday)
	st.Expect(t, none.DaysUntil("2027-03-02"), 0)
	st.Expect(t, Day("2027-03-02").DaysUntil(none), 0)
}

//
// TestJson01 - a day goes through JSON unchanged. "" and null are no day, and a wrong value is an error.
//
func TestJson01(t *testing.T) {
	for body, want := range map[string]Day{
		`{"id":1,"date":"2027-03-02"}`: "2027-03-02",
		`{"id":1,"date":""}`:           "",
		`{"id":1,"date":null}`:         "",
		`{"id":1}`:                     "",
	} {
		row := dayTestRow{}
		st.Expect(t, json.Unmarshal([]byte(body), &row), nil)
		st.Expect(t, row.Date, want)

		text, err := json.Marshal(row)
		st.Expect(t, err, nil)
		st.Expect(t, string(text), `{"id":1,"date":"`+string(want)+`"}`)
	}

	// A value from before is cleared too.
	row := dayTestRow{Date: "2027-03-02"}
	st.Expect(t, json.Unmarshal([]byte(`{"date":null}`), &row), nil)
	st.Expect(t, row.Date, Day(""))

	for _, value := range []string{`"2027-02-30"`, `"2027-03-02T00:00:00Z"`, `"soon"`, `20270302`, `true`, `{}`} {
		row := dayTestRow{}
		st.Reject(t, json.Unmarshal([]byte(`{"date":`+value+`}`), &row), nil)
		st.Expect(t, row.Date, Day(""))
	}
}

//
// TestDatabase01 - a day goes through the database unchanged, a range includes its last day, and a value
// that is not a day is an error in both directions.
//
func TestDatabase01(t *testing.T) {
	db, err := gorm.Open("sqlite3", filepath.Join(t.TempDir(), "day.db"))
	st.Assert(t, err, nil)
	defer db.Close()

	db.LogMode(false)
	st.Assert(t, db.AutoMigrate(&dayTestRow{}).Error, nil)

	for _, d := range []Day{"2027-03-31", "2027-03-01", "", "2027-04-01"} {
		row := dayTestRow{Date: d}
		st.Expect(t, db.Create(&row).Error, nil)

		stored := dayTestRow{}
		st.Expect(t, db.First(&stored, row.Id).Error, nil)
		st.Expect(t, stored.Date, d)
	}

	rows := []dayTestRow{}
	st.Expect(t, db.Where("date BETWEEN ? AND ?", Day("2027-03-01"), Day("2027-03-31")).Order("date").Find(&rows).Error, nil)
	st.Assert(t, len(rows), 2)
	st.Expect(t, rows[0].Date, Day("2027-03-01"))
	st.Expect(t, rows[1].Date, Day("2027-03-31"))

	st.Reject(t, db.Create(&dayTestRow{Date: "2027-02-30"}).Error, nil)

	st.Expect(t, db.Exec("INSERT INTO day_test_rows (id, date) VALUES (99, '2027-02-30')").Error, nil)
	err = db.First(&dayTestRow{}, 99).Error
	st.Reject(t, err, nil)

	// The API would show an apperr to the client, who can do nothing about a broken row.
	var refusal *apperr.Error
	st.Expect(t, errors.As(err, &refusal), false)
}

//
// TestScan01 - every kind of value that a driver can give.
//
func TestScan01(t *testing.T) {
	late := time.Date(2027, 3, 2, 23, 30, 0, 0, zone(t, "America/Los_Angeles"))

	for _, row := range []struct {
		value interface{}
		want  Day
	}{
		{"2027-03-02", "2027-03-02"},
		{[]byte("2027-03-02"), "2027-03-02"},
		{late, "2027-03-02"},
		{"", ""},
		{nil, ""},
	} {
		d := Day("2020-01-01")
		st.Expect(t, d.Scan(row.value), nil)
		st.Expect(t, d, row.want)
	}

	for _, value := range []interface{}{"2027-02-30", []byte("2027-03-02 00:00:00"), 20270302, true} {
		d := Day("2020-01-01")
		st.Reject(t, d.Scan(value), nil)
		st.Expect(t, d, Day("2020-01-01"))
	}
}

/* End File */
