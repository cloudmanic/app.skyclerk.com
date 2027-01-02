//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

// Package invoicing holds the rules of an invoice that need no database and no clock: its totals, its number and its
// payment terms. From this repo it imports only library/money, so that models can use it.
package invoicing

import (
	"app.skyclerk.com/backend/library/money"
)

// Line is the part of an invoice line that counts for the totals.
type Line struct {
	Quantity       float64 // Up to 2 decimals
	UnitPriceCents int64
	Taxed          bool
	Taxed2         bool
}

// Rates are percentages: 8.25 is 8.25%.
type Rates struct {
	Discount     float64
	Tax          float64
	Tax2         float64
	Tax2Compound bool // Tax 2 is charged on top of tax 1
}

// Totals are the amounts of an invoice, in cents.
type Totals struct {
	LineCents                            []int64 // In the order of the lines
	Subtotal, Discount, Tax, Tax2, Total int64
}

//
// Calculate works out an invoice. It is the only place in Skyclerk that does. Each tax is worked out once on the sum of
// its lines, because rounding it on each line would charge a few cents too much or too little.
//
// Every line must pass Fits. The sums of a thousand such lines are far from the limit of an int64.
//
func Calculate(lines []Line, rates Rates, currency string) Totals {
	totals := Totals{LineCents: []int64{}}
	var taxed, taxed2, taxedTwice int64

	for _, line := range lines {
		amount := lineAmount(line.Quantity, line.UnitPriceCents, currency)
		totals.LineCents = append(totals.LineCents, amount)
		totals.Subtotal += amount

		if line.Taxed {
			taxed += amount
		}

		if line.Taxed2 {
			taxed2 += amount
		}

		if line.Taxed && line.Taxed2 {
			taxedTwice += amount
		}
	}

	percent := func(cents int64, rate float64) int64 {
		return money.RoundForCurrency(money.Percent(cents, rate), currency)
	}

	discounted := func(cents int64) int64 {
		return cents - percent(cents, rates.Discount)
	}

	totals.Discount = percent(totals.Subtotal, rates.Discount)
	totals.Tax = percent(discounted(taxed), rates.Tax)
	base := discounted(taxed2)

	// Only the lines with both taxes can carry a tax on a tax.
	if rates.Tax2Compound {
		base += percent(discounted(taxedTwice), rates.Tax)
	}

	totals.Tax2 = percent(base, rates.Tax2)
	totals.Total = totals.Subtotal - totals.Discount + totals.Tax + totals.Tax2

	return totals
}

//
// Fits says whether the price and the amount of a line are within the largest amount that Skyclerk stores. The price is
// checked first. A product that is too large for an int64 comes back from money as the largest int64, and fails as well.
//
func Fits(quantity float64, unitPriceCents int64) bool {
	return WithinLimit(unitPriceCents) && WithinLimit(money.Multiply(unitPriceCents, quantity))
}

//
// WithinLimit says whether an amount, which can be negative, is one that Skyclerk stores.
//
func WithinLimit(cents int64) bool {
	return cents >= -money.MaxCents && cents <= money.MaxCents
}

// ------------------ Helper Functions --------------------- //

//
// lineAmount returns the amount of one line.
//
func lineAmount(quantity float64, unitPriceCents int64, currency string) int64 {
	return money.RoundForCurrency(money.Multiply(unitPriceCents, quantity), currency)
}

/* End File */
