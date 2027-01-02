//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"fmt"
	"strings"
	"testing"

	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/models"
)

// firstInvoiceSettings is the reply for a business that never saved its settings.
const firstInvoiceSettings = `{"number_prefix":"","next_number":1,"number_padding":4,"next_invoice_number":"0001","default_terms":"net_30",` +
	`"default_tax_name":"","default_tax_percent":0,"default_tax2_name":"","default_tax2_percent":0,"tax2_compound":false,"default_discount_percent":0,` +
	`"default_subject":"","default_notes":"","accent_color":"#2e6ea5","page_size":"letter","income_category_id":0,` +
	`"income_category":{"id":0,"name":"Sales"},"updated_at":null}`

//
// configure saves some settings of business 33 and returns the reply.
//
func (s *invoicesTest) configure(body string) gjson.Result {
	s.t.Helper()

	return s.send(200, "PUT", "/invoice-settings", body)
}

//
// fields lists the fields of a reply as they are written, without the moment of the change. Some can be replaced.
//
func (s *invoicesTest) fields(reply gjson.Result, changes map[string]string) string {
	lines := []string{}

	reply.ForEach(func(field gjson.Result, value gjson.Result) bool {
		text, changed := changes[field.String()]

		if !changed {
			text = value.Raw
		}

		if field.String() != "updated_at" {
			lines = append(lines, field.String()+": "+text)
		}

		return true
	})

	return strings.Join(lines, "\n")
}

//
// expectSettings checks that the stored settings are those of an earlier reply, but for a few fields.
//
func (s *invoicesTest) expectSettings(before gjson.Result, changes map[string]string) {
	s.t.Helper()
	st.Expect(s.t, s.fields(s.send(200, "GET", "/invoice-settings", ""), nil), s.fields(before, changes))
}

//
// expectProblems checks the messages for a change that is refused.
//
func (s *invoicesTest) expectProblems(body string, errors string) {
	s.t.Helper()
	reply := s.send(400, "PUT", "/invoice-settings", body)
	st.Expect(s.t, reply.Get("errors").Raw, errors)
	st.Expect(s.t, reply.Get("code").String(), "validation_failed")
}

//
// category stores a category and returns its id.
//
func (s *invoicesTest) category(accountId uint, name string, kind string) uint {
	category := models.Category{AccountId: accountId, Name: name, Type: kind}
	st.Assert(s.t, s.db.New().Create(&category).Error, nil)

	return category.Id
}

//
// TestGetInvoiceSettings01 - a business that never saved its settings gets the defaults, and reading them stores nothing.
//
func TestGetInvoiceSettings01(t *testing.T) {
	s := newInvoicesTest(t)
	st.Expect(t, s.send(200, "GET", "/invoice-settings", "").Raw, firstInvoiceSettings)
	st.Expect(t, s.count("invoice_settings"), 0)
}

//
// TestGetInvoiceSettings02 - the next number is the one that the next invoice gets, and not the stored one.
//
func TestGetInvoiceSettings02(t *testing.T) {
	s := newInvoicesTest(t)
	s.configure(`{"number_prefix":"HS-","next_number":5}`)
	s.bill(`,"number":"HS-0042"`)

	reply := s.send(200, "GET", "/invoice-settings", "")
	st.Expect(t, reply.Get("next_number").Int(), int64(43))
	st.Expect(t, reply.Get("next_invoice_number").String(), "HS-0043")
	st.Expect(t, s.bill("").Get("number").String(), "HS-0043")
	st.Expect(t, s.send(200, "GET", "/invoice-settings", "").Get("next_invoice_number").String(), "HS-0044")
}

//
// TestPutInvoiceSettings01 - every field is stored and comes back tidied. Later a 0, a false and a blank are stored too.
//
func TestPutInvoiceSettings01(t *testing.T) {
	s := newInvoicesTest(t)
	consulting := s.category(33, "Consulting", "2")
	reply := s.configure(fmt.Sprintf(`{"number_prefix":" HS-","next_number":43,"number_padding":5,"default_terms":"upon_receipt","default_tax_name":" GST ",
		"default_tax_percent":5,"default_tax2_name":"PST","default_tax2_percent":7.125,"tax2_compound":true,"default_discount_percent":2.5,
		"default_subject":" Work\ndone ","default_notes":" Thank you.\n\nPay by check. ","accent_color":"#B3261E","page_size":"a4","income_category_id":%d}`, consulting))

	st.Expect(t, reply.Get("updated_at").Type, gjson.String)
	st.Expect(t, s.fields(reply, nil), s.fields(gjson.Parse(fmt.Sprintf(`{"number_prefix":"HS-","next_number":43,"number_padding":5,"next_invoice_number":"HS-00043","default_terms":"upon_receipt",`+
		`"default_tax_name":"GST","default_tax_percent":5,"default_tax2_name":"PST","default_tax2_percent":7.125,"tax2_compound":true,"default_discount_percent":2.5,`+
		`"default_subject":"Work done","default_notes":"Thank you.\n\nPay by check.","accent_color":"#b3261e","page_size":"a4","income_category_id":%d,`+
		`"income_category":{"id":%d,"name":"Consulting"}}`, consulting, consulting)), nil))
	st.Expect(t, s.send(200, "GET", "/invoice-settings", "").Raw, reply.Raw)
	st.Expect(t, s.count("invoice_settings"), 1)

	s.configure(`{"number_prefix":"","default_tax_name":"","default_tax_percent":0,"default_tax2_name":"","default_discount_percent":0,
		"default_subject":"","default_notes":"","income_category_id":0}`)
	s.expectSettings(reply, map[string]string{
		"number_prefix": `""`, "next_number": "1", "next_invoice_number": `"00001"`, "default_tax_name": `""`, "default_tax_percent": "0", "default_tax2_name": `""`,
		"default_tax2_percent": "0", "tax2_compound": "false", "default_discount_percent": "0", "default_subject": `""`, "default_notes": `""`,
		"income_category_id": "0", "income_category": `{"id":0,"name":"Sales"}`,
	})
}

//
// TestPutInvoiceSettings02 - a field that is missing or null keeps its value, whichever one is sent. What only the server
// works out is ignored.
//
func TestPutInvoiceSettings02(t *testing.T) {
	s := newInvoicesTest(t)
	before := s.configure(`{"number_prefix":"HS-","next_number":43,"number_padding":3,"default_terms":"net_15","default_tax_name":"GST","default_tax_percent":5,
		"default_tax2_name":"PST","default_tax2_percent":7,"tax2_compound":true,"default_discount_percent":1,"default_subject":"Work","default_notes":"Thanks",
		"accent_color":"#1f7a6d","page_size":"a4"}`)

	for field, value := range map[string]string{
		"default_terms": `"net_7"`, "default_tax_name": `"VAT"`, "default_tax_percent": "6", "default_tax2_name": `"QST"`, "default_tax2_percent": "8",
		"tax2_compound": "false", "default_discount_percent": "3", "default_subject": `"Design"`, "default_notes": `"Bye"`, "accent_color": `"#272f32"`, "page_size": `"letter"`,
	} {
		s.configure(fmt.Sprintf(`{"%s":%s}`, field, value))
		s.expectSettings(before, map[string]string{field: value})
		s.configure(fmt.Sprintf(`{"%s":%s}`, field, before.Get(field).Raw))
	}

	s.configure(`{}`)
	s.configure(`{"number_prefix":null,"next_number":null,"default_tax_percent":null,"tax2_compound":null,"default_notes":null}`)
	s.configure(`{"next_invoice_number":"ZZ-9","income_category":{"id":99,"name":"Theirs"},"updated_at":"2020-01-01T00:00:00Z","account_id":34}`)
	s.expectSettings(before, nil)
}

//
// TestPutInvoiceSettings03 - each field has a message of its own, all of them come at once, and nothing is stored.
//
func TestPutInvoiceSettings03(t *testing.T) {
	s := newInvoicesTest(t)
	long := func(letters int) string { return strings.Repeat("é", letters) }

	for body, errors := range map[string]string{
		`{"number_prefix":"` + long(21) + `"}`:                       `{"number_prefix":"That is too long. Use up to 20 characters."}`,
		`{"number_prefix":"2027"}`:                                   `{"number_prefix":"End with a letter or a sign, such as HS- or 2027-."}`,
		`{"next_number":0}`:                                          `{"next_number":"Type a number from 1 to 999,999,999."}`,
		`{"next_number":-5}`:                                         `{"next_number":"Type a number from 1 to 999,999,999."}`,
		`{"next_number":1000000000}`:                                 `{"next_number":"Type a number from 1 to 999,999,999."}`,
		`{"number_padding":0}`:                                       `{"number_padding":"Choose one from the list."}`,
		`{"number_padding":9}`:                                       `{"number_padding":"Choose one from the list."}`,
		`{"default_terms":"custom"}`:                                 `{"default_terms":"Choose one from the list."}`,
		`{"default_terms":""}`:                                       `{"default_terms":"Choose one from the list."}`,
		`{"page_size":"legal"}`:                                      `{"page_size":"Choose one from the list."}`,
		`{"default_discount_percent":100.5}`:                         `{"default_discount_percent":"Type a percentage from 0 to 100."}`,
		`{"default_tax_percent":-1}`:                                 `{"default_tax_percent":"Type a percentage from 0 to 100."}`,
		`{"default_tax_percent":8.2555}`:                             `{"default_tax_percent":"Type a percentage from 0 to 100."}`,
		`{"default_tax_percent":101,"default_tax2_percent":7}`:       `{"default_tax_percent":"Type a percentage from 0 to 100."}`,
		`{"default_tax_percent":5,"default_tax2_percent":100.001}`:   `{"default_tax2_percent":"Type a percentage from 0 to 100."}`,
		`{"default_tax2_percent":7}`:                                 `{"default_tax2_percent":"Fill in the first tax before the second."}`,
		`{"default_tax_percent":0,"default_tax2_percent":7}`:         `{"default_tax2_percent":"Fill in the first tax before the second."}`,
		`{"default_tax_name":"` + long(41) + `"}`:                    `{"default_tax_name":"That is too long. Use up to 40 characters."}`,
		`{"default_tax2_name":"` + long(41) + `"}`:                   `{"default_tax2_name":"That is too long. Use up to 40 characters."}`,
		`{"default_subject":"` + long(201) + `"}`:                    `{"default_subject":"That is too long. Use up to 200 characters."}`,
		`{"default_notes":"` + long(5001) + `"}`:                     `{"default_notes":"That is too long. Use up to 5,000 characters."}`,
		`{"accent_color":"2e6ea5"}`:                                  `{"accent_color":"Type a color such as #2e6ea5."}`,
		`{"accent_color":"#26a"}`:                                    `{"accent_color":"Type a color such as #2e6ea5."}`,
		`{"accent_color":""}`:                                        `{"accent_color":"Type a color such as #2e6ea5."}`,
		`{"income_category_id":999999}`:                              `{"income_category_id":"Choose an income category."}`,
		`{"default_subject":"Work","page_size":"x","next_number":0}`: `{"next_number":"Type a number from 1 to 999,999,999.","page_size":"Choose one from the list."}`,
	} {
		s.expectProblems(body, errors)
	}

	st.Expect(t, s.send(400, "PUT", "/invoice-settings", `{"next_number":"43"}`).Get("code").String(), "invalid_json")
	st.Expect(t, s.count("invoice_settings"), 0)

	s.configure(`{"number_prefix":"` + long(20) + `","default_tax_name":"` + long(40) + `","default_subject":"` + long(200) + `","default_notes":"` + long(5000) + `"}`)
	s.configure(`{"next_number":999999999,"number_padding":8,"default_terms":"net_60","default_discount_percent":100,"default_tax_percent":0.001}`)
	s.configure(`{"next_number":1,"number_padding":1,"default_terms":"upon_receipt"}`)
}

//
// TestPutInvoiceSettings04 - a number that is used is refused with the one to take. The present one always passes, and a
// new prefix starts at 1 or after its own highest number.
//
func TestPutInvoiceSettings04(t *testing.T) {
	s := newInvoicesTest(t)
	s.configure(`{"number_prefix":"HS-","next_number":42}`)
	s.bill("")
	used := `{"next_number":"HS-0042 is already used, so the next number has to be 43 or more."}`
	s.expectProblems(`{"next_number":42}`, used)
	s.expectProblems(`{"next_number":1}`, used)
	st.Expect(t, s.configure(`{"next_number":43,"default_tax_percent":5}`).Get("default_tax_percent").Int(), int64(5))

	// Another invoice came in while the form was open. What was not changed in the form is not sent, so the save works.
	s.bill("")
	st.Expect(t, s.configure(`{"default_tax_percent":6}`).Get("next_number").Int(), int64(44))
	st.Expect(t, s.configure(`{"next_number":44}`).Get("next_number").Int(), int64(44))

	st.Expect(t, s.configure(`{"number_prefix":"INV-"}`).Get("next_invoice_number").String(), "INV-0001")
	st.Expect(t, s.bill("").Get("number").String(), "INV-0001")
	st.Expect(t, s.configure(`{"number_prefix":"HS-"}`).Get("next_invoice_number").String(), "HS-0044")
	s.expectProblems(`{"number_prefix":"INV-","next_number":1}`, `{"next_number":"INV-0001 is already used, so the next number has to be 2 or more."}`)
	st.Expect(t, s.configure(`{"number_prefix":"INV-","next_number":300}`).Get("next_invoice_number").String(), "INV-0300")
	st.Expect(t, s.bill("").Get("number").String(), "INV-0300")
}

//
// TestPutInvoiceSettings05 - a tax without a name gets one, and the second tax goes away with the first. The switch goes
// with the second tax.
//
func TestPutInvoiceSettings05(t *testing.T) {
	s := newInvoicesTest(t)
	reply := s.configure(`{"default_tax_percent":5,"default_tax2_percent":7,"tax2_compound":true}`)
	st.Expect(t, reply.Get("default_tax_name").String(), "Tax")
	st.Expect(t, reply.Get("default_tax2_name").String(), "Tax 2")
	st.Expect(t, s.configure(`{"default_tax_name":"  "}`).Get("default_tax_name").String(), "Tax")

	s.configure(`{"default_tax_percent":0}`)
	s.expectSettings(reply, map[string]string{"default_tax_percent": "0", "default_tax2_percent": "0", "tax2_compound": "false"})

	// A 0 for the second tax is fine, and the first tax stays.
	reply = s.configure(`{"default_tax_percent":5,"default_tax2_percent":7,"tax2_compound":true}`)
	st.Expect(t, reply.Get("default_tax2_percent").Raw+reply.Get("tax2_compound").Raw, "7true")
	s.configure(`{"default_tax2_percent":0}`)
	s.expectSettings(reply, map[string]string{"default_tax2_percent": "0", "tax2_compound": "false"})

	// The switch can be set before the percentage is known.
	reply = s.configure(`{"tax2_compound":true}`)
	s.configure(`{"default_tax2_percent":7}`)
	s.expectSettings(reply, map[string]string{"default_tax2_percent": "7"})
}

//
// TestPutInvoiceSettings06 - only an income category of this business can be chosen. One that is gone, or that is for
// expenses now, reads as Sales.
//
func TestPutInvoiceSettings06(t *testing.T) {
	s := newInvoicesTest(t)
	consulting := s.category(33, "Consulting", "2")
	refused := `{"income_category_id":"Choose an income category."}`
	s.expectProblems(fmt.Sprintf(`{"income_category_id":%d}`, s.category(33, "Travel", "1")), refused)
	s.expectProblems(fmt.Sprintf(`{"income_category_id":%d}`, s.category(34, "Their income", "2")), refused)

	chosen := fmt.Sprintf(`{"income_category_id":%d}`, consulting)
	expect := func(reply gjson.Result, category string) {
		t.Helper()
		st.Expect(t, reply.Get("income_category").Raw, category)
		st.Expect(t, reply.Get("income_category_id").Raw, reply.Get("income_category.id").Raw)
	}

	expect(s.configure(chosen), fmt.Sprintf(`{"id":%d,"name":"Consulting"}`, consulting))

	kind := func(kind string) {
		st.Assert(t, s.db.New().Model(&models.Category{}).Where("CategoriesId = ?", consulting).UpdateColumn("CategoriesType", kind).Error, nil)
	}

	kind("1")
	expect(s.send(200, "GET", "/invoice-settings", ""), `{"id":0,"name":"Sales"}`)
	kind("2")
	expect(s.send(200, "GET", "/invoice-settings", ""), fmt.Sprintf(`{"id":%d,"name":"Consulting"}`, consulting))

	st.Expect(t, s.call(s.owner, "DELETE", fmt.Sprintf("/33/categories/%d", consulting), "").Code, 204)
	expect(s.send(200, "GET", "/invoice-settings", ""), `{"id":0,"name":"Sales"}`)
	expect(s.configure(`{"default_terms":"net_7"}`), `{"id":0,"name":"Sales"}`)
}

//
// TestPutInvoiceSettings07 - a member may not read or change the settings, an admin may, and another business keeps its
// own.
//
func TestPutInvoiceSettings07(t *testing.T) {
	s := newInvoicesTest(t)
	s.business(34, s.login("Sue", "Stranger", "sue@example.com"))
	theirs := models.InvoiceSettings{AccountId: 34, NumberPrefix: "T-", NextNumber: 9, NumberPadding: 2, DefaultNotes: "Theirs"}
	st.Assert(t, s.db.New().Create(&theirs).Error, nil)

	for _, method := range []string{"GET", "PUT"} {
		w := s.call(s.member, method, "/33/invoice-settings", `{"default_terms":"net_7"}`)
		st.Expect(t, w.Code, 403)
		st.Expect(t, w.Body.String(), forbiddenReply)
		st.Expect(t, s.call(s.owner, method, "/34/invoice-settings", `{"default_terms":"net_7"}`).Code >= 400, true)
	}

	st.Expect(t, s.send(200, "GET", "/invoice-settings", "").Raw, firstInvoiceSettings)
	st.Expect(t, s.ask(s.roleTest.admin, 200, "PUT", "/invoice-settings", `{"default_terms":"net_15","number_prefix":"HS-"}`).Get("default_terms").String(), "net_15")

	stored := models.InvoiceSettings{}
	st.Assert(t, s.db.New().Where("account_id = 34").First(&stored).Error, nil)
	stored.CreatedAt, stored.UpdatedAt = theirs.CreatedAt, theirs.UpdatedAt
	st.Expect(t, stored, theirs)
}

//
// TestInvoiceDefaults01 - a new invoice has the settings, what is sent with it wins, and an invoice that exists does not
// change.
//
func TestInvoiceDefaults01(t *testing.T) {
	s := newInvoicesTest(t)
	line := `,"lines":[{"description":"Design","unit_price_cents":10000}]`
	old := s.bill(line)
	s.configure(`{"number_prefix":"HS-","next_number":43,"default_terms":"net_15","default_tax_name":"GST","default_tax_percent":5,"default_tax2_name":"PST",
		"default_tax2_percent":7,"tax2_compound":true,"default_subject":"Work","default_notes":"Thank you."}`)

	// A preview shows the same as the invoice that is made after it.
	for _, reply := range []gjson.Result{s.send(200, "POST", "/invoices", s.newBody(`,"preview":true`+line)), s.bill(line)} {
		for field, want := range map[string]string{
			"number": `"HS-0043"`, "terms": `"net_15"`, "due_date": `"2027-02-16"`, "tax_name": `"GST"`, "tax_percent": "5", "tax2_name": `"PST"`, "tax2_percent": "7",
			"tax2_compound": "true", "discount_percent": "0", "subject": `"Work"`, "notes": `"Thank you."`, "tax_cents": "500", "tax2_cents": "735", "total_cents": "11235",
		} {
			st.Expect(t, field+" "+reply.Get(field).Raw, field+" "+want)
		}
	}

	untaxed := s.bill(line + `,"tax_percent":0,"subject":""`)
	st.Expect(t, untaxed.Get("total_cents").Int(), int64(10000))
	st.Expect(t, untaxed.Get("tax2_percent").Raw+untaxed.Get("tax2_compound").Raw+untaxed.Get("subject").Raw, `0false""`)
	st.Expect(t, s.send(200, "GET", fmt.Sprintf("/invoices/%d", idOf(old)), "").Raw, old.Raw)
}

/* End File */
