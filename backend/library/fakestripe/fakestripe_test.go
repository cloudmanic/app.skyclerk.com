//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package fakestripe

import (
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/nbio/st"
	"github.com/tidwall/gjson"
)

// watcher is a test that notes what the fake complains about, instead of failing.
type watcher struct {
	testing.TB
	complaints []string
}

// Errorf notes a complaint.
func (w *watcher) Errorf(format string, args ...interface{}) {
	w.complaints = append(w.complaints, fmt.Sprintf(format, args...))
}

// send makes one request with a key, in the name of an account, and returns the status and the reply.
func send(t *testing.T, s *Server, account string, method string, path string, form string) (int, string) {
	req, err := http.NewRequest(method, s.URL+path, strings.NewReader(form))
	st.Assert(t, err, nil)
	req.Header.Set("Authorization", "Bearer sk_test_unit")
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	if len(account) > 0 {
		req.Header.Set("Stripe-Account", account)
	}

	res, err := http.DefaultClient.Do(req)
	st.Assert(t, err, nil)
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)

	return res.StatusCode, string(body)
}

// TestNew01 - what was created can be read, and what was deleted is gone.
func TestNew01(t *testing.T) {
	s := New(t)
	_, body := send(t, s, "", "POST", "/v1/customers", "email=jane%40example.com&metadata[AccountId]=33")
	path := "/v1/customers/" + gjson.Get(body, "id").String()

	_, body = send(t, s, "", "POST", path+"/sources", "source=tok_visa")
	card := gjson.Get(body, "id").String()
	_, body = send(t, s, "", "POST", path+"/sources", "source=tok_amex")
	amex := gjson.Get(body, "id").String()

	// The first card stays the default one. Cards are only shown when asked for, and subscriptions never.
	_, body = send(t, s, "", "GET", path, "")
	st.Expect(t, gjson.Get(body, "email").String(), "jane@example.com")
	st.Expect(t, gjson.Get(body, "metadata.AccountId").String(), "33")
	st.Expect(t, gjson.Get(body, "default_source").String(), card)
	st.Expect(t, gjson.Get(body, "sources").Exists(), false)
	_, body = send(t, s, "", "GET", path+"?expand[0]=sources", "")
	st.Expect(t, gjson.Get(body, "sources.data.#").Int(), int64(2))
	st.Expect(t, gjson.Get(body, "subscriptions").Exists(), false)

	// Without the first card the other one is charged.
	send(t, s, "", "DELETE", path+"/sources/"+card, "")
	_, body = send(t, s, "", "GET", path+"/sources", "")
	st.Expect(t, gjson.Get(body, "data.#.id").String(), `["`+amex+`"]`)
	_, body = send(t, s, "", "GET", path, "")
	st.Expect(t, gjson.Get(body, "default_source").String(), amex)

	// A customer takes the subscription along.
	_, body = send(t, s, "", "POST", "/v1/subscriptions", "customer="+gjson.Get(body, "id").String()+"&items[0][plan]=plan_1")
	subscription := "/v1/subscriptions/" + gjson.Get(body, "id").String()
	st.Expect(t, gjson.Get(body, "status").String(), "active")
	st.Expect(t, gjson.Get(body, "billing_mode.type").String(), "flexible")
	st.Expect(t, gjson.Get(body, "current_period_end").Exists(), false)
	st.Expect(t, gjson.Get(body, "items.data.0.current_period_end").Int() > 0, true)

	status, _ := send(t, s, "", "DELETE", path, "")
	st.Expect(t, status, 200)
	status, body = send(t, s, "", "GET", path, "")
	st.Expect(t, status, 200)
	st.Expect(t, gjson.Get(body, "deleted").Bool(), true)
	st.Expect(t, gjson.Get(body, "email").Exists(), false)
	_, body = send(t, s, "", "GET", subscription, "")
	st.Expect(t, gjson.Get(body, "status").String(), "canceled")
	status, _ = send(t, s, "", "POST", path+"/sources", "source=tok_visa")
	st.Expect(t, status, 404)
}

// TestNew02 - an object of one account is unknown in another.
func TestNew02(t *testing.T) {
	s := New(t)
	s.AddCustomer("acct_1", Customer{Id: "cus_1"})
	s.AddCharge("acct_1", Charge{Id: "ch_1", Amount: 1500, Fee: 74, Currency: "usd", Status: "succeeded"})

	for _, path := range []string{"/v1/customers/cus_1", "/v1/charges/ch_1", "/v1/balance_transactions/txn_ch_1"} {
		for account, want := range map[string]int{"acct_1": 200, "acct_2": 404, "": 404} {
			status, _ := send(t, s, account, "GET", path, "")
			st.Expect(t, status, want)
		}
	}

	_, body := send(t, s, "acct_1", "GET", "/v1/balance_transactions/txn_ch_1", "")
	st.Expect(t, gjson.Get(body, "fee").Int(), int64(74))
	_, body = send(t, s, "acct_2", "GET", "/v1/charges", "")
	st.Expect(t, gjson.Get(body, "data.#").Int(), int64(0))
}

// TestNew03 - lists come newest first, in pages, and can be filtered.
func TestNew03(t *testing.T) {
	s := New(t)

	for i := 1; i <= 5; i++ {
		s.AddCharge("", Charge{Id: fmt.Sprintf("ch_%d", i), Customer: fmt.Sprintf("cus_%d", i%2), Amount: 100, Currency: "usd", Status: "succeeded", Created: int64(1000 + i)})
	}

	for query, want := range map[string]string{
		"":                                       `["ch_5","ch_4","ch_3","ch_2","ch_1"] false`,
		"limit=2":                                `["ch_5","ch_4"] true`,
		"limit=2&starting_after=ch_4":            `["ch_3","ch_2"] true`,
		"limit=2&starting_after=ch_2":            `["ch_1"] false`,
		"customer=cus_1":                         `["ch_5","ch_3","ch_1"] false`,
		"created[gt]=1002&created[lte]=1004":     `["ch_4","ch_3"] false`,
		"customer=cus_0&created[gt]=1002":        `["ch_4"] false`,
		"limit=3&created[gt]=1001&customer=cus_": `[] false`,
	} {
		_, body := send(t, s, "", "GET", "/v1/charges?"+query, "")
		st.Expect(t, gjson.Get(body, "data.#.id").String()+" "+gjson.Get(body, "has_more").String(), want)
	}
}

// TestNew04 - an invoice says what paid it only when asked.
func TestNew04(t *testing.T) {
	s := New(t)
	s.AddInvoice("", Invoice{Id: "in_1", Customer: "cus_1", PaymentIntent: "pi_1", Charge: "ch_1"})
	s.AddInvoice("", Invoice{Id: "in_2", Customer: "cus_1", Charge: "ch_2", Created: 1000})

	_, body := send(t, s, "", "GET", "/v1/invoices?customer=cus_1", "")
	st.Expect(t, gjson.Get(body, "data.0.payments").Exists(), false)
	_, body = send(t, s, "", "GET", "/v1/invoices?customer=cus_1&expand[0]=data.payments", "")
	st.Expect(t, gjson.Get(body, "data.0.payments.data.0.payment.payment_intent").String(), "pi_1")
	st.Expect(t, gjson.Get(body, "data.0.payments.data.0.payment.charge").Exists(), false)
	st.Expect(t, gjson.Get(body, "data.1.payments.data.0.payment.charge").String(), "ch_2")
	_, body = send(t, s, "", "GET", "/v1/invoices/in_1?expand[0]=payments", "")
	st.Expect(t, gjson.Get(body, "payments.data.#").Int(), int64(1))
}

// TestNew05 - an unknown path, a typo, and a parameter that Stripe has removed each fail the test.
func TestNew05(t *testing.T) {
	w := &watcher{TB: t}
	s := New(w)
	s.AddCustomer("", Customer{Id: "cus_1"})

	for _, row := range []struct{ method, path, form, complaint string }{
		{"GET", "/v1/tokens", "", "fakestripe: no such call: GET /v1/tokens"},
		{"POST", "/v1/customers", "emial=jane", `fakestripe: POST /v1/customers does not take the parameter "emial"`},
		{"GET", "/v1/customers/cus_1?expand[0]=subscriptions", "", `fakestripe: GET /v1/customers/{id} does not take the parameter "expand[0]"`},
		{"POST", "/v1/subscriptions", "customer=cus_1&items[0][plan]=plan_1&coupon=HALF", `fakestripe: POST /v1/subscriptions does not take the parameter "coupon"`},
		{"GET", "/v1/customers/", "", "fakestripe: an id is empty in GET /v1/customers/"},
	} {
		w.complaints = nil
		status, _ := send(t, s, "", row.method, row.path, row.form)
		st.Expect(t, status >= 400 && status < 500, true)
		st.Expect(t, w.complaints, []string{row.complaint})
	}

	// What is known raises no complaint.
	w.complaints = nil
	send(t, s, "", "GET", "/v1/customers/cus_1?expand[0]=sources", "")
	st.Expect(t, len(w.complaints), 0)
}

// TestNew06 - every request is kept, and one without a key is refused.
func TestNew06(t *testing.T) {
	s := New(t)
	res, err := http.PostForm(s.URL+"/v1/customers", url.Values{"email": {"jane@example.com"}})
	st.Assert(t, err, nil)
	res.Body.Close()
	st.Expect(t, res.StatusCode, 401)

	send(t, s, "acct_1", "GET", "/v1/charges?limit=5", "")
	st.Assert(t, len(s.Requests), 2)
	st.Expect(t, s.Requests[0].Method, "POST")
	st.Expect(t, s.Requests[0].Path, "/v1/customers")
	st.Expect(t, s.Requests[0].Form.Get("email"), "jane@example.com")
	st.Expect(t, s.Requests[1].Form.Get("limit"), "5")
	st.Expect(t, s.Requests[1].Header.Get("Stripe-Account"), "acct_1")
	st.Expect(t, len(s.Sent("GET", "/v1/charges")), 1)
}

// TestFailNext01 - failures are used up one by one, also when they are set for one certain request.
func TestFailNext01(t *testing.T) {
	s := New(t)
	s.FailNext(500, `{"error": {"type": "api_error"}}`)
	s.DropNext()

	status, body := send(t, s, "", "GET", "/v1/charges", "")
	st.Expect(t, status, 500)
	st.Expect(t, body, `{"error": {"type": "api_error"}}`)

	// The connection is good from a request before, which is when Go would try again by itself.
	_, err := http.Get(s.URL + "/v1/charges")
	st.Expect(t, err != nil, true)
	st.Expect(t, len(s.Sent("", "")), 2)

	status, _ = send(t, s, "", "GET", "/v1/charges", "")
	st.Expect(t, status, 200)

	s.OnRequest = func(r Request) {
		if r.Path == "/v1/invoices" {
			s.FailNext(503, "{}")
		}
	}

	status, _ = send(t, s, "", "GET", "/v1/charges", "")
	st.Expect(t, status, 200)
	status, _ = send(t, s, "", "GET", "/v1/invoices", "")
	st.Expect(t, status, 503)
}

// TestDropNextReply01 - the request is carried out, though nobody hears of it.
func TestDropNextReply01(t *testing.T) {
	s := New(t)
	s.AddCustomer("", Customer{Id: "cus_1"})
	s.DropNextReply()

	req, _ := http.NewRequest("DELETE", s.URL+"/v1/customers/cus_1", nil)
	req.Header.Set("Authorization", "Bearer sk_test_unit")
	_, err := http.DefaultClient.Do(req)
	st.Expect(t, err != nil, true)

	_, body := send(t, s, "", "GET", "/v1/customers/cus_1", "")
	st.Expect(t, gjson.Get(body, "deleted").Bool(), true)
}

// TestDeclineNextCard01 - a declined card has Stripe's error shape and is not kept.
func TestDeclineNextCard01(t *testing.T) {
	s := New(t)
	s.AddCustomer("", Customer{Id: "cus_1"})
	s.DeclineNextCard("Your card was declined.")

	status, body := send(t, s, "", "POST", "/v1/customers/cus_1/sources", "source=tok_visa")
	st.Expect(t, status, 402)
	st.Expect(t, gjson.Get(body, "error.type").String(), "card_error")
	st.Expect(t, gjson.Get(body, "error.code").String(), "card_declined")
	st.Expect(t, gjson.Get(body, "error.message").String(), "Your card was declined.")

	_, body = send(t, s, "", "GET", "/v1/customers/cus_1/sources", "")
	st.Expect(t, gjson.Get(body, "data.#").Int(), int64(0))
	status, _ = send(t, s, "", "POST", "/v1/customers/cus_1/sources", "source=tok_visa")
	st.Expect(t, status, 200)
}

// TestUpdateSubscription01 - a plan moves on its own item only.
func TestUpdateSubscription01(t *testing.T) {
	s := New(t)
	s.AddCustomer("", Customer{Id: "cus_1"})

	// Nobody can be charged without a card.
	status, _ := send(t, s, "", "POST", "/v1/subscriptions", "customer=cus_1&items[0][plan]=plan_1")
	st.Expect(t, status, 400)

	send(t, s, "", "POST", "/v1/customers/cus_1/sources", "source=tok_visa")
	_, body := send(t, s, "", "POST", "/v1/subscriptions", "customer=cus_1&items[0][plan]=plan_1")
	path := "/v1/subscriptions/" + gjson.Get(body, "id").String()
	item := gjson.Get(body, "items.data.0.id").String()

	status, _ = send(t, s, "", "POST", path, "items[0][plan]=plan_2")
	st.Expect(t, status, 404)
	status, _ = send(t, s, "", "POST", path, "items[0][id]="+item+"&items[0][plan]=plan_2")
	st.Expect(t, status, 200)
	_, body = send(t, s, "", "GET", path, "")
	st.Expect(t, gjson.Get(body, "items.data.0.plan.id").String(), "plan_2")
}

// TestAddCode01 - a code connects an account once.
func TestAddCode01(t *testing.T) {
	s := New(t)
	s.AddCode("ac_1", "acct_1")

	status, body := send(t, s, "", "POST", "/oauth/token", "grant_type=authorization_code&code=ac_1")
	st.Expect(t, status, 200)
	st.Expect(t, gjson.Get(body, "stripe_user_id").String(), "acct_1")

	status, body = send(t, s, "", "POST", "/oauth/token", "grant_type=authorization_code&code=ac_1")
	st.Expect(t, status, 400)
	st.Expect(t, gjson.Get(body, "error").String(), "invalid_grant")
}
