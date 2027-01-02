//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package invoicing

import (
	"errors"
	"testing"

	"github.com/nbio/st"
)

// fakeNumbers is a list of printed numbers. With an error, every look at it fails.
type fakeNumbers struct {
	numbers []string
	err     error
}

//
// Highest looks through the list.
//
func (f fakeNumbers) Highest(head string) (int64, error) {
	highest := int64(0)

	for _, number := range f.numbers {
		if parts := SplitNumber(number); parts.Head == head {
			highest = max(highest, parts.Value)
		}
	}

	return highest, f.err
}

//
// Has looks through the list.
//
func (f fakeNumbers) Has(number string) (bool, error) {
	for _, used := range f.numbers {
		if used == number {
			return true, f.err
		}
	}

	return false, f.err
}

//
// TestSplitNumber01 - only digits at the end count, and at most twelve of them.
//
func TestSplitNumber01(t *testing.T) {
	for number, want := range map[string]Number{
		"HS-0042":          {Head: "HS-", Value: 42, Width: 4},
		"0042":             {Head: "", Value: 42, Width: 4},
		"2027-003":         {Head: "2027-", Value: 3, Width: 3},
		"HS7":              {Head: "HS", Value: 7, Width: 1},
		"HS-000":           {Head: "HS-", Value: 0, Width: 3},
		"ACME":             {Head: "ACME"},
		"HS-0042-A":        {Head: "HS-0042-A"},
		"":                 {},
		"HS-123456789012":  {Head: "HS-", Value: 123456789012, Width: 12},
		"1234567890123":    {Head: "1234567890123"},
		"HS-1234567890123": {Head: "HS-1234567890123"},
		"Nº ٤٢":            {Head: "Nº ٤٢"}, // Digits of another script are not ours to count with
	} {
		if parts := SplitNumber(number); parts != want {
			t.Errorf("%q gives %+v and not %+v", number, parts, want)
		}
	}
}

//
// TestSeriesFormat01 - zeros fill up a short value, and a long one stays whole.
//
func TestSeriesFormat01(t *testing.T) {
	st.Expect(t, Series{Prefix: "HS-", Padding: 4}.Format(43), "HS-0043")
	st.Expect(t, Series{Prefix: "HS-", Padding: 1}.Format(43), "HS-43")
	st.Expect(t, Series{Padding: 4}.Format(123456), "123456")
}

//
// TestNextFree01 - the larger of the two starting points wins, other heads do not count, gaps stay and a taken number is
// skipped.
//
func TestNextFree01(t *testing.T) {
	cases := []struct {
		series Series
		used   []string
		value  int64
		number string
	}{
		{Series{Next: 1, Padding: 4}, nil, 1, "0001"},
		{Series{Prefix: "HS-", Next: 1, Padding: 4}, []string{"HS-0007", "0099", "hs-0050", "HS-B-0200"}, 8, "HS-0008"},
		{Series{Prefix: "HS-", Next: 43, Padding: 4}, []string{"HS-0007"}, 43, "HS-0043"},
		{Series{Prefix: "HS-", Next: 1, Padding: 1}, []string{"HS-9", "HS-10"}, 11, "HS-11"},

		// The digits of this prefix run into the number, so the numbers in use belong to another head.
		{Series{Prefix: "2027", Next: 1, Padding: 4}, []string{"20270001", "20270002", "20270004"}, 3, "20270003"},
	}

	for _, row := range cases {
		value, number, err := row.series.NextFree(fakeNumbers{numbers: row.used})
		st.Expect(t, err, nil)
		st.Expect(t, value, row.value)
		st.Expect(t, number, row.number)
	}
}

//
// TestNextFree02 - a fault of the database gives no number.
//
func TestNextFree02(t *testing.T) {
	fault := errors.New("the disk is full")
	_, number, err := Series{Next: 1}.NextFree(fakeNumbers{err: fault})
	st.Expect(t, err, fault)
	st.Expect(t, number, "")
}

/* End File */
