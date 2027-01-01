//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

// Package fakestripe is a stand-in for Stripe's server. It remembers what it is told, so a test can
// create a customer, read it back and delete it, without a key or a network. It imports nothing from
// this repo, so that every package can use it in its tests.
package fakestripe

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// legacyVersion is the API version whose replies still carry the older fields.
const legacyVersion = "2020-03-02"

// Server is one fake Stripe. The account "" is the platform itself. Every other account is a
// connected one, reached with the Stripe-Account header.
type Server struct {
	// URL is the address to point the Stripe client at.
	URL string

	// Requests holds every request that arrived, in order.
	Requests []Request

	// OnRequest, when set, is called with each request before it is answered. FailNext and DropNext
	// inside it act on that same request, so a test can break the second page of a list.
	OnRequest func(Request)

	t        testing.TB
	mu       sync.Mutex
	mux      *http.ServeMux
	serial   int
	accounts map[string]*account
	codes    map[string]string
	faults   []fault
	declines []string
}

// Request is what one call to Stripe sent.
type Request struct {
	Method string
	Path   string
	Form   url.Values
	Header http.Header
}

// Customer is a customer to put into the fake with AddCustomer.
type Customer struct {
	Id          string
	Email       string
	Name        string
	Description string
}

// Charge is a charge to put into the fake with AddCharge.
type Charge struct {
	Id             string
	Amount         int64
	AmountRefunded int64
	Currency       string
	Status         string
	Created        int64
	Customer       string
	PaymentIntent  string

	// Fee is what Stripe keeps. It is read through the balance transaction.
	Fee int64

	// Brand is the code of the card's brand, such as "visa" or "amex". Without one the charge has no
	// card details, as a bank payment has.
	Brand string
	Last4 string

	// NoBalanceTransaction leaves out the balance transaction, as Stripe does until the money moves.
	NoBalanceTransaction bool
}

// Invoice is an invoice to put into the fake with AddInvoice. PaymentIntent or Charge names what paid it.
type Invoice struct {
	Id            string
	Customer      string
	PDF           string
	Created       int64
	PeriodStart   int64
	PeriodEnd     int64
	PaymentIntent string
	Charge        string

	// NoLines leaves the invoice without any line.
	NoLines bool
}

// Subscription is how the fake keeps a subscription. ChangeSubscription hands it out to be changed.
type Subscription struct {
	Id                string
	Customer          string
	Status            string
	Item              string
	Plan              string
	Coupon            string
	BillingMode       string
	PeriodStart       int64
	PeriodEnd         int64
	CancelAtPeriodEnd bool
	Created           int64

	// NoItems leaves the subscription without any item.
	NoItems bool
}

// account is everything one Stripe account holds.
type account struct {
	customers     map[string]*customer
	subscriptions map[string]*Subscription
	charges       []*Charge
	invoices      []*Invoice
}

// customer is a customer with its cards, newest first.
type customer struct {
	Customer
	metadata map[string]string
	cards    []card
	deleted  bool
	created  int64
	standard string
}

// card is one card on file.
type card struct {
	id    string
	brand string
	last4 string
}

// fault is a failure that waits for the next request.
type fault struct {
	drop   bool
	status int
	body   string
}

// object is a JSON object in a reply.
type object map[string]interface{}

// call is one request on its way through a handler.
type call struct {
	Request
	id      string
	source  string
	account *account
	legacy  bool
}

// testCards are the card tokens that Stripe offers for tests.
var testCards = map[string]card{
	"tok_visa":       {brand: "visa", last4: "4242"},
	"tok_mastercard": {brand: "mastercard", last4: "4444"},
	"tok_amex":       {brand: "amex", last4: "8431"},
}

// brandNames are the names that a card object uses where a charge uses the code.
var brandNames = map[string]string{
	"amex":       "American Express",
	"diners":     "Diners Club",
	"discover":   "Discover",
	"jcb":        "JCB",
	"mastercard": "MasterCard",
	"unionpay":   "UnionPay",
	"visa":       "Visa",
}

// listIndex matches the index of a list parameter, as in items[0][plan].
var listIndex = regexp.MustCompile(`\[\d*\]`)

// New starts a fake Stripe that stops by itself when the test ends.
func New(t testing.TB) *Server {
	s := &Server{t: t, mux: http.NewServeMux(), accounts: map[string]*account{}, codes: map[string]string{}}

	s.route("POST /v1/customers", s.createCustomer, "email", "name", "description", "metadata[]")
	s.route("GET /v1/customers/{id}", s.getCustomer, "expand[]=sources")
	s.route("DELETE /v1/customers/{id}", s.deleteCustomer)
	s.route("POST /v1/customers/{id}/sources", s.createCard, "source")
	s.route("GET /v1/customers/{id}/sources", s.listCards, "object", "limit", "starting_after")
	s.route("DELETE /v1/customers/{id}/sources/{source}", s.deleteCard)
	s.route("POST /v1/subscriptions", s.createSubscription, "customer", "items[][plan]", "trial_from_plan", "billing_mode[type]", "discounts[][coupon]")
	s.route("GET /v1/subscriptions/{id}", s.getSubscription)
	s.route("POST /v1/subscriptions/{id}", s.updateSubscription, "items[][id]", "items[][plan]", "cancel_at_period_end", "proration_behavior")
	s.route("GET /v1/charges", s.listCharges, "customer", "created[gt]", "created[lte]", "limit", "starting_after")
	s.route("GET /v1/charges/{id}", s.getCharge)
	s.route("GET /v1/balance_transactions/{id}", s.getBalanceTransaction)
	s.route("GET /v1/invoices", s.listInvoices, "customer", "limit", "starting_after", "expand[]=data.payments")
	s.route("GET /v1/invoices/{id}", s.getInvoice, "expand[]=payments")
	s.route("POST /oauth/token", s.exchangeCode, "grant_type", "code", "client_secret")

	s.mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		s.t.Errorf("fakestripe: no such call: %s %s", r.Method, r.URL.Path)
		reply(w, 404, apiError("invalid_request_error", "", "", fmt.Sprintf("Unrecognized request URL (%s: %s).", r.Method, r.URL.Path)))
	})

	server := httptest.NewServer(http.HandlerFunc(s.serve))
	t.Cleanup(server.Close)
	s.URL = server.URL

	return s
}

// DeclineNextCard makes the next card that is added fail, with this message from the bank.
func (s *Server) DeclineNextCard(message string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.declines = append(s.declines, message)
}

// FailNext answers the next request with this status and body. Called twice, it fails two requests.
func (s *Server) FailNext(status int, body string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.faults = append(s.faults, fault{status: status, body: body})
}

// DropNext closes the connection of the next request without an answer.
func (s *Server) DropNext() {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.faults = append(s.faults, fault{drop: true})
}

// AddCustomer puts a customer into an account.
func (s *Server) AddCustomer(accountID string, c Customer) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.account(accountID).customers[c.Id] = &customer{Customer: c, created: time.Now().Unix()}
}

// AddCharge puts a charge into an account. A charge that succeeded gets a balance transaction with its fee.
func (s *Server) AddCharge(accountID string, c Charge) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if c.Created == 0 {
		c.Created = time.Now().Unix()
	}

	a := s.account(accountID)
	a.charges = append([]*Charge{&c}, a.charges...)
	sort.SliceStable(a.charges, func(i, j int) bool { return a.charges[i].Created > a.charges[j].Created })
}

// AddInvoice puts an invoice into an account.
func (s *Server) AddInvoice(accountID string, i Invoice) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if i.Created == 0 {
		i.Created = time.Now().Unix()
	}

	a := s.account(accountID)
	a.invoices = append([]*Invoice{&i}, a.invoices...)
	sort.SliceStable(a.invoices, func(x, y int) bool { return a.invoices[x].Created > a.invoices[y].Created })
}

// AddCode makes a one-time code that connects an account, as Stripe hands out after the owner agreed.
func (s *Server) AddCode(code string, accountID string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.codes[code] = accountID
}

// ChangeSubscription changes a subscription behind the program's back, as time or Stripe's dashboard does.
func (s *Server) ChangeSubscription(accountID string, id string, change func(*Subscription)) {
	s.mu.Lock()
	defer s.mu.Unlock()

	sub, ok := s.account(accountID).subscriptions[id]

	if !ok {
		s.t.Errorf("fakestripe: no subscription %q to change in account %q", id, accountID)
		return
	}

	change(sub)
}

// Sent returns the requests with this method and path, in the order they arrived.
func (s *Server) Sent(method string, path string) []Request {
	s.mu.Lock()
	defer s.mu.Unlock()

	found := []Request{}

	for _, row := range s.Requests {
		if row.Method == method && row.Path == path {
			found = append(found, row)
		}
	}

	return found
}

// route connects a call to its handler. Any parameter that is not named here fails the test, because
// it is a typo or something that Stripe has removed. A value after "=" is the only one allowed.
func (s *Server) route(pattern string, handle func(*call) (int, object), params ...string) {
	s.mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
		c := r.Context().Value(callKey{}).(*call)
		c.id, c.source = r.PathValue("id"), r.PathValue("source")
		c.account = s.account(c.Header.Get("Stripe-Account"))

		if c.legacy {
			params = append(params, "coupon")
		}

		if name := unknownParam(c.Form, params); len(name) > 0 {
			s.t.Errorf("fakestripe: %s does not take the parameter %q", pattern, name)
			reply(w, 400, apiError("invalid_request_error", "parameter_unknown", name, "Received unknown parameter: "+name))
			return
		}

		status, body := handle(c)
		reply(w, status, body)
	})
}

// callKey is the context key under which serve hands a call to its handler.
type callKey struct{}

// serve records a request, plays a waiting failure, checks the key, and passes the request on.
func (s *Server) serve(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	form := r.URL.Query()

	if r.Method == http.MethodPost {
		form, _ = url.ParseQuery(string(body))
	}

	c := &call{Request: Request{Method: r.Method, Path: r.URL.Path, Form: form, Header: r.Header.Clone()}}
	c.legacy = r.Header.Get("Stripe-Version") == legacyVersion

	s.mu.Lock()
	s.Requests = append(s.Requests, c.Request)
	hook := s.OnRequest
	s.mu.Unlock()

	// The hook runs without the lock, because it calls FailNext and friends, which take it.
	if hook != nil {
		hook(c.Request)
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	if len(s.faults) > 0 {
		next := s.faults[0]
		s.faults = s.faults[1:]

		if next.drop {
			// Panicking with this value is how net/http closes a connection without an answer.
			panic(http.ErrAbortHandler)
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(next.status)
		io.WriteString(w, next.body)
		return
	}

	if len(strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer"))) == 0 {
		reply(w, 401, apiError("invalid_request_error", "", "", "You did not provide an API key."))
		return
	}

	// A path with an empty id would be redirected to another call, which hides the mistake.
	if strings.Contains(r.URL.Path, "//") || strings.HasSuffix(r.URL.Path, "/") {
		s.t.Errorf("fakestripe: an id is empty in %s %s", r.Method, r.URL.Path)
		reply(w, 404, apiError("invalid_request_error", "", "", "Unrecognized request URL."))
		return
	}

	s.mux.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), callKey{}, c)))
}

// account returns what an account holds, and makes it on first use.
func (s *Server) account(id string) *account {
	a, ok := s.accounts[id]

	if !ok {
		a = &account{customers: map[string]*customer{}, subscriptions: map[string]*Subscription{}}
		s.accounts[id] = a
	}

	return a
}

// newID makes an id that no other object has.
func (s *Server) newID(prefix string) string {
	s.serial++
	return fmt.Sprintf("%s_fake%d", prefix, s.serial)
}

// ----------------- Customers and cards ------------------ //

// createCustomer answers POST /v1/customers.
func (s *Server) createCustomer(c *call) (int, object) {
	cust := &customer{metadata: map[string]string{}, created: time.Now().Unix()}
	cust.Id = s.newID("cus")
	cust.Email = c.Form.Get("email")
	cust.Name = c.Form.Get("name")
	cust.Description = c.Form.Get("description")

	for key := range c.Form {
		if strings.HasPrefix(key, "metadata[") {
			cust.metadata[strings.TrimSuffix(strings.TrimPrefix(key, "metadata["), "]")] = c.Form.Get(key)
		}
	}

	c.account.customers[cust.Id] = cust

	return 200, s.customerJSON(c, cust)
}

// getCustomer answers GET /v1/customers/{id}. A deleted customer can still be read.
func (s *Server) getCustomer(c *call) (int, object) {
	cust, ok := c.account.customers[c.id]

	if !ok {
		return missing("customer", "id", c.id)
	}

	return 200, s.customerJSON(c, cust)
}

// deleteCustomer answers DELETE /v1/customers/{id}. The cards go, and the subscriptions end at once.
func (s *Server) deleteCustomer(c *call) (int, object) {
	cust, ok := c.account.customers[c.id]

	if !ok || cust.deleted {
		return missing("customer", "id", c.id)
	}

	cust.deleted = true
	cust.cards = nil

	for _, sub := range c.account.subscriptions {
		if sub.Customer == cust.Id {
			sub.Status = "canceled"
		}
	}

	return 200, s.customerJSON(c, cust)
}

// customerJSON builds a customer. Its cards are left out unless the call asked for them.
func (s *Server) customerJSON(c *call, cust *customer) object {
	if cust.deleted {
		return object{"id": cust.Id, "object": "customer", "deleted": true}
	}

	out := object{
		"id": cust.Id, "object": "customer", "created": cust.created, "email": cust.Email, "name": cust.Name,
		"description": cust.Description, "metadata": cust.metadata, "livemode": false, "default_source": nil,
	}

	if len(cust.standard) > 0 {
		out["default_source"] = cust.standard
	}

	if c.legacy || expands(c.Form, "sources") {
		cards := []object{}

		for _, row := range cust.cards {
			cards = append(cards, cardJSON(cust.Id, row))
		}

		out["sources"] = list("/v1/customers/"+cust.Id+"/sources", cards, false)
	}

	if c.legacy {
		out["sources"].(object)["total_count"] = len(cust.cards)
		subs := []object{}

		for _, row := range c.account.subscriptions {
			if row.Customer == cust.Id && row.Status != "canceled" {
				subs = append(subs, subscriptionJSON(c, row))
			}
		}

		out["subscriptions"] = list("/v1/customers/"+cust.Id+"/subscriptions", subs, false)
	}

	return out
}

// createCard answers POST /v1/customers/{id}/sources. The first card becomes the default one.
func (s *Server) createCard(c *call) (int, object) {
	cust, ok := c.account.customers[c.id]

	if !ok || cust.deleted {
		return missing("customer", "customer", c.id)
	}

	token := c.Form.Get("source")
	row, ok := testCards[token]

	if !ok {
		return missing("token", "source", token)
	}

	if len(s.declines) > 0 {
		message := s.declines[0]
		s.declines = s.declines[1:]
		body := apiError("card_error", "card_declined", "", message)
		body["error"].(object)["decline_code"] = "generic_decline"
		return 402, body
	}

	row.id = s.newID("card")
	cust.cards = append([]card{row}, cust.cards...)

	if len(cust.standard) == 0 {
		cust.standard = row.id
	}

	return 200, cardJSON(cust.Id, row)
}

// listCards answers GET /v1/customers/{id}/sources.
func (s *Server) listCards(c *call) (int, object) {
	cust, ok := c.account.customers[c.id]

	if !ok || cust.deleted {
		return missing("customer", "customer", c.id)
	}

	rows := []object{}

	for _, row := range cust.cards {
		rows = append(rows, cardJSON(cust.Id, row))
	}

	return page(c, rows)
}

// deleteCard answers DELETE /v1/customers/{id}/sources/{card}. The newest card left becomes the default.
func (s *Server) deleteCard(c *call) (int, object) {
	cust, ok := c.account.customers[c.id]

	if !ok || cust.deleted {
		return missing("customer", "customer", c.id)
	}

	for key, row := range cust.cards {
		if row.id != c.source {
			continue
		}

		cust.cards = append(append([]card{}, cust.cards[:key]...), cust.cards[key+1:]...)

		if cust.standard == row.id {
			cust.standard = ""

			if len(cust.cards) > 0 {
				cust.standard = cust.cards[0].id
			}
		}

		return 200, object{"id": row.id, "object": "card", "deleted": true}
	}

	return missing("source", "id", c.source)
}

// cardJSON builds a card on file.
func cardJSON(customerID string, c card) object {
	return object{
		"id": c.id, "object": "card", "brand": brandNames[c.brand], "last4": c.last4, "exp_month": 8,
		"exp_year": 2030, "country": "US", "customer": customerID, "funding": "credit",
	}
}

// ----------------- Subscriptions ------------------ //

// createSubscription answers POST /v1/subscriptions.
func (s *Server) createSubscription(c *call) (int, object) {
	cust, ok := c.account.customers[c.Form.Get("customer")]

	if !ok || cust.deleted {
		return missing("customer", "customer", c.Form.Get("customer"))
	}

	plan := c.Form.Get("items[0][plan]")

	if len(plan) == 0 {
		return 400, apiError("invalid_request_error", "parameter_invalid_empty", "items[0][plan]", "You passed an empty string for 'items[0][plan]'.")
	}

	if len(cust.cards) == 0 {
		return 400, apiError("invalid_request_error", "resource_missing", "", "This customer has no attached payment source or default payment method.")
	}

	mode := c.Form.Get("billing_mode[type]")

	if len(mode) == 0 {
		mode = "flexible"
	}

	now := time.Now()
	sub := &Subscription{
		Id: s.newID("sub"), Customer: cust.Id, Status: "active", Item: s.newID("si"), Plan: plan,
		Coupon: c.Form.Get("discounts[0][coupon]") + c.Form.Get("coupon"), BillingMode: mode,
		PeriodStart: now.Unix(), PeriodEnd: now.AddDate(0, 1, 0).Unix(), Created: now.Unix(),
	}

	c.account.subscriptions[sub.Id] = sub

	return 200, subscriptionJSON(c, sub)
}

// getSubscription answers GET /v1/subscriptions/{id}.
func (s *Server) getSubscription(c *call) (int, object) {
	sub, ok := c.account.subscriptions[c.id]

	if !ok {
		return missing("subscription", "id", c.id)
	}

	return 200, subscriptionJSON(c, sub)
}

// updateSubscription answers POST /v1/subscriptions/{id}. It can move the one item to another plan.
func (s *Server) updateSubscription(c *call) (int, object) {
	sub, ok := c.account.subscriptions[c.id]

	if !ok {
		return missing("subscription", "id", c.id)
	}

	if plan := c.Form.Get("items[0][plan]"); len(plan) > 0 {
		// Without the item's id Stripe adds a second plan beside the first, and charges for both.
		if c.Form.Get("items[0][id]") != sub.Item {
			return missing("subscription item", "items[0][id]", c.Form.Get("items[0][id]"))
		}

		sub.Plan = plan
	}

	if c.Form.Has("cancel_at_period_end") {
		sub.CancelAtPeriodEnd = c.Form.Get("cancel_at_period_end") == "true"
	}

	return 200, subscriptionJSON(c, sub)
}

// subscriptionJSON builds a subscription. The period is on the item, not on the subscription.
func subscriptionJSON(c *call, sub *Subscription) object {
	plan := object{"id": sub.Plan, "object": "plan", "active": true, "currency": "usd"}
	items := []object{}

	if !sub.NoItems {
		items = append(items, object{
			"id": sub.Item, "object": "subscription_item", "plan": plan, "price": object{"id": sub.Plan, "object": "price"},
			"quantity": 1, "subscription": sub.Id, "created": sub.Created,
			"current_period_start": sub.PeriodStart, "current_period_end": sub.PeriodEnd,
		})
	}

	out := object{
		"id": sub.Id, "object": "subscription", "customer": sub.Customer, "status": sub.Status, "created": sub.Created,
		"currency": "usd", "cancel_at_period_end": sub.CancelAtPeriodEnd, "livemode": false,
		"billing_mode": object{"type": sub.BillingMode}, "items": list("/v1/subscription_items", items, false),
	}

	if c.legacy {
		out["plan"] = plan
		out["current_period_start"] = sub.PeriodStart
		out["current_period_end"] = sub.PeriodEnd
		delete(out, "billing_mode")
	}

	return out
}

// ----------------- Charges and invoices ------------------ //

// listCharges answers GET /v1/charges, newest first.
func (s *Server) listCharges(c *call) (int, object) {
	if c.Form.Has("customer") && len(c.Form.Get("customer")) == 0 {
		return 400, apiError("invalid_request_error", "parameter_invalid_empty", "customer", "You passed an empty string for 'customer'.")
	}

	after, _ := strconv.ParseInt(c.Form.Get("created[gt]"), 10, 64)
	until, _ := strconv.ParseInt(c.Form.Get("created[lte]"), 10, 64)
	rows := []object{}

	for _, row := range c.account.charges {
		if c.Form.Has("customer") && row.Customer != c.Form.Get("customer") {
			continue
		}

		if row.Created <= after || (until > 0 && row.Created > until) {
			continue
		}

		rows = append(rows, chargeJSON(c, row))
	}

	return page(c, rows)
}

// getCharge answers GET /v1/charges/{id}.
func (s *Server) getCharge(c *call) (int, object) {
	for _, row := range c.account.charges {
		if row.Id == c.id {
			return 200, chargeJSON(c, row)
		}
	}

	return missing("charge", "id", c.id)
}

// getBalanceTransaction answers GET /v1/balance_transactions/{id}. The id is made from the charge's.
func (s *Server) getBalanceTransaction(c *call) (int, object) {
	for _, row := range c.account.charges {
		if balanceID(row) == c.id {
			return 200, object{
				"id": c.id, "object": "balance_transaction", "amount": row.Amount, "fee": row.Fee, "net": row.Amount - row.Fee,
				"currency": row.Currency, "created": row.Created, "source": row.Id, "status": "available", "type": "charge",
			}
		}
	}

	return missing("balance transaction", "id", c.id)
}

// balanceID returns the id of a charge's balance transaction, or nothing when there is none.
func balanceID(c *Charge) string {
	if c.NoBalanceTransaction || c.Status != "succeeded" {
		return ""
	}

	return "txn_" + c.Id
}

// chargeJSON builds a charge. It does not say which invoice it paid: the invoice knows that.
func chargeJSON(c *call, row *Charge) object {
	out := object{
		"id": row.Id, "object": "charge", "amount": row.Amount, "amount_refunded": row.AmountRefunded, "currency": row.Currency,
		"status": row.Status, "created": row.Created, "paid": row.Status == "succeeded", "captured": row.Status == "succeeded",
		"refunded": row.Amount > 0 && row.AmountRefunded == row.Amount, "customer": orNull(row.Customer),
		"payment_intent": orNull(row.PaymentIntent), "balance_transaction": orNull(balanceID(row)),
		"payment_method_details": nil, "source": nil, "livemode": false, "metadata": object{},
	}

	if len(row.Brand) > 0 {
		out["payment_method_details"] = object{"type": "card", "card": object{"brand": row.Brand, "last4": row.Last4, "exp_month": 8, "exp_year": 2030}}
	}

	if c.legacy {
		out["invoice"] = nil

		if len(row.Brand) > 0 {
			out["source"] = cardJSON(row.Customer, card{id: "card_" + row.Id, brand: row.Brand, last4: row.Last4})
		}

		for _, inv := range c.account.invoices {
			if inv.Charge == row.Id || (len(row.PaymentIntent) > 0 && inv.PaymentIntent == row.PaymentIntent) {
				out["invoice"] = inv.Id
			}
		}
	}

	return out
}

// listInvoices answers GET /v1/invoices, newest first.
func (s *Server) listInvoices(c *call) (int, object) {
	if c.Form.Has("customer") && len(c.Form.Get("customer")) == 0 {
		return 400, apiError("invalid_request_error", "parameter_invalid_empty", "customer", "You passed an empty string for 'customer'.")
	}

	rows := []object{}

	for _, row := range c.account.invoices {
		if c.Form.Has("customer") && row.Customer != c.Form.Get("customer") {
			continue
		}

		rows = append(rows, invoiceJSON(row, expands(c.Form, "data.payments")))
	}

	return page(c, rows)
}

// getInvoice answers GET /v1/invoices/{id}.
func (s *Server) getInvoice(c *call) (int, object) {
	for _, row := range c.account.invoices {
		if row.Id == c.id {
			return 200, invoiceJSON(row, expands(c.Form, "payments"))
		}
	}

	return missing("invoice", "id", c.id)
}

// invoiceJSON builds an invoice. What paid it is left out unless the call asked for it.
func invoiceJSON(row *Invoice, payments bool) object {
	lines := []object{}

	if !row.NoLines {
		lines = append(lines, object{"id": "il_" + row.Id, "object": "line_item", "period": object{"start": row.PeriodStart, "end": row.PeriodEnd}})
	}

	out := object{
		"id": row.Id, "object": "invoice", "customer": row.Customer, "created": row.Created, "status": "paid",
		"invoice_pdf": row.PDF, "currency": "usd", "lines": list("/v1/invoices/"+row.Id+"/lines", lines, false),
	}

	if payments {
		paid := []object{}

		// Stripe names the PaymentIntent when there is one, and the charge only when there is none.
		if len(row.PaymentIntent) > 0 {
			paid = append(paid, object{"id": "inpay_" + row.Id, "object": "invoice_payment", "invoice": row.Id, "status": "paid", "payment": object{"type": "payment_intent", "payment_intent": row.PaymentIntent}})
		} else if len(row.Charge) > 0 {
			paid = append(paid, object{"id": "inpay_" + row.Id, "object": "invoice_payment", "invoice": row.Id, "status": "paid", "payment": object{"type": "charge", "charge": row.Charge}})
		}

		out["payments"] = list("/v1/invoice_payments", paid, false)
	}

	return out
}

// ----------------- Connect ------------------ //

// exchangeCode answers POST /oauth/token. A code works once.
func (s *Server) exchangeCode(c *call) (int, object) {
	code := c.Form.Get("code")
	accountID, ok := s.codes[code]

	if !ok || c.Form.Get("grant_type") != "authorization_code" {
		return 400, object{"error": "invalid_grant", "error_description": "Authorization code does not exist: " + code}
	}

	delete(s.codes, code)

	return 200, object{
		"access_token": "sk_fake_" + accountID, "refresh_token": "rt_fake_" + accountID, "token_type": "bearer", "livemode": false,
		"scope": "read_only", "stripe_publishable_key": "pk_fake_" + accountID, "stripe_user_id": accountID,
	}
}

// ----------------- Replies ------------------ //

// page cuts one page out of a list, the way limit and starting_after ask for it.
func page(c *call, rows []object) (int, object) {
	limit := 10

	if c.Form.Has("limit") {
		limit, _ = strconv.Atoi(c.Form.Get("limit"))
	}

	if limit < 1 || limit > 100 {
		return 400, apiError("invalid_request_error", "parameter_invalid_integer", "limit", "The limit must be from 1 to 100.")
	}

	if after := c.Form.Get("starting_after"); len(after) > 0 {
		start := -1

		for key, row := range rows {
			if row["id"] == after {
				start = key + 1
			}
		}

		if start < 0 {
			return missing("object", "starting_after", after)
		}

		rows = rows[start:]
	}

	more := len(rows) > limit

	if more {
		rows = rows[:limit]
	}

	return 200, list(c.Path, rows, more)
}

// list wraps rows the way Stripe does.
func list(path string, rows []object, more bool) object {
	return object{"object": "list", "url": path, "has_more": more, "data": rows}
}

// orNull turns an empty id into the null that Stripe sends for it.
func orNull(id string) interface{} {
	if len(id) == 0 {
		return nil
	}

	return id
}

// apiError builds an error in Stripe's shape.
func apiError(kind string, code string, param string, message string) object {
	return object{"error": object{"type": kind, "code": code, "param": param, "message": message}}
}

// missing is the answer for an object that this account does not have.
func missing(kind string, param string, id string) (int, object) {
	return 404, apiError("invalid_request_error", "resource_missing", param, fmt.Sprintf("No such %s: '%s'", kind, id))
}

// reply writes one JSON answer.
func reply(w http.ResponseWriter, status int, body object) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(body)
}

// expands says whether a call asked for a field that is left out otherwise.
func expands(form url.Values, field string) bool {
	for key, values := range form {
		if listIndex.ReplaceAllString(key, "[]") == "expand[]" && values[0] == field {
			return true
		}
	}

	return false
}

// unknownParam returns the first parameter that is not in the list, or nothing when all are known.
func unknownParam(form url.Values, known []string) string {
	keys := []string{}

	for key := range form {
		keys = append(keys, key)
	}

	sort.Strings(keys)

	for _, key := range keys {
		name := listIndex.ReplaceAllString(key, "[]")

		if strings.HasPrefix(name, "metadata[") {
			name = "metadata[]"
		}

		found := false

		for _, row := range known {
			if row == name || row == name+"="+form.Get(key) {
				found = true
			}
		}

		if !found {
			return key
		}
	}

	return ""
}
