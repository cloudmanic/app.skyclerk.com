//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package emails

import (
	"strings"
	"testing"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/html2text"
)

//
// invoiceEmail returns an email with every part of the layout.
//
func invoiceEmail() CustomerEmail {
	return CustomerEmail{
		BusinessName: "Hilltop Studio",
		Preheader:    "Invoice HS-0042 for $1,250.00",
		Headline:     "Your invoice",
		Paragraphs:   []string{"Hi Ana,", "Here is invoice HS-0042.\nIt is due on Feb 3."},
		Facts:        []Fact{{Label: "Amount due", Value: "$1,250.00"}, {Label: "Due", Value: "Feb 3, 2027"}},
		ButtonLabel:  "View invoice",
		ButtonURL:    "https://app.skyclerk.com/i/abc?a=1&b=2",
		SecondLabel:  "Download",
		SecondURL:    "https://app.skyclerk.com/i/abc/pdf",
		FooterLines:  []string{"12 Main Street", "hello@hilltop.example"},
	}
}

//
// draw returns the HTML of an email that must be fine.
//
func draw(t *testing.T, e CustomerEmail) string {
	html, err := CustomerHTML(e)
	st.Assert(t, err, nil)

	return html
}

//
// TestCustomerHTML01 - HTML in any field is text in the email.
//
func TestCustomerHTML01(t *testing.T) {
	const typed = `<script>alert("1")</script> & 'Sons'`

	html := draw(t, CustomerEmail{
		BusinessName: typed,
		Preheader:    typed,
		Headline:     typed,
		Paragraphs:   []string{typed},
		Facts:        []Fact{{Label: typed, Value: typed}},
		ButtonLabel:  typed,
		ButtonURL:    `https://app.skyclerk.com/"><script>`,
		SecondLabel:  typed,
		SecondURL:    `https://app.skyclerk.com/'><script>`,
		FooterLines:  []string{typed},
	})

	st.Expect(t, strings.Contains(html, "<script"), false)
	st.Expect(t, strings.Contains(html, "& "), false)

	// The name of the business is there twice: in the title and at the top.
	st.Expect(t, strings.Count(html, "&lt;script&gt;alert(&#34;1&#34;)&lt;/script&gt; &amp; &#39;Sons&#39;"), 10)
}

//
// TestCustomerHTML02 - a line break inside a paragraph stays, whatever system it comes from.
//
func TestCustomerHTML02(t *testing.T) {
	html := draw(t, CustomerEmail{Paragraphs: []string{"One\nTwo <b>\r\n\r\nThree", "Four"}})

	st.Expect(t, strings.Contains(html, `<p style="margin:0 0 16px;">One<br>Two &lt;b&gt;<br><br>Three</p>`), true)
	st.Expect(t, strings.Contains(html, `<p style="margin:0 0 16px;">Four</p>`), true)
}

//
// TestCustomerHTML03 - a button or a second link shows only when it has both a label and an address.
//
func TestCustomerHTML03(t *testing.T) {
	full := draw(t, invoiceEmail())
	st.Expect(t, strings.Contains(full, ">View invoice</a>"), true)
	st.Expect(t, strings.Count(full, `href="https://app.skyclerk.com/i/abc?a=1&amp;b=2"`), 2)
	st.Expect(t, strings.Contains(full, `href="https://app.skyclerk.com/i/abc/pdf"`), true)
	st.Expect(t, strings.Contains(full, ">Download</a>"), true)

	for _, row := range []struct {
		change func(e *CustomerEmail)
		button bool
		second bool
	}{
		{func(e *CustomerEmail) { e.ButtonURL = "" }, false, false},
		{func(e *CustomerEmail) { e.ButtonLabel = "" }, false, false},
		{func(e *CustomerEmail) { e.SecondURL = "" }, true, false},
		{func(e *CustomerEmail) { e.SecondLabel = "" }, true, false},
	} {
		e := invoiceEmail()
		row.change(&e)
		html := draw(t, e)
		st.Expect(t, strings.Contains(html, "View invoice"), row.button)
		st.Expect(t, strings.Contains(html, "Or open this link"), row.button)
		st.Expect(t, strings.Contains(html, "Download"), row.second)
		st.Expect(t, strings.Contains(html, "/i/abc/pdf"), row.second)
	}
}

//
// TestCustomerHTML04 - what is optional leaves nothing behind.
//
func TestCustomerHTML04(t *testing.T) {
	html := draw(t, CustomerEmail{BusinessName: "Hilltop Studio"})

	for _, part := range []string{"<h1", "<p ", "#ffffff;text-decoration", `align="right"`} {
		st.Expect(t, strings.Contains(html, part), false)
	}

	st.Expect(t, strings.Contains(html, "Hilltop Studio"), true)
	st.Expect(t, strings.Contains(html, `Sent with <a href="https://skyclerk.com"`), true)
}

//
// TestCustomerHTML05 - both links must be https, or http when the site itself runs without it.
//
func TestCustomerHTML05(t *testing.T) {
	for _, row := range []struct {
		site string
		link string
		ok   bool
	}{
		{"https://app.skyclerk.com", "https://app.skyclerk.com/i/abc", true},
		{"https://app.skyclerk.com", "http://app.skyclerk.com/i/abc", false},
		{"http://localhost:4200", "http://localhost:4200/i/abc", true},
		{"http://localhost:4200", "https://app.skyclerk.com/i/abc", true},
		{"", "http://localhost:4200/i/abc", false},
		{"http://localhost:4200", "javascript:alert(1)", false},
		{"http://localhost:4200", "javascript://https://x", false},
		{"https://app.skyclerk.com", "data:text/html,hello", false},
		{"https://app.skyclerk.com", "//app.skyclerk.com/i/abc", false},
		{"https://app.skyclerk.com", "/i/abc", false},
		{"https://app.skyclerk.com", "https://", false},
		{"https://app.skyclerk.com", " https://app.skyclerk.com", false},
	} {
		t.Setenv("SITE_URL", row.site)

		for _, change := range []func(e *CustomerEmail){
			func(e *CustomerEmail) { e.ButtonURL, e.SecondURL = row.link, "" },
			func(e *CustomerEmail) { e.SecondURL = row.link },
		} {
			e := invoiceEmail()
			change(&e)
			html, err := CustomerHTML(e)

			if (err == nil) != row.ok || (html != "") != row.ok {
				t.Errorf("with the site %q the link %q gives the error %v", row.site, row.link, err)
			}
		}
	}
}

//
// TestCustomerHTML06 - the plain text that goes with the email has the paragraphs, the facts and the link.
//
func TestCustomerHTML06(t *testing.T) {
	text, err := html2text.FromString(draw(t, invoiceEmail()), html2text.Options{})
	st.Assert(t, err, nil)

	for _, part := range []string{
		"Hilltop Studio",
		"Your invoice",
		"Hi Ana,",
		"Here is invoice HS-0042.\nIt is due on Feb 3.",
		"Amount due $1,250.00",
		"View invoice ( https://app.skyclerk.com/i/abc?a=1&b=2 )",
		"12 Main Street\nhello@hilltop.example",
	} {
		if !strings.Contains(text, part) {
			t.Errorf("%q is not in the text:\n%s", part, text)
		}
	}
}

/* End File */
