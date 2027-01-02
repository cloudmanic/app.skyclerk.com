//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

// Package money calculates with amounts in whole cents. A cent is always one hundredth, also in a
// currency that has no coins that small. Everything rounds half away from zero, to the cent.
package money

import (
	"fmt"
	"math"
	"math/big"
	"regexp"
	"strconv"
	"strings"
	"unicode"

	"golang.org/x/text/currency"
	"golang.org/x/text/language"
	"golang.org/x/text/message"
	"golang.org/x/text/number"

	"app.skyclerk.com/backend/library/apperr"
)

// MaxCents is the largest amount one field accepts: 10 billion in the main unit.
const MaxCents int64 = 1_000_000_000_000

const (
	minusSign    = "\u2212"
	noBreakSpace = "\u00a0"
)

// amountPattern takes one sign and one currency symbol in either order, and then the number. A group
// before a comma never starts with 0, because "0,123" is a small number with a decimal comma.
var amountPattern = regexp.MustCompile(`^(?:([-\x{2212}])?\p{Sc}?|\p{Sc}([-\x{2212}]))([0-9]*|[1-9][0-9]{0,2}(?:,[0-9]{3})+)(?:\.([0-9]{0,2}))?$`)

// wholeUnits are the currencies that a card processor counts in whole units. Scale is no guide here:
// it also says 0 for currencies such as ISK, UGX and IDR, which the processor takes in hundredths.
var wholeUnits = map[string]bool{
	"BIF": true, "CLP": true, "DJF": true, "GNF": true, "JPY": true, "KMF": true, "KRW": true, "MGA": true,
	"PYG": true, "RWF": true, "VND": true, "VUV": true, "XAF": true, "XOF": true, "XPF": true,
}

// Formatter prints amounts for one locale and currency.
type Formatter struct {
	printer *message.Printer
	code    string
	symbol  string
	scale   int
}

//
// Parse reads an amount that a person typed, such as "$1,234.50". It works on the digits, because a
// float64 cannot hold most amounts exactly.
//
func Parse(s string) (int64, error) {
	invalid := apperr.BadInput("invalid_amount", "Type an amount such as 125.50.")
	parts := amountPattern.FindStringSubmatch(strings.TrimSpace(s))

	if parts == nil || len(parts[3]+parts[4]) == 0 {
		return 0, invalid
	}

	digits := strings.ReplaceAll(parts[3], ",", "") + (parts[4] + "00")[:2]
	cents, err := strconv.ParseInt(digits, 10, 64)

	if err != nil || cents > MaxCents {
		return 0, invalid
	}

	if len(parts[1]+parts[2]) > 0 {
		return -cents, nil
	}

	return cents, nil
}

//
// FromFloat turns an amount of the ledger into cents.
//
func FromFloat(amount float64) (int64, error) {
	if math.IsNaN(amount) || math.Abs(amount) > float64(MaxCents/100) {
		return 0, fmt.Errorf("money: %v is not an amount that can be stored", amount)
	}

	return scaled(amount, 2).Int64(), nil
}

//
// ToFloat turns cents into an amount for the ledger.
//
func ToFloat(cents int64) float64 {
	return float64(cents) / 100
}

//
// Multiply returns the amount of a line. The quantity counts with two decimals, as it is stored and
// printed, so that a customer who checks the line gets the same amount.
//
func Multiply(unitCents int64, quantity float64) int64 {
	return fraction(unitCents, scaled(quantity, 2), 100)
}

//
// Percent returns a part of an amount, for a discount or a tax. The percentage counts with four decimals.
//
func Percent(cents int64, percent float64) int64 {
	return fraction(cents, scaled(percent, 4), 1_000_000)
}

//
// ForSeconds returns what a duration costs at an hourly rate.
//
func ForSeconds(rateCents int64, seconds int64) int64 {
	return fraction(rateCents, big.NewInt(seconds), 3600)
}

//
// Scale returns the number of decimals that amounts in a currency are shown with.
//
func Scale(currency string) int {
	return scaleOf(unitFor(currency))
}

//
// RoundForCurrency rounds to whole units in a currency without decimals, where nobody can pay a part of one.
//
func RoundForCurrency(cents int64, currency string) int64 {
	if Scale(currency) > 0 {
		return cents
	}

	return fraction(cents, big.NewInt(1), 100) * 100
}

//
// MinorUnits turns cents into the number that a card processor expects. It rounds first, because the
// processor refuses a part of a unit in ISK and UGX, although it takes them in hundredths.
//
func MinorUnits(cents int64, currency string) int64 {
	cents = RoundForCurrency(cents, currency)

	switch {
	case wholeUnits[unitFor(currency).String()]:
		return cents / 100
	case Scale(currency) == 3:
		return cents * 10
	}

	return cents
}

//
// FromMinorUnits turns a number from a card processor into cents.
//
func FromMinorUnits(units int64, currency string) int64 {
	switch {
	case wholeUnits[unitFor(currency).String()]:
		return units * 100
	case Scale(currency) == 3:
		return fraction(units, big.NewInt(1), 10)
	}

	return units
}

//
// NewFormatter builds a formatter, using US English and US dollars for unknown values.
//
func NewFormatter(locale string, currency string) Formatter {
	tag, err := language.Parse(locale)

	if err != nil {
		tag = language.AmericanEnglish
	}

	// Some locales default to other digits, such as the Arabic ones, which not every font has.
	if latin, err := tag.SetTypeForKey("nu", "latn"); err == nil {
		tag = latin
	}

	unit := unitFor(currency)

	return Formatter{
		printer: message.NewPrinter(tag),
		code:    unit.String(),
		symbol:  narrowSymbol(unit),
		scale:   scaleOf(unit),
	}
}

//
// WithSymbolCheck returns a formatter that prints the currency code when canDraw says no to the symbol.
// A PDF needs it, because it can only show what its font has.
//
func (f Formatter) WithSymbolCheck(canDraw func(string) bool) Formatter {
	if !canDraw(f.symbol) {
		f.symbol = f.code
	}

	return f
}

//
// Currency returns the code of the currency, which is USD when the formatter was made with an unknown one.
//
func (f Formatter) Currency() string {
	return f.code
}

//
// Format prints an amount with its symbol, and a minus sign before a negative one.
//
func (f Formatter) Format(cents int64) string {
	text, negative := f.amount(cents)

	if negative {
		return minusSign + text
	}

	return text
}

//
// FormatAccounting prints an amount with parentheses around a negative one, as accountants do.
//
func (f Formatter) FormatAccounting(cents int64) string {
	text, negative := f.amount(cents)

	if negative {
		return "(" + text + ")"
	}

	return text
}

//
// Number prints a number that is not money, such as a quantity, in the style of the locale.
//
func (f Formatter) Number(value float64, decimals int) string {
	whole := scaled(value, decimals)
	rounded, _ := new(big.Rat).SetFrac(new(big.Int).Abs(whole), powerOfTen(decimals)).Float64()
	text := f.printer.Sprint(number.Decimal(rounded, number.Scale(decimals)))

	if whole.Sign() < 0 {
		return minusSign + text
	}

	return text
}

//
// amount prints the size of an amount, and says whether it is negative. It rounds first, so that an
// amount that is shown as zero never gets a minus sign.
//
func (f Formatter) amount(cents int64) (string, bool) {
	cents = RoundForCurrency(cents, f.code)
	symbol := f.symbol

	// Letters need a space, as in "CHF 10.00".
	if last := []rune(symbol); len(last) > 0 && unicode.IsLetter(last[len(last)-1]) {
		symbol += noBreakSpace
	}

	return symbol + f.printer.Sprint(number.Decimal(math.Abs(ToFloat(cents)), number.Scale(f.scale))), cents < 0
}

//
// unitFor looks up a currency, in any case, because card processors write the codes in lower case.
//
func unitFor(code string) currency.Unit {
	unit, err := currency.ParseISO(code)

	if err != nil {
		return currency.USD
	}

	return unit
}

//
// scaleOf returns the number of decimals of a currency.
//
func scaleOf(unit currency.Unit) int {
	scale, _ := currency.Standard.Rounding(unit)

	return scale
}

//
// narrowSymbol returns the short symbol, "$" and not "US$". A business has one currency, so the short
// one is clear.
//
func narrowSymbol(unit currency.Unit) string {
	return message.NewPrinter(language.AmericanEnglish).Sprint(currency.NarrowSymbol(unit))
}

//
// fraction returns cents × factor ÷ divisor, rounded once. A result that does not fit becomes the
// nearest one that does, so that MaxCents can still refuse it. Check before adding: a sum can overflow.
//
func fraction(cents int64, factor *big.Int, divisor int64) int64 {
	result := divide(new(big.Int).Mul(big.NewInt(cents), factor), big.NewInt(divisor))

	switch {
	case result.IsInt64():
		return result.Int64()
	case result.Sign() < 0:
		return math.MinInt64
	}

	return math.MaxInt64
}

//
// scaled returns value × 10^decimals as a whole number. It reads the digits of the value as a person
// writes them, because 1.005 as a float64 is a little less and would round down. NaN and infinity,
// which JSON cannot carry, count as zero.
//
func scaled(value float64, decimals int) *big.Int {
	exact, ok := new(big.Rat).SetString(strconv.FormatFloat(value, 'f', -1, 64))

	if !ok {
		return new(big.Int)
	}

	return divide(new(big.Int).Mul(exact.Num(), powerOfTen(decimals)), exact.Denom())
}

//
// divide returns a quotient, rounded half away from zero. The divisor must be positive.
//
func divide(dividend *big.Int, divisor *big.Int) *big.Int {
	two := big.NewInt(2)
	result := new(big.Int).Abs(dividend)
	result.Mul(result, two).Add(result, divisor).Quo(result, new(big.Int).Mul(divisor, two))

	if dividend.Sign() < 0 {
		result.Neg(result)
	}

	return result
}

//
// powerOfTen returns 10^n.
//
func powerOfTen(n int) *big.Int {
	return new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(n)), nil)
}

/* End File */
