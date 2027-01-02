//
// Date: 2018-03-20
// Author: Spicer Matthews (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Last Modified: 2018-03-22
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"strings"
	"time"

	validation "github.com/go-ozzo/ozzo-validation"

	"app.skyclerk.com/backend/services"
)

type Ledger struct {
	Id               uint      `gorm:"primary_key;column:LedgerId" json:"id"`
	AccountId        uint      `gorm:"column:LedgerAccountId;index:AccountId" sql:"not null" json:"account_id"`
	UpdatedAt        time.Time `gorm:"column:LedgerUpdatedAt" sql:"not null" json:"_"`
	CreatedAt        time.Time `gorm:"column:LedgerCreatedAt" sql:"not null" json:"_"`
	ContactId        uint      `gorm:"column:LedgerContactId;index:LedgerContactId" sql:"not null" json:"contact_id"`
	Contact          Contact   `gorm:"foreignkey:LedgerContactId;association_autoupdate:false" json:"contact"` // Saving an entry never writes the whole contact. See saveLedgerContact
	Date             time.Time `gorm:"column:LedgerDate" sql:"not null" json:"date"`
	AddedById        uint      `gorm:"column:LedgerAddedById" sql:"not null" json:"added_by_id"`
	Amount           float64   `gorm:"column:LedgerAmount" sql:"not null;type:DECIMAL(12,2)" json:"amount"`
	CategoryId       uint      `gorm:"column:LedgerCategoryId" sql:"not null" json:"category_id"`
	Category         Category  `gorm:"foreignkey:LedgerCategoryId" json:"category"`
	Note             string    `gorm:"column:LedgerNote" sql:"not null;type:TEXT" json:"note"`
	Lat              float64   `gorm:"column:LedgerLat" sql:"not null" json:"lat"`
	Lon              float64   `gorm:"column:LedgerLon" sql:"not null" json:"lon"`
	ShoeboxedId      string    `gorm:"column:LedgerShoeboxedId" sql:"not null" json:"_"`
	ShoeboxedImage   string    `gorm:"column:LedgerShoeboxedImage" sql:"not null" json:"_"`
	FreshBooksId     string    `gorm:"column:LedgerFreshBooksId" sql:"not null" json:"_"`
	AirBnbHash       string    `gorm:"column:LedgerAirBnbHash" sql:"not null" json:"_"`
	AuthGatewayToken string    `gorm:"column:LedgerAuthGatewayToken" sql:"not null" json:"_"`
	StripeId         string    `gorm:"column:LedgerStripeId" sql:"not null" json:"_"`
	Labels           []Label   `gorm:"many2many:LabelsToLedger;association_foreignkey:LabelsId;foreignkey:LedgerId;association_jointable_foreignkey:LabelsToLedgerLabelId;jointable_foreignkey:LabelsToLedgerLedgerId" sql:"not null" json:"labels"`
	Files            []File    `gorm:"many2many:FilesToLedger;association_foreignkey:FilesId;foreignkey:LedgerId;association_jointable_foreignkey:FilesToLedgerFileId;jointable_foreignkey:FilesToLedgerLedgerId" sql:"not null" json:"files"`
}

//
// Set the table name.
//
func (Ledger) TableName() string {
	return "Ledger"
}

//
// Validate for this model.
//
func (a Ledger) Validate(db Datastore, action string, userId uint, accountId uint, objId uint) error {
	return validation.ValidateStruct(&a,

		validation.Field(&a.Amount,
			validation.Required.Error("The amount field is required."),
		),

		validation.Field(&a.Date,
			validation.Required.Error("The date field is required."),
		),

		validation.Field(&a.Category,
			validation.By(func(value interface{}) error { return db.ValidateLedgerCategory(a, accountId, objId, action) }),
		),

		validation.Field(&a.Contact,
			validation.By(func(value interface{}) error { return db.ValidateLedgerContact(a, accountId, objId, action) }),
		),
	)
}

//
// ValidateLedgerContact - Make sure all is good.
//
func (db *DB) ValidateLedgerContact(ledger Ledger, accountId uint, objId uint, action string) error {
	// Need some sort of name
	if len(strings.Trim(ledger.Contact.Name, " ")) <= 0 {
		if (len(strings.Trim(ledger.Contact.FirstName, " ")) <= 0) || (len(strings.Trim(ledger.Contact.LastName, " ")) <= 0) {
			return errors.New("A company name or contact first and last name is required.")
		}
	}

	// All good in the hood
	return nil
}

//
// ValidateLedgerCategory - Make sure all is good.
//
func (db *DB) ValidateLedgerCategory(ledger Ledger, accountId uint, objId uint, action string) error {
	const errMsg1 = "Category name is required."
	const errMsg2 = "Category type is required."

	if len(strings.Trim(ledger.Category.Name, " ")) <= 0 {
		return errors.New(errMsg1)
	}

	if len(strings.Trim(ledger.Category.Type, " ")) <= 0 {
		return errors.New(errMsg2)
	}

	// All good in the hood
	return nil
}

//
// LedgerCreate - Create a new ledger entry.
//
func (db *DB) LedgerCreate(ledger *Ledger) error {
	// Prep Vars
	prepLedgerVars(db, ledger)

	// Store this ledger entry.
	db.Create(&ledger)

	return nil
}

//
// LedgerUpdate - Update a ledger entry.
//
func (db *DB) LedgerUpdate(ledger *Ledger) error {
	// Prep Vars
	prepLedgerVars(db, ledger)

	// Clear out old labels. We start fresh every time.
	db.New().Where("LabelsToLedgerLedgerId = ?", ledger.Id).Delete(LabelsToLedger{})

	// Update this ledger entry.
	db.Save(&ledger)

	return nil
}

//
// GetLedgerByAccountAndId by account and id.
//
func (db *DB) GetLedgerByAccountAndId(accountId uint, id uint) (Ledger, error) {
	// Ledger to return
	c := Ledger{}

	// Make query
	if db.New().Preload("Contact").Preload("Category").Preload("Labels").Preload("Files").Where("LedgerAccountId = ? AND LedgerId = ?", accountId, id).First(&c).RecordNotFound() {
		return Ledger{}, errors.New("Ledger entry not found.")
	}

	// Loop through and add the signed URLs to the files
	for key, row := range c.Files {
		c.Files[key].Url = db.GetSignedFileUrl(row.Path)
		c.Files[key].Thumb600By600Url = db.GetSignedFileUrl(row.ThumbPath)
	}

	// Return result
	return c, nil
}

//
// DeleteLedgerByAccountAndId - Delete a label by account and id.
//
func (db *DB) DeleteLedgerByAccountAndId(accountId uint, id uint) error {
	// Make query to delete
	db.New().Where("LedgerAccountId = ? AND LedgerId = ?", accountId, id).Delete(Ledger{})

	// Delete from look up table. - Labels
	db.New().Where("LabelsToLedgerLedgerId = ?", id).Delete(LabelsToLedger{})

	// Delete from look up table. - Files
	db.New().Where("FilesToLedgerLedgerId = ?", id).Delete(FilesToLedger{})

	// Return result
	return nil
}

//
// AddFileToLedgerEntry takes a ledger id and a file id. It then assigns
// this file id to a ledger entry. This is mostly used when we upload a file
// via the /api/v3/files and we include a ledger entry to include this to.
//
func (db *DB) AddFileToLedgerEntry(accountId uint, ledgerId uint, fileId uint) error {
	// First get the ledger entry. Make sure it is a real ledger entry.
	ledger, err := db.GetLedgerByAccountAndId(accountId, ledgerId)

	if err != nil {
		return err
	}

	// Validate the fileId is real
	file, err := db.GetFileByAccountAndId(accountId, fileId)

	if err != nil {
		return err
	}

	// Lets add the new file to the ledger object
	ledger.Files = append(ledger.Files, file)
	db.Save(&ledger)

	// Return happy
	return nil
}

// ----------------- Private Helper Funcs -------------- //

//
// saveLedgerContact writes the fields that an entry may change to its contact, and loads the contact. It returns
// false when the contact is not in this business. A save of the whole contact would undo what somebody else changes
// at the same time, such as archiving the client.
//
func saveLedgerContact(db *DB, ledger *Ledger) bool {
	err := db.New().Model(&Contact{}).Where("ContactsAccountId = ? AND ContactsId = ?", ledger.AccountId, ledger.Contact.Id).
		Updates(map[string]interface{}{
			"ContactsName":      ledger.Contact.Name,
			"ContactsFirstName": ledger.Contact.FirstName,
			"ContactsLastName":  ledger.Contact.LastName,
			"ContactsEmail":     ledger.Contact.Email,
		}).Error

	// The entry itself is still worth saving.
	if err != nil {
		services.Critical(err)
	}

	contact, err := db.FindContact(ledger.AccountId, ledger.Contact.Id)

	if err != nil {
		return false
	}

	ledger.Contact = contact

	return true
}

//
// prepLedgerVars for update or create
//
func prepLedgerVars(db *DB, ledger *Ledger) {
	// Make sure there is no funny biz with account ids. We make sure ledger.AccountId is always set correctly
	ledger.Contact.AccountId = ledger.AccountId
	ledger.Category.AccountId = ledger.AccountId

	// Trim Note
	ledger.Note = strings.Trim(ledger.Note, " ")

	// Trim Contact
	ledger.Contact.Name = strings.Trim(ledger.Contact.Name, " ")
	ledger.Contact.FirstName = strings.Trim(ledger.Contact.FirstName, " ")
	ledger.Contact.LastName = strings.Trim(ledger.Contact.LastName, " ")

	// Trim Category
	ledger.Category.Name = strings.Trim(ledger.Category.Name, " ")
	ledger.Category.Type = strings.Trim(ledger.Category.Type, " ")

	// Setup the contact. An id that is not of this business counts as no id, and then the name decides.
	if ledger.Contact.Id != 0 && !saveLedgerContact(db, ledger) {
		ledger.Contact.Id = 0
	}

	if ledger.Contact.Id == 0 {
		// A new contact is never a client, and it is made now, whatever the body says.
		ledger.Contact.IsClient, ledger.Contact.ArchivedAt = false, nil
		ledger.Contact.CreatedAt, ledger.Contact.UpdatedAt = time.Time{}, time.Time{}

		if (len(ledger.Contact.FirstName) > 0) || (len(ledger.Contact.LastName) > 0) {
			db.Where("ContactsAccountId = ? AND ContactsName = ?", ledger.AccountId, ledger.Contact.Name).Or("ContactsAccountId = ? AND ContactsFirstName = ? AND ContactsLastName = ?", ledger.AccountId, ledger.Contact.FirstName, ledger.Contact.LastName).FirstOrCreate(&ledger.Contact)
		} else {
			db.Where("ContactsAccountId = ? AND ContactsName = ?", ledger.AccountId, ledger.Contact.Name).FirstOrCreate(&ledger.Contact)
		}
	}

	// Setup the category. An id that is not of this business counts as no id here too.
	if _, err := db.GetCategoryByAccountAndId(ledger.AccountId, ledger.Category.Id); err != nil {
		ledger.Category.Id = 0
	}

	if ledger.Category.Id == 0 {
		db.Where("CategoriesAccountId = ? AND CategoriesName = ? AND CategoriesType = ?", ledger.AccountId, ledger.Category.Name, ledger.Category.Type).FirstOrCreate(&ledger.Category)
	}

	// Setup the labels
	for key, row := range ledger.Labels {
		ledger.Labels[key].AccountId = ledger.AccountId

		if _, err := db.GetLabelByAccountAndId(ledger.AccountId, row.Id); err != nil {
			ledger.Labels[key].Id = 0
		}

		db.Where("LabelsAccountId = ? AND LabelsName = ?", ledger.AccountId, strings.Trim(row.Name, " ")).FirstOrCreate(&ledger.Labels[key])
	}

	// Unassign all files and start over. TODO(spicer): Some how when we delete a file remove it at AWS.
	db.New().Where("FilesToLedgerLedgerId = ?", ledger.Id).Delete(FilesToLedger{})

	// Setup files (do this just to make sure all the correct data come in). A file that is not of this business is
	// left out.
	files := []File{}

	for _, row := range ledger.Files {
		if file, err := db.GetFileByAccountAndId(ledger.AccountId, row.Id); err == nil {
			files = append(files, file)
		}
	}

	ledger.Files = files
}

/* End File */
