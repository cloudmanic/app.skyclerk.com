//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"time"
	"unicode/utf8"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/invoicing"
)

// maxNumberPrefix is how long the prefix of a series can be.
const maxNumberPrefix = 20

// InvoiceSettings are the choices of a business about its invoices. Read them with GetInvoiceSettings, because most
// businesses have no row. The defaults are in defaultInvoiceSettings and not in the tags, because GORM would then store
// them for a value that is 0.
type InvoiceSettings struct {
	Id            uint      `gorm:"primary_key" json:"id"`
	CreatedAt     time.Time `sql:"not null" json:"created_at"`
	UpdatedAt     time.Time `sql:"not null" json:"updated_at"`
	AccountId     uint      `sql:"not null" gorm:"unique_index" json:"account_id"`
	NumberPrefix  string    `sql:"not null" gorm:"type:varchar(20)" json:"number_prefix"`
	NextNumber    int64     `sql:"not null" json:"next_number"`    // The series goes on from here, or from the highest number in use
	NumberPadding int       `sql:"not null" json:"number_padding"` // The least digits of a number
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
// the defaults, with an Id of 0.
//
func (t *DB) GetInvoiceSettings(accountId uint) (InvoiceSettings, error) {
	settings := InvoiceSettings{}
	result := t.New().Where("account_id = ?", accountId).First(&settings)

	if result.RecordNotFound() {
		return defaultInvoiceSettings(accountId), nil
	}

	return settings, result.Error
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

// ------------------ Helper Functions --------------------- //

//
// defaultInvoiceSettings are the settings of a business that never chose any.
//
func defaultInvoiceSettings(accountId uint) InvoiceSettings {
	return InvoiceSettings{AccountId: accountId, NextNumber: 1, NumberPadding: 4}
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
