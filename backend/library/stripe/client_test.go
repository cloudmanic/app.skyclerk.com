//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package stripe

import (
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"app.skyclerk.com/backend/library/fakestripe"
	"github.com/nbio/st"
	stripe "github.com/stripe/stripe-go/v87"
)

// useFake gives the test a key and a fake Stripe.
func useFake(t *testing.T) *fakestripe.Server {
	t.Setenv("STRIPE_SECRET_KEY", "sk_test_unit")

	fake := fakestripe.New(t)
	t.Cleanup(UseServer(fake.URL))

	return fake
}

// TestClient01 - there is one client per key, also when several goroutines ask at once.
func TestClient01(t *testing.T) {
	useFake(t)

	var wait sync.WaitGroup
	found := make([]*stripe.Client, 20)

	for key := range found {
		wait.Add(1)

		go func() {
			defer wait.Done()
			found[key], _ = Client()
		}()
	}

	wait.Wait()

	for _, row := range found {
		st.Expect(t, row != nil && row == found[0], true)
	}

	t.Setenv("STRIPE_SECRET_KEY", "sk_test_other")
	other, err := Client()
	st.Expect(t, err, nil)
	st.Expect(t, other == found[0], false)
}

// TestClient02 - the key and the API version are sent, and nobody sets the library's global key.
func TestClient02(t *testing.T) {
	fake := useFake(t)

	_, err := AddCustomer("Jane", "Wells", "jane@example.com", 33)
	st.Expect(t, err, nil)
	st.Expect(t, fake.Requests[0].Header.Get("Authorization"), "Bearer sk_test_unit")
	st.Expect(t, fake.Requests[0].Header.Get("Stripe-Version"), "2026-12-16.endive")
	st.Expect(t, stripe.Key, "")
}

// TestClient03 - without a key every function says that Stripe is not configured, and nothing is sent.
func TestClient03(t *testing.T) {
	fake := useFake(t)
	t.Setenv("STRIPE_SECRET_KEY", "")

	calls := map[string]func() error{
		"Client":               func() error { _, err := Client(); return err },
		"AddCreditCardByToken": func() error { _, err := AddCreditCardByToken("cus_1", "tok_visa"); return err },
		"ListAllCreditCards":   func() error { _, err := ListAllCreditCards("cus_1"); return err },
		"DeleteCreditCard":     func() error { return DeleteCreditCard("cus_1", "card_1") },
		"AddCustomer":          func() error { _, err := AddCustomer("Jane", "Wells", "jane@example.com", 33); return err },
		"GetCustomer":          func() error { _, err := GetCustomer("cus_1"); return err },
		"DeleteCustomer":       func() error { return DeleteCustomer("cus_1") },
		"AddSubscription":      func() error { _, err := AddSubscription("cus_1", "plan_1", "", false); return err },
		"GetSubscription":      func() error { _, err := GetSubscription("sub_1"); return err },
		"UpdateSubscription":   func() error { _, err := UpdateSubscription("sub_1", "plan_1"); return err },
		"GetChargesByCustomer": func() error { _, err := GetChargesByCustomer("cus_1"); return err },
		"GetInvoicesByPayment": func() error { _, err := GetInvoicesByPayment("cus_1"); return err },
	}

	for name, call := range calls {
		if err := call(); err != ErrNotConfigured {
			t.Errorf("%s: expected ErrNotConfigured, got %v", name, err)
		}
	}

	st.Expect(t, len(fake.Requests), 0)
}

// TestUseServer01 - undoing it brings back the address from before.
func TestUseServer01(t *testing.T) {
	first := useFake(t)
	second := fakestripe.New(t)

	undo := UseServer(second.URL)
	AddCustomer("Jane", "Wells", "jane@example.com", 33)
	undo()
	AddCustomer("Jane", "Wells", "jane@example.com", 33)
	AddCustomer("Jane", "Wells", "jane@example.com", 33)

	st.Expect(t, len(second.Requests), 1)
	st.Expect(t, len(first.Requests), 2)
}

// TestUseServer02 - a call that fails is not tried again, so that a test does not wait.
func TestUseServer02(t *testing.T) {
	fake := useFake(t)
	fake.DropNext()

	_, err := AddCustomer("Jane", "Wells", "jane@example.com", 33)
	st.Expect(t, err != nil, true)
	st.Expect(t, len(fake.Sent("", "")), 1)
}

// TestContext01 - a call has 30 seconds.
func TestContext01(t *testing.T) {
	ctx, cancel := Context()
	defer cancel()

	deadline, ok := ctx.Deadline()
	st.Expect(t, ok, true)
	st.Expect(t, time.Until(deadline) > 29*time.Second && time.Until(deadline) <= 30*time.Second, true)
}

// TestDeclineMessage01 - only the words about a declined card are for the customer.
func TestDeclineMessage01(t *testing.T) {
	declined := &stripe.Error{Type: stripe.ErrorTypeCard, Msg: "Your card was declined."}

	st.Expect(t, DeclineMessage(declined), "Your card was declined.")
	st.Expect(t, DeclineMessage(fmt.Errorf("adding a card: %w", declined)), "Your card was declined.")
	st.Expect(t, DeclineMessage(&stripe.Error{Type: stripe.ErrorTypeInvalidRequest, Msg: "No such token."}), "")
	st.Expect(t, DeclineMessage(errors.New("connection reset")), "")
	st.Expect(t, DeclineMessage(nil), "")
}
