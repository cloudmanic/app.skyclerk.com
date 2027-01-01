//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package mailer

import (
	"bytes"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/email"
	"app.skyclerk.com/backend/models"
)

// testNow is the moment at which these tests start.
var testNow = time.Date(2027, 3, 2, 17, 0, 0, 0, time.UTC)

// mailerTest is a database, a stand-in for the world outside and a clock that the test moves.
type mailerTest struct {
	t    *testing.T
	db   *models.DB
	mail *StandIn
	now  time.Time
}

//
// newMailerTest starts a test at testNow.
//
func newMailerTest(t *testing.T) *mailerTest {
	db, dbName, _ := models.NewTestDB("")
	s := &mailerTest{t: t, db: db, mail: UseStandIn(t), now: testNow}

	clock = func() time.Time { return s.now }

	t.Cleanup(func() {
		clock = time.Now
		unsaved.Clear()
		models.TestingTearDown(db, dbName)
	})

	return s
}

//
// draft returns an invoice email of Hilltop Studio with a PDF.
//
func (s *mailerTest) draft() Draft {
	return Draft{
		AccountId:   33,
		Kind:        "invoice",
		RelatedType: "invoice",
		RelatedId:   412,
		FromName:    "Hilltop Studio",
		ReplyTo:     "hello@hilltop.example",
		To:          []string{"ana@acme.example", "billing@acme.example"},
		CC:          []string{"ben@acme.example"},
		Subject:     "Invoice HS-0042 from Hilltop Studio",
		HTML:        "<p>Here is your invoice.</p>",
		Attachments: []string{s.file("Invoice-HS-0042.pdf", "the invoice")},
		Headers:     map[string]string{"List-Unsubscribe": "<https://app.skyclerk.com/stop>"},
	}
}

//
// file writes a file and returns its path.
//
func (s *mailerTest) file(name string, content string) string {
	path := filepath.Join(s.t.TempDir(), name)
	st.Assert(s.t, os.WriteFile(path, []byte(content), 0644), nil)

	return path
}

//
// queue prepares and queues a draft and returns the id of the email.
//
func (s *mailerTest) queue(d Draft) uint {
	m, err := Prepare(d)
	st.Assert(s.t, err, nil)
	st.Assert(s.t, Queue(s.db, &m), nil)

	return m.Id
}

//
// load reads an email.
//
func (s *mailerTest) load(id uint) models.EmailMessage {
	m, found, err := s.db.GetEmailMessageById(id)
	st.Assert(s.t, err, nil)
	st.Assert(s.t, found, true)

	return m
}

//
// expect checks the status, the number of attempts and the error of an email.
//
func (s *mailerTest) expect(id uint, status string, attempts int, problem string) {
	s.t.Helper()

	if m := s.load(id); m.Status != status || m.Attempts != attempts || m.Error != problem {
		s.t.Errorf("email %d is %s after %d attempts with the error %q", id, m.Status, m.Attempts, m.Error)
	}
}

//
// refuse makes the provider answer with this error.
//
func (s *mailerTest) refuse(err error) {
	s.mail.Answer(func(email.Message) error { return err })
}

//
// TestPrepare01 - each thing that is wrong has its own message, and nothing is uploaded or stored.
//
func TestPrepare01(t *testing.T) {
	s := newMailerTest(t)

	many := []string{}

	for i := 0; i < 20; i++ {
		many = append(many, fmt.Sprintf("person%d@acme.example", i))
	}

	for _, row := range []struct {
		change func(d *Draft)
		want   map[string]string
	}{
		{func(d *Draft) { d.To = nil }, map[string]string{"to": "Add at least one email address."}},
		{func(d *Draft) { d.To = []string{" ", ""} }, map[string]string{"to": "Add at least one email address."}},
		{func(d *Draft) { d.To = []string{"ana@acme.example", "ana@"} }, map[string]string{"to": "ana@ is not a valid email address."}},
		{func(d *Draft) { d.To = []string{"ana@acme.example,bo@acme.example"} }, map[string]string{"to": "ana@acme.example,bo@acme.example is not a valid email address."}},
		{func(d *Draft) { d.To = []string{"ana@acme.example\r\nBcc: bo@acme.example"} }, map[string]string{"to": "ana@acme.example\r\nBcc: bo@acme.example is not a valid email address."}},
		{func(d *Draft) { d.CC = []string{"ben"} }, map[string]string{"cc": "ben is not a valid email address."}},
		{func(d *Draft) { d.To = many; d.CC = []string{"ben@acme.example"} }, map[string]string{"to": "An email can go to at most 20 addresses."}},
		{func(d *Draft) { d.ReplyTo = "hello" }, map[string]string{"reply_to": "hello is not a valid email address."}},
		{func(d *Draft) { d.Subject = " \r\n " }, map[string]string{"subject": "The subject field is required."}},
		{func(d *Draft) {
			d.Attachments = []string{s.file("a.pdf", strings.Repeat("a", maxAttachmentBytes)), s.file("b.pdf", "b")}
		}, map[string]string{"attachments": "The attachments are too large to email."}},
		{func(d *Draft) { d.To, d.CC, d.ReplyTo, d.Subject = nil, []string{"x"}, "y", "" }, map[string]string{
			"to":       "Add at least one email address.",
			"cc":       "x is not a valid email address.",
			"reply_to": "y is not a valid email address.",
			"subject":  "The subject field is required.",
		}},
	} {
		d := s.draft()
		row.change(&d)
		m, err := Prepare(d)

		var refusal *apperr.Error
		st.Assert(t, errors.As(err, &refusal), true)
		st.Expect(t, refusal.Status, 400)
		st.Expect(t, refusal.Code, "validation_failed")
		st.Expect(t, refusal.Fields, row.want)
		st.Expect(t, m, models.EmailMessage{})
	}

	st.Expect(t, len(s.mail.Objects()), 0)

	count := 0
	st.Expect(t, s.db.New().Model(&models.EmailMessage{}).Count(&count).Error, nil)
	st.Expect(t, count, 0)
}

//
// TestPrepare02 - what is on the edge passes: 20 addresses, 7 MB, no reply address and no attachment.
//
func TestPrepare02(t *testing.T) {
	s := newMailerTest(t)
	d := s.draft()
	d.To, d.CC, d.ReplyTo, d.Headers = nil, nil, "", nil
	d.Attachments = []string{s.file("a.pdf", strings.Repeat("a", maxAttachmentBytes))}

	for i := 0; i < 20; i++ {
		d.To = append(d.To, fmt.Sprintf("person%d@acme.example", i))
	}

	// The same person again does not count.
	d.CC = []string{"PERSON1@acme.example"}

	m, err := Prepare(d)
	st.Assert(t, err, nil)
	st.Expect(t, len(models.SplitEmailAddresses(m.To)), 20)
	st.Expect(t, m.Cc, "")
	st.Expect(t, m.ReplyTo, "")
	st.Expect(t, m.Headers, "{}")
	st.Expect(t, m.DedupeKey == nil, true)

	d.Attachments = nil
	m, err = Prepare(d)
	st.Assert(t, err, nil)
	st.Expect(t, m.Attachments, "[]")
}

//
// TestPrepare03 - double addresses go, and a line break in a header becomes a space.
//
func TestPrepare03(t *testing.T) {
	s := newMailerTest(t)
	d := s.draft()
	d.To = []string{" Ana@acme.example ", "ana@ACME.example", "billing@acme.example"}
	d.CC = []string{"ANA@acme.example", "ben@acme.example", "ben@acme.example"}
	d.ReplyTo = " hello@hilltop.example "
	d.Subject = " Invoice\r\nBcc: evil@example.com\nX: 1\r2 "
	d.FromName = "Hilltop\nStudio " + strings.Repeat("é", 200)
	d.Headers = map[string]string{"X-One\r\n": "a\r\nBcc: evil@example.com"}
	d.DedupeKey = "payment:812:receipt"

	m, err := Prepare(d)
	st.Assert(t, err, nil)
	st.Expect(t, m.To, "Ana@acme.example,billing@acme.example")
	st.Expect(t, m.Cc, "ben@acme.example")
	st.Expect(t, m.ReplyTo, "hello@hilltop.example")
	st.Expect(t, m.Subject, "Invoice Bcc: evil@example.com X: 1 2")
	st.Expect(t, m.FromName, "Hilltop Studio "+strings.Repeat("é", 85))
	st.Expect(t, m.Headers, `{"X-One":"a Bcc: evil@example.com"}`)
	st.Expect(t, *m.DedupeKey, "payment:812:receipt")
	st.Expect(t, m.NoInternalBcc, true)
}

//
// TestPrepare04 - each attachment is in the folder of the business under its own random name, so two with the same
// name both stay. The files of the caller stay too.
//
func TestPrepare04(t *testing.T) {
	s := newMailerTest(t)
	d := s.draft()
	d.Attachments = []string{s.file("hours.pdf", "one"), s.file("hours.pdf", "three")}

	id := s.queue(d)
	objects := s.mail.Objects()
	st.Assert(t, len(objects), 2)

	for path := range objects {
		parts := strings.Split(path, "/")
		st.Assert(t, len(parts), 5)
		st.Expect(t, strings.Join(parts[:3], "/"), "accounts/33/email")
		st.Expect(t, len(parts[3]), 30)
		st.Expect(t, parts[4], "hours.pdf")
	}

	st.Expect(t, strings.Count(s.load(id).Attachments, `"size":3}`), 1)
	st.Expect(t, strings.Count(s.load(id).Attachments, `"size":5}`), 1)

	for _, path := range d.Attachments {
		_, err := os.Stat(path)
		st.Expect(t, err, nil)
	}
}

//
// TestPrepare05 - a file that is not there and an upload that fails are faults of the server, not of the form.
//
func TestPrepare05(t *testing.T) {
	s := newMailerTest(t)
	d := s.draft()
	d.Attachments = []string{"/no/such/file.pdf"}

	_, err := Prepare(d)
	st.Expect(t, errors.Is(err, os.ErrNotExist), true)

	uploadObject = func(string, string) error { return errors.New("the store is down") }
	_, err = Prepare(s.draft())
	st.Expect(t, err.Error(), "the store is down")
}

//
// TestQueue01 - an email belongs to the transaction: when that fails there is no row, and the same message can be
// queued again.
//
func TestQueue01(t *testing.T) {
	s := newMailerTest(t)
	m, err := Prepare(s.draft())
	st.Assert(t, err, nil)

	stop := errors.New("the invoice is already paid")

	err = s.db.Transaction(func(tx models.Datastore) error {
		st.Expect(t, Queue(tx, &m), nil)
		st.Expect(t, m.Id > 0, true)

		return stop
	})

	st.Expect(t, err, stop)
	_, found, _ := s.db.GetEmailMessageById(m.Id)
	st.Expect(t, found, false)

	// Another email has the id of the undone row now.
	other := s.queue(s.draft())
	st.Expect(t, other, m.Id)

	err = s.db.Transaction(func(tx models.Datastore) error { return Queue(tx, &m) })
	st.Expect(t, err, nil)
	st.Expect(t, m.Id != other, true)
	s.expect(m.Id, models.EmailQueued, 0, "")
	st.Expect(t, s.load(m.Id).NextAttemptAt.Equal(testNow), true)
	st.Expect(t, len(s.mail.Sent()), 0)
}

//
// TestQueue02 - a second email with the same key is refused, and the rest of its transaction is still saved.
//
func TestQueue02(t *testing.T) {
	s := newMailerTest(t)
	d := s.draft()
	s.queue(d)
	s.queue(d)

	d.DedupeKey = "payment:812:receipt"
	s.queue(d)

	again, err := Prepare(d)
	st.Assert(t, err, nil)

	err = s.db.Transaction(func(tx models.Datastore) error {
		st.Expect(t, tx.New().Create(&models.Label{AccountId: 33, Name: "Before"}).Error, nil)
		st.Expect(t, Queue(tx, &again), ErrAlreadyQueued)
		st.Expect(t, tx.New().Create(&models.Label{AccountId: 33, Name: "After"}).Error, nil)

		return nil
	})

	st.Expect(t, err, nil)
	st.Expect(t, len(s.db.GetLabelsByAccount(33)), 2)

	// The caller may still try to send it, and then nothing happens.
	st.Expect(t, again.Id, uint(0))
	SendInBackground(s.db, again.Id)
	st.Expect(t, len(s.mail.Sent()), 0)

	count := 0
	st.Expect(t, s.db.New().Model(&models.EmailMessage{}).Count(&count).Error, nil)
	st.Expect(t, count, 3)
}

//
// TestQueue03 - any other fault of the database is not "already queued".
//
func TestQueue03(t *testing.T) {
	s := newMailerTest(t)
	m, err := Prepare(s.draft())
	st.Assert(t, err, nil)
	st.Assert(t, s.db.New().DropTable(&models.EmailMessage{}).Error, nil)

	err = Queue(s.db, &m)
	st.Expect(t, err != nil, true)
	st.Expect(t, err == ErrAlreadyQueued, false)
}

//
// TestDeliver01 - the message that goes out has everything that was stored, and the downloaded file is gone after it.
//
func TestDeliver01(t *testing.T) {
	s := newMailerTest(t)
	id := s.queue(s.draft())
	s.now = testNow.Add(2 * time.Second)

	st.Expect(t, Deliver(s.db, id), nil)

	sent := s.mail.Sent()
	st.Assert(t, len(sent), 1)
	paths := sent[0].Attachments
	sent[0].Attachments = nil

	st.Expect(t, sent[0].Message, email.Message{
		To:            []string{"ana@acme.example", "billing@acme.example"},
		CC:            []string{"ben@acme.example"},
		FromName:      "Hilltop Studio",
		ReplyTo:       "hello@hilltop.example",
		Subject:       "Invoice HS-0042 from Hilltop Studio",
		HTML:          "<p>Here is your invoice.</p>",
		NoInternalBCC: true,
		Headers:       map[string]string{"List-Unsubscribe": "<https://app.skyclerk.com/stop>"},
		Metadata:      map[string]string{"email_message_id": fmt.Sprint(id)},
	})
	st.Expect(t, sent[0].Files, map[string]string{"Invoice-HS-0042.pdf": "the invoice"})

	st.Assert(t, len(paths), 1)
	_, err := os.Stat(filepath.Dir(paths[0]))
	st.Expect(t, os.IsNotExist(err), true)

	s.expect(id, models.EmailSent, 1, "")
	st.Expect(t, s.load(id).ProviderMessageId, "provider-1")
	st.Expect(t, s.load(id).SentAt.Equal(s.now), true)
}

//
// TestDeliver02 - four failures keep the message in the queue, each time with a longer wait, and the fifth ends it.
//
func TestDeliver02(t *testing.T) {
	s := newMailerTest(t)
	id := s.queue(s.draft())
	s.refuse(errors.New("connection refused"))

	for i, wait := range []time.Duration{time.Minute, 5 * time.Minute, 30 * time.Minute, 2 * time.Hour} {
		s.now = s.now.Add(3 * time.Hour)
		err := Deliver(s.db, id)
		st.Expect(t, err.Error(), fmt.Sprintf("email message %d: connection refused", id))
		s.expect(id, models.EmailQueued, i+1, "connection refused")
		st.Expect(t, s.load(id).NextAttemptAt.Equal(s.now.Add(wait)), true)
	}

	st.Expect(t, Deliver(s.db, id) != nil, true)
	s.expect(id, models.EmailFailed, 5, "connection refused")

	// Nobody tries a sixth time, also when the provider is back.
	s.refuse(nil)
	st.Expect(t, Deliver(s.db, id), nil)
	s.expect(id, models.EmailFailed, 5, "connection refused")
	st.Expect(t, len(s.mail.Sent()), 0)
}

//
// TestDeliver03 - a message that the provider refuses for good has one attempt, and the caller can see that.
//
func TestDeliver03(t *testing.T) {
	s := newMailerTest(t)
	id := s.queue(s.draft())
	s.refuse(&email.ProviderError{Code: 406, Message: "This address is inactive."})

	st.Expect(t, email.IsPermanent(Deliver(s.db, id)), true)
	s.expect(id, models.EmailFailed, 1, "This address is inactive. (code 406)")
}

//
// TestDeliver04 - a message that went out after a failure has no error any more.
//
func TestDeliver04(t *testing.T) {
	s := newMailerTest(t)
	id := s.queue(s.draft())

	s.refuse(errors.New(strings.Repeat("é", 2000)))
	Deliver(s.db, id)
	s.expect(id, models.EmailQueued, 1, strings.Repeat("é", 500))

	s.refuse(nil)
	st.Expect(t, Deliver(s.db, id), nil)
	s.expect(id, models.EmailSent, 2, "")
}

//
// TestDeliver05 - two calls at the same moment send once, and so do many.
//
func TestDeliver05(t *testing.T) {
	s := newMailerTest(t)
	id := s.queue(s.draft())

	started, goOn := make(chan bool), make(chan bool)

	s.mail.Answer(func(email.Message) error {
		started <- true
		<-goOn

		return nil
	})

	first := make(chan error)
	go func() { first <- Deliver(s.db, id) }()
	<-started

	// The first one is talking to the provider now.
	st.Expect(t, Deliver(s.db, id), nil)
	SendInBackground(s.db, id)
	detail, err := RetryQueued(s.db, testNow.Add(time.Hour))
	st.Expect(t, err, nil)
	st.Expect(t, detail, "sent 0")

	goOn <- true
	st.Expect(t, <-first, nil)
	st.Expect(t, len(s.mail.Sent()), 1)
	s.expect(id, models.EmailSent, 1, "")

	s.mail.Answer(nil)
	id = s.queue(s.draft())
	everybody := sync.WaitGroup{}

	for i := 0; i < 20; i++ {
		everybody.Go(func() { Deliver(s.db, id) })
	}

	everybody.Wait()
	st.Expect(t, len(s.mail.Sent()), 2)
	s.expect(id, models.EmailSent, 1, "")
}

//
// TestDeliver06 - a message that is not queued, or not there, is not sent.
//
func TestDeliver06(t *testing.T) {
	s := newMailerTest(t)

	for _, status := range []string{models.EmailSent, models.EmailFailed, models.EmailDelivered, models.EmailBounced} {
		id := s.queue(s.draft())
		st.Assert(t, s.db.New().Model(&models.EmailMessage{}).Where("id = ?", id).Update("status", status).Error, nil)
		st.Expect(t, Deliver(s.db, id), nil)
		s.expect(id, status, 0, "")
	}

	st.Expect(t, Deliver(s.db, 999), nil)
	st.Expect(t, len(s.mail.Sent()), 0)
}

//
// TestDeliver07 - the attempt is counted before it is made, so a crash in the middle counts, and the next attempt
// waits. After a crash in the last one nobody tries again.
//
func TestDeliver07(t *testing.T) {
	s := newMailerTest(t)
	id := s.queue(s.draft())

	s.mail.Answer(func(email.Message) error {
		s.expect(id, models.EmailQueued, 1, "")
		panic("out of memory")
	})

	st.Expect(t, Deliver(s.db, id).Error(), fmt.Sprintf("email message %d: panic: out of memory", id))
	s.expect(id, models.EmailQueued, 1, "")
	st.Expect(t, s.load(id).NextAttemptAt.Equal(testNow.Add(time.Minute)), true)

	s.refuse(nil)
	st.Assert(t, s.db.New().Model(&models.EmailMessage{}).Where("id = ?", id).Update("attempts", 5).Error, nil)
	st.Expect(t, Deliver(s.db, id) != nil, true)
	s.expect(id, models.EmailFailed, 5, "Sending stopped in the middle of the last attempt.")
	st.Expect(t, len(s.mail.Sent()), 0)
}

//
// TestDeliver08 - when the database cannot store that an email went out, the next attempt stores it and does not
// send the email again.
//
func TestDeliver08(t *testing.T) {
	s := newMailerTest(t)
	id := s.queue(s.draft())
	st.Assert(t, s.db.New().Exec("CREATE TRIGGER busy BEFORE UPDATE OF sent_at ON email_messages BEGIN SELECT RAISE(ABORT, 'busy'); END").Error, nil)

	st.Expect(t, Deliver(s.db, id).Error(), fmt.Sprintf("email message %d: it was sent, but that was not stored: busy", id))
	st.Expect(t, len(s.mail.Sent()), 1)
	s.expect(id, models.EmailQueued, 1, "")

	s.now = testNow.Add(time.Hour)
	_, err := RetryQueued(s.db, s.now)
	st.Expect(t, err.Error(), "sent 0, not sent 1")

	st.Assert(t, s.db.New().Exec("DROP TRIGGER busy").Error, nil)
	detail, err := RetryQueued(s.db, s.now)
	st.Expect(t, err, nil)
	st.Expect(t, detail, "sent 1")

	st.Expect(t, len(s.mail.Sent()), 1)
	s.expect(id, models.EmailSent, 1, "")
	st.Expect(t, s.load(id).ProviderMessageId, "provider-1")
	st.Expect(t, s.load(id).SentAt.Equal(testNow), true)
}

//
// TestDeliver09 - a report that comes while the answer of the provider is still on its way stands, whatever that
// answer is. When the answer is lost, the report also stops the next attempt.
//
func TestDeliver09(t *testing.T) {
	s := newMailerTest(t)

	id := s.queue(s.draft())
	s.mail.Answer(func(email.Message) error { return s.db.SetEmailMessageDelivered(id, testNow) })
	st.Expect(t, Deliver(s.db, id), nil)
	s.expect(id, models.EmailDelivered, 1, "")
	st.Expect(t, s.load(id).ProviderMessageId, "provider-1")

	lost := s.queue(s.draft())
	s.mail.Answer(func(email.Message) error {
		s.db.SetEmailMessageDelivered(lost, testNow)

		return errors.New("timeout")
	})
	st.Expect(t, Deliver(s.db, lost) != nil, true)
	s.expect(lost, models.EmailDelivered, 1, "")

	s.refuse(nil)
	RetryQueued(s.db, testNow.Add(time.Hour))
	st.Expect(t, len(s.mail.Sent()), 1)
}

//
// TestDeliver10 - an attachment that cannot be fetched is a failed attempt like any other, and nothing goes out
// without it. The one that was fetched before it is removed.
//
func TestDeliver10(t *testing.T) {
	s := newMailerTest(t)
	d := s.draft()
	d.Attachments = append(d.Attachments, s.file("hours.pdf", "the hours"))
	id := s.queue(d)

	fetched := []string{}
	downloadObject = func(objectPath string) (string, error) {
		if strings.HasSuffix(objectPath, "hours.pdf") {
			return "", errors.New("the store is down")
		}

		path, err := s.mail.download(objectPath)
		fetched = append(fetched, path)

		return path, err
	}

	st.Expect(t, Deliver(s.db, id) != nil, true)
	s.expect(id, models.EmailQueued, 1, "the store is down")
	st.Expect(t, len(s.mail.Sent()), 0)

	st.Assert(t, len(fetched), 1)
	_, err := os.Stat(fetched[0])
	st.Expect(t, os.IsNotExist(err), true)
}

//
// TestDeliver11 - the log has the id and the reason, and no address, subject or text of the email. The row has
// the whole reason.
//
func TestDeliver11(t *testing.T) {
	s := newMailerTest(t)
	id := s.queue(s.draft())
	reason := `Found inactive addresses: ana@acme.example, <billing@acme.example>. Fix "ben@acme.example"`
	s.refuse(&email.ProviderError{Code: 406, Message: reason})

	lines := bytes.Buffer{}
	log.SetOutput(&lines)
	defer log.SetOutput(os.Stderr)

	err := Deliver(s.db, id)
	s.expect(id, models.EmailFailed, 1, reason+" (code 406)")

	for _, text := range []string{lines.String(), err.Error()} {
		st.Expect(t, strings.Contains(text, fmt.Sprintf("email message %d: Found inactive addresses: (address)", id)), true)
		st.Expect(t, strings.Contains(text, "code 406"), true)

		for _, secret := range []string{"@", "acme", "HS-0042", "Here is"} {
			st.Expect(t, strings.Contains(text, secret), false)
		}
	}
}

//
// TestDeliver12 - when one of several recipients is blocked, the others get the email once and the row names the one
// that did not. A delivery to the others does not hide that. When all are blocked the email failed.
//
func TestDeliver12(t *testing.T) {
	s := newMailerTest(t)
	s.mail.Block("billing@acme.example", "ben@acme.example")

	id := s.queue(s.draft())
	st.Expect(t, Deliver(s.db, id), nil)
	s.expect(id, models.EmailBounced, 1, "billing@acme.example, ben@acme.example: blocked by the mail provider")
	st.Expect(t, s.load(id).ProviderMessageId, "provider-1")
	st.Expect(t, s.load(id).SentAt.Equal(testNow), true)
	st.Expect(t, s.load(id).BouncedAt.Equal(testNow), true)

	st.Expect(t, s.db.SetEmailMessageDelivered(id, testNow), nil)
	RetryQueued(s.db, testNow.Add(24*time.Hour))
	s.expect(id, models.EmailBounced, 1, "billing@acme.example, ben@acme.example: blocked by the mail provider")
	st.Expect(t, len(s.mail.Sent()), 1)

	d := s.draft()
	d.To, d.CC = []string{"billing@acme.example"}, nil
	id = s.queue(d)
	st.Expect(t, Deliver(s.db, id) != nil, true)
	s.expect(id, models.EmailFailed, 1, "Found inactive addresses: billing@acme.example (code 406)")
}

//
// TestDeliver13 - when the database cannot store who was blocked, nothing of the answer is stored, and the next
// attempt stores all of it.
//
func TestDeliver13(t *testing.T) {
	s := newMailerTest(t)
	s.mail.Block("ben@acme.example")
	id := s.queue(s.draft())
	st.Assert(t, s.db.New().Exec("CREATE TRIGGER busy BEFORE UPDATE OF bounced_at ON email_messages BEGIN SELECT RAISE(ABORT, 'busy'); END").Error, nil)

	st.Expect(t, Deliver(s.db, id) != nil, true)
	s.expect(id, models.EmailQueued, 1, "")

	st.Assert(t, s.db.New().Exec("DROP TRIGGER busy").Error, nil)
	st.Expect(t, Deliver(s.db, id), nil)
	s.expect(id, models.EmailBounced, 1, "ben@acme.example: blocked by the mail provider")
	st.Expect(t, len(s.mail.Sent()), 1)
}

//
// TestSendInBackground01 - a message goes out at once, but not when the job was faster and it has to wait now.
//
func TestSendInBackground01(t *testing.T) {
	s := newMailerTest(t)
	id := s.queue(s.draft())
	SendInBackground(s.db, id)
	s.expect(id, models.EmailSent, 1, "")

	id = s.queue(s.draft())
	s.refuse(errors.New("timeout"))
	RetryQueued(s.db, testNow)

	s.refuse(nil)
	SendInBackground(s.db, id)
	s.expect(id, models.EmailQueued, 1, "timeout")
	st.Expect(t, len(s.mail.Sent()), 1)
}

//
// TestRetryQueued01 - what is due is sent, the rest waits for its time, and one that fails does not stop the others.
//
func TestRetryQueued01(t *testing.T) {
	s := newMailerTest(t)

	bad := s.draft()
	bad.Subject = "Bad"
	failing := s.queue(bad)
	good := s.queue(s.draft())

	s.now = testNow.Add(time.Minute)
	later := s.queue(s.draft())

	s.mail.Answer(func(m email.Message) error {
		if m.Subject == "Bad" {
			return errors.New("timeout")
		}

		return nil
	})

	detail, err := RetryQueued(s.db, testNow.Add(59*time.Second))
	st.Expect(t, detail, "")
	st.Expect(t, err.Error(), "sent 1, not sent 1")
	s.expect(failing, models.EmailQueued, 1, "timeout")
	s.expect(good, models.EmailSent, 1, "")
	s.expect(later, models.EmailQueued, 0, "")

	detail, err = RetryQueued(s.db, testNow.Add(time.Minute))
	st.Expect(t, err, nil)
	st.Expect(t, detail, "sent 1")
	s.expect(failing, models.EmailQueued, 1, "timeout")
	s.expect(later, models.EmailSent, 1, "")

	// The attempt at 17:01 failed, so the next one is at 17:02.
	s.mail.Answer(nil)
	detail, err = RetryQueued(s.db, testNow.Add(2*time.Minute))
	st.Expect(t, err, nil)
	st.Expect(t, detail, "sent 1")
	s.expect(failing, models.EmailSent, 2, "")

	detail, err = RetryQueued(s.db, testNow.Add(24*time.Hour))
	st.Expect(t, err, nil)
	st.Expect(t, detail, "sent 0")
	st.Expect(t, len(s.mail.Sent()), 3)
}

//
// TestRetryQueued02 - a database that does not answer is an error of the job.
//
func TestRetryQueued02(t *testing.T) {
	s := newMailerTest(t)
	st.Assert(t, s.db.New().DropTable(&models.EmailMessage{}).Error, nil)

	_, err := RetryQueued(s.db, testNow)
	st.Expect(t, err != nil, true)
}

/* End File */
