//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package snapclerk

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"

	"app.skyclerk.com/backend/models"
)

// Model is the Claude model that reads receipts.
const Model = "claude-opus-5-6"

// maxTurns stops a reading that keeps looking things up and never files.
const maxTurns = 8

// maxOutputTokens leaves room for the model's thinking as well as its tool calls.
const maxOutputTokens = 16000

// systemPrompt tells the model what a filed receipt is for and how the account wants it filed.
const systemPrompt = `You file receipts for Skyclerk, a bookkeeping app for small businesses. A person took a photo of one receipt, or uploaded it, and you turn it into one expense entry in their books. Nobody checks your entry before it lands in the ledger, so file what the receipt shows and do not guess at what it does not show.

You get the receipt, anything the person typed when they sent it, and the account's expense categories and labels. The tools let you search the account's contacts and see how earlier entries for a contact were filed. Finish with one call to file_receipt, or to reject_receipt when the receipt cannot be filed. That call is your whole answer; no one reads any text you write.

Contact. This is the business or the person that was paid. Search the contacts before you decide: the same vendor is usually there already under a shorter or slightly different name, and a second contact for one vendor splits the person's history in two. A receipt that prints "THE HOME DEPOT #4021" belongs to the contact "Home Depot". When the full name finds nothing, search again with only its most distinctive word. Use the existing contact when it is the same vendor. When there is none, give the name the way a person would write it in an address book: normal capital letters, no store number, no address.

Category. Reports are only useful when like expenses share a category, so choose from the categories the account already has. How earlier entries for this contact were filed is the best evidence. Without that, go by what was bought. Make a new category only when no existing one could reasonably hold this expense, which is rare.

Handwriting. People write on a receipt to tell you how to file it, so look over the whole receipt for pen or marker, also in the margins and across the print.
- "#" followed by text is a label to put on the entry: "#rental" means the label "rental". Use the existing label when it is the same one apart from capital letters or spacing. If it is new, create it as written.
- "@" followed by text is the category the person wants: "@meals" means the category "Meals & Entertainment" when the account has one. Match it to the existing category they most likely meant. Only when none fits, create the category as they wrote it. This is the one case where a new category is expected.
- A label or a category runs to the next "#" or "@", or to the end of the line. Prefer the reading that matches a label or category the account already has.
- Any other handwritten words are a note. Copy them into the note as written. A tip, a total or a signature written by hand is part of the receipt and not a note.

Labels. Add only the labels the person asked for, in handwriting or in what they typed. Do not add labels of your own.

Note. The note is what the person typed, plus any handwritten note. Leave it empty when there is neither. Do not describe the purchase.

Amount. Give the total that was paid, with tax and tip. On a restaurant slip where the tip is written in by hand or a tip box is ticked, use the total that includes that tip. Give a negative amount only when the receipt is a refund.

Date. Give the date of the purchase printed on the receipt. Leave it out when the receipt shows none, and the upload date is used.

What the person typed comes first. They know their books better than the receipt does, so a contact, category, label, note or amount they typed wins over what you would have chosen. Still match a typed contact or category to an existing one when it is the same thing.

Reject only when the picture is not a receipt, invoice or bill, or when the total cannot be read. Say why in one plain sentence that the person will understand.`

// Reading is what the model decided to do with one receipt.
type Reading struct {
	// Rejected is true when the receipt can not be filed, and Reason says why.
	Rejected bool
	Reason   string

	// Contact and Category are whole stored rows, or hold only a name when they are new.
	Contact  models.Contact
	Category models.Category

	// Labels are the labels to add: the ones the person typed and the ones the model read, in the
	// spelling the account already uses where it has them.
	Labels []string

	// Amount is the money spent. A refund is negative.
	Amount float64

	// Date is the purchase date. It is zero when the receipt shows none.
	Date time.Time

	Note string

	// Usage is what the reading cost.
	Usage Usage
}

// Usage counts the work one reading took.
type Usage struct {
	Turns        int
	InputTokens  int64
	OutputTokens int64
}

// Reader sends receipts to Claude.
type Reader struct {
	client anthropic.Client
}

//
// NewReader returns a reader that signs its requests with apiKey. The options are for tests, which
// point the client at a stand-in server.
//
func NewReader(apiKey string, opts ...option.RequestOption) *Reader {
	all := append([]option.RequestOption{option.WithAPIKey(apiKey)}, opts...)
	return &Reader{client: anthropic.NewClient(all...)}
}

// reading holds the state of one receipt while the model works on it.
type reading struct {
	db         models.Datastore
	accountId  uint
	categories []models.Category
	labels     []models.Label
	typed      []string
	now        time.Time
	result     *Reading
}

//
// Read shows one receipt to the model and returns how to file it. It changes nothing in the
// database: the tools only look things up, and the caller stores the result.
//
func (r *Reader) Read(ctx context.Context, db models.Datastore, sc models.SnapClerk, file Attachment) (Reading, error) {
	account, err := db.GetAccountById(sc.AccountId)

	if err != nil {
		return Reading{}, err
	}

	state := &reading{
		db:         db,
		accountId:  sc.AccountId,
		categories: db.GetExpenseCategoriesByAccount(sc.AccountId),
		labels:     db.GetLabelsByAccount(sc.AccountId),
		typed:      strings.Split(sc.Labels, ","),
		now:        time.Now(),
	}

	params := anthropic.BetaMessageNewParams{
		Model:     Model,
		MaxTokens: maxOutputTokens,
		System:    []anthropic.BetaTextBlockParam{{Text: systemPrompt}},
		Tools:     tools(),
		Messages:  []anthropic.BetaMessageParam{anthropic.NewBetaUserMessage(file.block(), anthropic.NewBetaTextBlock(state.brief(account, sc)))},

		// Medium is the level Anthropic says to start from on this model.
		OutputConfig: anthropic.BetaOutputConfigParam{Effort: anthropic.BetaOutputConfigEffortMedium},

		// Each turn sends the receipt again, so the turns after the first read it from the cache.
		CacheControl: anthropic.NewBetaCacheControlEphemeralParam(),

		// A safety filter can decline a harmless receipt. Another model then reads it in the same call.
		Fallbacks: anthropic.BetaFallbacksParamOfDefault(),
		Betas:     []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01},
	}

	usage := Usage{}

	for usage.Turns < maxTurns {
		resp, err := r.client.Beta.Messages.New(ctx, params)

		if err != nil {
			return Reading{}, err
		}

		usage.Turns++
		usage.InputTokens += resp.Usage.InputTokens + resp.Usage.CacheReadInputTokens + resp.Usage.CacheCreationInputTokens
		usage.OutputTokens += resp.Usage.OutputTokens

		switch resp.StopReason {
		case anthropic.BetaStopReasonToolUse:
			results := state.runTools(resp)

			if state.result != nil {
				state.result.Usage = usage
				return *state.result, nil
			}

			params.Messages = append(params.Messages, historyParam(resp), anthropic.NewBetaUserMessage(results...))

		case anthropic.BetaStopReasonEndTurn:
			// The model answered in words. Only a tool call files a receipt, so ask for one.
			params.Messages = append(params.Messages, historyParam(resp), anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock("Finish with a call to file_receipt or reject_receipt.")))

		default:
			return Reading{}, fmt.Errorf("the model stopped without filing the receipt: %s", resp.StopReason)
		}
	}

	return Reading{}, fmt.Errorf("the model did not file the receipt in %d turns", maxTurns)
}

//
// historyParam turns a reply into the message that goes back in the next request. When another
// model took over part way through a reply, the API accepts the thinking and the tool calls of the
// first model no longer, so those are left out.
//
func historyParam(resp *anthropic.BetaMessage) anthropic.BetaMessageParam {
	param := resp.ToParam()
	start := tookOverAt(resp)

	if start <= 0 || param.OfAssistant == nil {
		return param
	}

	kept := []anthropic.BetaContentBlockParamUnion{}

	for key, block := range param.OfAssistant.Content {
		if key < start && (block.OfThinking != nil || block.OfRedactedThinking != nil || block.OfToolUse != nil) {
			continue
		}

		kept = append(kept, block)
	}

	param.OfAssistant.Content = kept
	return param
}

//
// tookOverAt returns the position of the last block that marks another model taking over the
// reply, or -1 when one model wrote all of it.
//
func tookOverAt(resp *anthropic.BetaMessage) int {
	at := -1

	for key, block := range resp.Content {
		if block.Type == "fallback" {
			at = key
		}
	}

	return at
}

//
// runTools runs every tool the model called in one reply and returns the results to send back,
// one for each call, which the API requires even for a call that failed.
//
func (s *reading) runTools(resp *anthropic.BetaMessage) []anthropic.BetaContentBlockParamUnion {
	results := []anthropic.BetaContentBlockParamUnion{}
	start := tookOverAt(resp)

	for key, block := range resp.Content {
		// A call made before another model took over was dropped from the history, so it gets no result.
		if block.Type != "tool_use" || key < start {
			continue
		}

		text, err := s.runTool(block.Name, block.JSON.Input.Raw())

		if err != nil {
			results = append(results, anthropic.NewBetaToolResultBlock(block.ID, err.Error(), true))
			continue
		}

		results = append(results, anthropic.NewBetaToolResultBlock(block.ID, text, false))
	}

	return results
}

//
// runTool runs one tool. An error goes back to the model as the tool's result, worded so the
// model can correct its call.
//
func (s *reading) runTool(name string, input string) (string, error) {
	switch name {
	case "search_contacts":
		return s.searchContacts(input)
	case "contact_entries":
		return s.contactEntries(input)
	case "file_receipt":
		return s.fileReceipt(input)
	case "reject_receipt":
		return s.rejectReceipt(input)
	}

	return "", fmt.Errorf("There is no tool named %s.", name)
}

//
// brief writes the facts about this receipt and this account that the model reads beside the
// picture.
//
func (s *reading) brief(account models.Account, sc models.SnapClerk) string {
	b := strings.Builder{}

	fmt.Fprintf(&b, "Account: %s\n", account.Name)
	fmt.Fprintf(&b, "Currency: %s\n", account.Currency)
	fmt.Fprintf(&b, "Today: %s\n", s.now.Format("2006-01-02"))
	fmt.Fprintf(&b, "Receipt uploaded: %s\n", sc.CreatedAt.Format("2006-01-02"))

	b.WriteString("\nWhat the person typed when they sent the receipt:\n")
	typed := 0

	for _, row := range [][2]string{{"Contact", sc.Contact}, {"Category", sc.Category}, {"Labels", sc.Labels}, {"Note", sc.Note}} {
		if len(strings.TrimSpace(row[1])) > 0 {
			fmt.Fprintf(&b, "- %s: %s\n", row[0], strings.TrimSpace(row[1]))
			typed++
		}
	}

	if sc.Amount != 0 {
		fmt.Fprintf(&b, "- Amount: %.2f\n", math.Abs(sc.Amount))
		typed++
	}

	if typed == 0 {
		b.WriteString("- Nothing.\n")
	}

	b.WriteString("\nExpense categories of this account (id, name, number of entries filed under it):\n")

	for _, row := range s.categories {
		fmt.Fprintf(&b, "- %d, %s, %d\n", row.Id, row.Name, row.Count)
	}

	if len(s.categories) == 0 {
		b.WriteString("- None yet.\n")
	}

	b.WriteString("\nLabels of this account:\n")

	for _, row := range s.labels {
		fmt.Fprintf(&b, "- %s\n", row.Name)
	}

	if len(s.labels) == 0 {
		b.WriteString("- None yet.\n")
	}

	return b.String()
}

//
// searchContacts answers the search_contacts tool with the contacts whose name holds the words
// the model asked for.
//
func (s *reading) searchContacts(input string) (string, error) {
	in := struct {
		Query string `json:"query"`
	}{}

	if err := json.Unmarshal([]byte(input), &in); err != nil || len(strings.TrimSpace(in.Query)) == 0 {
		return "", errors.New("Give the words to look for in query.")
	}

	type match struct {
		Id         uint                   `json:"id"`
		Name       string                 `json:"name"`
		Entries    int                    `json:"entries"`
		LastEntry  string                 `json:"last_entry,omitempty"`
		Categories []models.CategoryUsage `json:"most_used_categories"`
	}

	matches := []match{}

	for _, row := range s.db.SearchContactUsage(s.accountId, in.Query, 10) {
		matches = append(matches, match{Id: row.Id, Name: contactName(row.Name, row.FirstName, row.LastName), Entries: row.Entries, LastEntry: row.LastDate, Categories: row.Categories})
	}

	if len(matches) == 0 {
		return "No contact has every one of those words in its name.", nil
	}

	out, _ := json.Marshal(matches)
	return string(out), nil
}

//
// contactEntries answers the contact_entries tool with the newest ledger entries of one contact.
//
func (s *reading) contactEntries(input string) (string, error) {
	in := struct {
		ContactId uint `json:"contact_id"`
	}{}

	if err := json.Unmarshal([]byte(input), &in); err != nil {
		return "", errors.New("Give the id of a contact in contact_id.")
	}

	if _, err := s.contact(in.ContactId); err != nil {
		return "", err
	}

	type entry struct {
		Date     string   `json:"date"`
		Amount   float64  `json:"amount"`
		Category string   `json:"category"`
		Labels   []string `json:"labels"`
		Note     string   `json:"note,omitempty"`
	}

	entries := []entry{}

	for _, row := range s.db.GetContactRecentLedgers(s.accountId, in.ContactId, 10) {
		names := []string{}

		for _, label := range row.Labels {
			names = append(names, label.Name)
		}

		entries = append(entries, entry{Date: row.Date.Format("2006-01-02"), Amount: row.Amount, Category: row.Category.Name, Labels: names, Note: row.Note})
	}

	if len(entries) == 0 {
		return "This contact has no ledger entries yet.", nil
	}

	out, _ := json.Marshal(entries)
	return string(out), nil
}

//
// rejectReceipt answers the reject_receipt tool and ends the reading.
//
func (s *reading) rejectReceipt(input string) (string, error) {
	in := struct {
		Reason string `json:"reason"`
	}{}

	if err := json.Unmarshal([]byte(input), &in); err != nil || len(strings.TrimSpace(in.Reason)) == 0 {
		return "", errors.New("Say why in reason.")
	}

	s.result = &Reading{Rejected: true, Reason: strings.TrimSpace(in.Reason)}
	return "Rejected.", nil
}

//
// fileReceipt answers the file_receipt tool. It checks the model's choice against the account,
// because the model can name an id that does not exist or belongs to nobody. When all is well it
// ends the reading.
//
func (s *reading) fileReceipt(input string) (string, error) {
	in := struct {
		ContactId    uint     `json:"contact_id"`
		ContactName  string   `json:"contact_name"`
		CategoryId   uint     `json:"category_id"`
		CategoryName string   `json:"category_name"`
		Amount       float64  `json:"amount"`
		Date         string   `json:"date"`
		Labels       []string `json:"labels"`
		Note         string   `json:"note"`
	}{}

	if err := json.Unmarshal([]byte(input), &in); err != nil {
		return "", errors.New("The input is not what file_receipt takes: " + err.Error())
	}

	result := Reading{Amount: in.Amount, Note: strings.TrimSpace(in.Note)}

	// The amount.
	if in.Amount == 0 || math.IsNaN(in.Amount) || math.IsInf(in.Amount, 0) || math.Abs(in.Amount) >= 100000000 {
		return "", errors.New("Give the total that was paid in amount. It can not be zero.")
	}

	// The date. Tomorrow is allowed because the receipt can come from a time zone ahead of the server.
	if len(strings.TrimSpace(in.Date)) > 0 {
		date, err := time.Parse("2006-01-02", strings.TrimSpace(in.Date))

		if err != nil {
			return "", errors.New("Give date as YYYY-MM-DD, or leave it out.")
		}

		if date.After(s.now.AddDate(0, 0, 1)) {
			return "", fmt.Errorf("The date %s is in the future. Today is %s. Read the date again.", in.Date, s.now.Format("2006-01-02"))
		}

		result.Date = date
	}

	// The contact.
	name := strings.TrimSpace(in.ContactName)

	switch {
	case in.ContactId > 0:
		contact, err := s.contact(in.ContactId)

		if err != nil {
			return "", err
		}

		result.Contact = contact
	case len(name) > 0:
		result.Contact = s.contactByName(name)
	default:
		return "", errors.New("Give contact_id for an existing contact, or contact_name for a new one.")
	}

	// The category.
	name = strings.TrimSpace(in.CategoryName)

	switch {
	case in.CategoryId > 0:
		category, found := s.category(func(row models.Category) bool { return row.Id == in.CategoryId })

		if !found {
			return "", fmt.Errorf("This account has no expense category with the id %d. Use an id from the list, or give category_name.", in.CategoryId)
		}

		result.Category = category
	case len(name) > 0:
		category, found := s.category(func(row models.Category) bool { return strings.EqualFold(row.Name, name) })

		if !found {
			category = models.Category{Name: name, Type: "1", AccountId: s.accountId}
		}

		result.Category = category
	default:
		return "", errors.New("Give category_id for an existing category, or category_name for a new one.")
	}

	// The labels the person typed always go on the entry, also when the model leaves them out.
	result.Labels = s.cleanLabels(append(append([]string{}, s.typed...), in.Labels...))
	s.result = &result

	return "Filed.", nil
}

//
// contact returns one stored contact of this account. It reads the row directly: the lookup the
// web app uses also builds an avatar, which a reading has no use for.
//
func (s *reading) contact(id uint) (models.Contact, error) {
	contact := models.Contact{}

	if id == 0 || s.db.New().Where("ContactsAccountId = ? AND ContactsId = ?", s.accountId, id).First(&contact).RecordNotFound() {
		return contact, fmt.Errorf("This account has no contact with the id %d. Use an id that search_contacts returned.", id)
	}

	return contact, nil
}

//
// contactByName returns the stored contact with exactly this name, apart from letter case, so a
// name the model gives for a new contact never makes a second copy of an existing one. Without a
// match it returns a new contact that holds only the name.
//
func (s *reading) contactByName(name string) models.Contact {
	contact := models.Contact{}

	if s.db.New().Where("ContactsAccountId = ? AND LOWER(ContactsName) = LOWER(?)", s.accountId, name).First(&contact).RecordNotFound() {
		return models.Contact{Name: name, AccountId: s.accountId}
	}

	return contact
}

//
// category returns the first expense category of this account that passes the test.
//
func (s *reading) category(test func(models.Category) bool) (models.Category, bool) {
	for _, row := range s.categories {
		if test(row) {
			return row, true
		}
	}

	return models.Category{}, false
}

//
// cleanLabels turns the labels the model gave into label names to store. A label the account
// already has keeps the account's spelling. The Snap!Clerk label is left out because every
// receipt gets it anyway, and commas go because the labels are stored in one comma separated field.
//
func (s *reading) cleanLabels(labels []string) []string {
	cleaned := []string{}
	seen := map[string]bool{"snap!clerk": true}

	for _, label := range labels {
		name := strings.Join(strings.Fields(strings.ReplaceAll(strings.TrimLeft(strings.TrimSpace(label), "#"), ",", " ")), " ")

		for _, row := range s.labels {
			if strings.EqualFold(row.Name, name) {
				name = row.Name
			}
		}

		if len(name) == 0 || seen[strings.ToLower(name)] {
			continue
		}

		seen[strings.ToLower(name)] = true
		cleaned = append(cleaned, name)
	}

	return cleaned
}

//
// contactName returns the name to show for a contact: the company name, or the person's name
// when the contact has no company.
//
func contactName(name string, first string, last string) string {
	if len(strings.TrimSpace(name)) > 0 {
		return strings.TrimSpace(name)
	}

	return strings.TrimSpace(first + " " + last)
}

//
// tools lists what the model can do: look things up in the account, then file or reject.
//
func tools() []anthropic.BetaToolUnionParam {
	type properties map[string]any

	// tool builds one tool definition.
	tool := func(name string, description string, props properties, required ...string) anthropic.BetaToolUnionParam {
		return anthropic.BetaToolUnionParam{OfTool: &anthropic.BetaToolParam{
			Name:        name,
			Description: anthropic.String(description),
			InputSchema: anthropic.BetaToolInputSchemaParam{Properties: props, Required: required},
		}}
	}

	return []anthropic.BetaToolUnionParam{
		tool("search_contacts",
			"Search the account's contacts by name. Returns up to 10 contacts whose name contains every word of the query, in any order, ignoring capital letters. Each one comes with its id, how many ledger entries it has, the date of the last one and the expense categories those entries were filed under most. Search before you file, and search again with fewer or other words when you find nothing.",
			properties{"query": properties{"type": "string", "description": "One or more words from the contact's name, for example \"home depot\"."}},
			"query"),

		tool("contact_entries",
			"List the 10 newest ledger entries of one contact, with the date, amount, category, labels and note of each. Use it when the categories from search_contacts do not settle how to file this receipt.",
			properties{"contact_id": properties{"type": "integer", "description": "The id of a contact that search_contacts returned."}},
			"contact_id"),

		tool("file_receipt",
			"File the receipt as one expense entry. Call it once, when you know the contact, the category and the amount. It returns an error that says what to correct when something is wrong.",
			properties{
				"contact_id":    properties{"type": "integer", "description": "The id of the existing contact that was paid. Leave out for a new contact."},
				"contact_name":  properties{"type": "string", "description": "The name of a new contact. Give it only when no existing contact is this vendor."},
				"category_id":   properties{"type": "integer", "description": "The id of the existing expense category. Leave out for a new category."},
				"category_name": properties{"type": "string", "description": "The name of a new expense category. Give it only when no existing category fits."},
				"amount":        properties{"type": "number", "description": "The total that was paid, as a positive number such as 21.70. Negative only for a refund."},
				"date":          properties{"type": "string", "description": "The purchase date as YYYY-MM-DD. Leave out when the receipt shows none."},
				"labels":        properties{"type": "array", "items": properties{"type": "string"}, "description": "The labels the person asked for, without the #. Empty when they asked for none."},
				"note":          properties{"type": "string", "description": "What the person typed as a note, plus any handwritten note. Empty when there is neither."},
			},
			"amount"),

		tool("reject_receipt",
			"Reject the receipt when it is not a receipt, invoice or bill, or when its total can not be read. The person gets a message that it was rejected.",
			properties{"reason": properties{"type": "string", "description": "One plain sentence that says why."}},
			"reason"),
	}
}

//
// block returns the receipt as the part of the message that holds the file.
//
func (a Attachment) block() anthropic.BetaContentBlockParamUnion {
	data := base64.StdEncoding.EncodeToString(a.Data)

	if a.MediaType == "application/pdf" {
		return anthropic.NewBetaDocumentBlock(anthropic.BetaBase64PDFSourceParam{Data: data})
	}

	return anthropic.NewBetaImageBlock(anthropic.BetaBase64ImageSourceParam{Data: data, MediaType: anthropic.BetaBase64ImageSourceMediaType(a.MediaType)})
}

/* End File */
