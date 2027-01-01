//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package emails

import (
	"bytes"
	_ "embed"
	"errors"
	"html/template"
	"net/url"
	"os"
	"strings"
)

//go:embed templates/customer.html
var customerSource string

// customerTemplate is html/template, which writes everything that a person typed as text. Never give it a
// template.HTML value with such text, because that switches the protection off.
var customerTemplate = template.Must(template.New("customer").Funcs(template.FuncMap{"lines": lines}).Parse(customerSource))

// CustomerEmail is the content of an email to a customer of a business.
//
// It has no logo: a link to a stored file works for five minutes, so the picture would be broken when the
// customer opens the email.
//
// A link to a screen behind the sign-in names the business: SITE_URL, the path, and account=<id of the business>
// in the query. Without it the web app opens the business that was open last. A link for a customer never has it.
type CustomerEmail struct {
	BusinessName string
	Preheader    string   // the grey line beside the subject in an inbox
	Headline     string   // optional
	Paragraphs   []string // text written by the business; line breaks inside one are kept
	Facts        []Fact   // optional rows, such as "Amount due" and "$1,250.00"
	ButtonLabel  string   // the button shows only when both are set
	ButtonURL    string
	SecondLabel  string // an optional quiet link beside the button; it shows only when both are set
	SecondURL    string
	FooterLines  []string // address and contact details of the business
}

// Fact is one row of an email: a label and its value.
type Fact struct {
	Label string
	Value string
}

//
// CustomerHTML draws the email with the shared layout.
//
func CustomerHTML(e CustomerEmail) (string, error) {
	for _, link := range []string{e.ButtonURL, e.SecondURL} {
		if link != "" && !isWebLink(link) {
			return "", errors.New("a link in an email must start with https://")
		}
	}

	out := bytes.Buffer{}

	if err := customerTemplate.Execute(&out, e); err != nil {
		return "", err
	}

	return out.String(), nil
}

//
// isWebLink says whether an email may link to this address. Plain http is only for a site that runs without
// https itself, such as on a developer's machine.
//
func isWebLink(link string) bool {
	address, err := url.Parse(link)

	if err != nil || address.Host == "" {
		return false
	}

	return address.Scheme == "https" || (address.Scheme == "http" && strings.HasPrefix(os.Getenv("SITE_URL"), "http://"))
}

//
// lines splits text at its line breaks, also those that a browser on Windows sends.
//
func lines(text string) []string {
	return strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
}

/* End File */
