//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package snapclerk

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2/option"
	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/models"
)

// fakeAPI stands in for the Claude API. It answers each request with the next scripted reply and
// keeps what was sent, so a test can check the request the real SDK built.
type fakeAPI struct {
	server  *httptest.Server
	replies []string
	bodies  []string
	betas   []string
}

//
// newFakeAPI starts a stand-in API that gives the replies in order. A reply that starts with
// "status:" is sent as an error with that HTTP status.
//
func newFakeAPI(t *testing.T, replies ...string) *fakeAPI {
	f := &fakeAPI{replies: replies}

	f.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		f.bodies = append(f.bodies, string(body))
		f.betas = append(f.betas, strings.Join(r.Header.Values("anthropic-beta"), ","))

		w.Header().Set("Content-Type", "application/json")

		if len(f.bodies) > len(f.replies) {
			w.WriteHeader(500)
			fmt.Fprint(w, `{"type":"error","error":{"type":"api_error","message":"no reply is scripted"}}`)
			return
		}

		reply := f.replies[len(f.bodies)-1]

		if strings.HasPrefix(reply, "status:") {
			w.WriteHeader(500)
			fmt.Fprint(w, `{"type":"error","error":{"type":"api_error","message":"`+reply+`"}}`)
			return
		}

		fmt.Fprint(w, reply)
	}))

	t.Cleanup(f.server.Close)

	return f
}

//
// reader returns a reader that talks to the stand-in API and does not retry, so each scripted
// reply is used once.
//
func (f *fakeAPI) reader() *Reader {
	return NewReader("test-key", option.WithBaseURL(f.server.URL), option.WithMaxRetries(0))
}

//
// reply builds one model reply with the given stop reason and content blocks.
//
func reply(stop string, blocks ...string) string {
	return `{"id":"msg_1","type":"message","role":"assistant","model":"claude-opus-5-6","stop_reason":"` + stop + `","stop_sequence":null,` +
		`"content":[` + strings.Join(blocks, ",") + `],` +
		`"usage":{"input_tokens":100,"output_tokens":20,"cache_creation_input_tokens":5,"cache_read_input_tokens":7}}`
}

//
// toolUse builds a content block in which the model calls a tool.
//
func toolUse(id string, name string, input interface{}) string {
	in, _ := json.Marshal(input)
	return `{"type":"tool_use","id":"` + id + `","name":"` + name + `","input":` + string(in) + `}`
}

// readerBooks is the test data that most reader tests start from.
type readerBooks struct {
	depot   models.Contact
	person  models.Contact
	other   models.Contact
	meals   models.Category
	tools   models.Category
	sales   models.Category
	receipt models.SnapClerk
}

//
// newReaderBooks stores an account with contacts, categories, labels and ledger entries, and a
// second account whose rows must never show up in a reading of the first.
//
func newReaderBooks(db *models.DB) readerBooks {
	b := readerBooks{}

	db.Save(&models.Account{Id: 33, OwnerId: 1, Name: "Matthews Etc.", Locale: "en-US", Currency: "USD", LastActivity: time.Now()})
	db.Save(&models.Account{Id: 34, OwnerId: 1, Name: "Somebody Else", Locale: "en-US", Currency: "USD", LastActivity: time.Now()})

	b.depot = models.Contact{AccountId: 33, Name: "Home Depot", Email: "keep@example.com", Avatar: "accounts/33/avatars/1.png"}
	b.person = models.Contact{AccountId: 33, FirstName: "Jane", LastName: "Wells", Avatar: "accounts/33/avatars/2.png"}
	b.other = models.Contact{AccountId: 34, Name: "Home Depot Pro", Avatar: "accounts/34/avatars/3.png"}
	db.Save(&b.depot)
	db.Save(&b.person)
	db.Save(&b.other)

	b.meals = models.Category{AccountId: 33, Name: "Meals & Entertainment", Type: "1"}
	b.tools = models.Category{AccountId: 33, Name: "Tools", Type: "1"}
	b.sales = models.Category{AccountId: 33, Name: "Sales", Type: "2"}
	db.Save(&b.meals)
	db.Save(&b.tools)
	db.Save(&b.sales)
	db.Save(&models.Category{AccountId: 34, Name: "Secret Category", Type: "1"})

	rental := models.Label{AccountId: 33, Name: "Rental House"}
	db.Save(&rental)
	db.Save(&models.Label{AccountId: 34, Name: "Secret Label"})

	// Two tool purchases and one meal at Home Depot, so Tools is its most used category.
	for key, categoryId := range []uint{b.tools.Id, b.tools.Id, b.meals.Id} {
		entry := models.Ledger{AccountId: 33, Date: time.Date(2026, 3, key+1, 0, 0, 0, 0, time.UTC), Amount: -10.5, ContactId: b.depot.Id, CategoryId: categoryId, Note: fmt.Sprintf("entry %d", key+1)}
		db.Save(&entry)
	}

	db.Save(&models.LabelsToLedger{LabelsToLedgerLabelId: rental.Id, LabelsToLedgerLedgerId: 1})

	file := models.File{AccountId: 33, Name: "receipt.jpeg", Path: "accounts/33/1_receipt.jpeg", Type: "image/jpeg"}
	db.Save(&file)

	b.receipt = models.SnapClerk{AccountId: 33, AddedById: 1, Status: "Pending", FileId: file.Id, File: file, CreatedAt: time.Date(2026, 4, 2, 15, 0, 0, 0, time.UTC), UpdatedAt: time.Now()}
	db.Save(&b.receipt)

	return b
}

// picture is a stand-in for a receipt file. The stand-in API never looks inside it.
var picture = Attachment{MediaType: "image/jpeg", Data: []byte("not really a picture")}

//
// TestRead01 - the model searches, then files under an existing contact and category. The request
// carries the receipt, the account's books and the settings the reader promises.
//
func TestRead01(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	b := newReaderBooks(db)
	b.receipt.Note = "for the deck"
	b.receipt.Labels = "rental house, Deck"
	b.receipt.Amount = 42.1

	api := newFakeAPI(t,
		reply("tool_use", toolUse("toolu_1", "search_contacts", map[string]string{"query": "depot HOME"})),
		reply("tool_use", toolUse("toolu_2", "contact_entries", map[string]uint{"contact_id": b.depot.Id})),
		reply("tool_use", toolUse("toolu_3", "file_receipt", map[string]interface{}{"contact_id": b.depot.Id, "category_id": b.tools.Id, "amount": 42.1, "date": "2026-04-01", "labels": []string{"#Deck", "Snap!Clerk"}, "note": "for the deck"})),
	)

	reading, err := api.reader().Read(context.Background(), db, b.receipt, picture)
	st.Expect(t, err, nil)

	// What comes back.
	st.Expect(t, reading.Rejected, false)
	st.Expect(t, reading.Contact.Id, b.depot.Id)
	st.Expect(t, reading.Contact.Email, "keep@example.com")
	st.Expect(t, reading.Category.Id, b.tools.Id)
	st.Expect(t, reading.Category.Name, "Tools")
	st.Expect(t, reading.Amount, 42.1)
	st.Expect(t, reading.Date.Format("2006-01-02"), "2026-04-01")
	st.Expect(t, reading.Note, "for the deck")
	st.Expect(t, reading.Labels, []string{"Rental House", "Deck"})
	st.Expect(t, reading.Usage.Turns, 3)
	st.Expect(t, reading.Usage.InputTokens, int64(336))
	st.Expect(t, reading.Usage.OutputTokens, int64(60))

	// The first request.
	first := api.bodies[0]
	st.Expect(t, len(api.bodies), 3)
	st.Expect(t, gjson.Get(first, "model").String(), "claude-opus-5-6")
	st.Expect(t, gjson.Get(first, "output_config.effort").String(), "medium")
	st.Expect(t, gjson.Get(first, "fallbacks").String(), "default")
	st.Expect(t, gjson.Get(first, "cache_control.type").String(), "ephemeral")
	st.Expect(t, gjson.Get(first, "thinking").Exists(), false)
	st.Expect(t, gjson.Get(first, "tool_choice").Exists(), false)
	st.Expect(t, strings.Contains(api.betas[0], "server-side-fallback-2026-07-01"), true)
	st.Expect(t, strings.Contains(gjson.Get(first, "system.0.text").String(), "Search the contacts before you decide"), true)

	names := []string{}

	for _, tool := range gjson.Get(first, "tools").Array() {
		names = append(names, tool.Get("name").String())
	}

	st.Expect(t, names, []string{"search_contacts", "contact_entries", "file_receipt", "reject_receipt"})

	// The receipt goes first, then the facts about the account.
	st.Expect(t, gjson.Get(first, "messages.0.content.0.type").String(), "image")
	st.Expect(t, gjson.Get(first, "messages.0.content.0.source.media_type").String(), "image/jpeg")
	st.Expect(t, gjson.Get(first, "messages.0.content.0.source.data").String(), "bm90IHJlYWxseSBhIHBpY3R1cmU=")

	brief := gjson.Get(first, "messages.0.content.1.text").String()
	st.Expect(t, strings.Contains(brief, "Account: Matthews Etc."), true)
	st.Expect(t, strings.Contains(brief, "Currency: USD"), true)
	st.Expect(t, strings.Contains(brief, "Receipt uploaded: 2026-04-02"), true)
	st.Expect(t, strings.Contains(brief, "- Note: for the deck"), true)
	st.Expect(t, strings.Contains(brief, "- Labels: rental house, Deck"), true)
	st.Expect(t, strings.Contains(brief, "- Amount: 42.10"), true)
	st.Expect(t, strings.Contains(brief, fmt.Sprintf("- %d, Tools, 2", b.tools.Id)), true)
	st.Expect(t, strings.Contains(brief, fmt.Sprintf("- %d, Meals & Entertainment, 1", b.meals.Id)), true)
	st.Expect(t, strings.Contains(brief, "- Rental House"), true)

	// Income categories and another account's rows stay out.
	st.Expect(t, strings.Contains(brief, "Sales"), false)
	st.Expect(t, strings.Contains(brief, "Secret"), false)

	// The second request carries the answer to the search: this account's contact only.
	found := gjson.Get(api.bodies[1], "messages.2.content.0")
	st.Expect(t, found.Get("type").String(), "tool_result")
	st.Expect(t, found.Get("tool_use_id").String(), "toolu_1")
	st.Expect(t, found.Get("is_error").Bool(), false)

	matches := gjson.Parse(found.Get("content.0.text").String())
	st.Expect(t, len(matches.Array()), 1)
	st.Expect(t, matches.Get("0.id").Uint(), uint64(b.depot.Id))
	st.Expect(t, matches.Get("0.name").String(), "Home Depot")
	st.Expect(t, matches.Get("0.entries").Int(), int64(3))
	st.Expect(t, matches.Get("0.last_entry").String(), "2026-03-03")
	st.Expect(t, matches.Get("0.most_used_categories.0.name").String(), "Tools")
	st.Expect(t, matches.Get("0.most_used_categories.0.count").Int(), int64(2))

	// The model's own turn goes back as it came.
	st.Expect(t, gjson.Get(api.bodies[1], "messages.1.role").String(), "assistant")
	st.Expect(t, gjson.Get(api.bodies[1], "messages.1.content.0.name").String(), "search_contacts")

	// The third request carries the contact's entries, newest first.
	entries := gjson.Parse(gjson.Get(api.bodies[2], "messages.4.content.0.content.0.text").String())
	st.Expect(t, len(entries.Array()), 3)
	st.Expect(t, entries.Get("0.date").String(), "2026-03-03")
	st.Expect(t, entries.Get("0.category").String(), "Meals & Entertainment")
	st.Expect(t, entries.Get("2.category").String(), "Tools")
	st.Expect(t, entries.Get("2.labels.0").String(), "Rental House")
	st.Expect(t, entries.Get("2.amount").Float(), -10.5)

	// A reading only looks. It stores nothing.
	count := 0
	db.Model(&models.Ledger{}).Count(&count)
	st.Expect(t, count, 3)
}

//
// TestRead02 - a filing that does not fit the account goes back to the model as an error, and the
// corrected filing is taken. New names that the account already has are matched, not doubled.
//
func TestRead02(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	b := newReaderBooks(db)
	future := time.Now().AddDate(0, 0, 3).Format("2006-01-02")

	api := newFakeAPI(t,
		// Two calls in one reply: both get an answer.
		reply("tool_use",
			toolUse("toolu_1", "file_receipt", map[string]interface{}{"contact_id": b.other.Id, "category_id": b.tools.Id, "amount": 9}),
			toolUse("toolu_2", "contact_entries", map[string]uint{"contact_id": b.other.Id})),
		reply("tool_use", toolUse("toolu_3", "file_receipt", map[string]interface{}{"contact_id": b.depot.Id, "category_id": b.sales.Id, "amount": 9})),
		reply("tool_use", toolUse("toolu_4", "file_receipt", map[string]interface{}{"contact_id": b.depot.Id, "category_id": b.tools.Id, "amount": 0})),
		reply("tool_use", toolUse("toolu_5", "file_receipt", map[string]interface{}{"contact_id": b.depot.Id, "category_id": b.tools.Id, "amount": 9, "date": future})),
		reply("tool_use", toolUse("toolu_6", "file_receipt", map[string]interface{}{"amount": 9, "category_id": b.tools.Id})),
		reply("tool_use", toolUse("toolu_7", "nope", map[string]string{})),
		reply("tool_use", toolUse("toolu_8", "file_receipt", map[string]interface{}{"contact_name": " home depot ", "category_name": "tools", "amount": -9, "labels": []string{"rental house", "Rental House", "new, one"}})),
	)

	reading, err := api.reader().Read(context.Background(), db, b.receipt, picture)
	st.Expect(t, err, nil)

	// Each bad call came back as an error the model can act on.
	wants := []string{"no contact with the id", "no expense category with the id", "can not be zero", "is in the future", "Give contact_id", "no tool named nope"}

	for key, want := range wants {
		result := gjson.Get(api.bodies[key+1], fmt.Sprintf("messages.%d.content.0", (key+1)*2))
		st.Expect(t, result.Get("is_error").Bool(), true)
		st.Expect(t, strings.Contains(result.Get("content.0.text").String(), want), true)
	}

	// The second call of the first reply was answered too, for a contact of another account.
	second := gjson.Get(api.bodies[1], "messages.2.content.1")
	st.Expect(t, second.Get("tool_use_id").String(), "toolu_2")
	st.Expect(t, second.Get("is_error").Bool(), true)

	// The names matched what the account has.
	st.Expect(t, reading.Contact.Id, b.depot.Id)
	st.Expect(t, reading.Contact.Name, "Home Depot")
	st.Expect(t, reading.Category.Id, b.tools.Id)
	st.Expect(t, reading.Amount, -9.0)
	st.Expect(t, reading.Date.IsZero(), true)
	st.Expect(t, reading.Labels, []string{"Rental House", "new one"})
}

//
// TestRead03 - a contact and a category the account does not have come back as new, with only a
// name. The brief says so when the person typed nothing and the account is empty.
//
func TestRead03(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	db.Save(&models.Account{Id: 33, OwnerId: 1, Name: "Fresh Start", Locale: "en-US", Currency: "CAD", LastActivity: time.Now()})
	receipt := models.SnapClerk{AccountId: 33, AddedById: 1, Status: "Pending", CreatedAt: time.Now(), UpdatedAt: time.Now()}
	db.Save(&receipt)

	api := newFakeAPI(t,
		reply("tool_use", toolUse("toolu_1", "search_contacts", map[string]string{"query": "bistro"})),
		reply("tool_use", toolUse("toolu_2", "file_receipt", map[string]interface{}{"contact_name": "Corner Bistro", "category_name": "Meals", "amount": 63.6})),
	)

	reading, err := api.reader().Read(context.Background(), db, receipt, Attachment{MediaType: "application/pdf", Data: []byte("pdf")})
	st.Expect(t, err, nil)
	st.Expect(t, reading.Contact, models.Contact{Name: "Corner Bistro", AccountId: 33})
	st.Expect(t, reading.Category, models.Category{Name: "Meals", Type: "1", AccountId: 33})
	st.Expect(t, reading.Labels, []string{})

	// A PDF goes as a document.
	st.Expect(t, gjson.Get(api.bodies[0], "messages.0.content.0.type").String(), "document")
	st.Expect(t, gjson.Get(api.bodies[0], "messages.0.content.0.source.media_type").String(), "application/pdf")

	brief := gjson.Get(api.bodies[0], "messages.0.content.1.text").String()
	st.Expect(t, strings.Contains(brief, "typed when they sent the receipt:\n- Nothing."), true)
	st.Expect(t, strings.Contains(brief, "number of entries filed under it):\n- None yet."), true)
	st.Expect(t, strings.Contains(brief, "Labels of this account:\n- None yet."), true)

	// A search that finds nothing says so in words.
	st.Expect(t, gjson.Get(api.bodies[1], "messages.2.content.0.content.0.text").String(), "No contact has every one of those words in its name.")
}

//
// TestRead04 - the model rejects a picture that is not a receipt.
//
func TestRead04(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	b := newReaderBooks(db)

	api := newFakeAPI(t,
		reply("tool_use", toolUse("toolu_1", "reject_receipt", map[string]string{"reason": " "})),
		reply("tool_use", toolUse("toolu_2", "reject_receipt", map[string]string{"reason": "This is a photo of a dog. "})),
	)

	reading, err := api.reader().Read(context.Background(), db, b.receipt, picture)
	st.Expect(t, err, nil)
	st.Expect(t, reading.Rejected, true)
	st.Expect(t, reading.Reason, "This is a photo of a dog.")
	st.Expect(t, reading.Usage.Turns, 2)
}

//
// TestRead05 - a reply in words is not a filing, so the model is asked for a tool call. A model
// that never files, a reply that stops for another reason and an API error all end in an error.
//
func TestRead05(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	b := newReaderBooks(db)
	words := reply("end_turn", `{"type":"text","text":"It is a receipt from Home Depot."}`)

	// Words, then a filing.
	api := newFakeAPI(t, words, reply("tool_use", toolUse("toolu_1", "file_receipt", map[string]interface{}{"contact_id": b.depot.Id, "category_id": b.tools.Id, "amount": 5})))
	reading, err := api.reader().Read(context.Background(), db, b.receipt, picture)
	st.Expect(t, err, nil)
	st.Expect(t, reading.Amount, 5.0)
	st.Expect(t, gjson.Get(api.bodies[1], "messages.2.content.0.text").String(), "Finish with a call to file_receipt or reject_receipt.")

	// Words for ever.
	api = newFakeAPI(t, words, words, words, words, words, words, words, words, words, words)
	_, err = api.reader().Read(context.Background(), db, b.receipt, picture)
	st.Expect(t, err.Error(), "the model did not file the receipt in 8 turns")
	st.Expect(t, len(api.bodies), 8)

	// A refusal.
	api = newFakeAPI(t, reply("refusal"))
	_, err = api.reader().Read(context.Background(), db, b.receipt, picture)
	st.Expect(t, err.Error(), "the model stopped without filing the receipt: refusal")

	// The API is down.
	api = newFakeAPI(t, "status:down")
	_, err = api.reader().Read(context.Background(), db, b.receipt, picture)
	st.Expect(t, err != nil, true)

	// The account does not exist.
	_, err = api.reader().Read(context.Background(), db, models.SnapClerk{AccountId: 999}, picture)
	st.Expect(t, err != nil, true)
	st.Expect(t, len(api.bodies), 1)
}

//
// TestRead06 - when another model took over part way through a reply, the first model's thinking
// and tool calls are left out of what goes back, and only the calls after the hand-over get a result.
//
func TestRead06(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	b := newReaderBooks(db)

	api := newFakeAPI(t,
		reply("tool_use",
			`{"type":"thinking","thinking":"","signature":"sig-one"}`,
			toolUse("toolu_old", "search_contacts", map[string]string{"query": "old"}),
			`{"type":"fallback","from":{"model":"claude-opus-5-6"},"to":{"model":"claude-opus-4-8"},"trigger":{"type":"refusal","category":null}}`,
			`{"type":"thinking","thinking":"","signature":"sig-two"}`,
			toolUse("toolu_new", "search_contacts", map[string]string{"query": "depot"})),
		reply("tool_use", toolUse("toolu_3", "file_receipt", map[string]interface{}{"contact_id": b.depot.Id, "category_id": b.tools.Id, "amount": 5})),
	)

	_, err := api.reader().Read(context.Background(), db, b.receipt, picture)
	st.Expect(t, err, nil)

	kinds := []string{}

	for _, block := range gjson.Get(api.bodies[1], "messages.1.content").Array() {
		kinds = append(kinds, block.Get("type").String())
	}

	st.Expect(t, kinds, []string{"fallback", "thinking", "tool_use"})
	st.Expect(t, gjson.Get(api.bodies[1], "messages.1.content.1.signature").String(), "sig-two")
	st.Expect(t, gjson.Get(api.bodies[1], "messages.1.content.2.id").String(), "toolu_new")

	results := gjson.Get(api.bodies[1], "messages.2.content").Array()
	st.Expect(t, len(results), 1)
	st.Expect(t, results[0].Get("tool_use_id").String(), "toolu_new")
}

//
// TestContactName01 - a company name wins, and a person's name stands in when there is none.
//
func TestContactName01(t *testing.T) {
	st.Expect(t, contactName(" Home Depot ", "Jane", "Wells"), "Home Depot")
	st.Expect(t, contactName("", "Jane", "Wells"), "Jane Wells")
	st.Expect(t, contactName(" ", "Jane", ""), "Jane")
	st.Expect(t, contactName("", "", ""), "")
}

/* End File */
