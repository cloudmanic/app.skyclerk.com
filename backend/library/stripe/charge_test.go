//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package stripe

import (
	"fmt"
	"testing"
	"time"

	"app.skyclerk.com/backend/library/fakestripe"
	"github.com/nbio/st"
)

// TestGetChargesByCustomer01 - a charge comes back with the card's name, or without a card when none paid.
func TestGetChargesByCustomer01(t *testing.T) {
	fake := useFake(t)
	fake.AddCharge("", fakestripe.Charge{Id: "ch_1", Customer: "cus_1", PaymentIntent: "pi_1", Amount: 650, AmountRefunded: 650, Currency: "usd", Status: "succeeded", Created: 1767268800, Brand: "mastercard", Last4: "4444"})
	fake.AddCharge("", fakestripe.Charge{Id: "ch_2", Customer: "cus_1", Amount: 700, Currency: "usd", Status: "succeeded", Created: 1767355200})
	fake.AddCharge("", fakestripe.Charge{Id: "ch_3", Customer: "cus_2", Amount: 800, Currency: "usd", Status: "succeeded", Created: 1767355200})

	charges, err := GetChargesByCustomer("cus_1")
	st.Expect(t, err, nil)
	st.Expect(t, charges, []Charge{
		{ID: "ch_2", Created: time.Unix(1767355200, 0), Amount: 700},
		{ID: "ch_1", Created: time.Unix(1767268800, 0), Amount: 650, AmountRefunded: 650, Refunded: true, PaymentIntentID: "pi_1", CardBrand: "MasterCard", CardLast4: "4444"},
	})
}

// TestGetChargesByCustomer02 - all pages are read, and a page that fails is an error.
func TestGetChargesByCustomer02(t *testing.T) {
	fake := useFake(t)

	for i := 0; i < 201; i++ {
		fake.AddCharge("", fakestripe.Charge{Id: fmt.Sprintf("ch_%d", i), Customer: "cus_1", Amount: 600, Currency: "usd", Status: "succeeded", Created: 1767268800 + int64(i)})
	}

	charges, err := GetChargesByCustomer("cus_1")
	st.Expect(t, err, nil)
	st.Expect(t, len(charges), 201)
	st.Expect(t, len(fake.Requests), 3)
	st.Expect(t, fake.Requests[0].Form.Get("limit"), "100")

	fake.OnRequest = func(r fakestripe.Request) {
		if r.Form.Has("starting_after") {
			fake.DropNext()
		}
	}

	_, err = GetChargesByCustomer("cus_1")
	st.Expect(t, err != nil, true)
}

// TestGetChargesByCustomer03 - a customer that Stripe does not know any more has no charges.
func TestGetChargesByCustomer03(t *testing.T) {
	fake := useFake(t)
	fake.FailNext(400, `{"error": {"type": "invalid_request_error", "code": "resource_missing", "message": "No such customer: 'cus_1'"}}`)

	charges, err := GetChargesByCustomer("cus_1")
	st.Expect(t, err, nil)
	st.Expect(t, len(charges), 0)
}

// TestBrandName01 - a charge's brand gets the name that a card on file has.
func TestBrandName01(t *testing.T) {
	st.Expect(t, brandName("visa"), "Visa")
	st.Expect(t, brandName("amex"), "American Express")
	st.Expect(t, brandName("diners"), "Diners Club")
	st.Expect(t, brandName("brand_of_the_future"), "brand_of_the_future")
}
