//
// Date: 2018-03-20
// Author: Spicer Matthews (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Last Modified: 2018-03-21
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"fmt"
	"time"

	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/sendy"
	"app.skyclerk.com/backend/library/stripe"
	"app.skyclerk.com/backend/services"

	validation "github.com/go-ozzo/ozzo-validation"
)

// defaultTimeZone is where a business is until somebody sets its time zone.
const defaultTimeZone = "America/Los_Angeles"

// Account struct
type Account struct {
	Id           uint      `gorm:"primary_key" json:"id"`
	CreatedAt    time.Time `sql:"not null" json:"-"`
	UpdatedAt    time.Time `sql:"not null" json:"-"`
	OwnerId      uint      `sql:"not null" json:"owner_id"`
	BillingId    uint      `sql:"not null" json:"-"`
	Name         string    `sql:"not null" json:"name"`
	Address      string    `sql:"not null;type:TEXT" json:"-"` // The first line. The API calls it address_line1.
	AddressLine2 string    `sql:"not null;type:TEXT;default:''" json:"-"`
	City         string    `sql:"not null" json:"-"`
	State        string    `sql:"not null" json:"-"`
	Zip          string    `sql:"not null" json:"-"`
	Country      string    `sql:"not null" json:"-"`
	Phone        string    `sql:"not null;type:TEXT;default:''" json:"-"`
	Email        string    `sql:"not null;type:TEXT;default:''" json:"-"` // Where clients write to. It is not the email of the owner's login.
	Website      string    `sql:"not null;type:TEXT;default:''" json:"-"`
	TaxId        string    `sql:"not null;type:TEXT;default:''" json:"-"`
	LogoFileId   uint      `sql:"not null;default:0" json:"-"`                  // A row of Files. 0 = no logo
	TimeZone     string    `sql:"not null;type:TEXT;default:''" json:"-"`       // Blank = never set. Read it with BusinessLocation.
	WeekStart    string    `sql:"not null;type:TEXT;default:'monday'" json:"-"` // monday or sunday
	Locale       string    `sql:"not null;default:'en-US'" json:"locale"`       // BCP 47 language tag
	Currency     string    `sql:"not null;default:'USD'" json:"currency"`       // The ISO 4217 currency code, such as USD for the US dollar and EUR for the euro.
	LastActivity time.Time `sql:"not null" json:"-"`
	Starred      bool      `sql:"not null;default:0" json:"starred"` // Starred accounts show first in lists. Every member of the account sees the same star.
}

//
// BusinessLocation returns the time zone of a business, so "today" means the owner's today.
//
func (a Account) BusinessLocation() *time.Location {
	location, _ := a.storedLocation()

	return location
}

//
// Today returns the day that a moment falls on where the business is.
//
func (a Account) Today(now time.Time) day.Day {
	return day.Of(now, a.BusinessLocation())
}

//
// storedLocation is BusinessLocation, and says whether the zone is the business's own and not the fallback.
//
func (a Account) storedLocation() (*time.Location, bool) {
	if location, err := day.LoadZone(a.TimeZone); err == nil {
		return location, true
	}

	// The time zones are inside the program, so this one always loads.
	fallback, _ := day.LoadZone(defaultTimeZone)

	return fallback, false
}

//
// Validate for this model.
//
func (a Account) Validate(db Datastore, action string, userId uint, accountId uint, objId uint) error {
	return validation.ValidateStruct(&a,
		// Name
		validation.Field(&a.Name,
			validation.Required.Error("The name field is required."),
			validation.RuneLength(1, 50).Error("The name is too long."),
		),

		// Locale
		validation.Field(&a.Locale,
			validation.Required.Error("The locale field is required."),
		),

		// Currency
		validation.Field(&a.Currency,
			validation.Required.Error("The currency field is required."),
		),

		// OwnerId
		validation.Field(&a.OwnerId,
			validation.Required.Error("The owner_id field is required."),
			validation.By(func(value interface{}) error { return db.ValidateOwnerId(a, accountId, objId, action) }),
		),
	)
}

//
// ValidateOwnerId - is this a valid owner id?
//
func (db *DB) ValidateOwnerId(acct Account, accountId uint, objId uint, action string) error {
	// Default error message
	const errMsg = "Invalid owner_id was posted."

	// Make sure this user is part of the account.
	c := AcctToUsers{}
	if db.New().Where("account_id = ? AND user_id = ?", accountId, acct.OwnerId).First(&c).RecordNotFound() {
		return errors.New(errMsg)
	}

	// All good in the hood
	return nil
}

//
// GetAccountById - Get a account by Id.
//
func (t *DB) GetAccountById(id uint) (Account, error) {
	var u Account

	if t.Where("id = ?", id).First(&u).RecordNotFound() {
		return u, errors.New("Record not found")
	}

	// Return the user.
	return u, nil
}

//
// SetAccountStarred turns the star of an account on or off and returns the account as it is stored.
// It writes only the starred column, so it cannot undo a change another request makes to the same account.
//
func (t *DB) SetAccountStarred(id uint, starred bool) (Account, error) {
	if _, err := t.GetAccountById(id); err != nil {
		return Account{}, err
	}

	if err := t.New().Model(&Account{}).Where("id = ?", id).Update("starred", starred).Error; err != nil {
		return Account{}, err
	}

	return t.GetAccountById(id)
}

//
// ClearAccount
//
func (t *DB) ClearAccount(accountId uint) {
	// Ledger Ids.
	var ledgerIds []uint

	// Clear labels to ledger.
	l := []Ledger{}
	t.New().Select("LedgerId").Where("LedgerAccountId = ?", accountId).Find(&l)

	// Loop through and build ledger id list
	for _, row := range l {
		ledgerIds = append(ledgerIds, row.Id)
	}

	// Delete look up tables.
	t.New().Where("FilesToLedgerLedgerId IN (?)", ledgerIds).Delete(FilesToLedger{})
	t.New().Where("LabelsToLedgerLedgerId IN (?)", ledgerIds).Delete(LabelsToLedger{})

	// The file of the logo goes with all the others below.
	t.New().Exec("UPDATE accounts SET logo_file_id = 0 WHERE id = ?", accountId)

	// Clear database tables.
	t.New().Exec("DELETE FROM activities WHERE account_id = ?", accountId)
	t.New().Exec("DELETE FROM invites WHERE account_id = ?", accountId)
	t.New().Exec("DELETE FROM Labels WHERE LabelsAccountId = ?", accountId)
	t.New().Exec("DELETE FROM Ledger WHERE LedgerAccountId = ?", accountId)
	t.New().Exec("DELETE FROM Files WHERE FilesAccountId = ?", accountId)
	t.New().Exec("DELETE FROM Contacts WHERE ContactsAccountId = ?", accountId)
	t.New().Exec("DELETE FROM client_people WHERE account_id = ?", accountId)
	t.New().Exec("DELETE FROM Categories WHERE CategoriesAccountId = ?", accountId)
	t.New().Exec("DELETE FROM tasks WHERE account_id = ?", accountId)
	t.New().Exec("DELETE FROM projects WHERE account_id = ?", accountId)
	t.New().Exec("DELETE FROM project_tasks WHERE account_id = ?", accountId)
	t.New().Exec("DELETE FROM project_members WHERE account_id = ?", accountId)
	t.New().Exec("DELETE FROM time_entries WHERE account_id = ?", accountId)
	t.New().Exec("DELETE FROM time_settings WHERE account_id = ?", accountId)
	t.New().Exec("DELETE FROM invoice_lines WHERE account_id = ?", accountId)
	t.New().Exec("DELETE FROM invoices WHERE account_id = ?", accountId)
	t.New().Exec("DELETE FROM invoice_settings WHERE account_id = ?", accountId)
	t.New().Exec("DELETE FROM SnapClerk WHERE SnapClerkAccountId = ?", accountId)
	t.New().Exec("DELETE FROM connected_accounts WHERE account_id = ?", accountId)
	t.New().Exec("DELETE FROM email_messages WHERE account_id = ?", accountId)

	// TODO(spicer): delete files at AWS too.
}

//
// DeleteAccount will delete an account
//
func (t *DB) DeleteAccount(accountID uint) {
	// Get the account
	account := Account{}
	t.New().Find(&account, accountID)

	if account.Id != accountID {
		return
	}

	// Get the owner
	owner := User{}
	t.New().Find(&owner, account.OwnerId)

	// Get the billing profile.
	billing := Billing{}
	t.New().Find(&billing, account.BillingId)

	// See if we have any other acccounts with this billing id
	ba := []Account{}
	t.New().Where("billing_id = ?", billing.Id).Find(&ba)

	if len(ba) <= 1 {
		t.New().Exec("DELETE FROM billings WHERE id = ?", billing.Id)

		// Remove account at Stripe.
		if len(billing.StripeCustomer) > 0 {
			// The account goes either way, so this line is the only trace of a customer who still pays.
			if err := stripe.DeleteCustomer(billing.StripeCustomer); err != nil {
				services.Critical(fmt.Errorf("DeleteAccount: Error with Stripe delete customer. AccountId: %d, Customer: %s - %s", accountID, billing.StripeCustomer, err.Error()))
			}
		}
	}

	// Clear users not used else where. An archived person is only in account_members. A login without any business
	// would be of no use, and would block a new sign-up with the same email.
	people := []struct{ UserId uint }{}
	t.New().Raw("SELECT user_id FROM acct_to_users WHERE account_id = ? UNION SELECT user_id FROM account_members WHERE account_id = ?", accountID, accountID).Scan(&people)

	// Loop through users delete if needed
	for _, row := range people {
		// Somebody archived in another business keeps their login too, because their past work there needs a name.
		t.New().Exec(`DELETE FROM users WHERE id = ?
			AND NOT EXISTS (SELECT 1 FROM acct_to_users WHERE user_id = users.id AND account_id != ?)
			AND NOT EXISTS (SELECT 1 FROM account_members WHERE user_id = users.id AND account_id != ?)`, row.UserId, accountID, accountID)
		t.New().Exec("DELETE FROM sessions WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM users WHERE id = ?)", row.UserId, row.UserId)
	}

	// Clear database tables.
	t.New().Exec("DELETE FROM acct_to_users WHERE account_id = ?", accountID)
	t.New().Exec("DELETE FROM account_members WHERE account_id = ?", accountID)
	t.New().Exec("DELETE FROM accounts WHERE id = ?", accountID)

	// Clear at sendy users (only if we have a valid owner email)
	if owner.Id > 0 && len(owner.Email) > 0 {
		go sendy.Unsubscribe("trial", owner.Email)
		go sendy.Unsubscribe("expired", owner.Email)
	}
}

/* End File */
