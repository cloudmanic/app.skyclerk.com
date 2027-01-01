//
// Date: 2019-07-02
// Author: Spicer Matthews (spicer@skyclerk.com)
// Last Modified by: Spicer Matthews
// Copyright: 2019 Cloudmanic Labs, LLC. All rights reserved.
//

package email

import (
	"encoding/base64"
	"errors"
	"flag"
	"fmt"
	"mime"
	"net/http"
	"net/mail"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/keighl/postmark"
	"gopkg.in/gomail.v2"
	"gopkg.in/mailgun/mailgun-go.v1"

	"app.skyclerk.com/backend/library/files"
	"app.skyclerk.com/backend/library/html2text"
	"app.skyclerk.com/backend/services"
)

// init sets default environment variables for email functionality during tests
func init() {
	// Only set defaults during tests
	if flag.Lookup("test.v") != nil {
		setDefaultIfEmpty("POSTMARK_SERVER_KEY", "test-postmark-server-key")
		setDefaultIfEmpty("POSTMARK_ACCOUNT_KEY", "test-postmark-account-key")
		setDefaultIfEmpty("MAILGUN_DOMAIN", "test.example.com")
		setDefaultIfEmpty("MAILGUN_API_KEY", "test-mailgun-key")
		setDefaultIfEmpty("MAIL_DRIVER", "postmark")
		setDefaultIfEmpty("MAIL_HOST", "localhost")
		setDefaultIfEmpty("MAIL_PORT", "1025")
		setDefaultIfEmpty("MAIL_USERNAME", "test")
		setDefaultIfEmpty("MAIL_PASSWORD", "test")
	}
}

// setDefaultIfEmpty sets an environment variable to a default value if it's not already set
func setDefaultIfEmpty(key, defaultValue string) {
	if os.Getenv(key) == "" {
		os.Setenv(key, defaultValue)
	}
}

// The sender address never changes, because a mail provider only takes addresses of a domain that Skyclerk has
// confirmed. The name belongs to each message.
const (
	defaultFromName = "Skyclerk"
	fromEmail       = "help@skyclerk.com"
	bccEmail        = "bcc@skyclerk.com"
)

// sendTimeout is how long a mail provider may take to answer. Without a limit one lost connection would stop every
// email after it. It is long because a message that we give up on may have been accepted, and is then sent twice.
var sendTimeout = 60 * time.Second

// maxFrom is how many characters Postmark takes as the sender, the address included.
const maxFrom = 255

// Postmark refuses these for good: a request that is not valid, and an address that is blocked after a bounce or
// a complaint.
const (
	postmarkInvalidRequest   = 300
	postmarkInactiveReceiver = 406
)

// withoutBcc counts the callers that want no hidden copy right now. It is a count because two of them can overlap.
var withoutBcc atomic.Int32

// Message is one email with everything that can differ from message to message.
type Message struct {
	To            []string
	CC            []string
	FromName      string // blank = "Skyclerk"
	ReplyTo       string // blank = the support address
	Subject       string
	HTML          string
	Attachments   []string          // local file paths; the file name is what the reader sees
	NoInternalBCC bool              // true = no hidden copy to Skyclerk
	Headers       map[string]string // extra mail headers, such as List-Unsubscribe
	Metadata      map[string]string // given back in the provider's reports; Postmark only
}

// Result is what the provider said.
type Result struct {
	ProviderMessageID string   // blank for SMTP, which gives none
	Blocked           []string // recipients that the provider left out, while the others get the message
}

// ProviderError is a refusal by the mail provider, with its own code.
type ProviderError struct {
	Code    int64
	Message string
}

//
// Error returns the reason in the words of the provider, and the code to look it up.
//
func (e *ProviderError) Error() string {
	return fmt.Sprintf("%s (code %d)", e.Message, e.Code)
}

//
// IsPermanent says whether trying again is useless, such as for an address that is blocked.
//
func IsPermanent(err error) bool {
	var refusal *ProviderError

	return errors.As(err, &refusal) && (refusal.Code == postmarkInvalidRequest || refusal.Code == postmarkInactiveReceiver)
}

//
// SetNoBccEmail - Don't send with a BCC email.
// This is a little hacky. But there are only a few
// times when we want to do this. Mainly when emailing support.
// A Message has its own switch for this, NoInternalBCC.
//
func SetNoBccEmail() {
	withoutBcc.Add(1)
}

//
// SetBccEmail - Send with a BCC email. Call it once for each SetNoBccEmail.
//
func SetBccEmail() {
	withoutBcc.Add(-1)
}

//
// Send emails one person in the name of Skyclerk. Attachments are local file paths. Most callers do not
// wait for it, so it logs the error itself.
//
func Send(to string, replyTo string, subject string, html string, attachments []string) error {
	_, err := SendMessage(ownMessage(to, replyTo, subject, html, attachments))

	if err != nil {
		services.Info(fmt.Errorf("library/email/Send() - Unable to send email: %w", err))
	}

	return err
}

//
// ownMessage builds the message for an email from Skyclerk to one of its own users.
//
func ownMessage(to string, replyTo string, subject string, html string, attachments []string) Message {
	return Message{To: []string{to}, ReplyTo: replyTo, Subject: subject, HTML: html, Attachments: attachments}
}

//
// SendMessage sends one message and waits for the provider's answer. In tests it sends nothing.
//
// It does not log an error, because the text of one can hold the address of a customer.
//
func SendMessage(m Message) (Result, error) {
	if flag.Lookup("test.v") != nil {
		return Result{}, nil
	}

	return sendWithDriver(m)
}

//
// sendWithDriver sends a message in the way that MAIL_DRIVER names. SMTP is for a mail catcher in development
// and in the previews.
//
func sendWithDriver(m Message) (Result, error) {
	text, err := html2text.FromString(m.HTML, html2text.Options{})

	if err != nil {
		return Result{}, err
	}

	switch os.Getenv("MAIL_DRIVER") {
	case "smtp":
		return sendSMTP(newSMTPDialer(), m, text)

	case "mailgun":
		return sendMailgun(newMailgunClient(), m, text)

	case "postmark":
		return sendPostmark(newPostmarkClient(), m, text)
	}

	return Result{}, errors.New("no mail driver found")
}

//
// withDefaults fills in the sender name and the reply address that were left blank.
//
func withDefaults(m Message) Message {
	if m.FromName == "" {
		m.FromName = defaultFromName
	}

	if m.ReplyTo == "" {
		m.ReplyTo = fromEmail
	}

	return m
}

//
// hasHiddenCopy says whether Skyclerk's own mailbox gets a copy of this message.
//
func hasHiddenCopy(m Message) bool {
	return !m.NoInternalBCC && withoutBcc.Load() <= 0
}

//
// formatFrom writes the sender. A name that is too long loses its end, because the provider would refuse every
// email of that business.
//
func formatFrom(name string) string {
	letters := []rune(name)
	from := encodeFrom(name)

	for len(from) > maxFrom && len(letters) > 0 {
		letters = letters[:len(letters)-1]
		from = encodeFrom(strings.TrimSpace(string(letters)))
	}

	return from
}

//
// encodeFrom joins the name and the address. A business name can hold a comma, a quote or a letter such as é, which
// a plain join would turn into a broken header.
//
func encodeFrom(name string) string {
	from := (&mail.Address{Name: name, Address: fromEmail}).String()

	if !strings.HasPrefix(from, "=?") {
		return from
	}

	// For a script such as Japanese this way to write it is less than half as long, so more of the name fits.
	if short := mime.BEncoding.Encode("utf-8", name) + " <" + fromEmail + ">"; len(short) < len(from) {
		return short
	}

	return from
}

//
// newPostmarkClient returns a client with the keys of the server.
//
func newPostmarkClient() *postmark.Client {
	client := postmark.NewClient(os.Getenv("POSTMARK_SERVER_KEY"), os.Getenv("POSTMARK_ACCOUNT_KEY"))
	client.HTTPClient = &http.Client{Timeout: sendTimeout}

	return client
}

//
// sendPostmark sends via postmark.
//
func sendPostmark(client *postmark.Client, m Message, text string) (Result, error) {
	message, err := buildPostmark(m, text)

	if err != nil {
		return Result{}, err
	}

	reply, err := client.SendEmail(message)

	if reply.ErrorCode != 0 {
		return Result{}, &ProviderError{Code: reply.ErrorCode, Message: reply.Message}
	}

	if err != nil {
		return Result{}, err
	}

	// The client does not look at the HTTP status, so a fault at the provider can look like a success.
	if reply.MessageID == "" {
		return Result{}, errors.New("the mail provider gave no message id")
	}

	return Result{ProviderMessageID: reply.MessageID, Blocked: blockedAddresses(reply.Message)}, nil
}

// anyAddress finds the addresses in a list such as "ana@acme.example, ben@acme.example."
var anyAddress = regexp.MustCompile(`[^\s,;<>]+@[^\s,;<>]+`)

//
// blockedAddresses returns the recipients that Postmark left out of a message that it accepted. It sends no report
// about them, and only names them in the words of its answer.
//
func blockedAddresses(answer string) []string {
	_, list, found := strings.Cut(answer, "inactive addresses:")

	if !found {
		return nil
	}

	blocked := []string{}

	for _, one := range anyAddress.FindAllString(list, -1) {
		blocked = append(blocked, strings.TrimRight(one, "."))
	}

	return blocked
}

//
// buildPostmark makes the request for Postmark.
//
func buildPostmark(m Message, text string) (postmark.Email, error) {
	m = withDefaults(m)

	message := postmark.Email{
		From:       formatFrom(m.FromName),
		To:         strings.Join(m.To, ","),
		Cc:         strings.Join(m.CC, ","),
		ReplyTo:    m.ReplyTo,
		Subject:    m.Subject,
		HtmlBody:   m.HTML,
		TextBody:   text,
		TrackOpens: true,
		Metadata:   m.Metadata,
	}

	if hasHiddenCopy(m) {
		message.Bcc = bccEmail
	}

	for _, name := range headerNames(m) {
		message.Headers = append(message.Headers, postmark.Header{Name: name, Value: m.Headers[name]})
	}

	for _, path := range m.Attachments {
		content, err := os.ReadFile(path)

		if err != nil {
			return postmark.Email{}, err
		}

		contentType, err := attachmentType(path)

		if err != nil {
			return postmark.Email{}, err
		}

		message.Attachments = append(message.Attachments, postmark.Attachment{
			Name:        filepath.Base(path),
			Content:     base64.StdEncoding.EncodeToString(content),
			ContentType: contentType,
		})
	}

	return message, nil
}

//
// headerNames returns the names of the extra headers in a fixed order, so that a retry sends the same message.
//
func headerNames(m Message) []string {
	names := []string{}

	for name := range m.Headers {
		names = append(names, name)
	}

	sort.Strings(names)

	return names
}

//
// attachmentType returns the kind of a file. Text has no mark that gives it away, so for a CSV file the end of its
// name decides. Postmark refuses an attachment without a type.
//
func attachmentType(path string) (string, error) {
	contentType, _, err := files.FileContentTypeWithError(path)

	if err != nil || contentType != "" {
		return contentType, err
	}

	if contentType = mime.TypeByExtension(filepath.Ext(path)); contentType != "" {
		return contentType, nil
	}

	return "application/octet-stream", nil
}

//
// newMailgunClient returns a client with the key of the server.
//
func newMailgunClient() mailgun.Mailgun {
	client := mailgun.NewMailgun(os.Getenv("MAILGUN_DOMAIN"), os.Getenv("MAILGUN_API_KEY"), "")
	client.SetClient(&http.Client{Timeout: sendTimeout})

	return client
}

//
// sendMailgun sends via Mailgun. Its client opens the attachments itself, and stops when one is missing.
//
func sendMailgun(client mailgun.Mailgun, m Message, text string) (Result, error) {
	_, id, err := client.Send(buildMailgun(m, text))

	if err != nil {
		return Result{}, err
	}

	return Result{ProviderMessageID: id}, nil
}

//
// buildMailgun makes the message for Mailgun.
//
func buildMailgun(m Message, text string) *mailgun.Message {
	m = withDefaults(m)

	message := mailgun.NewMessage(formatFrom(m.FromName), m.Subject, text, m.To...)
	message.SetHtml(m.HTML)

	for _, name := range headerNames(m) {
		message.AddHeader(name, m.Headers[name])
	}

	message.SetReplyTo(m.ReplyTo)

	for _, address := range m.CC {
		message.AddCC(address)
	}

	if hasHiddenCopy(m) {
		message.AddBCC(bccEmail)
	}

	for _, path := range m.Attachments {
		message.AddAttachment(path)
	}

	return message
}

//
// newSMTPDialer returns a connection to the mail server of the settings, not opened yet.
//
func newSMTPDialer() *gomail.Dialer {
	port, _ := strconv.Atoi(os.Getenv("MAIL_PORT"))

	return gomail.NewDialer(os.Getenv("MAIL_HOST"), port, os.Getenv("MAIL_USERNAME"), os.Getenv("MAIL_PASSWORD"))
}

//
// sendSMTP sends to a mail server.
//
func sendSMTP(dialer *gomail.Dialer, m Message, text string) (Result, error) {
	// The library opens the files while it talks to the server. When one is missing it then still ends the
	// message, so the server would deliver half an email.
	for _, path := range m.Attachments {
		file, err := os.Open(path)

		if err != nil {
			return Result{}, err
		}

		file.Close()
	}

	message := buildSMTP(m, text)
	done := make(chan error, 1)

	go func() { done <- dialer.DialAndSend(message) }()

	// The library has no time limit of its own once it is connected.
	select {
	case err := <-done:
		return Result{}, err

	case <-time.After(sendTimeout):
		return Result{}, errors.New("the mail server did not answer in time")
	}
}

//
// buildSMTP makes the message for a mail server.
//
func buildSMTP(m Message, text string) *gomail.Message {
	m = withDefaults(m)
	message := gomail.NewMessage()

	for _, name := range headerNames(m) {
		message.SetHeader(name, m.Headers[name])
	}

	message.SetHeader("From", message.FormatAddress(fromEmail, m.FromName))
	message.SetHeader("Reply-To", m.ReplyTo)
	message.SetHeader("Subject", m.Subject)

	// SetHeader encodes the list in place, and the list belongs to the caller.
	message.SetHeader("To", append([]string{}, m.To...)...)

	if len(m.CC) > 0 {
		message.SetHeader("Cc", append([]string{}, m.CC...)...)
	}

	if hasHiddenCopy(m) {
		message.SetHeader("Bcc", bccEmail)
	}

	// A mail program shows the last part that it understands, so the HTML comes last.
	message.SetBody("text/plain", text)
	message.AddAlternative("text/html", m.HTML)

	for _, path := range m.Attachments {
		message.Attach(path)
	}

	return message
}

/* End File */
