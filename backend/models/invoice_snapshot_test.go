//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"strings"
	"testing"
	"time"

	"github.com/nbio/st"
)

//
// fillBusiness gives business 33 everything that an invoice prints, with a logo, and returns the id of the logo.
//
func (s *invoiceTest) fillBusiness() uint {
	logo := File{AccountId: 33, Name: "logo.png", Path: "accounts/33/logo.png"}
	st.Assert(s.t, s.db.New().Create(&logo).Error, nil)
	s.changeBusiness(map[string]interface{}{
		"name": "Hilltop Studio", "address": "410 Alder Street", "address_line2": "Suite 3", "city": "Newberg", "state": "OR", "zip": "97132",
		"country": "United States", "phone": "(503) 555-0142", "email": "hello@hilltopstudio.example", "website": "hilltopstudio.example",
		"tax_id": "EIN 12-3456789", "logo_file_id": logo.Id,
	})

	return logo.Id
}

//
// changeBusiness changes columns of business 33.
//
func (s *invoiceTest) changeBusiness(columns map[string]interface{}) {
	st.Assert(s.t, s.db.New().Model(&Account{}).Where("id = 33").Updates(columns).Error, nil)
}

//
// TestInvoiceParties01 - a draft shows the business and the client as they are now. Without a logo there is no link, and a
// client who is a person has the first and the last name.
//
func TestInvoiceParties01(t *testing.T) {
	s := newInvoiceTest(t)
	logo := s.fillBusiness()
	nora := addContact(t, s.db, Contact{FirstName: "Nora", LastName: "West", Address: "22 Mill Road", City: "Portland", State: "OR", Zip: "97201", Country: "Canada"})
	draft := Invoice{AccountId: 33, ContactId: nora.Id, State: InvoiceDraft}

	parties, err := s.db.InvoiceParties(draft)
	st.Expect(t, err, nil)
	st.Expect(t, parties.AreLive, true)
	st.Expect(t, parties.LogoFileId, logo)
	st.Expect(t, strings.Contains(*parties.From.LogoUrl, "accounts/33/logo.png"), true)
	st.Expect(t, parties.To.Name, "Nora West")
	st.Expect(t, parties.To.AddressLines, []string{"22 Mill Road", "Portland, OR 97201", "Canada"})
	st.Expect(t, parties.From.AddressLines, []string{"410 Alder Street", "Suite 3", "Newberg, OR 97132", "United States"})

	s.changeBusiness(map[string]interface{}{"name": "Hilltop", "logo_file_id": 0})
	parties, err = s.db.InvoiceParties(draft)
	st.Expect(t, err, nil)
	st.Expect(t, parties.From.Name, "Hilltop")
	st.Expect(t, parties.From.LogoUrl == nil && parties.LogoFileId == 0, true)

	// A preview may have no client yet, and a business that is not there is an error.
	parties, err = s.db.InvoiceParties(Invoice{AccountId: 33})
	st.Expect(t, err, nil)
	st.Expect(t, parties.To, InvoiceReceiver{AddressLines: []string{}})
	_, err = s.db.InvoiceParties(Invoice{AccountId: 99})
	expectRefusal(t, err, 404, "not_found")
}

//
// TestInvoiceParties02 - what is stored with a sent invoice, key by key, and that it gives back what the draft showed. After
// that nothing that happens to the business, its settings, the client or the invoice changes it, until it is a draft again.
//
func TestInvoiceParties02(t *testing.T) {
	s := newInvoiceTest(t)
	logo, now := s.fillBusiness(), time.Date(2027, 2, 1, 17, 20, 5, 0, time.UTC)
	st.Assert(t, s.db.New().Model(&s.acme).Updates(Contact{Address: "22 Mill Road", City: "Portland", State: "OR", Zip: "97201", Country: "United States"}).Error, nil)
	_, err := s.db.UpdateInvoiceSettings(33, InvoiceSettingsInput{AccentColor: new("#1f7a6d"), PageSize: new(PageA4)})
	st.Assert(t, err, nil)
	invoice := s.worth(5000)
	draft, err := s.db.InvoiceParties(invoice)
	st.Assert(t, err, nil)
	st.Assert(t, logo, uint(1))
	st.Expect(t, draft.AccentColor+" "+draft.PageSize, "#1f7a6d a4")

	st.Assert(t, s.db.MarkInvoiceSentByHand(33, s.owner.Id, invoice.Id, now), nil)
	sent := s.stored(invoice.Id)
	st.Expect(t, sent.FromSnapshot, `{"name":"Hilltop Studio","address_line1":"410 Alder Street","address_line2":"Suite 3","city":"Newberg","state":"OR","zip":"97132",`+
		`"country":"United States","phone":"(503) 555-0142","email":"hello@hilltopstudio.example","website":"hilltopstudio.example","tax_id":"EIN 12-3456789","logo_file_id":1,`+
		`"accent_color":"#1f7a6d","page_size":"a4"}`)
	st.Expect(t, sent.ToSnapshot, `{"name":"Acme Studio","address_line1":"22 Mill Road","address_line2":"","city":"Portland","state":"OR","zip":"97201","country":"United States"}`)

	expectSame := func() {
		t.Helper()
		stored := s.stored(invoice.Id)
		st.Expect(t, stored.FromSnapshot+stored.ToSnapshot, sent.FromSnapshot+sent.ToSnapshot)
		parties, err := s.db.InvoiceParties(stored)
		st.Expect(t, err, nil)
		st.Expect(t, parties.AreLive, false)
		st.Expect(t, parties.From.SenderDetails, draft.From.SenderDetails)
		st.Expect(t, parties.From.AddressLines, draft.From.AddressLines)
		st.Expect(t, strings.Contains(*parties.From.LogoUrl, "accounts/33/logo.png"), true)
		st.Expect(t, parties.To, draft.To)
		st.Expect(t, parties.LogoFileId, logo)
		st.Expect(t, parties.AccentColor+" "+parties.PageSize, "#1f7a6d a4")
	}

	expectSame()
	_, err = s.db.UpdateInvoiceSettings(33, InvoiceSettingsInput{AccentColor: new("#b3261e"), PageSize: new(PageLetter)})
	st.Assert(t, err, nil)
	s.changeBusiness(map[string]interface{}{"name": "Hilltop", "address": "1 New Road", "address_line2": "", "city": "Oslo", "state": "", "zip": "0150",
		"country": "Norway", "phone": "1", "email": "new@hilltop.example", "website": "hilltop.example", "tax_id": "NO 1", "logo_file_id": 0})
	st.Assert(t, s.db.New().Model(&s.acme).Updates(Contact{Name: "Acme Inc", Address: "9 Other Road", City: "Toronto", State: "ON", Zip: "M4B", Country: "Canada"}).Error, nil)
	expectSame()

	st.Assert(t, s.db.UpdateInvoice(33, s.owner.Id, invoice.Id, s.input(func(i *InvoiceInput) {
		i.Number, i.Terms, i.Lines = new("HS-0042"), new("net_15"), []InvoiceLineInput{{Description: new("Other"), UnitPriceCents: cents(900)}}
	})), nil)
	expectSame()
	st.Assert(t, s.db.MarkInvoiceSentByHand(33, s.owner.Id, invoice.Id, now), nil)
	expectSame()
	st.Assert(t, s.db.WriteOffInvoice(33, s.owner.Id, invoice.Id, "", now), nil)
	expectSame()
	st.Assert(t, s.db.ReopenInvoice(33, s.owner.Id, invoice.Id, now), nil)
	expectSame()

	// Back in draft it shows what is true now, and the next time it is sent it keeps that.
	st.Assert(t, s.db.MarkInvoiceDraft(33, s.owner.Id, invoice.Id, now), nil)
	parties, err := s.db.InvoiceParties(s.stored(invoice.Id))
	st.Expect(t, err, nil)
	st.Expect(t, parties.AreLive, true)
	st.Expect(t, parties.From.Name+" / "+parties.To.Name, "Hilltop / Acme Inc")
	st.Expect(t, parties.AccentColor+" "+parties.PageSize, "#b3261e letter")
	st.Assert(t, s.db.MarkInvoiceSentByHand(33, s.owner.Id, invoice.Id, now), nil)
	parties, err = s.db.InvoiceParties(s.stored(invoice.Id))
	st.Expect(t, err, nil)
	st.Expect(t, parties.AreLive, false)
	st.Expect(t, parties.From.Name+" / "+parties.To.Name, "Hilltop / Acme Inc")
	st.Expect(t, parties.AccentColor+" "+parties.PageSize, "#b3261e letter")
}

//
// TestKeepParties01 - an invoice whose client is gone is not sent, because its copy would stay blank.
//
func TestKeepParties01(t *testing.T) {
	s := newInvoiceTest(t)
	invoice := s.worth(5000)
	st.Assert(t, s.db.New().Where("ContactsId = ?", s.acme.Id).Delete(&Contact{}).Error, nil)
	expectRefusal(t, s.db.MarkInvoiceSentByHand(33, s.owner.Id, invoice.Id, time.Now()), 404, "not_found")
	st.Expect(t, s.stored(invoice.Id).State, InvoiceDraft)
}

//
// TestInvoiceParties03 - a key that a stored copy does not have is blank, or the default for the look, and not the value of
// today. A logo whose file is gone has no link, and a copy that cannot be read is a fault and not a blank page.
//
func TestInvoiceParties03(t *testing.T) {
	s := newInvoiceTest(t)
	s.fillBusiness()
	_, err := s.db.UpdateInvoiceSettings(33, InvoiceSettingsInput{AccentColor: new("#1f7a6d"), PageSize: new(PageA4)})
	st.Assert(t, err, nil)
	invoice := Invoice{AccountId: 33, ContactId: s.acme.Id, State: InvoiceOpen}

	invoice.FromSnapshot, invoice.ToSnapshot = `{"name":"Old name","logo_file_id":77,"later":true}`, `{"name":"Old client"}`
	parties, err := s.db.InvoiceParties(invoice)
	st.Expect(t, err, nil)
	st.Expect(t, parties.AreLive, false)
	st.Expect(t, parties.From, InvoiceSender{SenderDetails: SenderDetails{Name: "Old name"}, AddressLines: []string{}})
	st.Expect(t, parties.To, InvoiceReceiver{InvoiceToSnapshot: InvoiceToSnapshot{Name: "Old client"}, AddressLines: []string{}})
	st.Expect(t, parties.LogoFileId, uint(77))
	st.Expect(t, parties.AccentColor+" "+parties.PageSize, DefaultAccentColor+" "+PageLetter)

	for _, texts := range [][2]string{{"{", "{}"}, {"{}", ""}} {
		invoice.FromSnapshot, invoice.ToSnapshot = texts[0], texts[1]
		_, err = s.db.InvoiceParties(invoice)
		st.Expect(t, err != nil, true)
	}
}

/* End File */
