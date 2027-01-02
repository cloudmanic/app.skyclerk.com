//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/models"
)

// writeOffStore notes what a write-off is asked to do, because the note is in no reply.
type writeOffStore struct {
	models.Datastore
	calls []string
}

//
// WriteOffInvoice notes the call and does it.
//
func (w *writeOffStore) WriteOffInvoice(accountId uint, userId uint, id uint, note string, now time.Time) error {
	w.calls = append(w.calls, fmt.Sprintf("%d %d %d %s", accountId, userId, id, note))

	return w.Datastore.WriteOffInvoice(accountId, userId, id, note, now)
}

// oneLine is a line of 50.00 for the body of an invoice.
const oneLine = `,"lines":[{"description":"Design","unit_price_cents":5000}]`

//
// act does an action on an invoice as the owner, checks the status, and returns the reply.
//
func (s *invoicesTest) act(status int, id uint, action string, body string) gjson.Result {
	s.t.Helper()

	return s.send(status, "POST", fmt.Sprintf("/invoices/%d/%s", id, action), body)
}

//
// get reads an invoice through the API.
//
func (s *invoicesTest) get(id uint) gjson.Result {
	s.t.Helper()

	return s.send(200, "GET", fmt.Sprintf("/invoices/%d", id), "")
}

//
// row reads an invoice from the database.
//
func (s *invoicesTest) invoice(id uint) models.Invoice {
	invoice := models.Invoice{}
	st.Assert(s.t, s.db.New().First(&invoice, id).Error, nil)

	return invoice
}

//
// pay writes what a payment will: the money that came, and then the rule for the state.
//
func (s *invoicesTest) pay(id uint, cents int64) {
	s.t.Helper()
	invoice := s.invoice(id)
	s.write(id, map[string]interface{}{"paid_cents": cents, "due_cents": invoice.TotalCents - cents})
	invoice = s.invoice(id)
	st.Assert(s.t, models.SettleInvoice(s.db, &invoice, s.now), nil)
}

//
// listed returns the actions of a reply as one text.
//
func listed(reply gjson.Result) string {
	actions := []string{}

	for _, action := range reply.Get("actions").Array() {
		actions = append(actions, action.String())
	}

	return strings.Join(actions, " ")
}

//
// TestMarkSent01 - a draft becomes open and keeps its number and its dates. The reply is the one that GET gives.
//
func TestMarkSent01(t *testing.T) {
	s := newInvoicesTest(t)
	draft := s.bill(oneLine)
	id := idOf(draft)
	st.Expect(t, draft.Get("details_are_live").Bool(), true)

	reply := s.act(200, id, "mark-sent", "")
	st.Expect(t, reply.Raw, s.get(id).Raw)
	st.Expect(t, reply.Get("state").String()+" "+reply.Get("display_status").String(), "open sent")
	st.Expect(t, reply.Get("sent_at").String(), "2027-02-12T20:00:00Z")
	st.Expect(t, reply.Get("details_are_live").Raw, "false")
	st.Expect(t, reply.Get("due_cents").Int(), int64(5000))
	st.Expect(t, listed(reply), "edit send remind record_payment mark_draft write_off duplicate delete")

	for _, field := range []string{"number", "issue_date", "due_date", "lines", "from.name", "to", "client", "created_by", "paid_at", "paid_on"} {
		st.Expect(t, reply.Get(field).Raw, draft.Get(field).Raw)
	}

	stored := s.invoice(id)
	st.Expect(t, len(stored.FromSnapshot) > 0 && len(stored.ToSnapshot) > 0, true)

	// The link to the logo is not in the copy, and neither is anything that only a document needs in the reply.
	st.Expect(t, reply.Get("from.logo_file_id").Exists(), false)

	// Sent after its due date, it is late from the start.
	old := idOf(s.bill(oneLine + `,"issue_date":"2026-12-01"`))
	st.Expect(t, s.act(200, old, "mark-sent", "{}").Get("display_status").String(), "late")
}

//
// TestMarkSent02 - a sent invoice keeps the names, the address and the logo it was sent with. A draft, the list and the name
// of the client follow the change.
//
func TestMarkSent02(t *testing.T) {
	t.Setenv("OBJECT_BASE_URL", "https://cdn.skyclerk.com")
	s := newInvoicesTest(t)
	logos := []models.File{{AccountId: 33, Name: "old.png", Path: "accounts/33/old.png"}, {AccountId: 33, Name: "new.png", Path: "accounts/33/new.png"}}

	for key := range logos {
		st.Assert(t, s.db.New().Create(&logos[key]).Error, nil)
	}

	business := func(name string, logo uint) {
		_, err := s.db.SetBusinessLogo(33, logo)
		st.Assert(t, err, nil)
		s.send(200, "PUT", "/business-profile", fmt.Sprintf(`{"name":"%s","address_line1":"410 Alder Street","country":"United States","time_zone":"America/Los_Angeles","week_start":"monday"}`, name))
	}

	client := func(name string, street string) {
		s.send(200, "PUT", fmt.Sprintf("/contacts/%d", s.acme.Id), fmt.Sprintf(`{"name":"%s","address":"%s","city":"Portland","country":"Canada","is_client":true}`, name, street))
	}

	expect := func(reply gjson.Result, from string, to string, street string, logo string) {
		t.Helper()
		st.Expect(t, reply.Get("from.name").String(), from)
		st.Expect(t, reply.Get("to.name").String(), to)
		st.Expect(t, reply.Get("to.address_lines").Raw, fmt.Sprintf(`["%s","Portland","Canada"]`, street))
		st.Expect(t, strings.Contains(reply.Get("from.logo_url").String(), "/accounts/33/"+logo), true)
	}

	business("Hilltop Studio", logos[0].Id)
	client("Acme Studio", "22 Mill Road")
	sent, draft := idOf(s.bill(oneLine)), idOf(s.bill(oneLine))
	expect(s.act(200, sent, "mark-sent", ""), "Hilltop Studio", "Acme Studio", "22 Mill Road", "old.png")

	business("Hilltop", logos[1].Id)
	client("Acme Inc", "9 Other Road")
	reply := s.get(sent)
	expect(reply, "Hilltop Studio", "Acme Studio", "22 Mill Road", "old.png")
	st.Expect(t, reply.Get("client.name").String(), "Acme Inc")
	expect(s.get(draft), "Hilltop", "Acme Inc", "9 Other Road", "new.png")

	// A change of the invoice does not touch them. Going back to draft is the way to correct them.
	line := fmt.Sprintf(`,"lines":[{"id":%s,"description":"Design","unit_price_cents":7000}]`, reply.Get("lines.0.id").Raw)
	expect(s.edit(200, sent, s.editBody("0001", line)), "Hilltop Studio", "Acme Studio", "22 Mill Road", "old.png")
	expect(s.act(200, sent, "mark-draft", ""), "Hilltop", "Acme Inc", "9 Other Road", "new.png")
	reply = s.act(200, sent, "mark-sent", "")
	expect(reply, "Hilltop", "Acme Inc", "9 Other Road", "new.png")
	st.Expect(t, reply.Get("details_are_live").Raw, "false")
}

//
// TestMarkSent03 - an invoice without lines is not sent. One with a total of 0 is paid at once, on its issue date, and can
// go back to draft.
//
func TestMarkSent03(t *testing.T) {
	s := newInvoicesTest(t)
	empty := s.bill("")
	st.Expect(t, s.act(422, idOf(empty), "mark-sent", "").Raw, `{"code":"no_lines","error":"Add at least one line before you send this invoice."}`)
	st.Expect(t, s.get(idOf(empty)).Raw, empty.Raw)
	st.Expect(t, listed(empty), "edit duplicate delete")

	id := idOf(s.bill(`,"discount_percent":100` + oneLine))
	reply := s.act(200, id, "mark-sent", "")
	st.Expect(t, reply.Get("state").String()+reply.Get("paid_on").String(), "paid2027-02-01")
	st.Expect(t, reply.Get("paid_at").String()+reply.Get("sent_at").String(), "2027-02-12T20:00:00Z2027-02-12T20:00:00Z")
	st.Expect(t, reply.Get("details_are_live").Raw, "false")
	st.Expect(t, listed(reply), "edit mark_draft duplicate delete")

	// A second press finds it as the first one left it.
	s.now = s.now.Add(time.Hour)
	st.Expect(t, s.act(200, id, "mark-sent", "").Raw, reply.Raw)

	reply = s.act(200, id, "mark-draft", "")
	st.Expect(t, reply.Get("state").String()+reply.Get("paid_on").String()+reply.Get("paid_at").Raw+reply.Get("sent_at").Raw, "draftnullnull")
}

//
// TestMarkSent04 - many presses at the same moment all get 200 and the same invoice. A later one moves nothing.
//
func TestMarkSent04(t *testing.T) {
	s := newInvoicesTest(t)
	id := idOf(s.bill(oneLine))
	replies, group := make([]string, 8), sync.WaitGroup{}

	for key := range replies {
		group.Add(1)

		go func() {
			defer group.Done()
			w := s.call(s.owner, "POST", fmt.Sprintf("/33/invoices/%d/mark-sent", id), "")
			replies[key] = fmt.Sprint(w.Code, w.Body.String())
		}()
	}

	group.Wait()
	s.now = s.now.Add(time.Hour)
	reply := s.act(200, id, "mark-sent", "")
	st.Expect(t, reply.Get("sent_at").String(), "2027-02-12T20:00:00Z")

	for _, text := range replies {
		st.Expect(t, text, "200"+reply.Raw)
	}
}

//
// TestMarkDraft01 - back in draft the invoice is not sent, shows live values and can get another client. Its tracked time
// stays on its line.
//
func TestMarkDraft01(t *testing.T) {
	s := newInvoicesTest(t)
	invoice := s.bill(oneLine)
	id, line := idOf(invoice), idOf(invoice.Get("lines.0"))
	entry := s.track(s.project, s.design, func(e *models.TimeEntry) { e.InvoiceId, e.InvoiceLineId = id, line })
	s.act(200, id, "mark-sent", "")
	s.write(id, map[string]interface{}{"first_viewed_at": s.now, "last_viewed_at": s.now, "view_count": 2})

	reply := s.act(200, id, "mark-draft", "{}")
	st.Expect(t, reply.Get("state").String()+reply.Get("sent_at").Raw+reply.Get("details_are_live").Raw, "draftnulltrue")
	st.Expect(t, reply.Get("view_count").Raw+reply.Get("last_viewed_at").String(), "22027-02-12T20:00:00Z")
	st.Expect(t, listed(reply), "edit send mark_sent record_payment duplicate delete")
	st.Expect(t, reply.Get("lines.0.time.entry_count").Int(), int64(1))
	st.Expect(t, []uint{s.timeTest.row(entry.Id).InvoiceId, s.timeTest.row(entry.Id).InvoiceLineId}, []uint{id, line})
	st.Expect(t, s.invoice(id).FromSnapshot+s.invoice(id).ToSnapshot, "")
	st.Expect(t, s.act(200, id, "mark-draft", "").Raw, reply.Raw)
}

//
// TestMarkDraft03 - the views of the version before do not count for the one that is sent again.
//
func TestMarkDraft03(t *testing.T) {
	s := newInvoicesTest(t)
	id := idOf(s.bill(oneLine))
	s.act(200, id, "mark-sent", "")
	s.now = s.now.Add(time.Hour)
	s.write(id, map[string]interface{}{"last_viewed_at": s.now, "view_count": 1})
	st.Expect(t, s.get(id).Get("display_status").String(), "viewed")

	s.now = s.now.Add(time.Hour)
	s.act(200, id, "mark-draft", "")
	reply := s.act(200, id, "mark-sent", "")
	st.Expect(t, reply.Get("display_status").String(), "sent")
	st.Expect(t, reply.Get("view_count").Int(), int64(1))
}

//
// TestWriteOff01 - a part was paid. The amounts stay, and nobody owes the rest any more.
//
func TestWriteOff01(t *testing.T) {
	s := newInvoicesTest(t)
	id := idOf(s.bill(oneLine))
	s.act(200, id, "mark-sent", "")
	s.pay(id, 2000)

	owed := func() string {
		return s.send(200, "GET", "/invoice-summary", "").Get("open").Raw + s.send(200, "GET", fmt.Sprintf("/contacts/%d", s.acme.Id), "").Get("outstanding_cents").Raw
	}

	st.Expect(t, owed(), `{"count":1,"due_cents":3000}3000`)
	st.Expect(t, s.act(400, id, "write-off", fmt.Sprintf(`{"note":"%s"}`, strings.Repeat("x", 1001))).Get("errors").Raw, `{"note":"That is too long. Use up to 1,000 characters."}`)
	st.Expect(t, s.act(400, id, "write-off", `{"note":5}`).Get("code").String(), "invalid_json")
	st.Expect(t, s.get(id).Get("state").String(), "open")

	reply := s.act(200, id, "write-off", `{"note":"Client went out of business"}`)
	st.Expect(t, reply.Get("state").String()+" "+reply.Get("display_status").String(), "closed written_off")
	st.Expect(t, reply.Get("closed_at").String(), "2027-02-12T20:00:00Z")
	st.Expect(t, []int64{reply.Get("paid_cents").Int(), reply.Get("due_cents").Int(), reply.Get("total_cents").Int()}, []int64{2000, 3000, 5000})
	st.Expect(t, reply.Get("sent_at").Type, gjson.String)
	st.Expect(t, strings.Contains(reply.Raw, "out of business"), false)
	st.Expect(t, owed(), `{"count":0,"due_cents":0}0`)
	st.Expect(t, s.numbers("state=closed"), "0001")
	st.Expect(t, s.count("Ledger"), 0)

	s.now = s.now.Add(time.Hour)
	st.Expect(t, s.act(200, id, "write-off", "").Raw, reply.Raw)
}

//
// TestWriteOff02 - the note and the person reach the model. The state counts before the note, and a repeat asks for nothing.
//
func TestWriteOff02(t *testing.T) {
	s := newInvoicesTest(t)
	id := idOf(s.bill(oneLine))
	store, tooLong := &writeOffStore{Datastore: s.db}, fmt.Sprintf(`{"note":"%s"}`, strings.Repeat("x", 1001))
	s.api.SetDB(store)
	st.Expect(t, s.act(409, id, "write-off", tooLong).Get("code").String(), "wrong_state")
	s.act(200, id, "mark-sent", "")
	s.act(200, id, "write-off", `{"note":" Client went out of business\n"}`)
	s.act(200, id, "write-off", tooLong)
	st.Expect(t, store.calls, []string{fmt.Sprintf("33 %d %d Client went out of business", s.owner.Id, id)})
}

//
// TestReopen01 - the invoice is owed again with the amounts, the moment and the copies from before, and late when it is past
// due.
//
func TestReopen01(t *testing.T) {
	s := newInvoicesTest(t)
	id := idOf(s.bill(oneLine))
	s.act(200, id, "mark-sent", "")
	s.pay(id, 2000)
	before := s.invoice(id)
	s.now = time.Date(2027, 6, 30, 22, 10, 41, 0, time.UTC)
	s.act(200, id, "write-off", "")

	reply := s.act(200, id, "reopen", "")
	st.Expect(t, reply.Get("state").String()+" "+reply.Get("display_status").String()+" "+reply.Get("closed_at").Raw, "open late null")
	st.Expect(t, []int64{reply.Get("paid_cents").Int(), reply.Get("due_cents").Int()}, []int64{2000, 3000})
	st.Expect(t, reply.Get("sent_at").String(), "2027-02-12T20:00:00Z")
	st.Expect(t, s.invoice(id).FromSnapshot+s.invoice(id).ToSnapshot, before.FromSnapshot+before.ToSnapshot)
	st.Expect(t, s.send(200, "GET", "/invoice-summary", "").Get("late.due_cents").Int(), int64(3000))
	st.Expect(t, s.act(200, id, "reopen", "{}").Raw, reply.Raw)
}

//
// TestDuplicate01 - the reply is a new draft with the next number and live details. The fields are all in
// TestDuplicateInvoice01 of the models.
//
func TestDuplicate01(t *testing.T) {
	s := newInvoicesTest(t)
	original := s.bill(`,"number":"HS-0042","subject":"Website","tax_percent":8.25` + oneLine)
	id := idOf(original)
	s.act(200, id, "mark-sent", "")
	s.send(200, "PUT", fmt.Sprintf("/contacts/%d", s.acme.Id), `{"name":"Acme Inc","is_client":true}`)
	s.act(200, id, "write-off", "")

	reply := s.act(201, id, "duplicate", `{"issue_date":"2027-03-01","number":"X-1","subject":"Other","state":"paid"}`)
	st.Expect(t, reply.Raw, s.get(idOf(reply)).Raw)
	st.Expect(t, reply.Get("number").String()+" "+reply.Get("state").String()+" "+reply.Get("source").String(), "HS-0043 draft duplicate")
	st.Expect(t, reply.Get("issue_date").String()+" "+reply.Get("due_date").String(), "2027-03-01 2027-03-31")
	st.Expect(t, reply.Get("subject").String()+reply.Get("total_cents").Raw, "Website"+original.Get("total_cents").Raw)
	st.Expect(t, reply.Get("to.name").String()+reply.Get("details_are_live").Raw, "Acme Inctrue")
	st.Expect(t, listed(reply), "edit send mark_sent record_payment duplicate delete")
	st.Expect(t, s.get(id).Get("state").String(), "closed")
}

//
// TestDuplicate02 - the day is required, and the same client_uuid makes one copy.
//
func TestDuplicate02(t *testing.T) {
	s := newInvoicesTest(t)
	id := idOf(s.bill(""))

	for _, body := range []string{"", "{}", `{"issue_date":""}`, `{"issue_date":"2027-02-29"}`} {
		st.Expect(t, s.act(400, id, "duplicate", body).Raw, `{"code":"validation_failed","errors":{"issue_date":"Choose a day."}}`)
	}

	st.Expect(t, s.act(400, id, "duplicate", `{"issue_date":5}`).Get("code").String(), "invalid_json")
	st.Expect(t, s.count("invoices"), 1)

	body := fmt.Sprintf(`{"issue_date":"2027-03-01","client_uuid":"%s"}`, strings.ToUpper(invoiceUuid))
	first := s.act(201, id, "duplicate", body)
	st.Expect(t, first.Get("client_uuid").String(), invoiceUuid)
	st.Expect(t, s.act(200, id, "duplicate", body).Raw, first.Raw)
	st.Expect(t, s.count("invoices"), 2)
}

//
// TestInvoiceActionsState01 - every action on an invoice in every state: what the server answers, and that the actions of
// the reply are exactly those that it accepts. Nothing changes after a refusal or a repeat.
//
func TestInvoiceActionsState01(t *testing.T) {
	s := newInvoicesTest(t)
	const (
		done   = "" // The server does it
		repeat = "repeat"
		reopen = "This invoice is written off. Reopen it first."
	)

	// Each makes an invoice in its state, with the actions that exist already.
	sent := func(fields string) uint {
		id := idOf(s.bill(fields))
		s.act(200, id, "mark-sent", "")
		return id
	}

	states := []struct {
		name string
		make func() uint
	}{
		{"draft", func() uint { return idOf(s.bill(oneLine)) }},
		{"open", func() uint { return sent(oneLine) }},
		{"paid", func() uint { id := sent(oneLine); s.pay(id, 5000); return id }},
		{"closed", func() uint { id := sent(oneLine); s.act(200, id, "write-off", ""); return id }},
		{"draft without lines", func() uint { return idOf(s.bill("")) }},
		{"paid with a total of 0", func() uint { return sent(`,"lines":[{"description":"Free"}]`) }},
	}

	rows := []struct {
		action  string // As the actions of the reply have it
		answers [6]string
	}{
		{"edit", [6]string{done, done, done, "This invoice is written off. Reopen it to make changes.", done, done}},
		{"mark_sent", [6]string{done, repeat, "This invoice is already paid.", reopen, "Add at least one line before you send this invoice.", repeat}},
		{"mark_draft", [6]string{repeat, done, "This invoice is paid, so it cannot go back to draft.", reopen, repeat, done}},
		{"write_off", [6]string{"A draft was never sent. Delete it instead.", done, "This invoice is paid. There is nothing to write off.", repeat,
			"A draft was never sent. Delete it instead.", "This invoice is paid. There is nothing to write off."}},
		{"reopen", [6]string{"This invoice is a draft. There is nothing to reopen.", repeat,
			"This invoice is paid. Remove a payment or change the total to open it again.", done, "This invoice is a draft. There is nothing to reopen.",
			"This invoice is paid. Remove a payment or change the total to open it again."}},
		{"duplicate", [6]string{done, done, done, done, done, done}},
		{"delete", [6]string{done, done, done, done, done, done}},
	}

	// These have no endpoint yet.
	later := map[string]string{"draft": "send record_payment", "open": "send remind record_payment", "paid": "", "closed": "", "draft without lines": "", "paid with a total of 0": ""}

	for key, state := range states {
		accepted := map[string]bool{}

		for _, row := range rows {
			id, answer := state.make(), row.answers[key]
			path, before := fmt.Sprintf("/33/invoices/%d", id), s.get(id)
			method, address, body := "POST", path+"/"+strings.ReplaceAll(row.action, "_", "-"), ""

			switch row.action {
			case "edit":
				method, address = "PUT", path
				body = s.editBody(before.Get("number").String(), `,"subject":"New","edit_paid":true,"lines":`+before.Get("lines").Raw)
			case "delete":
				method, address = "DELETE", path
			case "duplicate":
				body = `{"issue_date":"2027-03-01"}`
			}

			w := s.call(s.owner, method, address, body)
			reply := gjson.Parse(w.Body.String())
			name := row.action + " of an invoice that is " + state.name
			accepted[row.action] = answer == done

			switch {
			case answer == done && (w.Code < 200 || w.Code > 204):
				t.Errorf("%s answers %d: %s", name, w.Code, reply.Raw)
			case answer == repeat && (w.Code != 200 || reply.Raw != before.Raw):
				t.Errorf("%s is no repeat: %d %s", name, w.Code, reply.Raw)
			case answer != done && answer != repeat:
				want := fmt.Sprintf(`{"code":"wrong_state","details":{"state":"%s"},"error":"%s"}`, before.Get("state").String(), answer)

				if row.action == "edit" {
					want = fmt.Sprintf(`{"code":"invoice_closed","error":"%s"}`, answer)
				} else if row.action == "mark_sent" && state.name == "draft without lines" {
					want = fmt.Sprintf(`{"code":"no_lines","error":"%s"}`, answer)
				}

				if w.Body.String() != want {
					t.Errorf("%s answers %d %s", name, w.Code, reply.Raw)
				}
			}

			if answer != done {
				st.Expect(t, s.get(id).Raw, before.Raw)
			} else if row.action != "duplicate" && row.action != "delete" && s.get(id).Raw == before.Raw {
				t.Errorf("%s changes nothing", name)
			}
		}

		// The order is that of the reference.
		want := []string{}

		for _, action := range []string{"edit", "send", "mark_sent", "remind", "record_payment", "mark_draft", "write_off", "reopen", "duplicate", "delete"} {
			if accepted[action] || strings.Contains(" "+later[state.name]+" ", " "+action+" ") {
				want = append(want, action)
			}
		}

		if got := listed(s.get(state.make())); got != strings.Join(want, " ") {
			t.Errorf("an invoice that is %s lists %s and accepts %s", state.name, got, strings.Join(want, " "))
		}
	}
}

//
// TestInvoiceActionsState02 - a member may do none of it. An invoice of another business is not there, whatever the body
// holds, and an admin may do everything.
//
func TestInvoiceActionsState02(t *testing.T) {
	s := newInvoicesTest(t)
	s.business(34, s.owner)
	id := idOf(s.bill(oneLine))
	before := s.get(id).Raw
	actions := []string{"mark-sent", "write-off", "reopen", "mark-draft", "duplicate"}

	for _, action := range actions {
		w := s.call(s.member, "POST", fmt.Sprintf("/33/invoices/%d/%s", id, action), `{"issue_date":"2027-03-01"}`)
		st.Expect(t, w.Code, 403)
		st.Expect(t, w.Body.String(), forbiddenReply)

		for _, body := range []string{"", "not json", `{"issue_date":"2027-03-01"}`} {
			w = s.call(s.owner, "POST", fmt.Sprintf("/34/invoices/%d/%s", id, action), body)
			st.Expect(t, w.Code, 404)
			st.Expect(t, w.Body.String(), noSuchInvoice)
		}
	}

	st.Expect(t, s.get(id).Raw, before)
	st.Expect(t, s.count("invoices"), 1)

	for _, action := range actions {
		w := s.call(s.roleTest.admin, "POST", fmt.Sprintf("/33/invoices/%d/%s", id, action), `{"issue_date":"2027-03-01"}`)
		st.Expect(t, w.Code == 200 || (action == "duplicate" && w.Code == 201), true)
	}
}

//
// TestInvoiceDisplayStatus01 - the word at each step in the life of one invoice, in the invoice and in the list.
//
func TestInvoiceDisplayStatus01(t *testing.T) {
	s := newInvoicesTest(t)
	id := idOf(s.bill(oneLine))

	expect := func(word string) {
		t.Helper()
		st.Expect(t, s.get(id).Get("display_status").String(), word)
		st.Expect(t, s.numbers("display_status="+word), "0001")
	}

	edit := func(cents int, terms string) {
		t.Helper()
		s.edit(200, id, s.newBody(fmt.Sprintf(`,"number":"0001","edit_paid":true,%s,"lines":[{"description":"Design","unit_price_cents":%d}]`, terms, cents)))
	}

	expect("draft")
	s.act(200, id, "mark-sent", "")
	expect("sent")
	s.write(id, map[string]interface{}{"last_viewed_at": s.now.Add(time.Minute)})
	expect("viewed")
	s.pay(id, 2000)
	expect("partial")

	// The due date is March 3.
	s.now = time.Date(2027, 3, 4, 20, 0, 0, 0, time.UTC)
	expect("late")
	s.pay(id, 5000)
	expect("paid")
	edit(6000, `"terms":"net_30"`)
	expect("late")
	edit(6000, `"terms":"net_60"`)
	expect("partial")
	s.act(200, id, "write-off", "")
	expect("written_off")
	s.act(200, id, "reopen", "")
	expect("partial")
	edit(5000, `"terms":"net_60"`)
	expect("paid")
}

/* End File */
