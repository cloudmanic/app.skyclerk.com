//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"fmt"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
)

const (
	invoiceUuid   = "5f0f6a52-7d1c-4b53-9d0a-2f2d1f1f6c11"
	noSuchInvoice = `{"code":"not_found","error":"Invoice not found."}`
)

// invoicesTest is a business with the client Acme Studio and the project Website refresh.
type invoicesTest struct {
	*timeTest
	now   time.Time
	today day.Day // The day of now, where the business is
}

//
// newInvoicesTest stores the business, and stops the clock of the server on February 12, 2027.
//
func newInvoicesTest(t *testing.T) *invoicesTest {
	s := &invoicesTest{timeTest: newTimeTest(t), now: time.Date(2027, 2, 12, 20, 0, 0, 0, time.UTC), today: "2027-02-12"}
	s.api.clock = func() time.Time { return s.now }

	return s
}

//
// newBody returns the body of a new invoice for Acme. The fields come last, so they replace the ones before.
//
func (s *invoicesTest) newBody(fields string) string {
	return fmt.Sprintf(`{"client_id":%d,"issue_date":"2027-02-01"%s}`, s.acme.Id, fields)
}

//
// editBody returns the least that a change has to send.
//
func (s *invoicesTest) editBody(number string, fields string) string {
	return s.newBody(fmt.Sprintf(`,"number":"%s","terms":"net_30","lines":[]%s`, number, fields))
}

//
// bill creates an invoice through the API.
//
func (s *invoicesTest) bill(fields string) gjson.Result {
	s.t.Helper()

	return s.send(201, "POST", "/invoices", s.newBody(fields))
}

//
// edit changes an invoice through the API and checks the status.
//
func (s *invoicesTest) edit(status int, id uint, body string) gjson.Result {
	s.t.Helper()

	return s.send(status, "PUT", fmt.Sprintf("/invoices/%d", id), body)
}

//
// write changes columns of an invoice as a later part of the app will, such as the one that sends it.
//
func (s *invoicesTest) write(id uint, columns map[string]interface{}) {
	st.Assert(s.t, s.db.New().Model(&models.Invoice{}).Where("id = ?", id).Updates(columns).Error, nil)
}

//
// stored makes an invoice directly in the database. The change is made before it is stored.
//
func (s *invoicesTest) stored(change func(i *models.Invoice)) models.Invoice {
	invoice := test.GetRandomInvoice(33, s.acme.Id)
	change(&invoice)
	st.Assert(s.t, s.db.New().Create(&invoice).Error, nil)

	return invoice
}

//
// count returns the number of rows in a table.
//
func (s *invoicesTest) count(table string) int {
	count := 0
	st.Assert(s.t, s.db.New().Table(table).Count(&count).Error, nil)

	return count
}

//
// numbers reads a list of invoices and returns their numbers, in the order of the reply.
//
func (s *invoicesTest) numbers(query string) string {
	s.t.Helper()
	numbers := []string{}

	for _, row := range s.send(200, "GET", "/invoices?"+query, "").Array() {
		numbers = append(numbers, row.Get("number").String())
	}

	return strings.Join(numbers, " ")
}

//
// idOf returns the id of an object in a reply.
//
func idOf(reply gjson.Result) uint {
	return uint(reply.Get("id").Uint())
}

//
// TestCreateInvoice01 - a client and a day are enough for a draft that is due in 30 days.
//
func TestCreateInvoice01(t *testing.T) {
	s := newInvoicesTest(t)
	reply := s.bill("")

	for field, want := range map[string]string{
		"number": `"0001"`, "state": `"draft"`, "display_status": `"draft"`, "source": `"blank"`, "issue_date": `"2027-02-01"`, "due_date": `"2027-03-03"`,
		"terms": `"net_30"`, "currency": `"USD"`, "lines": `[]`, "discount_percent": `0`, "tax_percent": `0`, "tax_name": `""`, "subject": `""`, "notes": `""`,
		"total_cents": `0`, "due_cents": `0`, "is_late": `false`, "client_uuid": `null`, "sent_at": `null`, "paid_on": `""`, "payment_lock": `null`,
		"online_payment": `{"available":false,"methods":[],"reason":"not_configured"}`,
		"created_by":     fmt.Sprintf(`{"id":%d,"name":"Olive Owner"}`, s.owner.Id),
	} {
		if got := reply.Get(field).Raw; got != want {
			t.Errorf("%s is %s and not %s", field, got, want)
		}
	}

	st.Expect(t, reply.Get("public_token").Exists() || reply.Get("problems").Exists(), false)
	st.Expect(t, s.bill("").Get("number").String(), "0002")
	st.Expect(t, s.send(200, "GET", fmt.Sprintf("/contacts/%d", s.acme.Id), "").Get("is_client").Bool(), true)

	// What the server works out cannot be sent.
	reply = s.bill(`,"id":7,"state":"paid","total_cents":5,"currency":"EUR","source":"time","paid_cents":5,"pay_card":true,"public_token":"x"`)
	st.Expect(t, reply.Get("id").Uint(), uint64(3))
	st.Expect(t, reply.Get("state").String()+reply.Get("currency").String()+reply.Get("source").String(), "draftUSDblank")
	st.Expect(t, reply.Get("total_cents").Int()+reply.Get("paid_cents").Int(), int64(0))
	st.Expect(t, reply.Get("pay_card").Bool(), false)
}

//
// TestCreateInvoice02 - every field of the reply, in its order, with what the business and the client have on paper.
//
func TestCreateInvoice02(t *testing.T) {
	t.Setenv("OBJECT_BASE_URL", "https://cdn.skyclerk.com")
	s := newInvoicesTest(t)
	logo := models.File{AccountId: 33, Name: "hilltop-logo.png", Path: "accounts/33/812_hilltop-logo.png"}
	st.Assert(t, s.db.New().Create(&logo).Error, nil)

	st.Assert(t, s.db.New().Model(&models.Account{}).Where("id = 33").Updates(map[string]interface{}{
		"name": "Hilltop Studio", "address": "410 Alder Street", "address_line2": "Suite 3", "city": "Newberg", "state": "OR", "zip": "97132",
		"country": "United States", "phone": "(503) 555-0142", "email": "hello@hilltopstudio.example", "website": "hilltopstudio.example",
		"tax_id": "EIN 12-3456789", "logo_file_id": logo.Id,
	}).Error, nil)

	st.Assert(t, s.db.New().Model(&s.acme).Updates(models.Contact{Address: "22 Mill Road", City: "Portland", State: "OR", Zip: "97201", Country: "united states"}).Error, nil)

	reply := s.bill(fmt.Sprintf(`,"client_uuid":"%s","number":"HS-0042","po_number":"PO-7781","subject":"Website refresh, January","terms":"net_30",
		"notes":"Thank you for the work. Questions? Just reply to the email.","discount_percent":10,"tax_name":"Sales tax","tax_percent":8.25,
		"tax2_name":"","tax2_percent":0,"tax2_compound":false,"lines":[
			{"kind":"service","description":"Design\nHome page","quantity":12.5,"unit_price_cents":9500,"taxed":true,"taxed2":true,"project_id":%d},
			{"description":"Development","quantity":8,"unit_price_cents":11000,"project_id":null},
			{"kind":"product","description":"Stock photos","unit_price_cents":4500,"taxed":false}]`, invoiceUuid, s.project))

	want := fmt.Sprintf(`{"id":1,"client_uuid":"%s","number":"HS-0042","po_number":"PO-7781","subject":"Website refresh, January",`+
		`"state":"draft","display_status":"draft","is_late":false,"days_late":0,"client":{"id":%d,"name":"Acme Studio"},`+
		`"from":{"name":"Hilltop Studio","address_line1":"410 Alder Street","address_line2":"Suite 3","city":"Newberg","state":"OR","zip":"97132",`+
		`"country":"United States","phone":"(503) 555-0142","email":"hello@hilltopstudio.example","website":"hilltopstudio.example","tax_id":"EIN 12-3456789",`+
		`"logo_url":"https://cdn.skyclerk.com/accounts/33/812_hilltop-logo.png?Expires=","address_lines":["410 Alder Street","Suite 3","Newberg, OR 97132"]},`+
		`"to":{"name":"Acme Studio","address_line1":"22 Mill Road","address_line2":"","city":"Portland","state":"OR","zip":"97201","country":"united states",`+
		`"address_lines":["22 Mill Road","Portland, OR 97201"]},"details_are_live":true,`+
		`"issue_date":"2027-02-01","due_date":"2027-03-03","terms":"net_30","currency":"USD","lines":[`+
		`{"id":1,"position":1,"kind":"service","description":"Design\nHome page","quantity":12.5,"unit_price_cents":9500,"amount_cents":118750,`+
		`"taxed":true,"taxed2":true,"project":{"id":%d,"name":"Website refresh","code":"WEB-01"},"time":null},`+
		`{"id":2,"position":2,"kind":"service","description":"Development","quantity":8,"unit_price_cents":11000,"amount_cents":88000,`+
		`"taxed":true,"taxed2":true,"project":null,"time":null},`+
		`{"id":3,"position":3,"kind":"product","description":"Stock photos","quantity":1,"unit_price_cents":4500,"amount_cents":4500,`+
		`"taxed":false,"taxed2":true,"project":null,"time":null}],`+
		`"discount_percent":10,"tax_name":"Sales tax","tax_percent":8.25,"tax2_name":"","tax2_percent":0,"tax2_compound":false,`+
		`"subtotal_cents":211250,"discount_cents":21125,"tax_cents":15351,"tax2_cents":0,"total_cents":205476,"paid_cents":0,"due_cents":205476,`+
		`"overpaid_cents":0,"refunded_cents":0,"notes":"Thank you for the work. Questions? Just reply to the email.",`+
		`"sent_at":null,"first_viewed_at":null,"last_viewed_at":null,"view_count":0,"paid_at":null,"paid_on":"","closed_at":null,`+
		`"pay_card":false,"pay_ach":false,"online_state":"none","online_payment":{"available":false,"methods":[],"reason":"not_configured"},"payment_lock":null,`+
		`"reminders_off":false,"source":"blank","created_by":{"id":%d,"name":"Olive Owner"},`+
		`"actions":["edit","send","mark_sent","record_payment","duplicate","delete"],`, invoiceUuid, s.acme.Id, s.project, s.owner.Id) + moments(reply)

	st.Expect(t, reply.Raw, want)
	st.Expect(t, s.send(200, "GET", "/invoices/1", "").Raw, want)
}

//
// TestCreateInvoice03 - what was sent wins over a default, also when it is a zero, a false or a blank. A tax that is on
// gets a name.
//
func TestCreateInvoice03(t *testing.T) {
	s := newInvoicesTest(t)
	reply := s.bill(`,"terms":"upon_receipt","tax_percent":0,"discount_percent":0,"notes":"","lines":[{"description":"Free","quantity":0,"unit_price_cents":900,"taxed":false,"taxed2":false}]`)
	st.Expect(t, reply.Get("due_date").String(), "2027-02-01")
	st.Expect(t, reply.Get("tax_name").String(), "")
	line := reply.Get("lines.0")
	st.Expect(t, line.Get("quantity").Raw+line.Get("amount_cents").Raw+line.Get("taxed").Raw+line.Get("taxed2").Raw, "00falsefalse")

	reply = s.bill(`,"terms":null,"tax_percent":5,"tax2_percent":9.975,"tax2_compound":true,"number":null,"lines":[{"description":"Work","unit_price_cents":100000,"kind":null,"quantity":null,"taxed":null}]`)
	st.Expect(t, reply.Get("terms").String(), "net_30")
	st.Expect(t, reply.Get("tax_name").String()+"/"+reply.Get("tax2_name").String(), "Tax/Tax 2")
	st.Expect(t, []int64{reply.Get("tax_cents").Int(), reply.Get("tax2_cents").Int(), reply.Get("total_cents").Int()}, []int64{5000, 10474, 115474})

	// These four print on one line.
	reply = s.bill(`,"subject":"A\nB","po_number":"A\r\nB","tax_percent":5,"tax_name":"A\nB","tax2_percent":5,"tax2_name":"A\nB"`)
	st.Expect(t, reply.Get("subject").String()+reply.Get("po_number").String()+reply.Get("tax_name").String()+reply.Get("tax2_name").String(), "A BA BA BA B")

	// An empty last row of a form is no line, and does not move the others.
	reply = s.bill(`,"lines":[{"description":" ","unit_price_cents":0},{"description":"Work"},{}]`)
	st.Expect(t, reply.Get("lines.#").Int(), int64(1))
	st.Expect(t, reply.Get("lines.0.position").Int(), int64(1))
}

//
// TestCreateInvoice04 - every field that can be wrong, with its message. Nothing is stored, and the preview says the same.
//
func TestCreateInvoice04(t *testing.T) {
	s := newInvoicesTest(t)
	const (
		percent  = "Type a percentage from 0 to 100, with up to 3 decimals."
		quantity = "Type a quantity from 0 to 999,999.99, with up to 2 decimals."
		tooLarge = "That price is too large."
	)

	for _, row := range []struct {
		fields string
		errors string
	}{
		{`,"client_id":null`, `{"client_id":"Choose a client."}`},
		{`,"issue_date":null,"terms":"net_31"`, `{"issue_date":"Choose a day.","terms":"Choose the payment terms from the list."}`},
		{`,"issue_date":"2027-02-30"`, `{"issue_date":"Choose a day."}`},
		{`,"number":"  "`, `{"number":"Type an invoice number."}`},
		{`,"number":"A\nB"`, `{"number":"Type an invoice number."}`},
		{`,"number":"` + strings.Repeat("é", 31) + `"`, `{"number":"An invoice number can be up to 30 characters."}`},
		{`,"due_date":"2027-02-20"`, `{"due_date":"Set the terms to custom to choose a due date."}`},
		{`,"terms":"net_30","due_date":"2027-03-03"`, `{"due_date":"Set the terms to custom to choose a due date."}`},
		{`,"terms":"custom"`, `{"due_date":"Choose a day."}`},
		{`,"terms":"custom","due_date":"soon"`, `{"due_date":"Choose a day."}`},
		{`,"terms":"custom","due_date":"2027-01-31"`, `{"due_date":"The due date is before the issue date."}`},
		{`,"terms":""`, `{"terms":"Choose the payment terms from the list."}`},
		{`,"discount_percent":100.001,"tax_percent":-1,"tax2_percent":1.2345`, `{"discount_percent":"` + percent + `","tax2_percent":"` + percent + `","tax_percent":"` + percent + `"}`},
		{`,"tax2_percent":5`, `{"tax2_percent":"Fill in the first tax before the second."}`},
		{`,"po_number":"` + strings.Repeat("x", 61) + `"`, `{"po_number":"That is too long. Use up to 60 characters."}`},
		{`,"subject":"` + strings.Repeat("x", 201) + `"`, `{"subject":"That is too long. Use up to 200 characters."}`},
		{`,"tax_name":"` + strings.Repeat("x", 41) + `","tax2_name":"` + strings.Repeat("x", 41) + `"`,
			`{"tax2_name":"That is too long. Use up to 40 characters.","tax_name":"That is too long. Use up to 40 characters."}`},
		{`,"notes":"` + strings.Repeat("x", 5001) + `"`, `{"notes":"That is too long. Use up to 5,000 characters."}`},

		// The place counts the empty row that is skipped.
		{`,"lines":[{},{"unit_price_cents":1},{"description":"A","quantity":-1},{"description":"B","quantity":1.234},{"description":"C","kind":"time"}]`,
			`{"lines.1.description":"Say what this line is for.","lines.2.quantity":"` + quantity + `","lines.3.quantity":"` + quantity + `","lines.4.kind":"Choose a kind from the list."}`},
		{`,"lines":[{"description":"A","unit_price_cents":1000000000001},{"description":"B","quantity":999999.99,"unit_price_cents":9000000000000000000}]`,
			`{"lines.0.unit_price_cents":"` + tooLarge + `","lines.1.unit_price_cents":"` + tooLarge + `"}`},
		{`,"lines":[{"description":"A","project_id":9999}]`, `{"lines.0.project_id":"Project not found."}`},
	} {
		st.Expect(t, s.send(400, "POST", "/invoices", s.newBody(row.fields)).Raw, `{"code":"validation_failed","errors":`+row.errors+`}`)
		st.Expect(t, s.send(200, "POST", "/invoices", s.newBody(row.fields+`,"preview":true`)).Get("problems").Raw, row.errors)
	}

	st.Expect(t, s.send(400, "POST", "/invoices", s.newBody(`,"client_uuid":"x"`)).Get("errors").Raw, `{"client_uuid":"The client_uuid field must be a UUID."}`)
	st.Expect(t, s.send(400, "POST", "/invoices", s.newBody(`,"tax_percent":"8"`)).Get("code").String(), "invalid_json")
	st.Expect(t, s.send(422, "POST", "/invoices", s.newBody(`,"lines":[{"description":"A","unit_price_cents":-1}]`)).Raw,
		`{"code":"total_below_zero","error":"An invoice cannot total less than zero."}`)

	st.Assert(t, s.db.New().Model(&models.Account{}).Where("id = 33").Update("currency", "JPY").Error, nil)
	st.Expect(t, s.send(400, "POST", "/invoices", s.newBody(`,"lines":[{"description":"A","unit_price_cents":12350},{"description":"B","unit_price_cents":12300}]`)).Get("errors").Raw,
		`{"lines.0.unit_price_cents":"This currency has no cents."}`)
	st.Expect(t, s.count("invoices")+s.count("invoice_lines")+s.count("invoice_settings"), 0)
}

//
// TestCreateInvoice05 - the same client_uuid twice gives one invoice, and the second body does not matter.
//
func TestCreateInvoice05(t *testing.T) {
	s := newInvoicesTest(t)
	first := s.bill(`,"client_uuid":"` + invoiceUuid + `"`)
	again := s.send(200, "POST", "/invoices", s.newBody(`,"client_uuid":"`+strings.ToUpper(invoiceUuid)+`","client_id":9999,"lines":[{"kind":"x"}]`))
	st.Expect(t, again.Raw, first.Raw)
	st.Expect(t, s.count("invoices"), 1)
}

//
// TestCreateInvoice06 - a typed number that is taken comes with the one to take instead. Only the same letters are the
// same number.
//
func TestCreateInvoice06(t *testing.T) {
	s := newInvoicesTest(t)
	s.bill(`,"number":"HS-0042"`)
	s.bill("")
	st.Expect(t, s.send(409, "POST", "/invoices", s.newBody(`,"number":" HS-0042 "`)).Raw,
		`{"code":"duplicate","details":{"field":"number","suggested_number":"HS-0044"},"error":"HS-0042 is already used. The next free number is HS-0044."}`)
	st.Expect(t, s.bill(`,"number":"hs-0042"`).Get("number").String(), "hs-0042")
	st.Expect(t, s.count("invoices"), 3)
}

//
// TestCreateInvoice07 - the client and the projects must be of this business, and the projects of this client. Archived
// ones are fine.
//
func TestCreateInvoice07(t *testing.T) {
	s := newInvoicesTest(t)
	s.business(34, s.owner)
	theirs := models.Contact{AccountId: 34, Name: "Theirs", Avatar: "a.png"}
	st.Assert(t, s.db.New().Create(&theirs).Error, nil)
	theirProject := test.GetRandomProject(34, theirs.Id)
	st.Assert(t, s.db.New().Create(&theirProject).Error, nil)
	northwind := s.contact(models.Contact{Name: "Northwind"})
	line := fmt.Sprintf(`,"lines":[{"description":"A","project_id":%d}]`, s.project)

	unknown := `{"code":"validation_failed","errors":{"client_id":"Client not found."}}`

	for _, preview := range []string{"", `,"preview":true`} {
		st.Expect(t, s.send(400, "POST", "/invoices", s.newBody(fmt.Sprintf(`,"client_id":%d`, theirs.Id)+preview)).Raw, unknown)
	}

	st.Expect(t, s.send(400, "POST", "/invoices", s.newBody(fmt.Sprintf(`,"lines":[{"description":"A","project_id":%d}]`, theirProject.Id))).Get("errors").Raw,
		`{"lines.0.project_id":"Project not found."}`)
	st.Expect(t, s.send(400, "POST", "/invoices", s.newBody(fmt.Sprintf(`,"client_id":%d`, northwind.Id)+line)).Get("errors").Raw,
		`{"lines.0.project_id":"That project belongs to another client."}`)

	s.send(200, "POST", fmt.Sprintf("/projects/%d/archive", s.project), "")
	s.send(200, "POST", fmt.Sprintf("/contacts/%d/archive", s.acme.Id), "")
	s.bill(line)
}

//
// TestPreviewInvoice01 - a preview has the defaults, the next number and the totals, and stores nothing.
//
func TestPreviewInvoice01(t *testing.T) {
	s := newInvoicesTest(t)
	st.Assert(t, s.db.New().Model(&models.Contact{}).Where("ContactsId = ?", s.acme.Id).UpdateColumn("is_client", false).Error, nil)

	for range 2 {
		reply := s.send(200, "POST", "/invoices", s.newBody(`,"lines":[],"preview":true,"client_uuid":"not a uuid"`))
		st.Expect(t, reply.Get("number").String()+reply.Get("due_date").String()+reply.Get("client.name").String(), "00012027-03-03Acme Studio")
		st.Expect(t, reply.Get("id").Raw+reply.Get("created_at").Raw+reply.Get("updated_at").Raw+reply.Get("client_uuid").Raw, "nullnullnullnull")
		st.Expect(t, reply.Get("problems").Raw+reply.Get("actions").Raw, "{}[]")
	}

	// Somebody who is still typing sees the totals of what can be read.
	reply := s.send(200, "POST", "/invoices", `{"preview":true,"number":"HS-0009","tax_percent":10,"lines":[{"id":4,"description":"","unit_price_cents":5000},{"description":"Work","quantity":2,"unit_price_cents":-500}]}`)
	st.Expect(t, reply.Get("problems").Raw, `{"client_id":"Choose a client.","issue_date":"Choose a day.","lines.0.description":"Say what this line is for."}`)
	st.Expect(t, reply.Get("lines.#.amount_cents").Raw, "[5000,-1000]")
	st.Expect(t, reply.Get("lines.0.id").Raw, "null")
	st.Expect(t, []int64{reply.Get("subtotal_cents").Int(), reply.Get("tax_cents").Int(), reply.Get("total_cents").Int()}, []int64{4000, 400, 4400})
	st.Expect(t, reply.Get("due_date").Raw+reply.Get("client").Raw, `""{"id":0,"name":""}`)

	st.Expect(t, s.count("invoices")+s.count("invoice_lines")+s.count("invoice_settings"), 0)
	isClient := 0
	st.Expect(t, s.db.New().Model(&models.Contact{}).Where("ContactsId = ? AND is_client = 1", s.acme.Id).Count(&isClient).Error, nil)
	st.Expect(t, isClient, 0)
}

//
// TestPreviewInvoice02 - a preview of a change keeps the ids and shows the state that a save would give, and leaves the
// invoice as it is. A state that forbids the change is an error here too.
//
func TestPreviewInvoice02(t *testing.T) {
	s := newInvoicesTest(t)
	invoice := s.bill(`,"lines":[{"description":"A","unit_price_cents":5000}]`)
	id, path := idOf(invoice), fmt.Sprintf("/invoices/%d", idOf(invoice))
	s.write(id, map[string]interface{}{"state": "paid", "paid_cents": 5000, "due_cents": 0, "paid_on": "2027-02-05", "paid_at": time.Now()})
	before := s.send(200, "GET", path, "").Raw

	line := fmt.Sprintf(`,"preview":true,"lines":[{"id":%s,"description":"A","unit_price_cents":5000},{"description":"B","unit_price_cents":700}]`, invoice.Get("lines.0.id").Raw)
	st.Expect(t, s.edit(409, id, s.editBody("0001", line)).Get("details").Raw, `{"fields":["lines"]}`)

	reply := s.edit(200, id, s.editBody("0001", line+`,"edit_paid":true`))
	st.Expect(t, reply.Get("state").String()+reply.Get("paid_on").String()+reply.Get("paid_at").Raw, "opennull")
	st.Expect(t, reply.Get("due_cents").Int(), int64(700))
	st.Expect(t, reply.Get("lines.#.id").Raw, "["+invoice.Get("lines.0.id").Raw+",null]")
	st.Expect(t, listed(reply), "edit send remind record_payment mark_draft write_off duplicate delete")
	st.Expect(t, reply.Get("problems").Raw, "{}")

	// The save refuses a total below what was paid. The preview still shows it.
	reply = s.edit(200, id, s.editBody("0001", `,"preview":true,"edit_paid":true`))
	st.Expect(t, reply.Get("total_cents").Int(), int64(0))
	st.Expect(t, reply.Get("overpaid_cents").Int(), int64(5000))
	st.Expect(t, s.edit(200, id, `{"preview":true,"edit_paid":true}`).Get("problems.lines").String(), "The lines field is required.")

	st.Expect(t, s.send(200, "GET", path, "").Raw, before)
	s.write(id, map[string]interface{}{"state": "closed"})
	st.Expect(t, s.edit(409, id, s.editBody("0001", line)).Get("code").String(), "invoice_closed")
	s.send(404, "PUT", "/invoices/9999", s.editBody("0001", `,"preview":true`))
}

//
// TestUpdateInvoice01 - one call keeps, changes, adds, moves and removes lines. The time of a line that is gone is
// unbilled again, and that of a line that only changed stays as it is.
//
func TestUpdateInvoice01(t *testing.T) {
	s := newInvoicesTest(t)
	invoice := s.bill(fmt.Sprintf(`,"po_number":"PO-1","discount_percent":5,"lines":[
		{"description":"One","unit_price_cents":1000,"project_id":%[1]d},{"description":"Two","unit_price_cents":2000},{"description":"Three","unit_price_cents":3000,"project_id":%[1]d}]`, s.project))
	id := idOf(invoice)
	lines := []uint{}

	for _, line := range invoice.Get("lines").Array() {
		lines = append(lines, idOf(line))
	}

	old := time.Now().Add(-time.Hour)
	onLine := func(line uint) uint {
		entry := s.track(s.project, s.design, func(e *models.TimeEntry) { e.InvoiceId, e.InvoiceLineId, e.UpdatedAt = id, line, old })
		return entry.Id
	}

	removed, kept := onLine(lines[0]), onLine(lines[2])
	st.Expect(t, s.send(200, "GET", fmt.Sprintf("/invoices/%d", id), "").Get("lines.0.time").Raw, `{"entry_count":1,"seconds":3600,"hours":1}`)

	reply := s.edit(200, id, s.editBody("0001", fmt.Sprintf(`,"lines":[{"description":"New","quantity":2,"unit_price_cents":50},
		{"id":%d,"description":"Three, changed","quantity":3,"unit_price_cents":1500,"taxed":false},{"id":%d,"description":"Two","unit_price_cents":2000}]`, lines[2], lines[1])))

	st.Expect(t, reply.Get("lines.#.description").Raw, `["New","Three, changed","Two"]`)
	st.Expect(t, reply.Get("lines.#.position").Raw, "[1,2,3]")
	st.Expect(t, reply.Get("lines.#.id").Raw, fmt.Sprintf("[4,%d,%d]", lines[2], lines[1]))
	st.Expect(t, reply.Get("lines.1.time.entry_count").Int(), int64(1))
	st.Expect(t, reply.Get("lines.1.project").Raw+reply.Get("lines.1.taxed").Raw, "nullfalse")
	st.Expect(t, reply.Get("total_cents").Int(), int64(6600))
	st.Expect(t, reply.Get("po_number").String()+reply.Get("discount_percent").Raw, "0")
	st.Expect(t, s.count("invoice_lines"), 3)

	entry := s.row(removed)
	st.Expect(t, []uint{entry.InvoiceId, entry.InvoiceLineId}, []uint{0, 0})
	st.Expect(t, entry.UpdatedAt.After(old), true)
	entry = s.row(kept)
	st.Expect(t, []uint{entry.InvoiceId, entry.InvoiceLineId}, []uint{id, lines[2]})
	st.Expect(t, entry.UpdatedAt.Equal(old), true)
	st.Expect(t, entry.ProjectId, s.project)

	// The line that holds time keeps the invoice with its client, until the line goes.
	northwind := s.contact(models.Contact{Name: "Northwind"})
	moved := fmt.Sprintf(`,"client_id":%d`, northwind.Id)
	st.Expect(t, s.edit(400, id, s.editBody("0001", moved+fmt.Sprintf(`,"lines":[{"id":%d,"description":"Three"}]`, lines[2]))).Get("errors").Raw,
		`{"client_id":"This draft holds time tracked for Acme Studio. Remove those lines before you change the client."}`)
	st.Expect(t, s.edit(400, id, s.editBody("0001", moved+fmt.Sprintf(`,"lines":[{"description":"Three","project_id":%d}]`, s.project))).Get("errors").Raw,
		`{"lines.0.project_id":"That project belongs to another client."}`)
	st.Expect(t, s.edit(200, id, s.editBody("0001", moved)).Get("client.name").String(), "Northwind")
	st.Expect(t, s.row(kept).InvoiceId, uint(0))
	st.Expect(t, s.send(200, "GET", fmt.Sprintf("/contacts/%d", northwind.Id), "").Get("is_client").Bool(), true)
}

//
// TestUpdateInvoice02 - a body that is not whole changes nothing. An empty list removes every line.
//
func TestUpdateInvoice02(t *testing.T) {
	s := newInvoicesTest(t)
	invoice := s.bill(`,"subject":"Before","lines":[{"description":"A","unit_price_cents":5000}]`)
	id := idOf(invoice)

	st.Expect(t, s.edit(400, id, s.newBody(`,"number":"0001","terms":"net_30","subject":"After"`)).Get("errors").Raw, `{"lines":"The lines field is required."}`)
	st.Expect(t, s.edit(400, id, s.editBody("0001", `,"lines":null`)).Get("errors").Raw, `{"lines":"The lines field is required."}`)
	st.Expect(t, s.edit(400, id, `{}`).Get("errors").Raw, `{"client_id":"Choose a client.","issue_date":"Choose a day.","lines":"The lines field is required.",`+
		`"number":"Type an invoice number.","terms":"Choose the payment terms from the list."}`)
	st.Expect(t, s.edit(400, id, s.editBody("0001", `,"due_date":"2027-03-03"`)).Get("errors").Raw, `{"due_date":"Set the terms to custom to choose a due date."}`)
	st.Expect(t, s.send(200, "GET", fmt.Sprintf("/invoices/%d", id), "").Raw, invoice.Raw)

	// A line with an id is never skipped.
	line := fmt.Sprintf(`,"lines":[{"id":%s,"description":""}]`, invoice.Get("lines.0.id").Raw)
	st.Expect(t, s.edit(400, id, s.editBody("0001", line)).Get("errors").Raw, `{"lines.0.description":"Say what this line is for."}`)

	reply := s.edit(200, id, s.editBody("0001", `,"terms":"custom","due_date":"2027-02-20"`))
	st.Expect(t, reply.Get("lines").Raw+reply.Get("due_date").String()+reply.Get("subject").String(), "[]2027-02-20")
	st.Expect(t, s.count("invoice_lines"), 0)

	// The due date moves along with the day, unless somebody chose it.
	st.Expect(t, s.edit(200, id, s.editBody("0001", `,"issue_date":"2027-02-10","terms":"custom","due_date":"2027-02-20"`)).Get("due_date").String(), "2027-02-20")
	st.Expect(t, s.edit(200, id, s.editBody("0001", `,"issue_date":"2027-02-10"`)).Get("due_date").String(), "2027-03-12")

	s.business(34, s.owner)
	s.write(id, map[string]interface{}{"account_id": 34})
	st.Expect(t, s.edit(404, id, s.editBody("0001", "")).Raw, noSuchInvoice)
	st.Expect(t, s.edit(404, id, `not json`).Raw, noSuchInvoice)
}

//
// TestUpdateInvoice03 - what each state lets somebody change, with and without edit_paid.
//
func TestUpdateInvoice03(t *testing.T) {
	s := newInvoicesTest(t)
	northwind := s.contact(models.Contact{Name: "Northwind"})
	invoice := s.bill(`,"tax_percent":8,"lines":[{"description":"A","unit_price_cents":5000}]`)
	id, line := idOf(invoice), fmt.Sprintf(`,"tax_percent":8,"tax_name":"Tax","lines":[{"id":%s,"description":"A","unit_price_cents":5000}]`, invoice.Get("lines.0.id").Raw)
	text := `,"subject":"Spring","notes":"Thanks","po_number":"PO-2"`

	// An open invoice keeps its client, and everything else can change.
	s.write(id, map[string]interface{}{"state": "open"})
	moved := fmt.Sprintf(`,"client_id":%d`, northwind.Id)
	st.Expect(t, s.edit(400, id, s.editBody("0001", line+moved)).Get("errors").Raw, `{"client_id":"The client of a sent invoice cannot change. Make a new invoice."}`)
	reply := s.edit(200, id, s.editBody("0009", line+`,"tax_percent":10`))
	st.Expect(t, reply.Get("number").String()+reply.Get("state").String(), "0009open")
	st.Expect(t, []int64{reply.Get("total_cents").Int(), reply.Get("due_cents").Int()}, []int64{5500, 5500})
	s.edit(200, id, s.editBody("0001", line))

	// A paid invoice takes three texts. Each other field is refused only when it differs.
	paidAt := time.Now().Add(-time.Hour)
	s.write(id, map[string]interface{}{"state": "paid", "paid_cents": 5400, "due_cents": 0, "paid_on": "2027-02-05", "paid_at": paidAt})
	reply = s.edit(200, id, s.editBody("0001", line+text))
	st.Expect(t, reply.Get("subject").String()+reply.Get("notes").String()+reply.Get("po_number").String(), "SpringThanksPO-2")
	st.Expect(t, reply.Get("state").String()+reply.Get("paid_at").String(), "paid"+paidAt.UTC().Format("2006-01-02T15:04:05Z"))

	for fields, names := range map[string]string{
		moved:                        `"client_id"`,
		`,"number":"0002"`:           `"number"`,
		`,"issue_date":"2027-02-02"`: `"issue_date"`,
		`,"terms":"net_15"`:          `"terms"`,
		`,"terms":"custom","due_date":"2027-03-04"`: `"due_date","terms"`,
		`,"discount_percent":1`:                     `"discount_percent"`,
		`,"tax_percent":9,"tax_name":"VAT"`:         `"tax_name","tax_percent"`,
		`,"tax2_percent":1`:                         `"tax2_name","tax2_percent"`,
		`,"tax2_compound":true`:                     `"tax2_compound"`,
		`,"lines":[]`:                               `"lines"`,
		`,"lines":[],"tax_percent":0,"tax_name":""`: `"tax_name","tax_percent","lines"`,
	} {
		st.Expect(t, s.edit(409, id, s.editBody("0001", line+text+fields)).Raw,
			`{"code":"invoice_paid","details":{"fields":[`+names+`]},"error":"This invoice is paid. Only the subject, notes and PO number can change."}`)
	}

	// A field that cannot be right has its own message, after the refusal of those that only differ.
	st.Expect(t, s.edit(409, id, s.editBody("", `,"tax_percent":8,"tax_name":"Tax"`)).Get("details").Raw, `{"fields":["lines"]}`)
	st.Expect(t, s.edit(400, id, s.editBody("", line)).Get("errors").Raw, `{"number":"Type an invoice number."}`)
	st.Expect(t, s.edit(400, id, s.editBody("0001", line+moved+`,"edit_paid":true`)).Get("errors").Raw, `{"client_id":"The client of a sent invoice cannot change. Make a new invoice."}`)
	st.Expect(t, s.edit(200, id, s.editBody("0005", line+`,"edit_paid":true`)).Get("number").String(), "0005")

	// A written-off invoice is refused for that alone, whatever the body holds.
	s.write(id, map[string]interface{}{"state": "closed"})

	for _, body := range []string{s.editBody("0005", line), s.editBody("0005", line+`,"edit_paid":true`), `{}`} {
		st.Expect(t, s.edit(409, id, body).Raw, `{"code":"invoice_closed","error":"This invoice is written off. Reopen it to make changes."}`)
	}
}

//
// TestUpdateInvoice04 - a larger total opens a paid invoice again. A smaller one may go down to what was paid, which makes
// the invoice paid, and never below.
//
func TestUpdateInvoice04(t *testing.T) {
	s := newInvoicesTest(t)
	id := idOf(s.bill(`,"lines":[{"description":"A","unit_price_cents":50000}]`))
	s.write(id, map[string]interface{}{"state": "paid", "paid_cents": 50000, "due_cents": 0, "paid_on": "2027-02-05", "paid_at": time.Now()})

	change := func(status int, cents int) gjson.Result {
		t.Helper()
		return s.edit(status, id, s.editBody("0001", fmt.Sprintf(`,"edit_paid":true,"lines":[{"description":"A","unit_price_cents":%d}]`, cents)))
	}

	reply := change(200, 60000)
	st.Expect(t, reply.Get("state").String()+reply.Get("paid_at").Raw+reply.Get("paid_on").Raw, `opennull""`)
	st.Expect(t, reply.Get("due_cents").Int(), int64(10000))

	st.Expect(t, change(422, 49999).Raw, `{"code":"total_below_paid","details":{"minimum_total_cents":50000,"paid_cents":50000},`+
		`"error":"This invoice already has $500.00 in payments, so the total cannot be less than that."}`)
	st.Expect(t, change(422, -1).Get("code").String(), "total_below_zero")
	st.Expect(t, s.send(200, "GET", fmt.Sprintf("/invoices/%d", id), "").Get("total_cents").Int(), int64(60000))

	reply = change(200, 50000)
	st.Expect(t, reply.Get("state").String()+reply.Get("paid_on").String(), "paid2027-02-01")
	st.Expect(t, reply.Get("paid_at").Type, gjson.String)
	st.Expect(t, reply.Get("due_cents").Int(), int64(0))

	// Without a payment that has a day, the day of being paid follows the issue date.
	paidAt := reply.Get("paid_at").String()
	reply = s.edit(200, id, s.editBody("0001", `,"issue_date":"2027-02-08","edit_paid":true,"lines":[{"description":"A","unit_price_cents":50000}]`))
	st.Expect(t, reply.Get("paid_on").String()+reply.Get("paid_at").String(), "2027-02-08"+paidAt)
}

//
// TestUpdateInvoice05 - a line of another invoice, one that is gone and one that is twice in the list are refused, and
// nothing changes.
//
func TestUpdateInvoice05(t *testing.T) {
	s := newInvoicesTest(t)
	first, second := s.bill(`,"lines":[{"description":"A"}]`), s.bill(`,"lines":[{"description":"B"}]`)
	own, other := first.Get("lines.0.id").Raw, second.Get("lines.0.id").Raw

	for _, ids := range [][2]string{{own, other}, {own, own}, {own, "9999"}} {
		st.Expect(t, s.edit(400, idOf(first), s.editBody("0001", fmt.Sprintf(`,"lines":[{"id":%s,"description":"A"},{"id":%s,"description":"X"}]`, ids[0], ids[1]))).Get("errors").Raw,
			`{"lines.1.id":"That line is no longer on this invoice. Reload the page and try again."}`)
	}

	st.Expect(t, s.send(200, "GET", fmt.Sprintf("/invoices/%d", idOf(first)), "").Raw, first.Raw)
	st.Expect(t, s.send(200, "GET", fmt.Sprintf("/invoices/%d", idOf(second)), "").Raw, second.Raw)
}

//
// TestUpdateInvoice06 - an invoice that was paid too much can still get another text.
//
func TestUpdateInvoice06(t *testing.T) {
	s := newInvoicesTest(t)
	invoice := s.bill(`,"lines":[{"description":"A","unit_price_cents":5000}]`)
	id := idOf(invoice)
	s.write(id, map[string]interface{}{"state": "paid", "paid_cents": 5500, "due_cents": -500, "paid_on": "2027-02-05", "paid_at": time.Now()})

	line := fmt.Sprintf(`,"notes":"Thanks","lines":[{"id":%s,"description":"A","unit_price_cents":5000}]`, invoice.Get("lines.0.id").Raw)
	reply := s.edit(200, id, s.editBody("0001", line))
	st.Expect(t, reply.Get("notes").String()+reply.Get("state").String(), "Thankspaid")
	st.Expect(t, []int64{reply.Get("due_cents").Int(), reply.Get("overpaid_cents").Int(), reply.Get("paid_cents").Int()}, []int64{0, 500, 5500})
	st.Expect(t, s.send(200, "GET", "/invoices", "").Get("0.due_cents").Int(), int64(0))
}

//
// TestDeleteInvoice01 - a delete takes the lines along, frees the time and the number, and leaves the client, the project
// and the entries.
//
func TestDeleteInvoice01(t *testing.T) {
	s := newInvoicesTest(t)
	invoice := s.bill(fmt.Sprintf(`,"lines":[{"description":"A","project_id":%d}]`, s.project))
	id, path := idOf(invoice), fmt.Sprintf("/invoices/%d", idOf(invoice))
	entry := s.track(s.project, s.design, func(e *models.TimeEntry) { e.InvoiceId, e.InvoiceLineId = id, idOf(invoice.Get("lines.0")) })

	s.business(34, s.owner)
	w := s.call(s.owner, "DELETE", "/34"+path, "")
	st.Expect(t, w.Code, 404)
	st.Expect(t, w.Body.String(), noSuchInvoice)
	st.Expect(t, s.call(s.owner, "GET", "/34"+path, "").Code, 404)
	st.Expect(t, s.count("invoice_lines"), 1)

	s.send(204, "DELETE", path, "")
	st.Expect(t, s.count("invoices")+s.count("invoice_lines"), 0)
	st.Expect(t, s.row(entry.Id).InvoiceId+s.row(entry.Id).InvoiceLineId, uint(0))
	st.Expect(t, s.bill("").Get("number").String(), "0001")
	s.send(200, "GET", fmt.Sprintf("/projects/%d", s.project), "")
	st.Expect(t, s.send(404, "DELETE", "/invoices/9999", "").Raw, noSuchInvoice)
}

//
// TestGetInvoices01 - each filter, each order, the pages and a row.
//
func TestGetInvoices01(t *testing.T) {
	s := newInvoicesTest(t)
	st.Expect(t, s.send(200, "GET", "/invoices", "").Raw, "[]")

	northwind := s.contact(models.Contact{FirstName: "Nora", LastName: "West"})
	today, now := s.today, s.now
	earlier := now.Add(-time.Hour)

	add := func(head string, value int64, change func(i *models.Invoice)) models.Invoice {
		return s.stored(func(i *models.Invoice) {
			i.Number, i.NumberHead, i.NumberValue = fmt.Sprint(head, value), head, value
			i.IssueDate, i.DueDate = "2027-02-01", today
			i.TotalCents, i.DueCents = 1000*value, 1000*value
			change(i)
		})
	}

	draft := add("HS-", 9, func(i *models.Invoice) { i.Subject, i.IssueDate = "Save 100% now", "2027-01-31" })
	add("HS-", 10, func(i *models.Invoice) { i.State, i.SentAt, i.Subject = "open", &now, "Save 1000 now" })
	add("HS-", 11, func(i *models.Invoice) {
		i.State, i.SentAt, i.LastViewedAt, i.ContactId = "open", &earlier, &now, northwind.Id
	})
	add("HS-", 12, func(i *models.Invoice) {
		i.State, i.PaidCents, i.DueCents, i.DueDate = "open", 2000, 10000, today.AddDays(5)
	})
	add("A-", 50, func(i *models.Invoice) { i.State, i.DueDate, i.IssueDate = "open", today.AddDays(-3), "2027-02-02" })
	add("A-", 60, func(i *models.Invoice) { i.State, i.PaidOn, i.DueCents = "paid", "2027-02-09", -500 })
	add("A-", 70, func(i *models.Invoice) { i.State, i.ClosedAt = "closed", &now })
	add("ZZ-", 1, func(i *models.Invoice) { i.AccountId = 34 })

	// Two lines for the project do not show the invoice twice.
	for range 2 {
		st.Assert(t, s.db.New().Create(&models.InvoiceLine{AccountId: 33, InvoiceId: draft.Id, ProjectId: s.project}).Error, nil)
	}

	for query, numbers := range map[string]string{
		"":                                        "A-50 A-70 A-60 HS-12 HS-11 HS-10 HS-9",
		"state=draft":                             "HS-9",
		"state=paid,closed":                       "A-70 A-60",
		"display_status=draft":                    "HS-9",
		"display_status=sent":                     "HS-10",
		"display_status=viewed":                   "HS-11",
		"display_status=partial":                  "HS-12",
		"display_status=late":                     "A-50",
		"display_status=paid":                     "A-60",
		"display_status=written_off":              "A-70",
		"display_status=late,viewed":              "A-50 HS-11",
		"state=open&display_status=paid":          "",
		fmt.Sprintf("client_id=%d", northwind.Id): "HS-11",
		fmt.Sprintf("client_id=%d,%d", northwind.Id, 9999): "HS-11",
		"client_id=9999": "",
		fmt.Sprintf("project_id=%d,9999", s.project): "HS-9",
		"project_id=9999":                                "",
		"from=2027-02-02":                                "A-50",
		"to=2027-01-31":                                  "HS-9",
		"from=2027-01-31&to=2027-02-01":                  "A-70 A-60 HS-12 HS-11 HS-10 HS-9",
		"search=hs-1":                                    "HS-12 HS-11 HS-10",
		"search=" + url.QueryEscape("100%"):              "HS-9",
		"search=" + url.QueryEscape("_"):                 "",
		"search=" + url.QueryEscape("nora we"):           "HS-11",
		"search=acme&state=open":                         "A-50 HS-12 HS-10",
		"order=number&sort=asc":                          "A-50 A-60 A-70 HS-9 HS-10 HS-11 HS-12",
		"order=number":                                   "HS-12 HS-11 HS-10 HS-9 A-70 A-60 A-50",
		"order=client&sort=asc":                          "A-70 A-60 A-50 HS-12 HS-10 HS-9 HS-11",
		"order=due_date&sort=asc":                        "A-50 A-70 A-60 HS-11 HS-10 HS-9 HS-12",
		"order=total_cents":                              "A-70 A-60 A-50 HS-12 HS-11 HS-10 HS-9",
		"order=due_cents&sort=asc":                       "A-60 HS-9 HS-12 HS-10 HS-11 A-50 A-70",
		"order=paid_on&limit=1":                          "A-60",
		"order=updated_at&sort=asc&limit=1":              "HS-9",
		"order=id&sort=asc&limit=2&page=2":               "HS-11 HS-12",
		"updated_since=2099-01-01T00:00:00Z":             "",
		"updated_since=2020-01-01T00:00:00Z&state=draft": "HS-9",
	} {
		if got := s.numbers(query); got != numbers {
			t.Errorf("%s gives %s and not %s", query, got, numbers)
		}
	}

	for query, message := range map[string]string{
		"state=sent":                    "The state parameter must be one or more of: draft, open, paid, closed.",
		"state=draft,":                  "The state parameter must be one or more of: draft, open, paid, closed.",
		"display_status=open":           "The display_status parameter must be one or more of: draft, sent, viewed, partial, late, paid, written_off.",
		"order=subject":                 "The order parameter must be one of: client, due_cents, due_date, id, issue_date, number, paid_on, total_cents, updated_at.",
		"client_id=x":                   "The client_id parameter must be one id, or several separated by commas.",
		"project_id=x":                  "The project_id parameter must be one id, or several separated by commas.",
		"from=2027-02-30":               "The from parameter must be a date such as 2027-03-02.",
		"to=soon":                       "The to parameter must be a date such as 2027-03-02.",
		"from=2027-02-02&to=2027-02-01": "The to parameter must not be before the from parameter.",
	} {
		reply := s.send(400, "GET", "/invoices?"+query, "")
		st.Expect(t, reply.Get("code").String(), "invalid_parameter")
		st.Expect(t, reply.Get("error").String(), message)
	}

	w := s.call(s.owner, "GET", "/33/invoices?limit=3&page=3", "")
	st.Expect(t, gjson.Get(w.Body.String(), "#").Int(), int64(1))
	st.Expect(t, w.Header().Get("X-Last-Page"), "true")
	st.Expect(t, w.Header().Get("X-No-Limit-Count"), "7")

	row := s.send(200, "GET", "/invoices?display_status=late", "").Get("0")
	st.Expect(t, row.Raw, fmt.Sprintf(`{"id":5,"number":"A-50","client":{"id":%d,"name":"Acme Studio"},"subject":"","state":"open","display_status":"late","is_late":true,"days_late":3,`+
		`"issue_date":"2027-02-02","due_date":"%s","terms":"net_30","currency":"USD","total_cents":50000,"paid_cents":0,"due_cents":50000,"paid_on":"","closed_at":null,`+
		`"sent_at":null,"last_viewed_at":null,"online_state":"none","updated_at":%s}`, s.acme.Id, today.AddDays(-3), row.Get("updated_at").Raw))
	st.Expect(t, s.send(200, "GET", fmt.Sprintf("/invoices?client_id=%d", northwind.Id), "").Get("0.client.name").String(), "Nora West")
}

//
// TestGetInvoices02 - late follows the day of the business, in every reply. In the first zone it is still the due date.
//
func TestGetInvoices02(t *testing.T) {
	s := newInvoicesTest(t)
	s.now = time.Date(2027, 3, 4, 10, 30, 0, 0, time.UTC)
	s.stored(func(i *models.Invoice) { i.State, i.DueDate = "open", "2027-03-03" })

	for zone, late := range map[string]bool{"Pacific/Pago_Pago": false, "Pacific/Kiritimati": true} {
		st.Assert(t, s.db.New().Model(&models.Account{}).Where("id = 33").Update("time_zone", zone).Error, nil)
		st.Expect(t, s.send(200, "GET", "/invoices", "").Get("0.is_late").Bool(), late)
		st.Expect(t, len(s.numbers("display_status=late")) > 0, late)
		st.Expect(t, s.send(200, "GET", "/invoices/1", "").Get("is_late").Bool(), late)
		st.Expect(t, s.send(200, "GET", "/invoice-summary", "").Get("late.count").Int() == 1, late)
		st.Expect(t, s.send(200, "GET", fmt.Sprintf("/contacts/%d", s.acme.Id), "").Get("late_cents").Int() > 0, late)
	}
}

//
// TestGetInvoiceSummary01 - late is a part of open, drafts are apart, and what was paid too much does not make the sum of
// the others smaller. Another currency is only counted.
//
func TestGetInvoiceSummary01(t *testing.T) {
	s := newInvoicesTest(t)
	northwind := s.contact(models.Contact{Name: "Northwind"})
	today, year := s.today, "2027-01-01"

	add := func(state string, due int64, date day.Day, change func(i *models.Invoice)) {
		s.stored(func(i *models.Invoice) {
			i.State, i.DueCents, i.TotalCents, i.DueDate = state, due, due, date
			change(i)
		})
	}

	same := func(i *models.Invoice) {}
	add("open", 7000, today, same)
	add("open", 500, today.AddDays(-1), func(i *models.Invoice) { i.TotalCents = 900 })
	add("open", -300, today.AddDays(-1), same)
	add("open", 40, today.AddDays(-9), func(i *models.Invoice) { i.ContactId = northwind.Id })
	add("draft", 2000, today.AddDays(-1), same)
	add("draft", 100, today, func(i *models.Invoice) { i.ContactId = northwind.Id })
	add("paid", 0, today.AddDays(-1), func(i *models.Invoice) { i.TotalCents = 9999 })
	add("closed", 9999, today.AddDays(-1), same)
	add("open", 9999, today.AddDays(-1), func(i *models.Invoice) { i.Currency = "EUR" })
	add("draft", 9999, today, func(i *models.Invoice) { i.Currency = "EUR" })
	add("paid", 0, today, func(i *models.Invoice) { i.Currency = "EUR" })
	add("open", 9999, today, func(i *models.Invoice) { i.AccountId = 34 })

	want := func(open string, late string, draft string, from string, to day.Day, other int) string {
		return fmt.Sprintf(`{"currency":"USD","today":"%s","open":%s,"late":%s,"draft":%s,"paid":{"from":"%s","to":"%s","count":0,"amount_cents":0},"other_currency_count":%d}`,
			today, open, late, draft, from, to, other)
	}

	st.Expect(t, s.send(200, "GET", "/invoice-summary", "").Raw,
		want(`{"count":4,"due_cents":7540}`, `{"count":3,"due_cents":540}`, `{"count":2,"total_cents":2100}`, year, today, 2))
	st.Expect(t, s.send(200, "GET", fmt.Sprintf("/invoice-summary?client_id=%d&from=2027-01-15&to=2027-01-20", northwind.Id), "").Raw,
		want(`{"count":1,"due_cents":40}`, `{"count":1,"due_cents":40}`, `{"count":1,"total_cents":100}`, "2027-01-15", "2027-01-20", 0))
	st.Expect(t, s.send(200, "GET", "/invoice-summary?client_id=9999", "").Get("open").Raw, `{"count":0,"due_cents":0}`)

	for _, query := range []string{"from=2027-01-01", "to=2027-01-01", "from=x&to=2027-01-01", "from=2027-01-02&to=2027-01-01", "client_id=1,2", "client_id=x"} {
		st.Expect(t, s.send(400, "GET", "/invoice-summary?"+query, "").Get("code").String(), "invalid_parameter")
	}

	// The figures of a client are the same sums.
	acme := s.send(200, "GET", fmt.Sprintf("/contacts/%d", s.acme.Id), "")
	st.Expect(t, []int64{acme.Get("outstanding_cents").Int(), acme.Get("late_cents").Int()}, []int64{7500, 500})
}

//
// TestInvoiceRoles01 - a member may do nothing with invoices, and an admin everything.
//
func TestInvoiceRoles01(t *testing.T) {
	s := newInvoicesTest(t)
	id := idOf(s.bill(""))
	path := fmt.Sprintf("/33/invoices/%d", id)

	for _, route := range []struct {
		method string
		path   string
		body   string
		status int
	}{
		{"GET", "/33/invoices", "", 200},
		{"GET", path, "", 200},
		{"GET", "/33/invoice-summary", "", 200},
		{"POST", "/33/invoices", s.newBody(`,"preview":true`), 200},
		{"POST", "/33/invoices", s.newBody(""), 201},
		{"PUT", path, s.editBody("0001", ""), 200},
		{"DELETE", path, "", 204},
	} {
		w := s.call(s.member, route.method, route.path, route.body)
		st.Expect(t, w.Code, 403)
		st.Expect(t, w.Body.String(), forbiddenReply)
		st.Expect(t, s.call(s.roleTest.admin, route.method, route.path, route.body).Code, route.status)
	}
}

/* End File */
