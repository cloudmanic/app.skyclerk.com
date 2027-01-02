//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/invoicing"
)

const (
	maxNumberPrefix  = 20
	maxNextNumber    = 999999999
	maxNumberPadding = 8
	chooseFromList   = "Choose one from the list."
)

// The paper that an invoice prints on.
const (
	PageLetter = "letter"
	PageA4     = "a4"
)

// DefaultAccentColor is the color of an invoice until somebody chooses one.
const DefaultAccentColor = "#2e6ea5"

// SalesCategory is the income category for the payments of a business that chose no other.
const SalesCategory = "Sales"

// accentColor is a color as it is stored.
var accentColor = regexp.MustCompile(`^#[0-9a-f]{6}$`)

// InvoiceSettings are the choices of a business about its invoices. Read them with GetInvoiceSettings, because most
// businesses have no row. The defaults are in defaultInvoiceSettings and not in the tags, because GORM would then store
// them for a value that is 0.
//
// The columns from DefaultTerms on can be NULL, because SQLite adds no NOT NULL column without a default to a table that
// exists. GORM reads NULL as 0 or blank.
type InvoiceSettings struct {
	Id                     uint      `gorm:"primary_key" json:"id"`
	CreatedAt              time.Time `sql:"not null" json:"created_at"`
	UpdatedAt              time.Time `sql:"not null" json:"updated_at"`
	AccountId              uint      `sql:"not null" gorm:"unique_index" json:"account_id"`
	NumberPrefix           string    `sql:"not null" gorm:"type:varchar(20)" json:"number_prefix"`
	NextNumber             int64     `sql:"not null" json:"next_number"`    // The series goes on from here, or from the highest number in use
	NumberPadding          int       `sql:"not null" json:"number_padding"` // The least digits of a number
	DefaultTerms           string    `gorm:"type:varchar(20)" json:"default_terms"`
	DefaultTaxName         string    `gorm:"type:varchar(40)" json:"default_tax_name"`
	DefaultTaxPercent      float64   `gorm:"type:decimal(6,3)" json:"default_tax_percent"` // 0 = no tax
	DefaultTax2Name        string    `gorm:"column:default_tax2_name;type:varchar(40)" json:"default_tax2_name"`
	DefaultTax2Percent     float64   `gorm:"column:default_tax2_percent;type:decimal(6,3)" json:"default_tax2_percent"`
	Tax2Compound           bool      `gorm:"column:tax2_compound" json:"tax2_compound"` // Tax 2 is charged on top of tax 1
	DefaultDiscountPercent float64   `gorm:"type:decimal(6,3)" json:"default_discount_percent"`
	DefaultSubject         string    `gorm:"type:varchar(200)" json:"default_subject"`
	DefaultNotes           string    `sql:"type:TEXT" json:"default_notes"`
	AccentColor            string    `gorm:"type:varchar(7)" json:"accent_color"`
	PageSize               string    `gorm:"type:varchar(10)" json:"page_size"`
	IncomeCategoryId       uint      `json:"income_category_id"` // 0 = Sales. The category can be gone: see GetInvoiceSettingsDetails
}

// InvoiceSettingsInput is a change of the settings as somebody sends it. A field that is nil was left out and keeps its
// value, so that an app that does not know a field cannot clear it.
type InvoiceSettingsInput struct {
	NumberPrefix           *string  `json:"number_prefix"`
	NextNumber             *int64   `json:"next_number"`
	NumberPadding          *int     `json:"number_padding"`
	DefaultTerms           *string  `json:"default_terms"`
	DefaultTaxName         *string  `json:"default_tax_name"`
	DefaultTaxPercent      *float64 `json:"default_tax_percent"`
	DefaultTax2Name        *string  `json:"default_tax2_name"`
	DefaultTax2Percent     *float64 `json:"default_tax2_percent"`
	Tax2Compound           *bool    `json:"tax2_compound"`
	DefaultDiscountPercent *float64 `json:"default_discount_percent"`
	DefaultSubject         *string  `json:"default_subject"`
	DefaultNotes           *string  `json:"default_notes"`
	AccentColor            *string  `json:"accent_color"`
	PageSize               *string  `json:"page_size"`
	IncomeCategoryId       *uint    `json:"income_category_id"`
}

// InvoiceSettingsDetails are the settings as they work out now. NextNumber is the number that the next invoice gets, and
// IncomeCategoryId is 0 when the chosen category can no longer be used.
type InvoiceSettingsDetails struct {
	InvoiceSettings
	NextInvoiceNumber  string // NextNumber as it prints
	IncomeCategoryName string
}

// numbersInUse looks up the numbers of one business in a table with the columns number, number_head and number_value.
type numbersInUse struct {
	db        Datastore
	table     string // Goes into the SQL, so it never comes from a request
	accountId uint
	exceptId  uint // The row that is about to get another number. 0 = none
}

//
// GetInvoiceSettings returns the invoice settings of a business. A business that never changed them has no row and gets
// the defaults, with an Id of 0. A row that is older than some of its columns has nothing in them and gets their defaults.
//
func (t *DB) GetInvoiceSettings(accountId uint) (InvoiceSettings, error) {
	settings := InvoiceSettings{}
	result := t.New().Where("account_id = ?", accountId).First(&settings)

	if result.RecordNotFound() {
		return defaultInvoiceSettings(accountId), nil
	}

	return settings.withDefaults(), result.Error
}

//
// GetInvoiceSettingsDetails returns the settings with the number that the next invoice gets and the category that payments
// go to.
//
func (t *DB) GetInvoiceSettingsDetails(accountId uint) (InvoiceSettingsDetails, error) {
	settings, err := t.GetInvoiceSettings(accountId)

	if err != nil {
		return InvoiceSettingsDetails{}, err
	}

	details := InvoiceSettingsDetails{InvoiceSettings: settings, IncomeCategoryName: SalesCategory}

	if details.NextNumber, details.NextInvoiceNumber, err = settings.series().NextFree(settings.numbersInUse(t)); err != nil {
		return InvoiceSettingsDetails{}, err
	}

	category, found, err := findIncomeCategory(t, accountId, settings.IncomeCategoryId)

	if err != nil {
		return InvoiceSettingsDetails{}, err
	}

	if found {
		details.IncomeCategoryName = category.Name
	} else {
		details.IncomeCategoryId = 0
	}

	return details, nil
}

//
// UpdateInvoiceSettings changes the fields that were sent and returns the settings as they are then. The first change
// makes the row.
//
func (t *DB) UpdateInvoiceSettings(accountId uint, input InvoiceSettingsInput) (InvoiceSettingsDetails, error) {
	// A transaction holds the write lock from its start, so two first saves cannot both find no row, and nobody takes the
	// next number between its check and the save.
	err := t.Transaction(func(tx Datastore) error {
		before, err := tx.GetInvoiceSettings(accountId)

		if err != nil {
			return err
		}

		settings, problems := before, map[string]string{}
		input.copyTo(&settings, problems)

		if err := input.copyNumbers(tx, &settings, problems); err != nil {
			return err
		}

		if err := input.copyCategory(tx, &settings, problems); err != nil {
			return err
		}

		if len(problems) > 0 {
			return apperr.Invalid(problems)
		}

		if settings == before && before.Id != 0 {
			return nil
		}

		// Save writes every column, also a 0, a false and a blank.
		return tx.New().Save(&settings).Error
	})

	if err != nil {
		return InvoiceSettingsDetails{}, err
	}

	return t.GetInvoiceSettingsDetails(accountId)
}

//
// Highest returns the highest value with exactly this head, and 0 when there is none.
//
func (n numbersInUse) Highest(head string) (int64, error) {
	highest := int64(0)
	sql := "SELECT COALESCE(MAX(number_value), 0) FROM " + n.table + " WHERE account_id = ? AND number_head = ? AND id != ?"
	err := n.db.New().Raw(sql, n.accountId, head, n.exceptId).Row().Scan(&highest)

	return highest, err
}

//
// Has says whether the business uses a printed number.
//
func (n numbersInUse) Has(number string) (bool, error) {
	count := 0
	err := n.db.New().Table(n.table).Where("account_id = ? AND number = ? AND id != ?", n.accountId, number, n.exceptId).Count(&count).Error

	return count > 0, err
}

//
// Printed returns a number in use as it was printed, which can have other zeros than the series has now.
//
func (n numbersInUse) Printed(head string, value int64) (string, error) {
	number := ""
	sql := "SELECT number FROM " + n.table + " WHERE account_id = ? AND number_head = ? AND number_value = ? ORDER BY id DESC LIMIT 1"
	err := n.db.New().Raw(sql, n.accountId, head, value).Row().Scan(&number)

	return number, err
}

// ------------------ Helper Functions --------------------- //

//
// defaultInvoiceSettings are the settings of a business that never chose any.
//
func defaultInvoiceSettings(accountId uint) InvoiceSettings {
	return InvoiceSettings{
		AccountId:     accountId,
		NextNumber:    1,
		NumberPadding: 4,
		DefaultTerms:  invoicing.TermsNet30,
		AccentColor:   DefaultAccentColor,
		PageSize:      PageLetter,
	}
}

//
// withDefaults fills in the choices that cannot be blank.
//
func (s InvoiceSettings) withDefaults() InvoiceSettings {
	defaults := defaultInvoiceSettings(s.AccountId)

	if len(s.DefaultTerms) == 0 {
		s.DefaultTerms = defaults.DefaultTerms
	}

	if len(s.AccentColor) == 0 {
		s.AccentColor = defaults.AccentColor
	}

	if len(s.PageSize) == 0 {
		s.PageSize = defaults.PageSize
	}

	return s
}

//
// invoiceDefaults returns what a new invoice takes from the settings. The color and the paper are not in it, because a
// draft shows those of today.
//
func (s InvoiceSettings) invoiceDefaults() InvoiceDefaults {
	return InvoiceDefaults{
		Terms:           s.DefaultTerms,
		Subject:         s.DefaultSubject,
		Notes:           s.DefaultNotes,
		DiscountPercent: s.DefaultDiscountPercent,
		TaxName:         s.DefaultTaxName,
		TaxPercent:      s.DefaultTaxPercent,
		Tax2Name:        s.DefaultTax2Name,
		Tax2Percent:     s.DefaultTax2Percent,
		Tax2Compound:    s.Tax2Compound,
	}
}

//
// numbersInUse returns the numbers of every invoice of the business.
//
func (s InvoiceSettings) numbersInUse(db Datastore) numbersInUse {
	return numbersInUse{db: db, table: "invoices", accountId: s.AccountId}
}

//
// series returns how the business numbers its invoices.
//
func (s InvoiceSettings) series() invoicing.Series {
	return invoicing.Series{Prefix: s.NumberPrefix, Next: s.NextNumber, Padding: s.NumberPadding}
}

//
// hasOwnNumbering says whether anything about the numbers was ever chosen.
//
func (s InvoiceSettings) hasOwnNumbering() bool {
	return s.series() != defaultInvoiceSettings(s.AccountId).series()
}

//
// copyTo puts the fields that were sent on the settings, all but the numbers and the category, and adds a message to
// problems for each that is wrong.
//
func (i InvoiceSettingsInput) copyTo(settings *InvoiceSettings, problems map[string]string) {
	settings.DefaultSubject = oneLine(valueOr(i.DefaultSubject, settings.DefaultSubject))
	settings.DefaultNotes = strings.TrimSpace(valueOr(i.DefaultNotes, settings.DefaultNotes))
	settings.DefaultTerms = valueOr(i.DefaultTerms, settings.DefaultTerms)
	settings.PageSize = valueOr(i.PageSize, settings.PageSize)
	settings.AccentColor = strings.ToLower(strings.TrimSpace(valueOr(i.AccentColor, settings.AccentColor)))
	settings.DefaultDiscountPercent = valueOr(i.DefaultDiscountPercent, settings.DefaultDiscountPercent)

	checkLength(settings.DefaultSubject, maxInvoiceSubject, "default_subject", problems)
	checkLength(settings.DefaultNotes, maxInvoiceNotes, "default_notes", problems)

	// Nobody can choose the due date of an invoice that does not exist yet.
	if _, found := invoicing.FindTerm(settings.DefaultTerms); !found || settings.DefaultTerms == invoicing.TermsCustom {
		problems["default_terms"] = chooseFromList
	}

	if settings.PageSize != PageLetter && settings.PageSize != PageA4 {
		problems["page_size"] = chooseFromList
	}

	if !accentColor.MatchString(settings.AccentColor) {
		problems["accent_color"] = "Type a color such as " + DefaultAccentColor + "."
	}

	i.copyTaxes(settings, problems)

	for field, percent := range map[string]float64{
		"default_discount_percent": settings.DefaultDiscountPercent,
		"default_tax_percent":      settings.DefaultTaxPercent,
		"default_tax2_percent":     settings.DefaultTax2Percent,
	} {
		if !isPercent(percent) {
			problems[field] = "Type a percentage from 0 to 100."
		}
	}
}

//
// copyTaxes puts the two taxes on the settings. Without a first tax there is no second one: a second one that was sent is
// refused, and one that was stored goes away. A second tax that goes away takes its switch along, or the next one would be
// charged on top of the first without anybody choosing that.
//
func (i InvoiceSettingsInput) copyTaxes(settings *InvoiceSettings, problems map[string]string) {
	hadSecond := settings.DefaultTax2Percent > 0
	settings.DefaultTaxPercent = valueOr(i.DefaultTaxPercent, settings.DefaultTaxPercent)
	settings.DefaultTax2Percent = valueOr(i.DefaultTax2Percent, settings.DefaultTax2Percent)
	settings.Tax2Compound = valueOr(i.Tax2Compound, settings.Tax2Compound)

	if settings.DefaultTaxPercent == 0 {
		if valueOr(i.DefaultTax2Percent, 0) > 0 {
			problems["default_tax2_percent"] = firstTaxFirst
		} else if settings.DefaultTax2Percent > 0 {
			settings.DefaultTax2Percent = 0
		}

		settings.Tax2Compound = false
	}

	if hadSecond && settings.DefaultTax2Percent == 0 {
		settings.Tax2Compound = false
	}

	settings.DefaultTaxName = nameTax(valueOr(i.DefaultTaxName, settings.DefaultTaxName), settings.DefaultTaxPercent, "Tax")
	settings.DefaultTax2Name = nameTax(valueOr(i.DefaultTax2Name, settings.DefaultTax2Name), settings.DefaultTax2Percent, "Tax 2")
	checkLength(settings.DefaultTaxName, maxTaxName, "default_tax_name", problems)
	checkLength(settings.DefaultTax2Name, maxTaxName, "default_tax2_name", problems)
}

//
// copyNumbers puts the numbering on the settings. The prefix and the next number belong together: another prefix starts a
// series of its own. A next number is checked only when it is not the present one, because an invoice that somebody just
// made must not stop the save of something else.
//
func (i InvoiceSettingsInput) copyNumbers(tx Datastore, settings *InvoiceSettings, problems map[string]string) error {
	if i.NumberPrefix != nil && cleanPrefix(*i.NumberPrefix) != settings.NumberPrefix {
		settings.NumberPrefix, settings.NextNumber = cleanPrefix(*i.NumberPrefix), 1

		if strings.TrimRight(settings.NumberPrefix, "0123456789") != settings.NumberPrefix {
			problems["number_prefix"] = "End with a letter or a sign, such as HS- or 2027-."
		}

		checkLength(settings.NumberPrefix, maxNumberPrefix, "number_prefix", problems)
	}

	// A typed number can have given the series more digits than the list offers, and those can stay.
	if padding := valueOr(i.NumberPadding, settings.NumberPadding); padding != settings.NumberPadding {
		if padding < 1 || padding > maxNumberPadding {
			problems["number_padding"] = chooseFromList
		} else {
			settings.NumberPadding = padding
		}
	}

	if i.NextNumber == nil {
		return nil
	}

	used := settings.numbersInUse(tx)
	present, _, err := settings.series().NextFree(used)

	if err != nil || *i.NextNumber == present {
		return err
	}

	settings.NextNumber = *i.NextNumber

	if settings.NextNumber < 1 || settings.NextNumber > maxNextNumber {
		problems["next_number"] = "Type a number from 1 to 999,999,999."
		return nil
	}

	highest, err := used.Highest(settings.NumberPrefix)

	if err != nil || settings.NextNumber > highest {
		return err
	}

	number, err := used.Printed(settings.NumberPrefix, highest)

	if err != nil {
		return err
	}

	problems["next_number"] = fmt.Sprintf("%s is already used, so the next number has to be %d or more.", number, highest+1)

	return nil
}

//
// copyCategory puts the category for payments on the settings. It has to be an income category of this business, or 0.
//
func (i InvoiceSettingsInput) copyCategory(tx Datastore, settings *InvoiceSettings, problems map[string]string) error {
	if i.IncomeCategoryId == nil {
		return nil
	}

	settings.IncomeCategoryId = *i.IncomeCategoryId
	_, found, err := findIncomeCategory(tx, settings.AccountId, settings.IncomeCategoryId)

	if err == nil && !found && settings.IncomeCategoryId != 0 {
		problems["income_category_id"] = "Choose an income category."
	}

	return err
}

//
// cleanPrefix removes the spaces in front of a prefix, and the characters that an invoice number cannot have. A space at
// its end stays, as in "Invoice 0042".
//
func cleanPrefix(prefix string) string {
	visible := strings.Map(func(letter rune) rune {
		if unicode.IsGraphic(letter) {
			return letter
		}

		return -1
	}, prefix)

	return strings.TrimLeftFunc(visible, unicode.IsSpace)
}

//
// findIncomeCategory returns an income category of a business, and false when there is none with this id.
//
func findIncomeCategory(db Datastore, accountId uint, id uint) (Category, bool, error) {
	if id == 0 {
		return Category{}, false, nil
	}

	category := Category{}
	result := db.New().Where("CategoriesAccountId = ? AND CategoriesId = ? AND CategoriesType = ?", accountId, id, "2").First(&category)

	if result.RecordNotFound() {
		return Category{}, false, nil
	}

	return category, result.Error == nil, result.Error
}

//
// numberTaken is the refusal of a number that another document has, with the one to take instead.
//
func numberTaken(number string, suggested string) error {
	return apperr.Conflict(apperr.CodeDuplicate, number+" is already used. The next free number is "+suggested+".").
		With("field", "number").
		With("suggested_number", suggested)
}

//
// followTypedNumber lets the series go on in the style of a number that somebody typed, and must run before the invoice
// with that number is stored. The value itself is not kept: the next number comes from the highest one in use, so that a
// value that was too high and is corrected does not leave a gap.
//
func followTypedNumber(tx Datastore, accountId uint, used numbersInUse, number string, isFirst bool) error {
	before, err := tx.GetInvoiceSettings(accountId)

	if err != nil {
		return err
	}

	settings, typed := before, invoicing.SplitNumber(number)

	if typed.Width == 0 {
		return nil
	}

	if isFirst && !before.hasOwnNumbering() && utf8.RuneCountInString(typed.Head) <= maxNumberPrefix {
		settings.NumberPrefix = typed.Head
	}

	if typed.Head == settings.NumberPrefix {
		next, _, err := settings.series().NextFree(used)

		if err != nil {
			return err
		}

		if typed.Value >= next {
			settings.NumberPadding = typed.Width
		}
	}

	if settings == before {
		return nil
	}

	if settings.Id == 0 {
		return tx.New().Create(&settings).Error
	}

	return tx.New().Model(&InvoiceSettings{}).Where("account_id = ?", accountId).
		Updates(map[string]interface{}{"number_prefix": settings.NumberPrefix, "number_padding": settings.NumberPadding}).Error
}

/* End File */
