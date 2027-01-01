//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"os"
	"testing"

	"github.com/nbio/st"
)

//
// TestSetDefaults01 - a server without a Stripe key stays without one. Only tests get a made-up key.
//
func TestSetDefaults01(t *testing.T) {
	t.Setenv("APP_ENV", "")
	t.Setenv("STRIPE_SECRET_KEY", "")
	t.Setenv("STRIPE_CLIENT_ID", "")

	setDefaults(false)
	st.Expect(t, os.Getenv("STRIPE_SECRET_KEY"), "")
	st.Expect(t, os.Getenv("STRIPE_CLIENT_ID"), "ca_test_default")

	setDefaults(true)
	st.Expect(t, os.Getenv("STRIPE_SECRET_KEY"), "sk_test_default")
	st.Expect(t, os.Getenv("APP_ENV"), "test")
}

//
// TestSetDefaults02 - what the environment says wins, except that a test is always a test.
//
func TestSetDefaults02(t *testing.T) {
	t.Setenv("APP_ENV", "production")
	t.Setenv("STRIPE_SECRET_KEY", "sk_test_mine")

	setDefaults(false)
	st.Expect(t, os.Getenv("APP_ENV"), "production")
	st.Expect(t, os.Getenv("STRIPE_SECRET_KEY"), "sk_test_mine")

	setDefaults(true)
	st.Expect(t, os.Getenv("APP_ENV"), "test")
	st.Expect(t, os.Getenv("STRIPE_SECRET_KEY"), "sk_test_mine")
}
