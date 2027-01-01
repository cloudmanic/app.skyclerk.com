//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package money

import (
	"errors"
	"math"
	"testing"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
)

//
// TestParse01 - the ways to type an amount that are read.
//
func TestParse01(t *testing.T) {
	cases := map[string]int64{
		"1234.5":            123450,
		"1,234.50":          123450,
		"$1,234.50":         123450,
		" 12 ":              1200,
		"-12.00":            -1200,
		"\u221212.00":       -1200,
		".5":                50,
		"0":                 0,
		"12.":               1200,
		"007":               700,
		"€12":               1200,
		"-$12.00":           -1200,
		"$-12.00":           -1200,
		"\u2212$1,234.50":   -123450,
		"1,234,567.89":      123456789,
		"10,000,000,000.00": MaxCents,
		"-10000000000":      -MaxCents,
		"-0":                0,

		// As a float64 times 100 these are a little less, and would lose a cent when cut off.
		"1.15": 115,
		"0.29": 29,
	}

	for text, cents := range cases {
		got, err := Parse(text)

		if err != nil || got != cents {
			t.Errorf("Parse(%q) = %d, %v; want %d", text, got, err, cents)
		}
	}
}

//
// TestParse02 - everything else is refused, with one code and one sentence.
//
func TestParse02(t *testing.T) {
	cases := []string{
		"", "   ", "12.345", "1.234,50", "1,23", "(12)", "12 USD", "abc", "1e3", "10000000000.01", "-10000000000.01",
		"99999999999999999999999", "1,2345", "1234,567", "0,123", ",123", "1,234,56", ".", "$", "-", "--5", "-$-5", "$$5", "1 234", "1.2.3", "$ 5", "+5",
	}

	for _, text := range cases {
		cents, err := Parse(text)

		var refusal *apperr.Error

		if !errors.As(err, &refusal) {
			t.Errorf("Parse(%q) = %d, %v; want a refusal", text, cents, err)
			continue
		}

		st.Expect(t, cents, int64(0))
		st.Expect(t, refusal.Status, 400)
		st.Expect(t, refusal.Code, "invalid_amount")
		st.Expect(t, refusal.Message, "Type an amount such as 125.50.")
	}
}

//
// TestFromFloat01 - ledger amounts become cents and come back unchanged. What is not an amount is an error.
//
func TestFromFloat01(t *testing.T) {
	cents, err := FromFloat(-2150.50)
	st.Expect(t, err, nil)
	st.Expect(t, cents, int64(-215050))

	cents, err = FromFloat(0.1 + 0.2)
	st.Expect(t, err, nil)
	st.Expect(t, cents, int64(30))

	for _, amount := range []float64{0, 0.01, -0.01, 0.29, 1.15, 4.35, 19.99, -1234.56, 8675309.07, 9999999999.99, 1e10, -1e10} {
		cents, err := FromFloat(amount)
		st.Expect(t, err, nil)
		st.Expect(t, ToFloat(cents), amount)
	}

	for _, amount := range []float64{math.NaN(), math.Inf(1), math.Inf(-1), 1e10 + 1, -1e10 - 1, 1e300} {
		_, err := FromFloat(amount)
		st.Reject(t, err, nil)
	}
}

//
// TestMultiply01 - a quantity counts with two decimals, and the amount rounds half away from zero.
//
func TestMultiply01(t *testing.T) {
	cases := []struct {
		unit     int64
		quantity float64
		amount   int64
	}{
		{12500, 1.33, 16625},
		{-12500, 1.33, -16625},
		{12500, -1.33, -16625},
		{12500, 1.333, 16625},
		{100, 1.005, 101},
		{100, -1.005, -101},
		{1, 0.5, 1},
		{-1, 0.5, -1},
		{1, 0.49, 0},
		{3, 0.35, 1},
		{12500, 0, 0},
		{0, 7, 0},
		{MaxCents, 1, MaxCents},
		{MaxCents, 0.01, MaxCents / 100},
		{MaxCents, 9999999999.99, math.MaxInt64},
		{-MaxCents, 9999999999.99, math.MinInt64},
		{12500, math.NaN(), 0},
	}

	for _, row := range cases {
		if got := Multiply(row.unit, row.quantity); got != row.amount {
			t.Errorf("Multiply(%d, %v) = %d; want %d", row.unit, row.quantity, got, row.amount)
		}
	}
}

//
// TestPercent01 - a percentage counts with four decimals, and a large amount does not overflow.
//
func TestPercent01(t *testing.T) {
	cases := []struct {
		cents   int64
		percent float64
		part    int64
	}{
		{10000, 8.875, 888},
		{-10000, 8.875, -888},
		{10000, 8.87494, 887},
		{1000000, 8.87505, 88751},
		{1000000, 8.87504999, 88750},
		{100000000, 8.87505, 8875100},
		{5, 10, 1},
		{-5, 10, -1},
		{4, 10, 0},
		{10000, 0, 0},
		{0, 8.875, 0},
		{MaxCents, 100, MaxCents},
		{MaxCents, 8.875, 88750000000},
		{-MaxCents, 99.9999, -999999000000},
	}

	for _, row := range cases {
		if got := Percent(row.cents, row.percent); got != row.part {
			t.Errorf("Percent(%d, %v) = %d; want %d", row.cents, row.percent, got, row.part)
		}
	}
}

//
// TestForSeconds01 - an hourly rate for a duration, rounded once.
//
func TestForSeconds01(t *testing.T) {
	cases := []struct {
		rate    int64
		seconds int64
		amount  int64
	}{
		{12500, 1200, 4167},
		{-12500, 1200, -4167},
		{12500, -1200, -4167},
		{12500, 3600, 12500},
		{1, 1800, 1},
		{-1, 1800, -1},
		{1, 1799, 0},
		{12500, 0, 0},
		{0, 3600, 0},
		{MaxCents, 3600, MaxCents},
		{MaxCents, 3_600_000, MaxCents * 1000},
		{MaxCents, 100_000_000_000, math.MaxInt64},
	}

	for _, row := range cases {
		if got := ForSeconds(row.rate, row.seconds); got != row.amount {
			t.Errorf("ForSeconds(%d, %d) = %d; want %d", row.rate, row.seconds, got, row.amount)
		}
	}
}

//
// TestCurrency01 - decimals, rounding to what can be paid, and the units of a card processor, both ways.
//
func TestCurrency01(t *testing.T) {
	cases := []struct {
		currency string
		scale    int
		cents    int64
		rounded  int64
		units    int64
	}{
		{"USD", 2, 123450, 123450, 123450},
		{"usd", 2, 123450, 123450, 123450},
		{"nope", 2, 123450, 123450, 123450},
		{"JPY", 0, 123400, 123400, 1234},
		{"jpy", 0, 123400, 123400, 1234},
		{"JPY", 0, 123440, 123400, 1234},
		{"JPY", 0, 123450, 123500, 1235},
		{"JPY", 0, -123450, -123500, -1235},
		{"KWD", 3, 123450, 123450, 1234500},

		// Shown without decimals, but the processor takes them in hundredths.
		{"ISK", 0, 123440, 123400, 123400},
		{"UGX", 0, 123400, 123400, 123400},
		{"IDR", 0, 123400, 123400, 123400},
	}

	for _, row := range cases {
		st.Expect(t, Scale(row.currency), row.scale)
		st.Expect(t, RoundForCurrency(row.cents, row.currency), row.rounded)
		st.Expect(t, MinorUnits(row.cents, row.currency), row.units)
		st.Expect(t, FromMinorUnits(MinorUnits(row.rounded, row.currency), row.currency), row.rounded)
	}

	for _, code := range []string{"BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF"} {
		st.Expect(t, MinorUnits(123400, code), int64(1234))
		st.Expect(t, FromMinorUnits(1234, code), int64(123400))
	}

	st.Expect(t, FromMinorUnits(123450, "USD"), int64(123450))
	st.Expect(t, FromMinorUnits(1235, "KWD"), int64(124))
	st.Expect(t, FromMinorUnits(-1235, "KWD"), int64(-124))
	st.Expect(t, FromMinorUnits(1234, "KWD"), int64(123))
}

//
// TestFormatter01 - negatives, locales, currencies without decimals and bad settings.
//
func TestFormatter01(t *testing.T) {
	never := func(string) bool { return false }
	always := func(string) bool { return true }

	st.Expect(t, NewFormatter("en-US", "USD").Format(123456750), "$1,234,567.50")
	st.Expect(t, NewFormatter("en-US", "USD").Format(-4200), "\u2212$42.00")
	st.Expect(t, NewFormatter("en-US", "USD").FormatAccounting(-4200), "($42.00)")
	st.Expect(t, NewFormatter("en-US", "USD").FormatAccounting(123450), "$1,234.50")
	st.Expect(t, NewFormatter("en-US", "USD").Format(0), "$0.00")
	st.Expect(t, NewFormatter("en-US", "USD").Format(MaxCents-1), "$9,999,999,999.99")
	st.Expect(t, NewFormatter("de-DE", "EUR").Format(123450), "€1.234,50")
	st.Expect(t, NewFormatter("ja-JP", "JPY").Format(123400), "¥1,234")
	st.Expect(t, NewFormatter("", "nope").Format(100), "$1.00")
	st.Expect(t, NewFormatter("rm-CH", "CHF").Format(1000), "CHF\u00a010.00")
	st.Expect(t, NewFormatter("en-US", "KWD").FormatAccounting(-1050), "(KWD\u00a010.500)")
	st.Expect(t, NewFormatter("ar-EG", "EGP").Format(123456789000), "E£1,234,567,890.00")

	// These two would print Arabic digits.
	st.Expect(t, NewFormatter("ar", "USD").Format(123450), "$1,234.50")
	st.Expect(t, NewFormatter("ur-IN", "USD").Format(123450), "$1,234.50")

	// A part of a yen rounds as RoundForCurrency does, and what shows as zero has no minus sign.
	st.Expect(t, NewFormatter("ja-JP", "JPY").Format(123450), "¥1,235")
	st.Expect(t, NewFormatter("ja-JP", "JPY").Format(-40), "¥0")
	st.Expect(t, NewFormatter("ja-JP", "JPY").FormatAccounting(-40), "¥0")

	// The code stands in for a symbol that cannot be drawn, and only then.
	baht := NewFormatter("th-TH", "THB")
	st.Expect(t, baht.Format(123450), "฿1,234.50")
	st.Expect(t, baht.WithSymbolCheck(always).Format(123450), "฿1,234.50")
	st.Expect(t, baht.WithSymbolCheck(never).Format(123450), "THB\u00a01,234.50")
	st.Expect(t, baht.WithSymbolCheck(never).Format(-123450), "\u2212THB\u00a01,234.50")
	st.Expect(t, baht.Format(123450), "฿1,234.50")

	st.Expect(t, NewFormatter("de-DE", "eur").Currency(), "EUR")
	st.Expect(t, NewFormatter("de-DE", "nope").Currency(), "USD")
}

//
// TestFormatter02 - what Format prints in US English can be read again.
//
func TestFormatter02(t *testing.T) {
	for _, cents := range []int64{0, 1, -1, 50, 123450, -123456789, MaxCents, -MaxCents} {
		got, err := Parse(NewFormatter("en-US", "USD").Format(cents))
		st.Expect(t, err, nil)
		st.Expect(t, got, cents)
	}
}

//
// TestFormatterNumber01 - plain numbers follow the locale and round half away from zero.
//
func TestFormatterNumber01(t *testing.T) {
	us := NewFormatter("en-US", "USD")

	st.Expect(t, us.Number(1234.5, 1), "1,234.5")
	st.Expect(t, us.Number(1234.5, 2), "1,234.50")
	st.Expect(t, us.Number(2.5, 0), "3")
	st.Expect(t, us.Number(1.005, 2), "1.01")
	st.Expect(t, us.Number(-8.875, 2), "\u22128.88")
	st.Expect(t, us.Number(-0.001, 2), "0.00")
	st.Expect(t, NewFormatter("de-DE", "EUR").Number(1234.5, 2), "1.234,50")
	st.Expect(t, NewFormatter("ar-EG", "EGP").Number(1234.5, 2), "1,234.50")
}

/* End File */
