//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package invoicing

import (
	"math"
	"math/rand"
	"testing"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/money"
)

//
// taxed returns a line with both ticks.
//
func taxed(quantity float64, cents int64) Line {
	return Line{Quantity: quantity, UnitPriceCents: cents, Taxed: true, Taxed2: true}
}

//
// TestCalculate01 - the worked examples. Each amount was worked out by hand.
//
func TestCalculate01(t *testing.T) {
	work := []Line{taxed(12.5, 9500), taxed(8, 11000), taxed(1, 4500)}
	photosUntaxed := []Line{work[0], work[1], {Quantity: 1, UnitPriceCents: 4500, Taxed2: true}}
	mixed := []Line{taxed(1, 50000), {Quantity: 1, UnitPriceCents: 30000, Taxed2: true}, {Quantity: 1, UnitPriceCents: 20000, Taxed: true}}

	cases := []struct {
		lines    []Line
		rates    Rates
		currency string
		amounts  []int64
		totals   [5]int64 // Subtotal, discount, tax, tax 2, total
	}{
		{work, Rates{}, "USD", []int64{118750, 88000, 4500}, [5]int64{211250, 0, 0, 0, 211250}},
		{work, Rates{Tax: 8.25}, "USD", []int64{118750, 88000, 4500}, [5]int64{211250, 0, 17428, 0, 228678}},
		{[]Line{taxed(1, 100000)}, Rates{Tax: 5, Tax2: 9.975}, "CAD", []int64{100000}, [5]int64{100000, 0, 5000, 9975, 114975}},
		{[]Line{taxed(1, 100000)}, Rates{Tax: 5, Tax2: 9.975, Tax2Compound: true}, "CAD", []int64{100000}, [5]int64{100000, 0, 5000, 10474, 115474}},
		{work, Rates{Discount: 10, Tax: 8.25}, "USD", []int64{118750, 88000, 4500}, [5]int64{211250, 21125, 15685, 0, 205810}},
		{photosUntaxed, Rates{Discount: 10, Tax: 8.25}, "USD", []int64{118750, 88000, 4500}, [5]int64{211250, 21125, 15351, 0, 205476}},
		{[]Line{taxed(10, 9500), taxed(1, -15000)}, Rates{Tax: 8}, "USD", []int64{95000, -15000}, [5]int64{80000, 0, 6400, 0, 86400}},
		{[]Line{taxed(0.33, 9999), taxed(0.05, 10)}, Rates{Tax: 8.875}, "USD", []int64{3300, 1}, [5]int64{3301, 0, 293, 0, 3594}},
		{[]Line{taxed(1, 105), taxed(1, 105), taxed(1, 105)}, Rates{Tax: 10}, "USD", []int64{105, 105, 105}, [5]int64{315, 0, 32, 0, 347}},
		{mixed, Rates{Tax: 5, Tax2: 10, Tax2Compound: true}, "USD", []int64{50000, 30000, 20000}, [5]int64{100000, 0, 3500, 8250, 111750}},
		{[]Line{taxed(1, 50000)}, Rates{Discount: 100, Tax: 8}, "USD", []int64{50000}, [5]int64{50000, 50000, 0, 0, 0}},
		{[]Line{taxed(1, 500), taxed(0.5, -5)}, Rates{}, "USD", []int64{500, -3}, [5]int64{497, 0, 0, 0, 497}},
		{[]Line{taxed(1, 123400)}, Rates{Tax: 8}, "JPY", []int64{123400}, [5]int64{123400, 0, 9900, 0, 133300}},
		{nil, Rates{Discount: 10, Tax: 8.25, Tax2: 5, Tax2Compound: true}, "USD", []int64{}, [5]int64{}},
	}

	for key, row := range cases {
		totals := Calculate(row.lines, row.rates, row.currency)
		st.Expect(t, totals.LineCents, row.amounts, key)
		st.Expect(t, [5]int64{totals.Subtotal, totals.Discount, totals.Tax, totals.Tax2, totals.Total}, row.totals, key)
	}
}

//
// TestCalculate02 - a discount also comes off the tax that a compound tax is charged on, and a line in yen never holds a
// part of a yen.
//
func TestCalculate02(t *testing.T) {
	totals := Calculate([]Line{taxed(1, 100000)}, Rates{Discount: 50, Tax: 10, Tax2: 10, Tax2Compound: true}, "USD")
	st.Expect(t, totals, Totals{LineCents: []int64{100000}, Subtotal: 100000, Discount: 50000, Tax: 5000, Tax2: 5500, Total: 60500})

	totals = Calculate([]Line{taxed(0.33, 10000), taxed(0.5, -300)}, Rates{}, "JPY")
	st.Expect(t, totals, Totals{LineCents: []int64{3300, -200}, Subtotal: 3100, Total: 3100})
}

//
// TestCalculate03 - whatever the lines and the rates are, the parts add up to the total, and the lines to the subtotal.
//
func TestCalculate03(t *testing.T) {
	random := rand.New(rand.NewSource(55))

	for range 2000 {
		lines, sum := []Line{}, int64(0)

		for range random.Intn(8) {
			lines = append(lines, Line{
				Quantity:       float64(random.Intn(5000)) / 100,
				UnitPriceCents: int64(random.Intn(40000) - 10000),
				Taxed:          random.Intn(2) == 1,
				Taxed2:         random.Intn(2) == 1,
			})
		}

		rates := Rates{
			Discount:     float64(random.Intn(100001)) / 1000,
			Tax:          float64(random.Intn(30001)) / 1000,
			Tax2:         float64(random.Intn(30001)) / 1000,
			Tax2Compound: random.Intn(2) == 1,
		}

		currency := []string{"USD", "JPY"}[random.Intn(2)]
		totals := Calculate(lines, rates, currency)

		for _, cents := range totals.LineCents {
			sum += cents
		}

		st.Assert(t, totals.Subtotal, sum)
		st.Assert(t, totals.Total, totals.Subtotal-totals.Discount+totals.Tax+totals.Tax2)

		if currency == "JPY" {
			st.Assert(t, [4]int64{totals.Subtotal % 100, totals.Discount % 100, totals.Tax % 100, totals.Tax2 % 100}, [4]int64{})
		}
	}
}

//
// TestCalculate04 - a thousand lines with the largest amount do not overflow.
//
func TestCalculate04(t *testing.T) {
	lines := []Line{}

	for range 1000 {
		lines = append(lines, taxed(1, money.MaxCents))
	}

	totals := Calculate(lines, Rates{Tax: 100, Tax2: 100, Tax2Compound: true}, "USD")
	st.Expect(t, totals.Subtotal, 1000*money.MaxCents)
	st.Expect(t, totals.Total, 4000*money.MaxCents)
}

//
// TestFits01 - the price and the amount both have to be in the limits, below zero too. A product that no int64 can hold
// is refused and does not turn into a small amount.
//
func TestFits01(t *testing.T) {
	cases := []struct {
		quantity float64
		cents    int64
		fits     bool
	}{
		{0, 0, true},
		{1, money.MaxCents, true},
		{1, -money.MaxCents, true},
		{1, money.MaxCents + 1, false},
		{0, money.MaxCents + 1, false},
		{0.5, -money.MaxCents - 1, false},
		{1.01, money.MaxCents, false},
		{999999.99, 1000000, true},
		{999999.99, 1000001, false},
		{999999.99, -1000001, false},
		{999999.99, money.MaxCents, false},
		{999999.99, math.MaxInt64, false},
		{999999.99, math.MinInt64, false},
		{1e300, money.MaxCents, false},
		{1e300, -money.MaxCents, false},
	}

	for _, row := range cases {
		if Fits(row.quantity, row.cents) != row.fits {
			t.Errorf("%v at %d must give %t", row.quantity, row.cents, row.fits)
		}
	}
}

/* End File */
