//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

// Package duration reads, prints and rounds time in whole seconds.
package duration

import (
	"fmt"
	"math/big"
	"regexp"
	"strings"

	"app.skyclerk.com/backend/library/apperr"
)

// MaxSeconds is the longest duration that can be typed: 1,000 hours.
const MaxSeconds int64 = 3_600_000

const minusSign = "\u2212"

// The ways to type a duration. The web app reads the same text while somebody types, and both are tested
// with testdata/parse.json, so a change here needs a row there.
var (
	clockPattern   = regexp.MustCompile(`^([0-9]*):([0-9]{2})$`)
	hoursPattern   = regexp.MustCompile(`^([0-9]*)(?:[.,]([0-9]*))?\s*h?$`)
	minutesPattern = regexp.MustCompile(`^([0-9]+)\s*(?:min|m)$`)
	bothPattern    = regexp.MustCompile(`^([0-9]+)\s*h\s*([0-9]{1,2})\s*(?:min|m)?$`)
)

//
// Parse reads a duration that a person typed, such as "1:30", "1.5" or "90m", and returns seconds. It
// refuses "1:5", which can be 1:05 or 1:50, because a wrong guess ends up on an invoice.
//
func Parse(s string) (int64, error) {
	text := strings.ToLower(strings.TrimSpace(s))

	if parts := clockPattern.FindStringSubmatch(text); parts != nil && parts[2] < "60" {
		return total(parts[1], parts[2])
	}

	if parts := hoursPattern.FindStringSubmatch(text); parts != nil && len(parts[1]+parts[2]) > 0 {
		return total(parts[1]+"."+parts[2], "")
	}

	if parts := minutesPattern.FindStringSubmatch(text); parts != nil {
		return total("", parts[1])
	}

	if parts := bothPattern.FindStringSubmatch(text); parts != nil && (len(parts[2]) == 1 || parts[2] < "60") {
		return total(parts[1], parts[2])
	}

	return 0, apperr.BadInput("invalid_duration", "Type a time such as 1:30, 1.5 or 90m.")
}

//
// Hours returns decimal hours with two places, for display only.
//
func Hours(seconds int64) float64 {
	hundredths := (size(seconds) + 18) / 36

	if seconds < 0 {
		hundredths = -hundredths
	}

	return float64(hundredths) / 100
}

//
// FormatDecimal prints decimal hours, such as "1.50".
//
func FormatDecimal(seconds int64) string {
	hundredths := (size(seconds) + 18) / 36

	return sign(seconds, hundredths) + fmt.Sprintf("%d.%02d", hundredths/100, hundredths%100)
}

//
// FormatClock prints hours and minutes, such as "1:30".
//
func FormatClock(seconds int64) string {
	minutes := (size(seconds) + 30) / 60

	return sign(seconds, minutes) + fmt.Sprintf("%d:%02d", minutes/60, minutes%60)
}

//
// Format prints a duration in the style that a business chose, "decimal" or "hhmm". Any other style
// prints as "hhmm".
//
func Format(seconds int64, style string) string {
	if style == "decimal" {
		return FormatDecimal(seconds)
	}

	return FormatClock(seconds)
}

//
// Round moves a duration to a step of 6, 15 or 30 minutes, with mode "nearest" or "up". Any other mode or
// step returns it unchanged. Round each entry before adding, so a total is the sum of what a client sees.
//
func Round(seconds int64, mode string, minutes int) int64 {
	if (mode != "nearest" && mode != "up") || (minutes != 6 && minutes != 15 && minutes != 30) {
		return seconds
	}

	step := int64(minutes) * 60
	rest := seconds % step

	// The rest of a negative number is negative in Go, and the step below it is further away from zero.
	if rest < 0 {
		rest += step
	}

	if rest == 0 || (mode == "nearest" && rest*2 < step) {
		return seconds - rest
	}

	return seconds - rest + step
}

//
// total adds hours and minutes that are written as digits. It uses exact fractions, because a float64
// has no exact value for most decimal hours. Blank counts as zero.
//
func total(hours string, minutes string) (int64, error) {
	sum, _ := new(big.Rat).SetString("0" + hours)
	rest, _ := new(big.Rat).SetString("0" + minutes)

	sum.Mul(sum, big.NewRat(3600, 1))
	sum.Add(sum, rest.Mul(rest, big.NewRat(60, 1)))

	// Half a second more makes the whole-number division round half up.
	sum.Add(sum, big.NewRat(1, 2))
	seconds := new(big.Int).Quo(sum.Num(), sum.Denom())

	if seconds.Cmp(big.NewInt(MaxSeconds)) > 0 {
		return 0, apperr.BadInput("duration_too_long", "That is more than 1,000 hours.")
	}

	return seconds.Int64(), nil
}

//
// size returns a number without its sign.
//
func size(n int64) int64 {
	if n < 0 {
		return -n
	}

	return n
}

//
// sign returns a minus sign for a negative duration, unless it is so short that it prints as zero.
//
func sign(seconds int64, shown int64) string {
	if seconds < 0 && shown != 0 {
		return minusSign
	}

	return ""
}

/* End File */
