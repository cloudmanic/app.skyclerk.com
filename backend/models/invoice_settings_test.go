//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
)

//
// change saves some settings of business 33.
//
func (s *invoiceTest) change(input InvoiceSettingsInput) InvoiceSettingsDetails {
	s.t.Helper()
	settings, err := s.db.UpdateInvoiceSettings(33, input)
	st.Assert(s.t, err, nil)

	return settings
}

//
// problems saves some settings that cannot be right, and returns the message for each field.
//
func (s *invoiceTest) problems(input InvoiceSettingsInput) map[string]string {
	s.t.Helper()
	_, err := s.db.UpdateInvoiceSettings(33, input)
	expectRefusal(s.t, err, 400, "validation_failed")

	return err.(*apperr.Error).Fields
}

//
// TestGetInvoiceSettings01 - a business without a row gets the defaults, and reading them stores nothing. A zero in a row
// is a choice and not a missing value.
//
func TestGetInvoiceSettings01(t *testing.T) {
	s := newInvoiceTest(t)
	settings, err := s.db.GetInvoiceSettings(33)
	st.Expect(t, err, nil)
	st.Expect(t, settings, InvoiceSettings{AccountId: 33, NumberPrefix: "", NextNumber: 1, NumberPadding: 4, DefaultTerms: "net_30", AccentColor: "#2e6ea5", PageSize: "letter"})

	count := 0
	st.Expect(t, s.db.New().Model(&InvoiceSettings{}).Count(&count).Error, nil)
	st.Expect(t, count, 0)

	st.Assert(t, s.db.New().Create(&InvoiceSettings{AccountId: 33, NumberPadding: 0, NextNumber: 0}).Error, nil)
	settings, err = s.db.GetInvoiceSettings(33)
	st.Expect(t, err, nil)
	st.Expect(t, []int64{settings.NextNumber, int64(settings.NumberPadding)}, []int64{0, 0})
	s.expectNext("1")
}

//
// TestFollowTypedNumber01 - a typed number changes only the style of the series, in the row that is there or in a new one,
// and only for its own business.
//
func TestFollowTypedNumber01(t *testing.T) {
	s := newInvoiceTest(t)
	st.Assert(t, s.db.New().Create(&InvoiceSettings{AccountId: 34, NumberPrefix: "T-", NextNumber: 5, NumberPadding: 2}).Error, nil)

	expect := func(accountId uint, prefix string, next int64, padding int) {
		t.Helper()
		settings, err := s.db.GetInvoiceSettings(accountId)
		st.Expect(t, err, nil)
		st.Expect(t, settings.NumberPrefix, prefix)
		st.Expect(t, settings.NextNumber, next)
		st.Expect(t, settings.NumberPadding, padding)
	}

	s.numbered("HS-001")
	expect(33, "HS-", 1, 3)
	s.numbered("HS-00200")
	expect(33, "HS-", 1, 5)
	s.numbered("HS-7")
	expect(33, "HS-", 1, 5)
	expect(34, "T-", 5, 2)

	count := 0
	st.Expect(t, s.db.New().Model(&InvoiceSettings{}).Where("account_id = 33").Count(&count).Error, nil)
	st.Expect(t, count, 1)
}

//
// TestFollowTypedNumber02 - a business that saved only something else has not chosen how to number, so its first typed number
// still does. One that chose a prefix keeps it.
//
func TestFollowTypedNumber02(t *testing.T) {
	s := newInvoiceTest(t)
	_, err := s.db.UpdateInvoiceSettings(33, InvoiceSettingsInput{DefaultTerms: new("net_15")})
	st.Assert(t, err, nil)
	s.numbered("HS-001")
	settings, err := s.db.GetInvoiceSettings(33)
	st.Expect(t, err, nil)
	st.Expect(t, settings.NumberPrefix+" "+settings.DefaultTerms, "HS- net_15")
	st.Expect(t, settings.NumberPadding, 3)

	s = newInvoiceTest(t)
	_, err = s.db.UpdateInvoiceSettings(33, InvoiceSettingsInput{NumberPrefix: new("INV-")})
	st.Assert(t, err, nil)
	s.numbered("HS-001")
	settings, err = s.db.GetInvoiceSettings(33)
	st.Expect(t, err, nil)
	st.Expect(t, settings.NumberPrefix, "INV-")
}

//
// TestNumbersInUse01 - letters must match exactly, and the numbers of another business and of the invoice itself do not
// count.
//
func TestNumbersInUse01(t *testing.T) {
	s := newInvoiceTest(t)
	first := s.numbered("HS-0042")
	s.write(s.numbered("HS-0099").Id, map[string]interface{}{"account_id": 34})

	expect := func(used numbersInUse, number string, taken bool, highest int64) {
		t.Helper()
		has, err := used.Has(number)
		st.Expect(t, err, nil)
		st.Expect(t, has, taken)
		value, err := used.Highest("HS-")
		st.Expect(t, err, nil)
		st.Expect(t, value, highest)
	}

	used := numbersInUse{db: s.db, table: "invoices", accountId: 33}
	expect(used, "HS-0042", true, 42)
	expect(used, "hs-0042", false, 42)
	expect(used, "HS-0099", false, 42)
	used.exceptId = first.Id
	expect(used, "HS-0042", false, 0)
}

//
// TestGetInvoiceSettings02 - a table from before the terms, the taxes and the look gets their columns. A row in it reads
// as the defaults, keeps its numbers, and can be saved.
//
func TestGetInvoiceSettings02(t *testing.T) {
	s := newInvoiceTest(t)

	for _, statement := range []string{
		`DROP TABLE invoice_settings`,
		`CREATE TABLE "invoice_settings" ("id" integer primary key autoincrement,"created_at" datetime NOT NULL,"updated_at" datetime NOT NULL,
			"account_id" integer NOT NULL,"number_prefix" varchar(20) NOT NULL,"next_number" bigint NOT NULL,"number_padding" integer NOT NULL)`,
		`INSERT INTO invoice_settings (created_at, updated_at, account_id, number_prefix, next_number, number_padding)
			VALUES ('2027-01-01 10:00:00', '2027-01-01 10:00:00', 33, 'HS-', 7, 3)`,
	} {
		st.Assert(t, s.db.New().Exec(statement).Error, nil)
	}

	st.Assert(t, s.db.New().AutoMigrate(&InvoiceSettings{}).Error, nil)

	settings, err := s.db.GetInvoiceSettings(33)
	st.Expect(t, err, nil)
	st.Expect(t, settings.Id, uint(1))
	settings.Id, settings.CreatedAt, settings.UpdatedAt = 0, time.Time{}, time.Time{}
	st.Expect(t, settings, InvoiceSettings{AccountId: 33, NumberPrefix: "HS-", NextNumber: 7, NumberPadding: 3, DefaultTerms: "net_30", AccentColor: "#2e6ea5", PageSize: "letter"})
	s.expectNext("HS-007")

	st.Expect(t, s.change(InvoiceSettingsInput{DefaultTerms: new("net_7")}).DefaultTerms, "net_7")
	s.expectNext("HS-007")
}

//
// TestUpdateInvoiceSettings01 - ten first saves at the same moment make one row, and none of them undoes another.
//
func TestUpdateInvoiceSettings01(t *testing.T) {
	s := newInvoiceTest(t)
	inputs := []InvoiceSettingsInput{
		{NumberPrefix: new("HS-")}, {NumberPadding: new(6)}, {DefaultTerms: new("net_7")}, {DefaultTaxPercent: new(8.25)}, {DefaultDiscountPercent: new(2.5)},
		{DefaultSubject: new("Work")}, {DefaultNotes: new("Thanks")}, {AccentColor: new("#1f7a6d")}, {PageSize: new("a4")}, {DefaultTaxName: new("VAT")},
	}
	errs, group := make([]error, len(inputs)), sync.WaitGroup{}

	for key, input := range inputs {
		group.Add(1)

		go func() {
			defer group.Done()
			_, errs[key] = s.db.UpdateInvoiceSettings(33, input)
		}()
	}

	group.Wait()

	for _, err := range errs {
		st.Expect(t, err, nil)
	}

	rows := []InvoiceSettings{}
	st.Assert(t, s.db.New().Find(&rows).Error, nil)
	st.Assert(t, len(rows), 1)
	rows[0].Id, rows[0].CreatedAt, rows[0].UpdatedAt = 0, time.Time{}, time.Time{}
	st.Expect(t, rows[0], InvoiceSettings{AccountId: 33, NumberPrefix: "HS-", NextNumber: 1, NumberPadding: 6, DefaultTerms: "net_7", DefaultTaxName: "VAT",
		DefaultTaxPercent: 8.25, DefaultDiscountPercent: 2.5, DefaultSubject: "Work", DefaultNotes: "Thanks", AccentColor: "#1f7a6d", PageSize: "a4"})
}

//
// TestUpdateInvoiceSettings02 - the next number is what a new invoice really gets, whatever mix of prefix, number and
// digits is saved, and a refused save changes nothing.
//
func TestUpdateInvoiceSettings02(t *testing.T) {
	s := newInvoiceTest(t)
	s.numbered("HS-0042")

	expect := func(input InvoiceSettingsInput, next int64, number string) {
		t.Helper()
		settings := s.change(input)
		st.Expect(t, settings.NextNumber, next)
		st.Expect(t, settings.NextInvoiceNumber, number)
		s.expectNext(number)
	}

	expect(InvoiceSettingsInput{}, 43, "HS-0043")
	expect(InvoiceSettingsInput{NumberPadding: new(1)}, 43, "HS-43")
	expect(InvoiceSettingsInput{NextNumber: new(int64(100))}, 100, "HS-100")
	expect(InvoiceSettingsInput{NumberPrefix: new("INV-")}, 1, "INV-1")
	expect(InvoiceSettingsInput{NumberPrefix: new("HS-"), NumberPadding: new(4)}, 43, "HS-0043")
	expect(InvoiceSettingsInput{NumberPrefix: new("B-"), NextNumber: new(int64(43))}, 43, "B-0043")
	expect(InvoiceSettingsInput{NumberPrefix: new("B-")}, 43, "B-0043")
	expect(InvoiceSettingsInput{NumberPrefix: new("  Invoice \t\u200b")}, 1, "Invoice 0001")
	expect(InvoiceSettingsInput{NumberPrefix: new("  ")}, 1, "0001")

	// The printed number is named as it is on the invoice, and not with the digits of today.
	s.change(InvoiceSettingsInput{NumberPrefix: new("HS-"), NumberPadding: new(6)})
	used := map[string]string{"next_number": "HS-0042 is already used, so the next number has to be 43 or more."}
	st.Expect(t, s.problems(InvoiceSettingsInput{NextNumber: new(int64(42))}), used)
	st.Expect(t, s.problems(InvoiceSettingsInput{NextNumber: new(int64(7)), DefaultTaxPercent: new(5.0)}), used)
	st.Expect(t, s.problems(InvoiceSettingsInput{NumberPrefix: new("X1"), NextNumber: new(int64(0)), NumberPadding: new(1000000000)}), map[string]string{
		"number_prefix":  "End with a letter or a sign, such as HS- or 2027-.",
		"next_number":    "Type a number from 1 to 999,999,999.",
		"number_padding": "Choose one from the list.",
	})
	s.expectNext("HS-000043")
	settings, err := s.db.GetInvoiceSettings(33)
	st.Expect(t, err, nil)
	st.Expect(t, settings.DefaultTaxPercent, 0.0)

	// A longer number that somebody typed gives the series digits and a value that the form does not offer. They can stay.
	s.numbered("HS-0123456789")
	expect(InvoiceSettingsInput{NumberPadding: new(10), NextNumber: new(int64(123456790))}, 123456790, "HS-0123456790")
	s.numbered("HS-9999999999")
	expect(InvoiceSettingsInput{NextNumber: new(int64(10000000000)), DefaultTerms: new("net_7")}, 10000000000, "HS-10000000000")
}

//
// TestUpdateInvoiceSettings03 - a prefix can end in any sign, and a run of digits at its end is refused however long it is.
//
func TestUpdateInvoiceSettings03(t *testing.T) {
	s := newInvoiceTest(t)

	for _, prefix := range []string{"2027-", "#", "INV", "Nº ", "٤", strings.Repeat("é", 20)} {
		st.Expect(t, s.change(InvoiceSettingsInput{NumberPrefix: &prefix}).NextInvoiceNumber, prefix+"0001")
	}

	for _, prefix := range []string{"2027", "HS-1", "1234567890123456"} {
		st.Expect(t, s.problems(InvoiceSettingsInput{NumberPrefix: &prefix})["number_prefix"], "End with a letter or a sign, such as HS- or 2027-.")
	}

	st.Expect(t, s.problems(InvoiceSettingsInput{NumberPrefix: new(strings.Repeat("é", 21))})["number_prefix"], "That is too long. Use up to 20 characters.")
}

//
// TestInvoiceDefaults01 - a new invoice starts with the settings, and what was sent with it wins. An invoice that exists
// does not change with them, also when it is saved again.
//
func TestInvoiceDefaults01(t *testing.T) {
	s := newInvoiceTest(t)
	old := s.worth(10000)
	s.change(InvoiceSettingsInput{
		DefaultTerms: new("net_15"), DefaultTaxName: new("GST"), DefaultTaxPercent: new(5.0), DefaultTax2Name: new("PST"), DefaultTax2Percent: new(7.0),
		Tax2Compound: new(true), DefaultDiscountPercent: new(10.0), DefaultSubject: new("Work"), DefaultNotes: new("Thanks"), AccentColor: new("#1f7a6d"), PageSize: new("a4"),
	})

	invoice := s.worth(10000)
	st.Expect(t, invoice.Terms+" "+invoice.Subject+" "+invoice.Notes+" "+invoice.TaxName+" "+invoice.Tax2Name, "net_15 Work Thanks GST PST")
	st.Expect(t, invoice.DueDate, day.Day("2027-02-16"))
	st.Expect(t, []float64{invoice.DiscountPercent, invoice.TaxPercent, invoice.Tax2Percent}, []float64{10, 5, 7})
	st.Expect(t, []int64{invoice.TaxCents, invoice.Tax2Cents, invoice.TotalCents}, []int64{450, 662, 10112})

	// Without the first tax there is no second one, and it is not an error that nobody sent one.
	free := s.bill(func(i *InvoiceInput) { i.TaxPercent, i.Notes, i.Terms = new(0.0), new(""), new("net_7") })
	st.Expect(t, []float64{free.DiscountPercent, free.TaxPercent, free.Tax2Percent}, []float64{10, 0, 0})
	st.Expect(t, free.Tax2Compound, false)
	st.Expect(t, free.Notes+free.Terms, "net_7")

	now := s.stored(old.Id)
	st.Expect(t, []int64{now.TotalCents, int64(now.TaxPercent), int64(now.DiscountPercent)}, []int64{10000, 0, 0})
	st.Expect(t, now.Terms+now.Subject+now.Notes+now.TaxName, "net_30")
	st.Expect(t, now.UpdatedAt.Equal(s.stored(old.Id).UpdatedAt) && now.UpdatedAt.Equal(old.UpdatedAt), true)

	// A save without these fields blanks them. It does not bring in the settings.
	st.Assert(t, s.db.UpdateInvoice(33, s.owner.Id, old.Id, s.input(func(i *InvoiceInput) {
		i.Number, i.Terms, i.Lines = &old.Number, new("net_30"), []InvoiceLineInput{}
	})), nil)
	now = s.stored(old.Id)
	st.Expect(t, []float64{now.TaxPercent, now.Tax2Percent, now.DiscountPercent}, []float64{0, 0, 0})
	st.Expect(t, now.Subject+now.Notes+now.TaxName, "")
}

/* End File */
