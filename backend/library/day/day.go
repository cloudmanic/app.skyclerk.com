//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

// Package day holds calendar days that have no time and no time zone. A time.Time at midnight moves to
// another day as soon as somebody changes its zone; a Day cannot.
package day

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"time"

	// The production image has no time zone files. This puts them inside the program.
	_ "time/tzdata"

	"app.skyclerk.com/backend/library/apperr"
)

const layout = "2006-01-02"

// Day is a calendar day, "YYYY-MM-DD". The empty Day means no day. It is a string, so days compare and
// sort the same way in Go and in SQL, where no day comes before every other day.
//
// A column needs `sql:"not null;type:TEXT"`. The SQLite driver turns a DATE column into a time.Time.
type Day string

//
// Parse reads a day. Only the exact form of a day that exists is accepted, and "" gives no day.
//
func Parse(s string) (Day, error) {
	if len(s) == 0 {
		return "", nil
	}

	if _, err := time.Parse(layout, s); err != nil || len(s) != len(layout) {
		return "", apperr.BadInput("invalid_date", "Use a date such as 2027-03-02.")
	}

	return Day(s), nil
}

//
// Of returns the day that a moment falls on in a time zone.
//
func Of(moment time.Time, loc *time.Location) Day {
	return fromTime(moment.In(loc))
}

//
// Today returns the day it is now in a time zone. The caller gives the moment, so a test can choose it.
//
func Today(zone string, now time.Time) (Day, error) {
	loc, err := LoadZone(zone)

	if err != nil {
		return "", err
	}

	return Of(now, loc), nil
}

//
// LoadZone finds a time zone by its IANA name. Go reads "" as UTC and "Local" as the zone of the server.
// Neither is where a business is, so both are refused.
//
func LoadZone(name string) (*time.Location, error) {
	if name == "" || name == "Local" {
		return nil, fmt.Errorf("day: %q is not the name of a time zone", name)
	}

	return time.LoadLocation(name)
}

//
// IsZero says whether this is no day.
//
func (d Day) IsZero() bool {
	return d == ""
}

//
// Before says whether this day is earlier than the other one. No day is before every day.
//
func (d Day) Before(other Day) bool {
	return d < other
}

//
// After says whether this day is later than the other one. Every day is after no day.
//
func (d Day) After(other Day) bool {
	return d > other
}

//
// Weekday returns the day of the week. No day gives Sunday, so check IsZero first.
//
func (d Day) Weekday() time.Weekday {
	date, ok := d.date()

	if !ok {
		return time.Sunday
	}

	return date.Weekday()
}

//
// AddDays moves the day by n days, back when n is negative. No day stays no day.
//
func (d Day) AddDays(n int) Day {
	date, ok := d.date()

	if !ok {
		return ""
	}

	return fromTime(date.AddDate(0, 0, n))
}

//
// AddMonths moves the day by n months. A month that is too short gives its last day, where Go would go on
// into the next month.
//
func (d Day) AddMonths(n int) Day {
	date, ok := d.date()

	if !ok {
		return ""
	}

	first := time.Date(date.Year(), date.Month()+time.Month(n), 1, 0, 0, 0, 0, time.UTC)
	last := first.AddDate(0, 1, -1)

	return fromTime(first.AddDate(0, 0, min(date.Day(), last.Day())-1))
}

//
// DaysUntil counts the days to the other day. It is negative when the other day is earlier, and 0 when one
// of the two is no day.
//
func (d Day) DaysUntil(other Day) int {
	from, okFrom := d.date()
	to, okTo := other.date()

	if !okFrom || !okTo {
		return 0
	}

	return int((to.Unix() - from.Unix()) / (24 * 60 * 60))
}

//
// StartOfWeek returns the first day of the week that holds this day.
//
func (d Day) StartOfWeek(first time.Weekday) Day {
	return d.AddDays(-(int(d.Weekday()-first+7) % 7))
}

//
// EndOfWeek returns the last day of the week that holds this day.
//
func (d Day) EndOfWeek(first time.Weekday) Day {
	return d.StartOfWeek(first).AddDays(6)
}

//
// MonthBounds returns the first and the last day of the month that holds this day.
//
func (d Day) MonthBounds() (first Day, last Day) {
	date, ok := d.date()

	if !ok {
		return "", ""
	}

	start := date.AddDate(0, 0, 1-date.Day())

	return fromTime(start), fromTime(start.AddDate(0, 1, -1))
}

//
// Start returns the first moment of the day in a time zone. That is not always midnight: some zones move
// the clock at midnight, and then the day starts at 1:00. No day gives the zero time.
//
func (d Day) Start(loc *time.Location) time.Time {
	midnight, ok := d.date()

	if !ok {
		return time.Time{}
	}

	// Go through the periods between two clock changes, from a moment that is before this day everywhere,
	// and stop at the first one in which the clock reaches midnight.
	for moment := midnight.Add(-26 * time.Hour).In(loc); ; {
		begin, end := moment.ZoneBounds()
		_, offset := moment.Zone()
		start := midnight.Add(-time.Duration(offset) * time.Second)

		if start.Before(begin) {
			start = begin
		}

		if end.IsZero() || start.Before(end) {
			return start.In(loc)
		}

		moment = end
	}
}

//
// Format prints the day with a layout of the time package, such as "Jan 2, 2006". No day prints as "".
//
func (d Day) Format(layout string) string {
	date, ok := d.date()

	if !ok {
		return ""
	}

	return date.Format(layout)
}

//
// UnmarshalJSON reads a day, where "" and null both mean no day.
//
func (d *Day) UnmarshalJSON(b []byte) error {
	text := ""

	if err := json.Unmarshal(b, &text); err != nil {
		return err
	}

	parsed, err := Parse(text)

	if err != nil {
		return err
	}

	*d = parsed

	return nil
}

//
// MarshalJSON writes the day as text, and no day as "".
//
func (d Day) MarshalJSON() ([]byte, error) {
	return json.Marshal(string(d))
}

//
// Value gives the database the text of the day. It checks a Day that was made without Parse, because a
// wrong one could be stored but never read again.
//
func (d Day) Value() (driver.Value, error) {
	if _, err := Parse(string(d)); err != nil {
		return nil, fmt.Errorf("day: %q cannot be stored", string(d))
	}

	return string(d), nil
}

//
// Scan reads a day from the database. A value that is not a day is an error, so it can never turn into a
// wrong day. The error is a plain one, because a broken row is not the fault of the client.
//
func (d *Day) Scan(value interface{}) error {
	switch v := value.(type) {
	case nil:
		*d = ""
		return nil
	case time.Time:
		*d = fromTime(v)
		return nil
	case []byte:
		return d.Scan(string(v))
	case string:
		parsed, err := Parse(v)

		if err != nil {
			return fmt.Errorf("day: the database holds %q, which is not a day", v)
		}

		*d = parsed

		return nil
	}

	return fmt.Errorf("day: cannot read a %T", value)
}

//
// date returns the day as midnight in UTC, where every day has 24 hours. It is false for no day.
//
func (d Day) date() (time.Time, bool) {
	date, err := time.Parse(layout, string(d))

	return date, err == nil
}

//
// fromTime returns the day that a time shows in its own zone.
//
func fromTime(t time.Time) Day {
	return Day(t.Format(layout))
}

/* End File */
