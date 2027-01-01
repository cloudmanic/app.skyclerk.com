//
// Date: 5/2/2020
// Author(s): Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2020 Cloudmanic Labs, LLC. All rights reserved.
//

package stripe

import (
	"errors"
	"time"

	stripe "github.com/stripe/stripe-go/v87"
)

// Charge is what we show about one payment. Amounts are in cents.
type Charge struct {
	ID             string
	Created        time.Time
	Amount         int64
	AmountRefunded int64

	// Refunded is true only when all of it was given back.
	Refunded bool

	// PaymentIntentID is empty for a charge that was made without a PaymentIntent.
	PaymentIntentID string

	// The card is empty when something else paid, such as a bank account.
	CardBrand string
	CardLast4 string
}

// brandNames turns the brand of a charge into the name that a card on file has, so that the billing
// screen shows one name for both.
var brandNames = map[string]string{
	"amex":             string(stripe.CardBrandAmericanExpress),
	"cartes_bancaires": "Cartes Bancaires",
	"diners":           string(stripe.CardBrandDinersClub),
	"discover":         string(stripe.CardBrandDiscover),
	"eftpos_au":        "Eftpos Australia",
	"girocard":         "Girocard",
	"jcb":              string(stripe.CardBrandJCB),
	"link":             "Link",
	"mastercard":       string(stripe.CardBrandMasterCard),
	"unionpay":         string(stripe.CardBrandUnionPay),
	"unknown":          string(stripe.CardBrandUnknown),
	"visa":             string(stripe.CardBrandVisa),
}

// GetChargesByCustomer returns all charges of a customer, newest first. A customer that Stripe does not
// know any more has none.
func GetChargesByCustomer(ID string) ([]Charge, error) {
	client, err := Client()

	if err != nil {
		return nil, err
	}

	ctx, cancel := Context()
	defer cancel()

	params := &stripe.ChargeListParams{Customer: stripe.String(ID)}
	params.Limit = stripe.Int64(100)

	charges := []Charge{}

	for row, err := range client.V1Charges.List(ctx, params).All(ctx) {
		var stripeErr *stripe.Error

		if errors.As(err, &stripeErr) && stripeErr.Code == stripe.ErrorCodeResourceMissing {
			return []Charge{}, nil
		}

		if err != nil {
			return nil, err
		}

		charge := Charge{
			ID:             row.ID,
			Created:        time.Unix(row.Created, 0),
			Amount:         row.Amount,
			AmountRefunded: row.AmountRefunded,
			Refunded:       row.Refunded,
		}

		if row.PaymentIntent != nil {
			charge.PaymentIntentID = row.PaymentIntent.ID
		}

		if row.PaymentMethodDetails != nil && row.PaymentMethodDetails.Card != nil {
			charge.CardBrand = brandName(string(row.PaymentMethodDetails.Card.Brand))
			charge.CardLast4 = row.PaymentMethodDetails.Card.Last4
		}

		charges = append(charges, charge)
	}

	return charges, nil
}

// brandName returns the name of a card brand. A brand that is new to us keeps Stripe's own code.
func brandName(code string) string {
	if name, ok := brandNames[code]; ok {
		return name
	}

	return code
}
