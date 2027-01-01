//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package duration

import (
	"encoding/json"
	"errors"
	"os"
	"testing"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
)

//
// TestParse01 - every row of the table that the web app's test reads too.
//
func TestParse01(t *testing.T) {
	file, err := os.ReadFile("testdata/parse.json")
	st.Assert(t, err, nil)

	rows := []struct {
		Input   string `json:"input"`
		Seconds *int64 `json:"seconds"`
		Error   string `json:"error"`
	}{}

	st.Assert(t, json.Unmarshal(file, &rows), nil)
	st.Assert(t, len(rows) > 50, true)

	messages := map[string]string{
		"invalid_duration":  "Type a time such as 1:30, 1.5 or 90m.",
		"duration_too_long": "That is more than 1,000 hours.",
	}

	for _, row := range rows {
		seconds, err := Parse(row.Input)

		if row.Seconds != nil {
			if err != nil || seconds != *row.Seconds {
				t.Errorf("Parse(%q) = %d, %v; want %d", row.Input, seconds, err, *row.Seconds)
			}

			continue
		}

		var refusal *apperr.Error

		if !errors.As(err, &refusal) || refusal.Code != row.Error {
			t.Errorf("Parse(%q) = %d, %v; want %s", row.Input, seconds, err, row.Error)
			continue
		}

		st.Expect(t, seconds, int64(0))
		st.Expect(t, refusal.Status, 400)
		st.Expect(t, refusal.Message, messages[row.Error])
	}
}

//
// TestHours01 - decimal hours have two places and round half away from zero.
//
func TestHours01(t *testing.T) {
	cases := []struct {
		seconds int64
		hours   float64
		text    string
	}{
		{0, 0, "0.00"},
		{5400, 1.5, "1.50"},
		{1200, 0.33, "0.33"},
		{1188, 0.33, "0.33"},
		{18, 0.01, "0.01"},
		{17, 0, "0.00"},
		{3_600_000, 1000, "1000.00"},
		{-5400, -1.5, "\u22121.50"},
		{-18, -0.01, "\u22120.01"},
		{-17, 0, "0.00"},
	}

	for _, row := range cases {
		st.Expect(t, Hours(row.seconds), row.hours)
		st.Expect(t, FormatDecimal(row.seconds), row.text)
		st.Expect(t, Format(row.seconds, "decimal"), row.text)
	}
}

//
// TestFormatClock01 - hours and minutes round to the nearest minute.
//
func TestFormatClock01(t *testing.T) {
	cases := map[int64]string{
		0:       "0:00",
		5400:    "1:30",
		1188:    "0:20",
		359970:  "100:00",
		359969:  "99:59",
		30:      "0:01",
		29:      "0:00",
		-5400:   "\u22121:30",
		-359970: "\u2212100:00",
		-29:     "0:00",
	}

	for seconds, text := range cases {
		st.Expect(t, FormatClock(seconds), text)
		st.Expect(t, Format(seconds, "hhmm"), text)
		st.Expect(t, Format(seconds, "other"), text)
	}
}

//
// TestRound01 - both modes with every step. Another mode or step changes nothing.
//
func TestRound01(t *testing.T) {
	steps := []struct {
		mode    string
		minutes int
	}{{"nearest", 6}, {"up", 6}, {"nearest", 15}, {"up", 15}, {"nearest", 30}, {"up", 30}}

	cases := []struct {
		seconds int64
		rounded [6]int64
	}{
		{0, [6]int64{0, 0, 0, 0, 0, 0}},
		{1, [6]int64{0, 360, 0, 900, 0, 1800}},
		{180, [6]int64{360, 360, 0, 900, 0, 1800}},
		{420, [6]int64{360, 720, 0, 900, 0, 1800}},
		{450, [6]int64{360, 720, 900, 900, 0, 1800}},
		{900, [6]int64{1080, 1080, 900, 900, 1800, 1800}},
		{3600, [6]int64{3600, 3600, 3600, 3600, 3600, 3600}},
		{3660, [6]int64{3600, 3960, 3600, 4500, 3600, 5400}},
		{-180, [6]int64{0, 0, 0, 0, 0, 0}},
		{-3660, [6]int64{-3600, -3600, -3600, -3600, -3600, -3600}},
	}

	for _, row := range cases {
		for key, step := range steps {
			if got := Round(row.seconds, step.mode, step.minutes); got != row.rounded[key] {
				t.Errorf("Round(%d, %q, %d) = %d; want %d", row.seconds, step.mode, step.minutes, got, row.rounded[key])
			}
		}

		for _, minutes := range []int{6, 15, 30} {
			st.Expect(t, Round(row.seconds, "none", minutes), row.seconds)
			st.Expect(t, Round(row.seconds, "", minutes), row.seconds)
			st.Expect(t, Round(row.seconds, "down", minutes), row.seconds)
		}

		for _, minutes := range []int{7, 0, -6} {
			st.Expect(t, Round(row.seconds, "nearest", minutes), row.seconds)
			st.Expect(t, Round(row.seconds, "up", minutes), row.seconds)
		}
	}
}

/* End File */
