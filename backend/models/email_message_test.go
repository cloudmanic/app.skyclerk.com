//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/nbio/st"
)

// emailTestNow is the moment at which these tests run.
var emailTestNow = time.Date(2027, 3, 2, 17, 0, 0, 0, time.UTC)

//
// newEmailMessage stores a queued email of business 33 that is due now. change can set other values first.
//
func newEmailMessage(t *testing.T, db *DB, change func(m *EmailMessage)) EmailMessage {
	m := EmailMessage{
		AccountId:     33,
		Kind:          "invoice",
		RelatedType:   "invoice",
		RelatedId:     412,
		FromName:      "Hilltop Studio",
		To:            "ana@acme.example,billing@acme.example",
		Subject:       "Invoice HS-0042",
		BodyHtml:      "<p>Hello</p>",
		Attachments:   "[]",
		Headers:       "{}",
		NoInternalBcc: true,
		Status:        EmailQueued,
		NextAttemptAt: emailTestNow,
	}

	if change != nil {
		change(&m)
	}

	st.Assert(t, db.CreateEmailMessage(&m), nil)

	return m
}

//
// loadEmailMessage reads an email again.
//
func loadEmailMessage(t *testing.T, db *DB, id uint) EmailMessage {
	m, found, err := db.GetEmailMessageById(id)
	st.Assert(t, err, nil)
	st.Assert(t, found, true)

	return m
}

//
// expectEmailStatus checks the status and the error of an email.
//
func expectEmailStatus(t *testing.T, db *DB, id uint, status string, problem string) {
	m := loadEmailMessage(t, db, id)
	st.Expect(t, m.Status, status)
	st.Expect(t, m.Error, problem)
}

//
// TestEmailMessage01 - what is stored comes back, and the JSON hides the text, the files, the headers and the key.
//
func TestEmailMessage01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	key := "payment:812:receipt"
	stored := newEmailMessage(t, db, func(m *EmailMessage) { m.DedupeKey = &key })
	m := loadEmailMessage(t, db, stored.Id)

	st.Expect(t, m.To, "ana@acme.example,billing@acme.example")
	st.Expect(t, *m.DedupeKey, key)
	st.Expect(t, m.NextAttemptAt.Equal(emailTestNow), true)
	st.Expect(t, m.SentAt == nil && m.DeliveredAt == nil && m.BouncedAt == nil, true)

	text, err := json.Marshal(m)
	st.Assert(t, err, nil)

	reply := map[string]interface{}{}
	st.Assert(t, json.Unmarshal(text, &reply), nil)
	st.Expect(t, reply["to"], "ana@acme.example,billing@acme.example")
	st.Expect(t, reply["status"], "queued")

	for _, hidden := range []string{"body_html", "attachments", "headers", "dedupe_key", "BodyHtml", "Attachments", "Headers", "DedupeKey"} {
		_, there := reply[hidden]
		st.Expect(t, there, false)
	}

	_, found, err := db.GetEmailMessageById(stored.Id + 1)
	st.Expect(t, found, false)
	st.Expect(t, err, nil)
}

//
// TestIsDuplicateEmailMessage01 - a key can be there once, and no key any number of times.
//
func TestIsDuplicateEmailMessage01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	newEmailMessage(t, db, nil)
	first := newEmailMessage(t, db, nil)

	key := "payment:812:receipt"
	newEmailMessage(t, db, func(m *EmailMessage) { m.DedupeKey = &key })

	st.Expect(t, IsDuplicateEmailMessage(db.CreateEmailMessage(&EmailMessage{DedupeKey: &key})), true)

	// Another rule of the table is another problem.
	err := db.CreateEmailMessage(&EmailMessage{Id: first.Id})
	st.Expect(t, err != nil, true)
	st.Expect(t, IsDuplicateEmailMessage(err), false)
	st.Expect(t, IsDuplicateEmailMessage(errors.New("dedupe_key")), false)
	st.Expect(t, IsDuplicateEmailMessage(nil), false)
}

//
// TestSplitEmailAddresses01 - blank is nobody, and not one blank address.
//
func TestSplitEmailAddresses01(t *testing.T) {
	st.Expect(t, SplitEmailAddresses(""), []string{})
	st.Expect(t, SplitEmailAddresses("a@b.example"), []string{"a@b.example"})
	st.Expect(t, SplitEmailAddresses("a@b.example,c@d.example"), []string{"a@b.example", "c@d.example"})
}

//
// TestGetDueEmailMessageIds01 - only queued emails whose time has come, the longest waiting first, whatever the
// zone of the times.
//
func TestGetDueEmailMessageIds01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	denver := time.FixedZone("Denver", -7*3600)

	due := newEmailMessage(t, db, nil)
	oldest := newEmailMessage(t, db, func(m *EmailMessage) { m.NextAttemptAt = emailTestNow.Add(-time.Hour).In(denver) })
	later := newEmailMessage(t, db, func(m *EmailMessage) { m.NextAttemptAt = emailTestNow.Add(time.Second).In(denver) })

	for _, status := range []string{EmailSent, EmailFailed, EmailDelivered, EmailBounced} {
		newEmailMessage(t, db, func(m *EmailMessage) { m.Status = status })
	}

	ids, err := db.GetDueEmailMessageIds(emailTestNow.In(denver), 10)
	st.Expect(t, err, nil)
	st.Expect(t, ids, []uint{oldest.Id, due.Id})

	ids, _ = db.GetDueEmailMessageIds(emailTestNow, 1)
	st.Expect(t, ids, []uint{oldest.Id})

	ids, _ = db.GetDueEmailMessageIds(emailTestNow.Add(time.Second), 10)
	st.Expect(t, ids, []uint{oldest.Id, due.Id, later.Id})

	ids, _ = db.GetDueEmailMessageIds(emailTestNow.Add(-2*time.Hour), 10)
	st.Expect(t, ids, []uint{})
}

//
// TestClaimEmailMessage01 - one of two callers that saw the same row gets it.
//
func TestClaimEmailMessage01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	m := newEmailMessage(t, db, nil)
	next := emailTestNow.Add(time.Minute)

	claimed, err := db.ClaimEmailMessage(m.Id, 0, next)
	st.Expect(t, err, nil)
	st.Expect(t, claimed, true)

	claimed, err = db.ClaimEmailMessage(m.Id, 0, next)
	st.Expect(t, err, nil)
	st.Expect(t, claimed, false)

	m = loadEmailMessage(t, db, m.Id)
	st.Expect(t, m.Attempts, 1)
	st.Expect(t, m.NextAttemptAt.Equal(next), true)
	st.Expect(t, m.Status, EmailQueued)

	// An email that is not queued is nobody's.
	done := newEmailMessage(t, db, func(m *EmailMessage) { m.Status = EmailSent })
	claimed, _ = db.ClaimEmailMessage(done.Id, 0, next)
	st.Expect(t, claimed, false)
}

//
// TestSetEmailMessageStatus01 - every move between two statuses that is allowed happens, and every other one does
// not. A move that does not happen leaves the error alone too.
//
func TestSetEmailMessageStatus01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	sent := func(id uint) error { return db.SetEmailMessageSent(id, "883953f4", emailTestNow) }
	retry := func(id uint) error { return db.SetEmailMessageRetry(id, "busy", emailTestNow.Add(time.Minute)) }
	failed := func(id uint) error { return db.SetEmailMessageFailed(id, "blocked") }
	delivered := func(id uint) error { return db.SetEmailMessageDelivered(id, emailTestNow) }
	bounced := func(id uint) error { return db.SetEmailMessageBounced(id, emailTestNow, "ana: gone") }

	for _, row := range []struct {
		name   string
		move   func(id uint) error
		from   string
		to     string
		reason string
	}{
		{"sent", sent, EmailQueued, EmailSent, ""},
		{"sent", sent, EmailDelivered, EmailDelivered, "old"},
		{"sent", sent, EmailBounced, EmailBounced, "old"},

		{"retry", retry, EmailQueued, EmailQueued, "busy"},
		{"retry", retry, EmailDelivered, EmailDelivered, "old"},
		{"retry", retry, EmailBounced, EmailBounced, "old"},

		{"failed", failed, EmailQueued, EmailFailed, "blocked"},
		{"failed", failed, EmailSent, EmailSent, "old"},
		{"failed", failed, EmailDelivered, EmailDelivered, "old"},
		{"failed", failed, EmailBounced, EmailBounced, "old"},

		{"delivered", delivered, EmailQueued, EmailDelivered, ""},
		{"delivered", delivered, EmailSent, EmailDelivered, ""},
		{"delivered", delivered, EmailFailed, EmailDelivered, ""},
		{"delivered", delivered, EmailBounced, EmailBounced, "old"},

		{"bounced", bounced, EmailQueued, EmailBounced, "ana: gone"},
		{"bounced", bounced, EmailSent, EmailBounced, "ana: gone"},
		{"bounced", bounced, EmailFailed, EmailBounced, "ana: gone"},
		{"bounced", bounced, EmailDelivered, EmailBounced, "ana: gone"},
	} {
		m := newEmailMessage(t, db, func(m *EmailMessage) { m.Status, m.Error = row.from, "old" })
		other := newEmailMessage(t, db, nil)
		st.Expect(t, row.move(m.Id), nil)

		if after := loadEmailMessage(t, db, m.Id); after.Status != row.to || after.Error != row.reason {
			t.Errorf("%s: %s becomes %s with the error %q", row.name, row.from, after.Status, after.Error)
		}

		expectEmailStatus(t, db, other.Id, EmailQueued, "")
	}
}

//
// TestSetEmailMessageSent01 - the id and the time of the provider are stored, also when a report was faster than
// its answer.
//
func TestSetEmailMessageSent01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	m := newEmailMessage(t, db, nil)
	st.Expect(t, db.SetEmailMessageDelivered(m.Id, emailTestNow.Add(2*time.Second)), nil)
	st.Expect(t, db.SetEmailMessageSent(m.Id, "883953f4", emailTestNow), nil)
	st.Expect(t, db.SetEmailMessageBounced(m.Id, emailTestNow.Add(3*time.Second), "ana: gone"), nil)

	m = loadEmailMessage(t, db, m.Id)
	st.Expect(t, m.ProviderMessageId, "883953f4")
	st.Expect(t, m.SentAt.Equal(emailTestNow), true)
	st.Expect(t, m.DeliveredAt.Equal(emailTestNow.Add(2*time.Second)), true)
	st.Expect(t, m.BouncedAt.Equal(emailTestNow.Add(3*time.Second)), true)
}

//
// TestGetReportedEmailMessage01 - the id of the provider comes first, then ours. A blank id of the provider does not
// find an email that was not sent yet.
//
func TestGetReportedEmailMessage01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	waiting := newEmailMessage(t, db, nil)
	sent := newEmailMessage(t, db, func(m *EmailMessage) { m.ProviderMessageId = "883953f4" })

	for _, row := range []struct {
		providerId string
		id         uint
		want       uint
	}{
		{"883953f4", 0, sent.Id},
		{"883953f4", waiting.Id, sent.Id},
		{"unknown", waiting.Id, waiting.Id},
		{"", waiting.Id, waiting.Id},
		{"", 0, 0},
		{"unknown", 0, 0},
		{"unknown", 999, 0},
	} {
		m, found, err := db.GetReportedEmailMessage(row.providerId, row.id)
		st.Expect(t, err, nil)
		st.Expect(t, found, row.want > 0)
		st.Expect(t, m.Id, row.want)
	}

	st.Assert(t, db.New().DropTable(&EmailMessage{}).Error, nil)
	_, found, err := db.GetReportedEmailMessage("883953f4", waiting.Id)
	st.Expect(t, found, false)
	st.Expect(t, err != nil, true)
}

/* End File */
