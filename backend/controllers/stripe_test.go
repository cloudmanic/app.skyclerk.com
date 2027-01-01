//
// Date: 2020-05-07
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2020 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"app.skyclerk.com/backend/library/cache"
	"app.skyclerk.com/backend/library/fakestripe"
	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
	"github.com/gin-gonic/gin"
	"github.com/nbio/st"
	"github.com/tidwall/gjson"
)

//
// TestStripeAuthorizeURL01 - the link that starts the connection asks Stripe for exactly what we need.
//
func TestStripeAuthorizeURL01(t *testing.T) {
	t.Setenv("STRIPE_CLIENT_ID", "ca_unit_test")
	t.Setenv("APP_URL", "https://api.example.com")

	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user := test.GetRandomUser(33)
	db.Save(&user)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user.Id
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user.Id})

	// Setup request
	req, _ := http.NewRequest("GET", "/api/v3/33/stripe/authorize?redirect=https://yahoo.com", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", uint(109))
	})
	r.GET("/api/v3/:account/stripe/authorize", c.StripeAuthorizeURL)
	r.ServeHTTP(w, req)

	// The link goes to Stripe's own page.
	st.Expect(t, w.Code, 200)
	link, err := url.Parse(gjson.Get(w.Body.String(), "url").String())
	st.Assert(t, err, nil)
	st.Expect(t, link.Scheme+"://"+link.Host+link.Path, "https://connect.stripe.com/oauth/authorize")

	// The state is a random string that leads back to the account.
	state := link.Query().Get("state")
	accountID := ""
	found, err := cache.Get("sc-stripe-callback-state-"+state, &accountID)
	st.Expect(t, err, nil)
	st.Expect(t, found, true)
	st.Expect(t, accountID, "33")

	// Nothing else is asked for.
	st.Expect(t, link.Query(), url.Values{
		"always_prompt":  {"true"},
		"client_id":      {"ca_unit_test"},
		"redirect_uri":   {"https://api.example.com/stripe/auth/callback"},
		"response_type":  {"code"},
		"scope":          {"read_only"},
		"state":          {state},
		"stripe_landing": {"login"},
	})
}

//
// stripeCallback stores an account that is being connected under the state "state1", and returns the
// fake Stripe and a function that plays the browser coming back with a code.
//
func stripeCallback(t *testing.T) (*models.DB, *fakestripe.Server, func(code string) *httptest.ResponseRecorder) {
	db, dbName, _ := models.NewTestDB("")
	t.Cleanup(func() { models.TestingTearDown(db, dbName) })

	user := test.GetRandomUser(33)
	db.Save(&user)

	account := test.GetRandomAccount(33)
	account.OwnerId = user.Id
	db.Save(&account)

	cache.SetExpire("sc-stripe-callback-state-state1", time.Minute, "33")
	cache.SetExpire("sc-stripe-callback-redirect-state1", time.Minute, "https://app.example.com/settings")

	c := &Controller{}
	c.SetDB(db)

	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.GET("/stripe/auth/callback", c.StripeAuthCallback)

	return db, useFakeStripe(t), func(code string) *httptest.ResponseRecorder {
		req, _ := http.NewRequest("GET", "/stripe/auth/callback?state=state1&code="+code, nil)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		return w
	}
}

//
// TestStripeAuthCallback01 - a good code saves the connection and sends the browser back.
//
func TestStripeAuthCallback01(t *testing.T) {
	db, fake, comeBack := stripeCallback(t)
	fake.AddCode("ac_1", "acct_1")

	w := comeBack("ac_1")
	st.Expect(t, w.Code, 307)
	st.Expect(t, w.Header().Get("Location"), "https://app.example.com/settings")

	ca, err := db.GetConnectedAccountsByAccountIDAndConnection(33, "Stripe")
	st.Expect(t, err, nil)
	st.Expect(t, ca.StripeUserID, "acct_1")
	st.Expect(t, ca.StripePublishableKey, "pk_fake_acct_1")
	st.Expect(t, ca.StripeScope, "read_only")

	sent := fake.Sent("POST", "/oauth/token")
	st.Assert(t, len(sent), 1)
	st.Expect(t, sent[0].Form.Get("grant_type"), "authorization_code")
	st.Expect(t, sent[0].Form.Get("code"), "ac_1")
}

//
// TestStripeAuthCallback02 - a code that was used before is refused, and nothing is saved.
//
func TestStripeAuthCallback02(t *testing.T) {
	db, _, comeBack := stripeCallback(t)

	w := comeBack("ac_used")
	st.Expect(t, w.Code, 400)
	st.Expect(t, gjson.Get(w.Body.String(), "error").String(), "Invalid authorization code: ac_used Please contract help@skyclerk.com")

	_, err := db.GetConnectedAccountsByAccountIDAndConnection(33, "Stripe")
	st.Expect(t, err.Error(), "Record not found")
}

/* End File */

//
// TestStripeAuthCallback03 - when Stripe cannot be reached there is still an answer, and the link can be used again.
//
func TestStripeAuthCallback03(t *testing.T) {
	db, fake, comeBack := stripeCallback(t)
	fake.AddCode("ac_1", "acct_1")
	fake.DropNext()

	w := comeBack("ac_1")
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Unknown error. Please contract help@skyclerk.com"}`)

	_, err := db.GetConnectedAccountsByAccountIDAndConnection(33, "Stripe")
	st.Expect(t, err.Error(), "Record not found")

	st.Expect(t, comeBack("ac_1").Code, 307)
}

//
// TestStripeNotConfigured02 - without a key nothing can be connected, and the answer says so.
//
func TestStripeNotConfigured02(t *testing.T) {
	db, fake, comeBack := stripeCallback(t)
	t.Setenv("STRIPE_SECRET_KEY", "")

	w := comeBack("ac_1")
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"No stripe key"}`)
	st.Expect(t, len(fake.Requests), 0)

	c := &Controller{}
	c.SetDB(db)

	r := gin.New()
	r.Use(func(c *gin.Context) { c.Set("accountId", 33) })
	r.GET("/stripe/authorize", c.StripeAuthorizeURL)

	req, _ := http.NewRequest("GET", "/stripe/authorize", nil)
	w = httptest.NewRecorder()
	r.ServeHTTP(w, req)

	st.Expect(t, w.Code, 401)
	st.Expect(t, w.Body.String(), `{"errors":{"system":"No Stripe key setup."}}`)
}
