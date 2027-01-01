//
// Date: 2020-05-20
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2020 Cloudmanic Labs, LLC. All rights reserved.
//

package email

import (
	"bufio"
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"net/mail"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/keighl/postmark"
	"github.com/nbio/st"
	"gopkg.in/mailgun/mailgun-go.v1"
)

// oddName is a business name that breaks a sender line that is written without care.
const oddName = `Baker, "Jane" & Söhne`

// pdfText is enough of a PDF to be known as one.
const pdfText = "%PDF-1.4 invoice"

//
// customerMessage is an email of a business to two people, with everything that a message can have.
//
func customerMessage(t *testing.T) Message {
	return Message{
		To:            []string{"ana@acme.example", "billing@acme.example"},
		CC:            []string{"ben@acme.example", "cora@acme.example"},
		FromName:      "Hilltop Studio",
		ReplyTo:       "hello@hilltop.example",
		Subject:       "Invoice HS-0042 from Hilltop Studio",
		HTML:          "<p>Here is your invoice.</p>",
		Attachments:   []string{writeFile(t, "Invoice-HS-0042.pdf", pdfText), writeFile(t, "hours.csv", "day,hours\n")},
		NoInternalBCC: true,
		Headers:       map[string]string{"X-Two": "2", "List-Unsubscribe": "<https://app.skyclerk.com/stop>"},
		Metadata:      map[string]string{"email_message_id": "512"},
	}
}

//
// writeFile stores a file for a test and returns its path.
//
func writeFile(t *testing.T, name string, content string) string {
	path := filepath.Join(t.TempDir(), name)
	st.Assert(t, os.WriteFile(path, []byte(content), 0644), nil)

	return path
}

//
// mailgunForm sends a message to a stand-in for Mailgun and returns the form that arrived, because the library
// does not show what is in a message.
//
func mailgunForm(t *testing.T, m Message, text string) (*multipart.Form, Result) {
	var form *multipart.Form

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		st.Expect(t, r.ParseMultipartForm(1<<20), nil)
		form = r.MultipartForm
		fmt.Fprint(w, `{"id": "<1@mailgun.example>", "message": "Queued. Thank you."}`)
	}))
	defer server.Close()

	client := mailgun.NewMailgun("mail.example", "key", "")
	client.SetAPIBase(server.URL)

	result, err := sendMailgun(client, m, text)
	st.Assert(t, err, nil)

	return form, result
}

//
// postmarkServer starts a stand-in for Postmark that gives this answer, and returns a client for it. The requests
// go to the returned list.
//
func postmarkServer(t *testing.T, status int, answer string) (*postmark.Client, *[]postmark.Email) {
	requests := &[]postmark.Email{}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		one := postmark.Email{}
		st.Expect(t, json.NewDecoder(r.Body).Decode(&one), nil)
		*requests = append(*requests, one)
		w.WriteHeader(status)
		fmt.Fprint(w, answer)
	}))
	t.Cleanup(server.Close)

	client := newPostmarkClient()
	client.BaseURL = server.URL

	return client, requests
}

// smtpMail is one email that the stand-in mail server took.
type smtpMail struct {
	recipients []string
	data       string
}

//
// smtpServer starts a stand-in for a mail server and points the settings at it. Each email that it takes goes to
// the channel.
//
func smtpServer(t *testing.T) chan smtpMail {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	st.Assert(t, err, nil)
	t.Cleanup(func() { listener.Close() })

	t.Setenv("MAIL_DRIVER", "smtp")
	t.Setenv("MAIL_HOST", "127.0.0.1")
	t.Setenv("MAIL_PORT", strconv.Itoa(listener.Addr().(*net.TCPAddr).Port))
	t.Setenv("MAIL_USERNAME", "")
	t.Setenv("MAIL_PASSWORD", "")

	taken := make(chan smtpMail, 10)

	go func() {
		for {
			conn, err := listener.Accept()

			if err != nil {
				return
			}

			go serveSMTP(conn, taken)
		}
	}()

	return taken
}

//
// serveSMTP talks to one client of the stand-in mail server.
//
func serveSMTP(conn net.Conn, taken chan smtpMail) {
	defer conn.Close()

	in := bufio.NewReader(conn)
	one := smtpMail{}
	fmt.Fprint(conn, "220 ready\r\n")

	for {
		line, err := in.ReadString('\n')

		if err != nil {
			return
		}

		switch {
		case strings.HasPrefix(line, "RCPT TO:"):
			one.recipients = append(one.recipients, strings.Trim(strings.TrimSpace(line[8:]), "<>"))
			fmt.Fprint(conn, "250 ok\r\n")

		case strings.HasPrefix(line, "DATA"):
			fmt.Fprint(conn, "354 go\r\n")

			for line != ".\r\n" {
				if line, err = in.ReadString('\n'); err != nil {
					return
				}

				one.data += line
			}

			taken <- one
			one = smtpMail{}
			fmt.Fprint(conn, "250 ok\r\n")

		case strings.HasPrefix(line, "QUIT"):
			fmt.Fprint(conn, "221 bye\r\n")
			return

		default:
			fmt.Fprint(conn, "250 ok\r\n")
		}
	}
}

// smtpPart is one part of an email, decoded.
type smtpPart struct {
	contentType string
	name        string
	content     string
}

//
// readSMTP reads the headers of an email and its parts, in order.
//
func readSMTP(t *testing.T, data string) (mail.Header, []smtpPart) {
	message, err := mail.ReadMessage(strings.NewReader(data))
	st.Assert(t, err, nil)

	return message.Header, readParts(t, message.Header.Get("Content-Type"), message.Body)
}

//
// readParts reads the parts of a multipart body, and the parts inside them.
//
func readParts(t *testing.T, contentType string, body io.Reader) []smtpPart {
	_, params, err := mime.ParseMediaType(contentType)
	st.Assert(t, err, nil)

	parts := []smtpPart{}
	reader := multipart.NewReader(body, params["boundary"])

	for {
		part, err := reader.NextPart()

		if err == io.EOF {
			return parts
		}

		st.Assert(t, err, nil)
		kind := part.Header.Get("Content-Type")

		if strings.HasPrefix(kind, "multipart/") {
			parts = append(parts, readParts(t, kind, part)...)
			continue
		}

		content, err := io.ReadAll(part)
		st.Assert(t, err, nil)

		if part.Header.Get("Content-Transfer-Encoding") == "base64" {
			content, err = base64.StdEncoding.DecodeString(strings.ReplaceAll(string(content), "\r\n", ""))
			st.Assert(t, err, nil)
		}

		mediaType, _, err := mime.ParseMediaType(kind)
		st.Assert(t, err, nil)
		parts = append(parts, smtpPart{contentType: mediaType, name: part.FileName(), content: string(content)})
	}
}

//
// smtpText writes out a message as a mail server gets it.
//
func smtpText(t *testing.T, m Message, text string) string {
	out := bytes.Buffer{}
	_, err := buildSMTP(m, text).WriteTo(&out)
	st.Assert(t, err, nil)

	return out.String()
}

//
// TestSender01 - every driver shows the name of the business, whatever is in it, and "Skyclerk" when it is blank.
// The address is always ours.
//
func TestSender01(t *testing.T) {
	for name, want := range map[string]string{
		"Hilltop Studio":             "Hilltop Studio",
		oddName:                      oddName,
		"":                           "Skyclerk",
		strings.Repeat("Ünter ", 15): strings.Repeat("Ünter ", 15),
	} {
		m := Message{To: []string{"ana@acme.example"}, FromName: name}
		request, err := buildPostmark(m, "")
		st.Expect(t, err, nil)

		form, _ := mailgunForm(t, m, "text")
		header, _ := readSMTP(t, smtpText(t, m, ""))

		for _, from := range []string{request.From, form.Value["from"][0], header.Get("From")} {
			address, err := mail.ParseAddress(from)
			st.Assert(t, err, nil)
			st.Expect(t, address.Name, want)
			st.Expect(t, address.Address, "help@skyclerk.com")
		}
	}
}

//
// TestFormatFrom01 - the sender is never longer than what Postmark takes, in any script, and a name that is cut still
// has its start.
//
func TestFormatFrom01(t *testing.T) {
	for _, row := range []struct {
		name  string
		whole bool
	}{
		{strings.Repeat("a", 100), true},
		{strings.Repeat("é", 50), true},
		{strings.Repeat("Строитель ", 5) + "и", true},
		{strings.Repeat("日本", 12), true},
		{strings.Repeat("日本", 50), false},
		{strings.Repeat("Строитель ", 10), false},
		{strings.Repeat("\"", 200), false},
	} {
		from := formatFrom(row.name)
		st.Expect(t, len(from) <= 255, true)

		address, err := mail.ParseAddress(from)
		st.Assert(t, err, nil)
		st.Expect(t, address.Address, "help@skyclerk.com")
		st.Expect(t, strings.HasPrefix(row.name, address.Name), true)
		st.Expect(t, address.Name == row.name, row.whole)
		st.Expect(t, row.whole || len([]rune(address.Name)) > 40, true)
	}
}

//
// TestBuildPostmark01 - a message with everything.
//
func TestBuildPostmark01(t *testing.T) {
	request, err := buildPostmark(customerMessage(t), "the text")
	st.Assert(t, err, nil)

	st.Expect(t, request, postmark.Email{
		From:       `"Hilltop Studio" <help@skyclerk.com>`,
		To:         "ana@acme.example,billing@acme.example",
		Cc:         "ben@acme.example,cora@acme.example",
		ReplyTo:    "hello@hilltop.example",
		Subject:    "Invoice HS-0042 from Hilltop Studio",
		HtmlBody:   "<p>Here is your invoice.</p>",
		TextBody:   "the text",
		TrackOpens: true,
		Headers:    []postmark.Header{{Name: "List-Unsubscribe", Value: "<https://app.skyclerk.com/stop>"}, {Name: "X-Two", Value: "2"}},
		Metadata:   map[string]string{"email_message_id": "512"},
		Attachments: []postmark.Attachment{
			{Name: "Invoice-HS-0042.pdf", Content: base64.StdEncoding.EncodeToString([]byte(pdfText)), ContentType: "application/pdf"},
			{Name: "hours.csv", Content: base64.StdEncoding.EncodeToString([]byte("day,hours\n")), ContentType: "text/csv; charset=utf-8"},
		},
	})
}

//
// TestBuildMailgun01 - a message with everything.
//
func TestBuildMailgun01(t *testing.T) {
	form, result := mailgunForm(t, customerMessage(t), "the text")
	st.Expect(t, result.ProviderMessageID, "<1@mailgun.example>")

	st.Expect(t, form.Value, map[string][]string{
		"from":               {`"Hilltop Studio" <help@skyclerk.com>`},
		"to":                 {"ana@acme.example", "billing@acme.example"},
		"cc":                 {"ben@acme.example", "cora@acme.example"},
		"subject":            {"Invoice HS-0042 from Hilltop Studio"},
		"text":               {"the text"},
		"html":               {"<p>Here is your invoice.</p>"},
		"h:Reply-To":         {"hello@hilltop.example"},
		"h:X-Two":            {"2"},
		"h:List-Unsubscribe": {"<https://app.skyclerk.com/stop>"},
	})

	files := form.File["attachment"]
	st.Assert(t, len(files), 2)
	st.Expect(t, files[0].Filename, "Invoice-HS-0042.pdf")
	st.Expect(t, files[1].Filename, "hours.csv")

	file, err := files[0].Open()
	st.Assert(t, err, nil)
	content, err := io.ReadAll(file)
	st.Expect(t, err, nil)
	st.Expect(t, string(content), pdfText)
}

//
// TestBuildSMTP01 - a message with everything. The HTML comes after the plain text.
//
func TestBuildSMTP01(t *testing.T) {
	m := customerMessage(t)
	m.Subject = "Invoice für Söhne"
	header, parts := readSMTP(t, smtpText(t, m, "the text"))

	subject, err := new(mime.WordDecoder).DecodeHeader(header.Get("Subject"))
	st.Expect(t, err, nil)
	st.Expect(t, subject, "Invoice für Söhne")

	st.Expect(t, header.Get("To"), "ana@acme.example, billing@acme.example")
	st.Expect(t, header.Get("Cc"), "ben@acme.example, cora@acme.example")
	st.Expect(t, header.Get("Reply-To"), "hello@hilltop.example")
	st.Expect(t, header.Get("List-Unsubscribe"), "<https://app.skyclerk.com/stop>")
	st.Expect(t, header.Get("X-Two"), "2")

	st.Expect(t, parts, []smtpPart{
		{contentType: "text/plain", content: "the text"},
		{contentType: "text/html", content: "<p>Here is your invoice.</p>"},
		{contentType: "application/pdf", name: "Invoice-HS-0042.pdf", content: pdfText},
		{contentType: "text/csv", name: "hours.csv", content: "day,hours\n"},
	})
}

//
// TestReplyTo01 - without a reply address, replies go to the support address.
//
func TestReplyTo01(t *testing.T) {
	m := Message{To: []string{"ana@acme.example"}}

	request, err := buildPostmark(m, "")
	st.Expect(t, err, nil)
	st.Expect(t, request.ReplyTo, "help@skyclerk.com")

	form, _ := mailgunForm(t, m, "text")
	st.Expect(t, form.Value["h:Reply-To"], []string{"help@skyclerk.com"})

	header, _ := readSMTP(t, smtpText(t, m, ""))
	st.Expect(t, header.Get("Reply-To"), "help@skyclerk.com")
}

//
// TestHiddenCopy01 - only a message without NoInternalBCC has the hidden copy. SetNoBccEmail takes it away from
// the others, also while two callers overlap, and never gives one to an email for a customer.
//
func TestHiddenCopy01(t *testing.T) {
	expect := func(m Message, want []string) {
		request, err := buildPostmark(m, "")
		st.Expect(t, err, nil)
		st.Expect(t, request.Bcc, strings.Join(want, ","))

		form, _ := mailgunForm(t, m, "text")
		st.Expect(t, form.Value["bcc"], want)

		st.Expect(t, buildSMTP(m, "").GetHeader("Bcc"), want)
	}

	own := ownMessage("jane@hilltop.example", "", "Hello", "<p>Hello</p>", nil)
	customer := Message{To: []string{"ana@acme.example"}, NoInternalBCC: true}

	expect(own, []string{"bcc@skyclerk.com"})
	expect(customer, nil)

	SetNoBccEmail()
	expect(own, nil)
	expect(customer, nil)

	SetNoBccEmail()
	SetBccEmail()
	expect(own, nil)

	SetBccEmail()
	expect(own, []string{"bcc@skyclerk.com"})
	expect(customer, nil)
}

//
// TestAttachments01 - a file that is not there is an error for every driver, and nothing is sent.
//
func TestAttachments01(t *testing.T) {
	m := customerMessage(t)
	m.Attachments = append(m.Attachments, filepath.Join(t.TempDir(), "missing.pdf"))

	_, err := buildPostmark(m, "")
	st.Expect(t, errors.Is(err, os.ErrNotExist), true)

	client, requests := postmarkServer(t, 200, `{"MessageID": "1"}`)
	_, err = sendPostmark(client, m, "text")
	st.Expect(t, errors.Is(err, os.ErrNotExist), true)
	st.Expect(t, len(*requests), 0)

	gun := mailgun.NewMailgun("mail.example", "key", "")
	gun.SetAPIBase("http://127.0.0.1:1")
	_, err = sendMailgun(gun, m, "text")
	st.Expect(t, errors.Is(err, os.ErrNotExist), true)

	taken := smtpServer(t)
	_, err = sendWithDriver(m)
	st.Expect(t, errors.Is(err, os.ErrNotExist), true)
	st.Expect(t, len(taken), 0)
}

//
// TestAttachments02 - a file of an unknown kind still has a type, because Postmark refuses one without.
//
func TestAttachments02(t *testing.T) {
	request, err := buildPostmark(Message{Attachments: []string{writeFile(t, "notes.zzz", "just text")}}, "")
	st.Assert(t, err, nil)
	st.Expect(t, request.Attachments[0].ContentType, "application/octet-stream")
}

//
// TestOwnMessage01 - an email to one of our own users has what it always had: one recipient, the support address
// for replies, the hidden copy and no extra headers.
//
func TestOwnMessage01(t *testing.T) {
	m := ownMessage("jane@hilltop.example", "", "You are invited", "<p>Hello Jane</p>", []string{writeFile(t, "receipt.pdf", pdfText)})

	request, err := buildPostmark(m, "Hello Jane")
	st.Expect(t, err, nil)
	st.Expect(t, request, postmark.Email{
		From:        `"Skyclerk" <help@skyclerk.com>`,
		To:          "jane@hilltop.example",
		Bcc:         "bcc@skyclerk.com",
		ReplyTo:     "help@skyclerk.com",
		Subject:     "You are invited",
		HtmlBody:    "<p>Hello Jane</p>",
		TextBody:    "Hello Jane",
		TrackOpens:  true,
		Attachments: []postmark.Attachment{{Name: "receipt.pdf", Content: base64.StdEncoding.EncodeToString([]byte(pdfText)), ContentType: "application/pdf"}},
	})

	form, _ := mailgunForm(t, m, "Hello Jane")
	st.Expect(t, form.Value, map[string][]string{
		"from":       {`"Skyclerk" <help@skyclerk.com>`},
		"to":         {"jane@hilltop.example"},
		"bcc":        {"bcc@skyclerk.com"},
		"subject":    {"You are invited"},
		"text":       {"Hello Jane"},
		"html":       {"<p>Hello Jane</p>"},
		"h:Reply-To": {"help@skyclerk.com"},
	})
}

//
// TestSendWithDriver01 - over SMTP the hidden copy gets the email but is not named in it, and an email to a customer
// goes to nobody else.
//
func TestSendWithDriver01(t *testing.T) {
	taken := smtpServer(t)

	_, err := sendWithDriver(ownMessage("jane@hilltop.example", "", "Hello", "<p>Hello <b>Jane</b></p>", nil))
	st.Assert(t, err, nil)
	own := <-taken
	st.Expect(t, own.recipients, []string{"jane@hilltop.example", "bcc@skyclerk.com"})
	st.Expect(t, strings.Contains(own.data, "bcc@skyclerk.com"), false)

	_, parts := readSMTP(t, own.data)
	st.Expect(t, parts, []smtpPart{
		{contentType: "text/plain", content: "Hello *Jane*"},
		{contentType: "text/html", content: "<p>Hello <b>Jane</b></p>"},
	})

	result, err := sendWithDriver(customerMessage(t))
	st.Assert(t, err, nil)
	st.Expect(t, result, Result{})
	st.Expect(t, (<-taken).recipients, []string{"ana@acme.example", "billing@acme.example", "ben@acme.example", "cora@acme.example"})
}

//
// TestSendWithDriver02 - a server without a mail driver says so.
//
func TestSendWithDriver02(t *testing.T) {
	t.Setenv("MAIL_DRIVER", "")

	_, err := sendWithDriver(Message{To: []string{"ana@acme.example"}})
	st.Expect(t, err.Error(), "no mail driver found")
}

//
// TestSendPostmark01 - the answer of Postmark becomes an id or an error, and only two of its codes are final.
//
func TestSendPostmark01(t *testing.T) {
	for _, row := range []struct {
		status    int
		answer    string
		id        string
		problem   string
		permanent bool
	}{
		{200, `{"ErrorCode": 0, "Message": "OK", "MessageID": "883953f4"}`, "883953f4", "", false},
		{422, `{"ErrorCode": 406, "Message": "This address is inactive."}`, "", "This address is inactive. (code 406)", true},
		{422, `{"ErrorCode": 300, "Message": "Invalid email request."}`, "", "Invalid email request. (code 300)", true},
		{401, `{"ErrorCode": 10, "Message": "Bad or missing API token."}`, "", "Bad or missing API token. (code 10)", false},
		{429, `{"ErrorCode": 429, "Message": "Slow down."}`, "", "Slow down. (code 429)", false},
		{503, `{}`, "", "the mail provider gave no message id", false},
		{502, `<html>Bad gateway</html>`, "", "invalid character '<' looking for beginning of value", false},
	} {
		client, requests := postmarkServer(t, row.status, row.answer)
		result, err := sendPostmark(client, customerMessage(t), "the text")

		st.Expect(t, result.ProviderMessageID, row.id)
		st.Expect(t, IsPermanent(err), row.permanent)
		st.Expect(t, len(*requests), 1)
		st.Expect(t, (*requests)[0].Metadata, map[string]string{"email_message_id": "512"})

		if row.problem == "" {
			st.Expect(t, err, nil)
		} else {
			st.Expect(t, err.Error(), row.problem)
		}
	}
}

//
// TestSendPostmark02 - Postmark accepts a message when only some of its recipients are blocked, and the result names
// the ones that it left out.
//
func TestSendPostmark02(t *testing.T) {
	for answer, blocked := range map[string][]string{
		"OK": nil,
		"Message OK, but will not deliver to these inactive addresses: billing@acme.example. Inactive recipients are ones that have generated a hard bounce or a spam complaint.":                   {"billing@acme.example"},
		"Message OK, but will not deliver to these inactive addresses: billing@acme.example, ben@acme.example. Inactive recipients are ones that have generated a hard bounce or a spam complaint.": {"billing@acme.example", "ben@acme.example"},
	} {
		client, _ := postmarkServer(t, 200, fmt.Sprintf(`{"ErrorCode": 0, "Message": %q, "MessageID": "883953f4"}`, answer))
		result, err := sendPostmark(client, customerMessage(t), "the text")

		st.Expect(t, err, nil)
		st.Expect(t, result, Result{ProviderMessageID: "883953f4", Blocked: blocked})
	}
}

//
// TestSendSMTP01 - a mail server that takes the connection and then says nothing does not hold us for ever.
//
func TestSendSMTP01(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	st.Assert(t, err, nil)
	defer listener.Close()

	limit := sendTimeout
	sendTimeout = 50 * time.Millisecond
	defer func() { sendTimeout = limit }()

	t.Setenv("MAIL_DRIVER", "smtp")
	t.Setenv("MAIL_HOST", "127.0.0.1")
	t.Setenv("MAIL_PORT", strconv.Itoa(listener.Addr().(*net.TCPAddr).Port))

	_, err = sendWithDriver(customerMessage(t))
	st.Assert(t, err != nil, true)
	st.Expect(t, err.Error(), "the mail server did not answer in time")
}

//
// TestIsPermanent01 - a wrapped refusal is still final, and an error of the network never is.
//
func TestIsPermanent01(t *testing.T) {
	st.Expect(t, IsPermanent(fmt.Errorf("email 7: %w", &ProviderError{Code: 406})), true)
	st.Expect(t, IsPermanent(errors.New("connection refused")), false)
	st.Expect(t, IsPermanent(nil), false)
}

//
// TestSendMessage01 - in a test nothing is sent, whatever the settings are.
//
func TestSendMessage01(t *testing.T) {
	taken := smtpServer(t)

	result, err := SendMessage(customerMessage(t))
	st.Expect(t, err, nil)
	st.Expect(t, result, Result{})
	st.Expect(t, Send("jane@hilltop.example", "", "Hello", "<p>Hello</p>", []string{}), nil)
	st.Expect(t, len(taken), 0)
}

/* End File */
