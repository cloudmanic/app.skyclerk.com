//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package invoicing

import (
	"fmt"
	"strconv"
)

// maxNumberDigits is how many digits at the end still count as a number. A longer run is a code of some other kind, and
// counting on from it would make no sense.
const maxNumberDigits = 12

// Number is a printed number in its parts: "HS-0042" has the head "HS-", the value 42 and the width 4.
type Number struct {
	Head  string
	Value int64
	Width int // The digits at the end. 0 = there is nothing to count on from, and Head is the whole text
}

// Series is how a business numbers one kind of document.
type Series struct {
	Prefix  string
	Next    int64 // The lowest value that the series may still give
	Padding int   // Shorter values get zeros in front
}

// NumbersInUse tells a series which numbers are taken. Invoices and estimates each have their own.
type NumbersInUse interface {
	// Highest returns the highest value with exactly this head, and 0 when there is none.
	Highest(head string) (int64, error)

	// Has says whether a printed number is taken.
	Has(number string) (bool, error)
}

//
// SplitNumber takes a printed number apart.
//
func SplitNumber(number string) Number {
	start := len(number)

	for start > 0 && number[start-1] >= '0' && number[start-1] <= '9' {
		start--
	}

	width := len(number) - start

	if width == 0 || width > maxNumberDigits {
		return Number{Head: number}
	}

	// Twelve digits always fit.
	value, _ := strconv.ParseInt(number[start:], 10, 64)

	return Number{Head: number[:start], Value: value, Width: width}
}

//
// Format prints a value of the series. A value with more digits than the padding is not cut.
//
func (s Series) Format(value int64) string {
	return fmt.Sprintf("%s%0*d", s.Prefix, s.Padding, value)
}

//
// NextFree returns the next number of the series, as a value and as printed. It goes on after the highest number in use
// and fills no gaps, because a number that comes back would look like a mistake to the client.
//
func (s Series) NextFree(used NumbersInUse) (int64, string, error) {
	highest, err := used.Highest(s.Prefix)

	if err != nil {
		return 0, "", err
	}

	for value := max(s.Next, highest+1); ; value++ {
		number := s.Format(value)
		taken, err := used.Has(number)

		if err != nil {
			return 0, "", err
		}

		if !taken {
			return value, number, nil
		}
	}
}

/* End File */
