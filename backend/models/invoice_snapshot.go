//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"encoding/json"
)

// SenderDetails is what an invoice says about the business.
type SenderDetails struct {
	Name         string `json:"name"`
	AddressLine1 string `json:"address_line1"`
	AddressLine2 string `json:"address_line2"`
	City         string `json:"city"`
	State        string `json:"state"`
	Zip          string `json:"zip"`
	Country      string `json:"country"`
	Phone        string `json:"phone"`
	Email        string `json:"email"`
	Website      string `json:"website"`
	TaxId        string `json:"tax_id"`
}

// InvoiceFromSnapshot is the business as a sent invoice keeps it. The JSON is what is stored, so a key never gets another
// name.
type InvoiceFromSnapshot struct {
	SenderDetails
	LogoFileId  uint   `json:"logo_file_id"` // 0 = no logo
	AccentColor string `json:"accent_color"`
	PageSize    string `json:"page_size"`
}

// InvoiceToSnapshot is the client as a sent invoice keeps it. The JSON is what is stored here as well.
type InvoiceToSnapshot struct {
	Name         string `json:"name"`
	AddressLine1 string `json:"address_line1"`
	AddressLine2 string `json:"address_line2"`
	City         string `json:"city"`
	State        string `json:"state"`
	Zip          string `json:"zip"`
	Country      string `json:"country"`
}

// InvoiceSender is who an invoice comes from, as it prints.
type InvoiceSender struct {
	SenderDetails
	LogoUrl      *string  `json:"logo_url"`      // Signed, and works for 5 minutes
	AddressLines []string `json:"address_lines"` // Ready to draw
}

// InvoiceReceiver is who an invoice is for, as it prints.
type InvoiceReceiver struct {
	InvoiceToSnapshot
	AddressLines []string `json:"address_lines"`
}

// PrintedParties are the two sides of an invoice as it prints.
type PrintedParties struct {
	From        InvoiceSender
	To          InvoiceReceiver
	LogoFileId  uint   // For a document that draws the logo itself. 0 = no logo. The file can be gone, and LogoUrl is nil then
	AccentColor string // For a document, such as "#2e6ea5"
	PageSize    string // For a document: PageLetter or PageA4
	AreLive     bool   // What the business and the client are now, and not what the invoice was sent with
}

//
// InvoiceParties returns the two sides of an invoice: what it was sent with, or for a draft what the business and the
// client are now. Everything that shows an invoice takes them from here, so that no two places can disagree.
//
func (t *DB) InvoiceParties(invoice Invoice) (PrintedParties, error) {
	var from InvoiceFromSnapshot
	var to InvoiceToSnapshot
	var err error

	areLive := len(invoice.FromSnapshot) == 0

	if areLive {
		from, to, err = liveParties(t, invoice)
	} else {
		from, to, err = invoice.storedParties()
	}

	if err != nil {
		return PrintedParties{}, err
	}

	logo, err := findLogo(t, Account{Id: invoice.AccountId, LogoFileId: from.LogoFileId})

	if err != nil {
		return PrintedParties{}, err
	}

	parties := PrintedParties{
		From: InvoiceSender{
			SenderDetails: from.SenderDetails,
			AddressLines:  addressLines(from.AddressLine1, from.AddressLine2, from.City, from.State, from.Zip, from.Country, to.Country),
		},
		To: InvoiceReceiver{
			InvoiceToSnapshot: to,
			AddressLines:      addressLines(to.AddressLine1, to.AddressLine2, to.City, to.State, to.Zip, to.Country, from.Country),
		},
		LogoFileId:  from.LogoFileId,
		AccentColor: from.AccentColor,
		PageSize:    from.PageSize,
		AreLive:     areLive,
	}

	if logo != nil {
		parties.From.LogoUrl = &logo.Url
	}

	return parties, nil
}

// ------------------ Helper Functions --------------------- //

//
// liveParties returns the business and the client of an invoice as they are now. A preview may not have a client yet.
//
func liveParties(db Datastore, invoice Invoice) (InvoiceFromSnapshot, InvoiceToSnapshot, error) {
	business, err := findBusiness(db, invoice.AccountId)

	if err != nil {
		return InvoiceFromSnapshot{}, InvoiceToSnapshot{}, err
	}

	contact, err := db.FindContact(invoice.AccountId, invoice.ContactId)

	if err != nil && !isNotFound(err) {
		return InvoiceFromSnapshot{}, InvoiceToSnapshot{}, err
	}

	settings, err := db.GetInvoiceSettings(invoice.AccountId)

	if err != nil {
		return InvoiceFromSnapshot{}, InvoiceToSnapshot{}, err
	}

	from := InvoiceFromSnapshot{
		SenderDetails: SenderDetails{
			Name:         business.Name,
			AddressLine1: business.Address,
			AddressLine2: business.AddressLine2,
			City:         business.City,
			State:        business.State,
			Zip:          business.Zip,
			Country:      business.Country,
			Phone:        business.Phone,
			Email:        business.Email,
			Website:      business.Website,
			TaxId:        business.TaxId,
		},
		LogoFileId:  business.LogoFileId,
		AccentColor: settings.AccentColor,
		PageSize:    settings.PageSize,
	}

	to := InvoiceToSnapshot{
		Name:         contact.DisplayName(),
		AddressLine1: contact.Address,
		AddressLine2: contact.Address2,
		City:         contact.City,
		State:        contact.State,
		Zip:          contact.Zip,
		Country:      contact.Country,
	}

	return from, to, nil
}

//
// storedParties returns the business and the client as the invoice was sent with them. A key that is not in the stored text
// stays blank. Only the look has its default then, because a page cannot be drawn without one.
//
func (i Invoice) storedParties() (from InvoiceFromSnapshot, to InvoiceToSnapshot, err error) {
	from.AccentColor, from.PageSize = DefaultAccentColor, PageLetter

	if err = json.Unmarshal([]byte(i.FromSnapshot), &from); err == nil {
		err = json.Unmarshal([]byte(i.ToSnapshot), &to)
	}

	return from, to, err
}

//
// keepParties puts what the business and the client are now on an invoice, which stays what its readers see. Without a client
// it is an error, because nobody could fill in the blank later.
//
func (i *Invoice) keepParties(db Datastore) error {
	if _, err := db.FindContact(i.AccountId, i.ContactId); err != nil {
		return err
	}

	from, to, err := liveParties(db, *i)

	if err != nil {
		return err
	}

	fromText, err := json.Marshal(from)

	if err != nil {
		return err
	}

	toText, err := json.Marshal(to)

	if err != nil {
		return err
	}

	i.FromSnapshot, i.ToSnapshot = string(fromText), string(toText)

	return nil
}

/* End File */
