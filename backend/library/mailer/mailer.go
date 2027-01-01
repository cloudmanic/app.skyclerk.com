//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

// Package mailer sends email to the customers of a business. An email is a row in email_messages before it goes
// out, so it survives a restart and a mail provider that does not answer.
//
// The order is always the same: Prepare, then Queue inside the transaction that makes the change the email is
// about, and after the commit SendInBackground.
package mailer

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/checkmail"
	"app.skyclerk.com/backend/library/email"
	"app.skyclerk.com/backend/library/helpers"
	"app.skyclerk.com/backend/library/store/object"
	"app.skyclerk.com/backend/models"
	"app.skyclerk.com/backend/services"
)

// maxRecipients is how many addresses one email can have, To and CC together.
const maxRecipients = 20

// maxAttachmentBytes keeps an email below the 10 MB that the mail provider takes. In an email a file grows by a third.
const maxAttachmentBytes = 7 * 1024 * 1024

// maxFromName and maxReason are the longest sender name and the longest reason that are stored, in characters.
const (
	maxFromName = 100
	maxReason   = 500
)

// maxAttempts is how often an email is tried.
const maxAttempts = 5

// retryWaits is how long the next attempt waits after the first, the second, ... failed one.
var retryWaits = []time.Duration{time.Minute, 5 * time.Minute, 30 * time.Minute, 2 * time.Hour}

// maxPerRun is how many emails one run of the job sends. An email can take a minute when the provider does not
// answer, and the other jobs wait for this one.
const maxPerRun = 100

// The world outside. StandIn replaces these in a test.
var (
	sendMessage    = email.SendMessage
	uploadObject   = object.UploadObject
	downloadObject = object.DownloadObject
	clock          = time.Now
)

// inFlight holds the ids of the emails that are being sent now, so that the job does not start a second attempt
// while the first one still runs.
var inFlight sync.Map

// unsaved holds the acceptance of emails that went out while the database could not store it. Such a row still says
// "queued", and without this the next attempt would send the email again.
var unsaved sync.Map

// acceptance is what the provider said when it took an email, and when.
type acceptance struct {
	result email.Result
	at     time.Time
}

// ErrAlreadyQueued is returned by Queue when a message with the same DedupeKey exists.
var ErrAlreadyQueued = errors.New("this email is already queued")

// Draft is an email to a customer before it is stored.
type Draft struct {
	AccountId   uint
	Kind        string
	RelatedType string
	RelatedId   uint
	FromName    string // the name of the business
	ReplyTo     string
	To          []string
	CC          []string
	Subject     string
	HTML        string
	Attachments []string          // local file paths; the caller deletes them after Prepare
	Headers     map[string]string // optional extra mail headers
	DedupeKey   string            // optional; a second email with the same key is refused
}

// sendError says which email had a problem. Its text goes to the log, so it has no address in it. The cause behind
// it still has.
type sendError struct {
	id    uint
	cause error
}

// address finds everything that can be an email address in the words of a mail provider.
var address = regexp.MustCompile(`\S+@\S+`)

//
// Error returns the id of the email and the reason.
//
func (e *sendError) Error() string {
	return fmt.Sprintf("email message %d: %s", e.id, address.ReplaceAllString(e.cause.Error(), "(address)"))
}

//
// Unwrap returns the cause, so that email.IsPermanent can look at it.
//
func (e *sendError) Unwrap() error {
	return e.cause
}

//
// Prepare checks a draft and uploads its attachments. It writes nothing to the database. Uploading is slow, so call
// it before the transaction.
//
func Prepare(d Draft) (models.EmailMessage, error) {
	d = clean(d)
	problems := check(d)

	size, err := totalSize(d.Attachments)

	if err != nil {
		return models.EmailMessage{}, err
	}

	if size > maxAttachmentBytes {
		problems["attachments"] = "The attachments are too large to email."
	}

	if len(problems) > 0 {
		return models.EmailMessage{}, apperr.Invalid(problems)
	}

	headers, err := json.Marshal(d.Headers)

	if err != nil {
		return models.EmailMessage{}, err
	}

	files, err := upload(d)

	if err != nil {
		return models.EmailMessage{}, err
	}

	attachments, err := json.Marshal(files)

	if err != nil {
		return models.EmailMessage{}, err
	}

	m := models.EmailMessage{
		AccountId:     d.AccountId,
		Kind:          d.Kind,
		RelatedType:   d.RelatedType,
		RelatedId:     d.RelatedId,
		FromName:      d.FromName,
		ReplyTo:       d.ReplyTo,
		To:            strings.Join(d.To, ","),
		Cc:            strings.Join(d.CC, ","),
		Subject:       d.Subject,
		BodyHtml:      d.HTML,
		Attachments:   string(attachments),
		NoInternalBcc: true,
		Headers:       string(headers),
	}

	if d.DedupeKey != "" {
		m.DedupeKey = &d.DedupeKey
	}

	return m, nil
}

//
// clean removes what would break an email: spaces around an address, an address that is there twice, and a line
// break in a header, with which a name could add headers of its own.
//
func clean(d Draft) Draft {
	seen := map[string]bool{}

	d.To = uniqueAddresses(d.To, seen)
	d.CC = uniqueAddresses(d.CC, seen)
	d.ReplyTo = strings.TrimSpace(d.ReplyTo)
	d.Subject = oneLine(d.Subject)
	d.FromName = strings.TrimSpace(firstCharacters(oneLine(d.FromName), maxFromName))

	headers := map[string]string{}

	for name, value := range d.Headers {
		headers[oneLine(name)] = oneLine(value)
	}

	d.Headers = headers

	return d
}

//
// uniqueAddresses returns the addresses that are not in seen yet, whatever their letter case, and adds them to it.
// Blank ones are left out.
//
func uniqueAddresses(list []string, seen map[string]bool) []string {
	unique := []string{}

	for _, one := range list {
		one = strings.TrimSpace(one)
		key := strings.ToLower(one)

		if one == "" || seen[key] {
			continue
		}

		seen[key] = true
		unique = append(unique, one)
	}

	return unique
}

//
// oneLine replaces every line break with a space and removes the spaces at the ends.
//
func oneLine(text string) string {
	return strings.TrimSpace(strings.NewReplacer("\r\n", " ", "\r", " ", "\n", " ").Replace(text))
}

//
// firstCharacters cuts text that is too long, without cutting a letter such as é in half.
//
func firstCharacters(text string, limit int) string {
	characters := []rune(text)

	if len(characters) <= limit {
		return text
	}

	return string(characters[:limit])
}

//
// check returns what is wrong with a draft, by field.
//
func check(d Draft) map[string]string {
	problems := map[string]string{}

	if len(d.To)+len(d.CC) > maxRecipients {
		problems["to"] = fmt.Sprintf("An email can go to at most %d addresses.", maxRecipients)
	}

	checkAddresses(problems, "to", d.To)
	checkAddresses(problems, "cc", d.CC)

	if len(d.To) == 0 {
		problems["to"] = "Add at least one email address."
	}

	// Blank is fine here: replies then go to the support address.
	if d.ReplyTo != "" {
		checkAddresses(problems, "reply_to", []string{d.ReplyTo})
	}

	if d.Subject == "" {
		problems["subject"] = "The subject field is required."
	}

	return problems
}

//
// checkAddresses adds a problem for the first address of a field that is not valid.
//
func checkAddresses(problems map[string]string, field string, list []string) {
	for _, one := range list {
		if checkmail.ValidateFormat(one) != nil {
			problems[field] = one + " is not a valid email address."

			return
		}
	}
}

//
// totalSize returns the size of these files together.
//
func totalSize(paths []string) (int64, error) {
	total := int64(0)

	for _, path := range paths {
		info, err := os.Stat(path)

		if err != nil {
			return 0, err
		}

		total += info.Size()
	}

	return total, nil
}

//
// upload puts the attachments of a draft in the object store, so that they still exist at a later attempt. Each
// gets its own folder, because two of them can have the same name.
//
func upload(d Draft) ([]models.EmailAttachment, error) {
	files := []models.EmailAttachment{}

	for _, path := range d.Attachments {
		folder, err := helpers.GenerateRandomString(30)

		if err != nil {
			return nil, err
		}

		info, err := os.Stat(path)

		if err != nil {
			return nil, err
		}

		name := filepath.Base(path)
		objectPath := fmt.Sprintf("accounts/%d/email/%s/%s", d.AccountId, folder, name)

		if err := uploadObject(path, objectPath); err != nil {
			return nil, err
		}

		files = append(files, models.EmailAttachment{Name: name, ObjectPath: objectPath, Size: info.Size()})
	}

	return files, nil
}

//
// Queue stores a prepared message. Call it with the transaction that makes the change the email is about.
// It returns ErrAlreadyQueued, and the transaction can go on, when the DedupeKey is taken.
//
func Queue(tx models.Datastore, m *models.EmailMessage) error {
	// A transaction that is tried again brings the id of the row that was undone.
	m.Id = 0
	m.Status = models.EmailQueued
	m.NextAttemptAt = clock()

	err := tx.CreateEmailMessage(m)

	if models.IsDuplicateEmailMessage(err) {
		return ErrAlreadyQueued
	}

	return err
}

//
// SendInBackground sends a queued message at once, without making the caller wait. In tests it waits.
//
func SendInBackground(db models.Datastore, id uint) {
	// Only when it is due: the job can have been faster, and then the next attempt has to wait.
	now := clock()

	if flag.Lookup("test.v") != nil {
		deliver(db, id, &now)
		return
	}

	go deliver(db, id, &now)
}

//
// Deliver makes one attempt to send a queued message and stores the result. It does nothing when the message is not
// queued, or when it is being sent right now.
//
func Deliver(db models.Datastore, id uint) error {
	_, err := deliver(db, id, nil)

	return err
}

//
// RetryQueued sends every queued message whose time has come. It is a scheduled job.
//
func RetryQueued(db models.Datastore, now time.Time) (string, error) {
	ids, err := db.GetDueEmailMessageIds(now, maxPerRun)

	if err != nil {
		return "", err
	}

	sent, failed := 0, 0

	for _, id := range ids {
		done, err := deliver(db, id, &now)

		if err != nil {
			failed++
		} else if done {
			sent++
		}
	}

	if failed > 0 {
		return "", fmt.Errorf("sent %d, not sent %d", sent, failed)
	}

	return fmt.Sprintf("sent %d", sent), nil
}

//
// deliver makes one attempt and says whether the message went out. With dueAt it skips a message that has to wait
// longer than that. It logs why a message was not sent, so the callers do not have to.
//
func deliver(db models.Datastore, id uint, dueAt *time.Time) (sent bool, err error) {
	if _, busy := inFlight.LoadOrStore(id, true); busy {
		return false, nil
	}

	defer inFlight.Delete(id)

	defer func() {
		// It can run in its own goroutine, where a panic would stop the server.
		if problem := recover(); problem != nil {
			sent, err = false, fmt.Errorf("panic: %v", problem)
		}

		if err != nil {
			err = &sendError{id: id, cause: err}
			services.Info(err)
		}
	}()

	m, found, err := db.GetEmailMessageById(id)

	if err != nil {
		return false, err
	}

	if !found || m.Status != models.EmailQueued || (dueAt != nil && m.NextAttemptAt.After(*dueAt)) {
		return false, nil
	}

	if earlier, ok := unsaved.Load(id); ok {
		return true, saveSent(db, id, earlier.(acceptance))
	}

	// The server stopped during the last attempt, so nobody wrote down how it ended.
	if m.Attempts >= maxAttempts {
		reason := "Sending stopped in the middle of the last attempt."

		if err := db.SetEmailMessageFailed(id, reason); err != nil {
			return false, err
		}

		return false, errors.New(reason)
	}

	// The attempt counts before it is made, so that a crash counts too.
	claimed, err := db.ClaimEmailMessage(id, m.Attempts, clock().Add(retryWait(m.Attempts+1)))

	if err != nil || !claimed {
		return false, err
	}

	result, err := attempt(m)

	if err != nil {
		return false, saveFailure(db, m, err)
	}

	return true, saveSent(db, id, acceptance{result: result, at: clock()})
}

//
// retryWait returns how long the next attempt waits after this many.
//
func retryWait(attempts int) time.Duration {
	return retryWaits[min(attempts, len(retryWaits))-1]
}

//
// attempt gets the attachments and gives the message to the mail provider.
//
func attempt(m models.EmailMessage) (email.Result, error) {
	headers := map[string]string{}

	if err := json.Unmarshal([]byte(m.Headers), &headers); err != nil {
		return email.Result{}, err
	}

	paths, err := download(m)
	defer remove(paths)

	if err != nil {
		return email.Result{}, err
	}

	return sendMessage(email.Message{
		To:            models.SplitEmailAddresses(m.To),
		CC:            models.SplitEmailAddresses(m.Cc),
		FromName:      m.FromName,
		ReplyTo:       m.ReplyTo,
		Subject:       m.Subject,
		HTML:          m.BodyHtml,
		Attachments:   paths,
		NoInternalBCC: m.NoInternalBcc,
		Headers:       headers,
		Metadata:      map[string]string{"email_message_id": strconv.FormatUint(uint64(m.Id), 10)},
	})
}

//
// download gets the attachments from the object store. After an error it also returns the files it already has, so
// that they can be removed.
//
func download(m models.EmailMessage) ([]string, error) {
	files := []models.EmailAttachment{}
	paths := []string{}

	if err := json.Unmarshal([]byte(m.Attachments), &files); err != nil {
		return paths, err
	}

	for _, file := range files {
		path, err := downloadObject(file.ObjectPath)

		if err != nil {
			return paths, err
		}

		paths = append(paths, path)
	}

	return paths, nil
}

//
// remove deletes downloaded files, and the folder that each of them had for itself.
//
func remove(paths []string) {
	for _, path := range paths {
		os.Remove(path)
		os.Remove(filepath.Dir(path)) // does nothing when something else is in it
	}
}

//
// saveSent stores that the provider accepted a message. When that fails, the next attempt stores it. A message that
// left out a blocked recipient counts as bounced, because nobody reports it later.
//
func saveSent(db models.Datastore, id uint, a acceptance) error {
	err := db.Transaction(func(tx models.Datastore) error {
		err := tx.SetEmailMessageSent(id, a.result.ProviderMessageID, a.at)

		if err != nil || len(a.result.Blocked) == 0 {
			return err
		}

		return tx.SetEmailMessageBounced(id, a.at, strings.Join(a.result.Blocked, ", ")+": blocked by the mail provider")
	})

	if err != nil {
		unsaved.Store(id, a)

		return fmt.Errorf("it was sent, but that was not stored: %w", err)
	}

	unsaved.Delete(id)

	return nil
}

//
// saveFailure stores why an attempt failed, and whether there is a next one. m is the message from before the
// attempt. It returns the cause.
//
func saveFailure(db models.Datastore, m models.EmailMessage, cause error) error {
	reason := firstCharacters(cause.Error(), maxReason)
	attempts := m.Attempts + 1

	var err error

	if email.IsPermanent(cause) || attempts >= maxAttempts {
		err = db.SetEmailMessageFailed(m.Id, reason)
	} else {
		err = db.SetEmailMessageRetry(m.Id, reason, clock().Add(retryWait(attempts)))
	}

	return errors.Join(cause, err)
}

/* End File */
