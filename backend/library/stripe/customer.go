//
// Date: 5/2/2020
// Author(s): Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2020 Cloudmanic Labs, LLC. All rights reserved.
//

package stripe

import (
	"fmt"
	"strconv"
	"time"

	stripe "github.com/stripe/stripe-go/v87"
)

// Customer is what we need to know about someone who pays for Skyclerk.
type Customer struct {
	ID      string
	Email   string
	Deleted bool

	// Card is empty when there is no card on file.
	Card Card
}

// Card is a card on file.
type Card struct {
	Brand    string
	Last4    string
	ExpMonth int
	ExpYear  int
}

// Subscription is what we need to know about a plan that someone pays for.
type Subscription struct {
	ID     string
	ItemID string
	PlanID string

	// Ended means that Stripe will not charge for it any more.
	Ended bool

	// The period that is paid for. Both are zero when Stripe does not name one.
	PeriodStart time.Time
	PeriodEnd   time.Time
}

// AddCustomer makes a new customer and returns its id.
func AddCustomer(first string, last string, email string, accountID int) (string, error) {
	client, err := Client()

	if err != nil {
		return "", err
	}

	ctx, cancel := Context()
	defer cancel()

	params := &stripe.CustomerCreateParams{Email: stripe.String(email)}
	params.AddMetadata("FirstName", first)
	params.AddMetadata("LastName", last)
	params.AddMetadata("AccountId", strconv.Itoa(accountID))

	customer, err := client.V1Customers.Create(ctx, params)

	if err != nil {
		return "", err
	}

	return customer.ID, nil
}

// GetCustomer returns a customer with the card on file. A deleted customer is not an error.
func GetCustomer(custToken string) (Customer, error) {
	client, err := Client()

	if err != nil {
		return Customer{}, err
	}

	ctx, cancel := Context()
	defer cancel()

	// Stripe leaves the cards out unless we ask for them.
	params := &stripe.CustomerRetrieveParams{}
	params.AddExpand("sources")

	row, err := client.V1Customers.Retrieve(ctx, custToken, params)

	if err != nil {
		return Customer{}, err
	}

	customer := Customer{ID: row.ID, Email: row.Email, Deleted: row.Deleted}

	if row.Sources != nil && len(row.Sources.Data) > 0 && row.Sources.Data[0].Card != nil {
		card := row.Sources.Data[0].Card
		customer.Card = Card{Brand: string(card.Brand), Last4: card.Last4, ExpMonth: int(card.ExpMonth), ExpYear: int(card.ExpYear)}
	}

	return customer, nil
}

// DeleteCustomer deletes a customer. Stripe ends the subscriptions of that customer at once.
func DeleteCustomer(custToken string) error {
	client, err := Client()

	if err != nil {
		return err
	}

	ctx, cancel := Context()
	defer cancel()

	_, err = client.V1Customers.Delete(ctx, custToken, nil)

	return err
}

// AddSubscription starts a plan and returns the subscription's id. With trialFromPlan the customer
// gets the trial that the plan has. Without it the first charge is made right away.
func AddSubscription(custId string, plan string, coupon string, trialFromPlan bool) (string, error) {
	client, err := Client()

	if err != nil {
		return "", err
	}

	ctx, cancel := Context()
	defer cancel()

	params := &stripe.SubscriptionCreateParams{
		Customer:      stripe.String(custId),
		TrialFromPlan: stripe.Bool(trialFromPlan),
		Items:         []*stripe.SubscriptionCreateItemParams{{Plan: stripe.String(plan)}},

		// All our subscriptions are classic ones. Stripe's default charges differently for a change of plan.
		BillingMode: &stripe.SubscriptionCreateBillingModeParams{
			Type: stripe.String(string(stripe.SubscriptionBillingModeTypeClassic)),
		},
	}

	if len(coupon) > 0 {
		params.Discounts = []*stripe.SubscriptionCreateDiscountParams{{Coupon: stripe.String(coupon)}}
	}

	subscription, err := client.V1Subscriptions.Create(ctx, params)

	if err != nil {
		return "", err
	}

	return subscription.ID, nil
}

// GetSubscription returns a subscription. One that has ended can still be read.
func GetSubscription(subID string) (Subscription, error) {
	client, err := Client()

	if err != nil {
		return Subscription{}, err
	}

	ctx, cancel := Context()
	defer cancel()

	row, err := client.V1Subscriptions.Retrieve(ctx, subID, nil)

	if err != nil {
		return Subscription{}, err
	}

	subscription := Subscription{
		ID:    row.ID,
		Ended: row.Status == stripe.SubscriptionStatusCanceled || row.Status == stripe.SubscriptionStatusIncompleteExpired,
	}

	if row.Items == nil || len(row.Items.Data) == 0 {
		return subscription, nil
	}

	item := row.Items.Data[0]
	subscription.ItemID = item.ID
	subscription.PeriodStart = toTime(item.CurrentPeriodStart)
	subscription.PeriodEnd = toTime(item.CurrentPeriodEnd)

	if item.Plan != nil {
		subscription.PlanID = item.Plan.ID
	}

	return subscription, nil
}

// UpdateSubscription moves a subscription to another plan. The next invoice settles the difference for
// the rest of the period.
func UpdateSubscription(subID string, plan string) (string, error) {
	client, err := Client()

	if err != nil {
		return "", err
	}

	current, err := GetSubscription(subID)

	if err != nil {
		return "", err
	}

	// Without the item's id Stripe would add the new plan beside the old one, and charge for both.
	if len(current.ItemID) == 0 {
		return "", fmt.Errorf("the subscription %s has no plan to change", subID)
	}

	ctx, cancel := Context()
	defer cancel()

	subscription, err := client.V1Subscriptions.Update(ctx, subID, &stripe.SubscriptionUpdateParams{
		CancelAtPeriodEnd: stripe.Bool(false),
		ProrationBehavior: stripe.String("create_prorations"),
		Items:             []*stripe.SubscriptionUpdateItemParams{{ID: stripe.String(current.ItemID), Plan: stripe.String(plan)}},
	})

	if err != nil {
		return "", err
	}

	return subscription.ID, nil
}

// toTime turns Stripe's seconds into a time. Nothing stays nothing, and does not become 1970.
func toTime(seconds int64) time.Time {
	if seconds == 0 {
		return time.Time{}
	}

	return time.Unix(seconds, 0)
}
