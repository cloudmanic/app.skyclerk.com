//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/models"
)

// eventsTestSecret is the secret of the server in these tests.
const eventsTestSecret = "abcdefghijklmnopqrstuvwxyz012345"

const (
	deliveryEvent = `{
		"RecordType": "Delivery",
		"MessageID": "883953f4",
		"Recipient": "billing@acme.example",
		"DeliveredAt": "2027-03-02T17:04:09Z",
		"Metadata": { "email_message_id": "0" }
	}`

	bounceEvent = `{
		"RecordType": "Bounce",
		"Type": "HardBounce",
		"MessageID": "883953f4",
		"Email": "billing@acme.example",
		"Description": "The server was unable to deliver your message (ex: unknown user, mailbox not found).",
		"BouncedAt": "2027-03-02T10:04:11.5-07:00",
		"Metadata": { "email_message_id": "0" }
	}`

	spamEvent = `{
		"RecordType": "SpamComplaint",
		"Type": "SpamComplaint",
		"MessageID": "883953f4",
		"Email": "billing@acme.example",
		"Description": "",
		"BouncedAt": "2027-03-02T17:04:11Z"
	}`

	bouncedReason = "billing@acme.example: The server was unable to deliver your message (ex: unknown user, mailbox not found)."
)

//
// storeEventEmail stores an email with this status that the provider knows as 883953f4.
//
func storeEventEmail(t *testing.T, s *roleTest, status string) models.EmailMessage {
	t.Setenv("POSTMARK_WEBHOOK_SECRET", eventsTestSecret)

	m := models.EmailMessage{AccountId: 33, Kind: "invoice", To: "billing@acme.example", Status: status, ProviderMessageId: "883953f4"}
	st.Assert(t, s.db.CreateEmailMessage(&m), nil)

	return m
}

//
// sendEvent calls the webhook through the real routes. Without a user there is no sign-in at all.
//
func sendEvent(s *roleTest, user string, password string, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, "/webhooks/postmark-events", strings.NewReader(body))

	if len(user) > 0 {
		req.SetBasicAuth(user, password)
	}

	w := httptest.NewRecorder()
	s.router.ServeHTTP(w, req)

	return w
}

//
// expectEvent sends a report with the right sign-in, and checks that it is accepted and how the email is after it.
//
func expectEvent(t *testing.T, s *roleTest, body string, id uint, status string, problem string) models.EmailMessage {
	t.Helper()

	w := sendEvent(s, "postmark", eventsTestSecret, body)
	st.Expect(t, w.Code, 200)
	st.Expect(t, w.Body.String(), "{}")

	m, _, err := s.db.GetEmailMessageById(id)
	st.Assert(t, err, nil)

	if m.Status != status || m.Error != problem {
		t.Errorf("the email is %s with the error %q", m.Status, m.Error)
	}

	return m
}

//
// TestDoPostmarkEventsWebhook01 - without the right sign-in nothing changes, and a server without a secret refuses
// every call.
//
func TestDoPostmarkEventsWebhook01(t *testing.T) {
	s := newRoleTest(t)
	m := storeEventEmail(t, s, models.EmailSent)

	for _, row := range []struct {
		secret   string
		user     string
		password string
	}{
		{eventsTestSecret, "", ""},
		{eventsTestSecret, "postmark", ""},
		{eventsTestSecret, "postmark", "wrong"},
		{eventsTestSecret, "postmark", eventsTestSecret + "x"},
		{eventsTestSecret, "postmark", strings.ToUpper(eventsTestSecret)},
		{eventsTestSecret, "Postmark", eventsTestSecret},
		{eventsTestSecret, "other", eventsTestSecret},
		{"", "postmark", ""},
		{"", "postmark", eventsTestSecret},
	} {
		t.Setenv("POSTMARK_WEBHOOK_SECRET", row.secret)

		for _, body := range []string{deliveryEvent, bounceEvent, "{"} {
			w := sendEvent(s, row.user, row.password, body)
			st.Expect(t, w.Code, 401)
			st.Expect(t, w.Body.String(), `{"code":"unauthorized","error":"Not allowed."}`)
		}
	}

	after, _, _ := s.db.GetEmailMessageById(m.Id)
	st.Expect(t, after.Status, models.EmailSent)
	st.Expect(t, after.UpdatedAt.Equal(m.UpdatedAt), true)
}

//
// TestDoPostmarkEventsWebhook02 - a delivery, and then a late bounce. A delivery after a bounce changes nothing.
//
func TestDoPostmarkEventsWebhook02(t *testing.T) {
	s := newRoleTest(t)
	m := storeEventEmail(t, s, models.EmailSent)

	after := expectEvent(t, s, deliveryEvent, m.Id, models.EmailDelivered, "")
	st.Expect(t, after.DeliveredAt.Equal(time.Date(2027, 3, 2, 17, 4, 9, 0, time.UTC)), true)
	st.Expect(t, after.BouncedAt == nil, true)

	after = expectEvent(t, s, bounceEvent, m.Id, models.EmailBounced, bouncedReason)
	st.Expect(t, after.BouncedAt.Equal(time.Date(2027, 3, 2, 17, 4, 11, 500000000, time.UTC)), true)

	// The provider can send the same report twice.
	expectEvent(t, s, bounceEvent, m.Id, models.EmailBounced, bouncedReason)

	later := strings.Replace(deliveryEvent, "17:04:09", "18:00:00", 1)
	after = expectEvent(t, s, later, m.Id, models.EmailBounced, bouncedReason)
	st.Expect(t, after.DeliveredAt.Equal(time.Date(2027, 3, 2, 17, 4, 9, 0, time.UTC)), true)
}

//
// TestDoPostmarkEventsWebhook03 - which bounces count. While the provider still tries, and for everything that is not
// about delivery, nothing changes.
//
func TestDoPostmarkEventsWebhook03(t *testing.T) {
	s := newRoleTest(t)

	for _, kind := range []string{"Transient", "AutoResponder", "Subscribe", "Unsubscribe", "AddressChange"} {
		m := storeEventEmail(t, s, models.EmailSent)
		expectEvent(t, s, strings.Replace(bounceEvent, "HardBounce", kind, 1), m.Id, models.EmailSent, "")
		s.db.New().Delete(&m)
	}

	for _, kind := range []string{"HardBounce", "SoftBounce", "DnsError", "Blocked", "SpamNotification", "Unknown"} {
		m := storeEventEmail(t, s, models.EmailSent)
		expectEvent(t, s, strings.Replace(bounceEvent, "HardBounce", kind, 1), m.Id, models.EmailBounced, bouncedReason)
		s.db.New().Delete(&m)
	}

	m := storeEventEmail(t, s, models.EmailDelivered)
	after := expectEvent(t, s, spamEvent, m.Id, models.EmailBounced, "billing@acme.example: marked as spam")
	st.Expect(t, after.BouncedAt.Equal(time.Date(2027, 3, 2, 17, 4, 11, 0, time.UTC)), true)
	s.db.New().Delete(&m)

	m = storeEventEmail(t, s, models.EmailSent)

	for _, kind := range []string{"Open", "Click", "SubscriptionChange", "", "delivery"} {
		expectEvent(t, s, strings.Replace(deliveryEvent, `"Delivery"`, fmt.Sprintf("%q", kind), 1), m.Id, models.EmailSent, "")
	}

	for _, body := range []string{"[]", "null", "7", `"Delivery"`, `{"RecordType": {"a": 1}}`} {
		expectEvent(t, s, body, m.Id, models.EmailSent, "")
	}
}

//
// TestDoPostmarkEventsWebhook04 - an email whose answer never arrived has no id of the provider, and is found through
// our own. It is then not sent again.
//
func TestDoPostmarkEventsWebhook04(t *testing.T) {
	s := newRoleTest(t)
	t.Setenv("POSTMARK_WEBHOOK_SECRET", eventsTestSecret)

	m := models.EmailMessage{AccountId: 33, Status: models.EmailQueued, Error: "timeout"}
	other := m
	st.Assert(t, s.db.CreateEmailMessage(&m), nil)
	st.Assert(t, s.db.CreateEmailMessage(&other), nil)

	ours := strings.Replace(deliveryEvent, `"0"`, fmt.Sprintf(`"%d"`, m.Id), 1)
	expectEvent(t, s, ours, m.Id, models.EmailDelivered, "")

	due, err := s.db.GetDueEmailMessageIds(time.Now(), 10)
	st.Expect(t, err, nil)
	st.Expect(t, due, []uint{other.Id})
}

//
// TestDoPostmarkEventsWebhook05 - a report about an email that we do not know is accepted, and changes no other email.
//
func TestDoPostmarkEventsWebhook05(t *testing.T) {
	s := newRoleTest(t)
	m := storeEventEmail(t, s, models.EmailSent)
	unsent := models.EmailMessage{AccountId: 33, Status: models.EmailQueued}
	st.Assert(t, s.db.CreateEmailMessage(&unsent), nil)

	for _, body := range []string{
		strings.Replace(bounceEvent, "883953f4", "another", 1),
		strings.Replace(bounceEvent, "883953f4", "", 1),
		`{"RecordType": "Bounce"}`,
		`{"RecordType": "Bounce", "MessageID": "another", "Metadata": {"email_message_id": "no number"}}`,
		`{"RecordType": "Bounce", "MessageID": "another", "Metadata": {"email_message_id": "-1"}}`,
	} {
		expectEvent(t, s, body, m.Id, models.EmailSent, "")
		expectEvent(t, s, body, unsent.Id, models.EmailQueued, "")
	}
}

//
// TestDoPostmarkEventsWebhook06 - a body that is not JSON, or that is too long, is refused. A time that cannot be read
// does not lose the report.
//
func TestDoPostmarkEventsWebhook06(t *testing.T) {
	s := newRoleTest(t)
	m := storeEventEmail(t, s, models.EmailSent)

	for _, body := range []string{"", "{", "RecordType=Delivery", `{"RecordType": "Delivery", "MessageID": "883953f4", "x": "` + strings.Repeat("a", 1<<20) + `"}`} {
		w := sendEvent(s, "postmark", eventsTestSecret, body)
		st.Expect(t, w.Code, 400)
		st.Expect(t, w.Body.String(), `{"code":"invalid_json","error":"The body is not valid JSON."}`)
	}

	before := time.Now()
	after := expectEvent(t, s, strings.Replace(deliveryEvent, "2027-03-02T17:04:09Z", "yesterday", 1), m.Id, models.EmailDelivered, "")
	st.Expect(t, after.DeliveredAt.Before(before), false)
}

//
// TestDoPostmarkEventsWebhook07 - when the database fails the provider has to try again.
//
func TestDoPostmarkEventsWebhook07(t *testing.T) {
	s := newRoleTest(t)
	storeEventEmail(t, s, models.EmailSent)
	st.Assert(t, s.db.New().DropTable(&models.EmailMessage{}).Error, nil)

	w := sendEvent(s, "postmark", eventsTestSecret, deliveryEvent)
	st.Expect(t, w.Code, 500)
	st.Expect(t, strings.Contains(w.Body.String(), `"code":"server_error"`), true)
}

/* End File */
