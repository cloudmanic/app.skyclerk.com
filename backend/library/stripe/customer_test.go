//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package stripe

import (
	"testing"

	"app.skyclerk.com/backend/library/fakestripe"
	"github.com/nbio/st"
)

// newPayer makes a customer with a card and the plan "plan_monthly".
func newPayer(t *testing.T) (string, string) {
	custID, err := AddCustomer("Jane", "Wells", "jane@example.com", 33)
	st.Assert(t, err, nil)
	_, err = AddCreditCardByToken(custID, "tok_visa")
	st.Assert(t, err, nil)
	subID, err := AddSubscription(custID, "plan_monthly", "", false)
	st.Assert(t, err, nil)

	return custID, subID
}

// TestCustomer01 - a customer can be added, read with the card on file, and deleted.
func TestCustomer01(t *testing.T) {
	useFake(t)
	custID, err := AddCustomer("Jane", "Wells", "jane@example.com", 33)
	st.Expect(t, err, nil)

	customer, err := GetCustomer(custID)
	st.Expect(t, err, nil)
	st.Expect(t, customer, Customer{ID: custID, Email: "jane@example.com"})

	AddCreditCardByToken(custID, "tok_amex")
	customer, err = GetCustomer(custID)
	st.Expect(t, err, nil)
	st.Expect(t, customer.Card, Card{Brand: "American Express", Last4: "8431", ExpMonth: 8, ExpYear: 2030})

	st.Expect(t, DeleteCustomer(custID), nil)
	customer, err = GetCustomer(custID)
	st.Expect(t, err, nil)
	st.Expect(t, customer, Customer{ID: custID, Deleted: true})
}

// TestCustomer02 - a customer that Stripe does not know is an error.
func TestCustomer02(t *testing.T) {
	useFake(t)

	_, err := GetCustomer("cus_unknown")
	st.Expect(t, err != nil, true)
	st.Expect(t, DeleteCustomer("cus_unknown") != nil, true)
}

// TestSubscription01 - a new subscription is billed the classic way, and a coupon becomes a discount.
func TestSubscription01(t *testing.T) {
	fake := useFake(t)
	custID, _ := newPayer(t)
	_, err := AddSubscription(custID, "plan_yearly", "HALF", true)
	st.Expect(t, err, nil)

	sent := fake.Sent("POST", "/v1/subscriptions")
	st.Assert(t, len(sent), 2)
	st.Expect(t, sent[0].Form.Get("billing_mode[type]"), "classic")
	st.Expect(t, sent[0].Form.Get("trial_from_plan"), "false")
	st.Expect(t, sent[0].Form.Has("discounts[0][coupon]"), false)
	st.Expect(t, sent[1].Form.Get("billing_mode[type]"), "classic")
	st.Expect(t, sent[1].Form.Get("trial_from_plan"), "true")
	st.Expect(t, sent[1].Form.Get("discounts[0][coupon]"), "HALF")
}

// TestSubscription02 - the plan changes on the item that is there, and the period is read from it.
func TestSubscription02(t *testing.T) {
	fake := useFake(t)
	_, subID := newPayer(t)
	fake.ChangeSubscription("", subID, func(sub *fakestripe.Subscription) { sub.PeriodStart, sub.PeriodEnd = 1767268800, 1769947200 })

	before, err := GetSubscription(subID)
	st.Expect(t, err, nil)
	st.Expect(t, before.PlanID, "plan_monthly")
	st.Expect(t, before.Ended, false)
	st.Expect(t, before.PeriodStart.Unix(), int64(1767268800))
	st.Expect(t, before.PeriodEnd.Unix(), int64(1769947200))

	id, err := UpdateSubscription(subID, "plan_yearly")
	st.Expect(t, err, nil)
	st.Expect(t, id, subID)

	after, err := GetSubscription(subID)
	st.Expect(t, err, nil)
	st.Expect(t, after.PlanID, "plan_yearly")
	st.Expect(t, after.ItemID, before.ItemID)
}

// TestSubscription03 - what is missing is empty, and a change without an item is refused.
func TestSubscription03(t *testing.T) {
	fake := useFake(t)
	_, subID := newPayer(t)

	fake.ChangeSubscription("", subID, func(sub *fakestripe.Subscription) { sub.PeriodStart, sub.PeriodEnd = 0, 0 })
	subscription, err := GetSubscription(subID)
	st.Expect(t, err, nil)
	st.Expect(t, subscription.PeriodStart.IsZero() && subscription.PeriodEnd.IsZero(), true)

	fake.ChangeSubscription("", subID, func(sub *fakestripe.Subscription) { sub.NoItems = true })
	subscription, err = GetSubscription(subID)
	st.Expect(t, err, nil)
	st.Expect(t, subscription, Subscription{ID: subID})

	_, err = UpdateSubscription(subID, "plan_yearly")
	st.Expect(t, err != nil, true)
	st.Expect(t, len(fake.Sent("POST", "/v1/subscriptions/"+subID)), 0)
}

// TestSubscription04 - a subscription ends with its customer, and can still be read.
func TestSubscription04(t *testing.T) {
	useFake(t)
	custID, subID := newPayer(t)
	st.Expect(t, DeleteCustomer(custID), nil)

	subscription, err := GetSubscription(subID)
	st.Expect(t, err, nil)
	st.Expect(t, subscription.Ended, true)
}

// TestSubscription05 - a subscription whose first payment never came has ended too. One that is late has not.
func TestSubscription05(t *testing.T) {
	fake := useFake(t)
	_, subID := newPayer(t)

	for status, ended := range map[string]bool{"incomplete_expired": true, "canceled": true, "past_due": false, "trialing": false} {
		fake.ChangeSubscription("", subID, func(sub *fakestripe.Subscription) { sub.Status = status })
		subscription, err := GetSubscription(subID)
		st.Expect(t, err, nil)
		st.Expect(t, subscription.Ended, ended)
	}
}
