//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package stripe

import (
	"context"
	"errors"
	"os"
	"sync"
	"time"

	stripe "github.com/stripe/stripe-go/v87"
)

// Timeout is the longest one call to Stripe may take, retries included.
const Timeout = 30 * time.Second

// ErrNotConfigured means the server has no Stripe key.
var ErrNotConfigured = errors.New("Stripe is not configured.")

// mutex guards clients and server.
var mutex sync.Mutex

// clients holds one client per key.
var clients = map[string]*stripe.Client{}

// server is the address that replaces Stripe's own in tests.
var server string

// Client returns the client that every Stripe call goes through. It fails when there is no key.
func Client() (*stripe.Client, error) {
	key := os.Getenv("STRIPE_SECRET_KEY")

	if len(key) == 0 {
		return nil, ErrNotConfigured
	}

	mutex.Lock()
	defer mutex.Unlock()

	if client, ok := clients[key]; ok {
		return client, nil
	}

	config := &stripe.BackendConfig{LeveledLogger: &stripe.LeveledLogger{Level: stripe.LevelError}}

	if len(server) > 0 {
		config.URL = stripe.String(server)

		// A test of a failure must not wait for the retries.
		config.MaxNetworkRetries = stripe.Int64(0)
	}

	clients[key] = stripe.NewClient(key, stripe.WithBackends(stripe.NewBackendsWithConfig(config)))

	return clients[key], nil
}

// UseServer points every call at another address and returns a function that undoes it. Only for tests.
func UseServer(url string) func() {
	before := setServer(url)

	return func() { setServer(before) }
}

// setServer changes the address and returns the one from before. It drops the clients that use the old one.
func setServer(url string) string {
	mutex.Lock()
	defer mutex.Unlock()

	before := server
	server = url
	clients = map[string]*stripe.Client{}

	return before
}

// Context returns the time limit for one call. It does not end when the browser goes away, because a
// payment must not stop half way.
func Context() (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.Background(), Timeout)
}

// DeclineMessage returns what to tell the owner of a card that was declined. It is empty for every
// other error, because those messages are about our request and mean nothing to a customer.
func DeclineMessage(err error) string {
	var stripeErr *stripe.Error

	if errors.As(err, &stripeErr) && stripeErr.Type == stripe.ErrorTypeCard {
		return stripeErr.Msg
	}

	return ""
}
