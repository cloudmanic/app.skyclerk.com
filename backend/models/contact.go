//
// Date: 2018-03-20
// Author: Spicer Matthews (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Last Modified: 2019-01-13
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/avatar"
	"app.skyclerk.com/backend/library/files"
	"app.skyclerk.com/backend/library/store/object"
	"app.skyclerk.com/backend/services"

	"github.com/eefret/gravatar"
	validation "github.com/go-ozzo/ozzo-validation"
)

// Conact struct
type Contact struct {
	Id            uint      `gorm:"primary_key;column:ContactsId" json:"id"`
	AccountId     uint      `gorm:"column:ContactsAccountId" sql:"not null" json:"account_id"`
	UpdatedAt     time.Time `gorm:"column:ContactsUpdatedAt" sql:"not null" json:"updated_at"`
	CreatedAt     time.Time `gorm:"column:ContactsCreatedAt" sql:"not null" json:"created_at"`
	Name          string    `gorm:"column:ContactsName" sql:"not null" json:"name"`
	FirstName     string    `gorm:"column:ContactsFirstName" sql:"not null" json:"first_name"`
	LastName      string    `gorm:"column:ContactsLastName" sql:"not null" json:"last_name"`
	Address       string    `gorm:"column:ContactsAddress" sql:"not null" json:"address"`
	Address2      string    `gorm:"column:address2" sql:"not null;default:''" json:"address2"`
	City          string    `gorm:"column:ContactsCity" sql:"not null" json:"city"`
	State         string    `gorm:"column:ContactsState" sql:"not null" json:"state"`
	Zip           string    `gorm:"column:ContactsZip" sql:"not null" json:"zip"`
	Phone         string    `gorm:"column:ContactsPhone" sql:"not null" json:"phone"`
	Fax           string    `gorm:"column:ContactsFax" sql:"not null" json:"fax"`
	Website       string    `gorm:"column:ContactsWebsite" sql:"not null" json:"website"`
	AccountNumber string    `gorm:"column:ContactsAccountNumber" sql:"not null" json:"account_number"`
	Avatar        string    `gorm:"column:ContactsAvatar" sql:"not null" json:"_"`
	AvatarChecked string    `gorm:"column:ContactsAvatarChecked" sql:"not null;default:'No'" json:"_"` // This means someone has not uploaded an image we have just generated on. So we can update it if we want.
	AvatarUrl     string    `gorm:"-" json:"avatar_url"`                                                                      // Not stored in DB.
	Email         string    `gorm:"column:ContactsEmail" sql:"not null" json:"email"`
	Twitter       string    `gorm:"column:ContactsTwitter" sql:"not null" json:"twitter"`
	Facebook      string    `gorm:"column:ContactsFacebook" sql:"not null" json:"facebook"`
	Linkedin      string    `gorm:"column:ContactsLinkedin" sql:"not null" json:"linkedin"`
	HrId          uint64    `gorm:"column:ContactsHrId" sql:"not null" json:"_"`
	PricingPlanId uint      `gorm:"column:ContactsPricingPlanId" sql:"not null" json:"_"`
	GatewayId     uint      `gorm:"column:ContactsGatewayId" sql:"not null" json:"_"`
	CardMask      string    `gorm:"column:ContactsCardMask" sql:"not null" json:"_"`
	CardType      string    `gorm:"column:ContactsCardType" sql:"not null" json:"_"`
	CardExpire    string    `gorm:"column:ContactsCardExpire" sql:"not null" json:"_"`
	Country       string    `gorm:"column:ContactsCountry" sql:"not null" json:"country"`
	StripeCustID  string    `sql:"not null" json:"-"`

	// A client is a contact the business works for. Only a client can be archived.
	IsClient   bool       `gorm:"column:is_client" sql:"not null;default:0" json:"is_client"`
	ArchivedAt *time.Time `gorm:"column:archived_at" json:"archived_at"`
}

// ContactDisplayNameSql is DisplayName in SQL, for lists that sort by the name of a contact.
const ContactDisplayNameSql = "CASE WHEN ContactsName != '' THEN ContactsName ELSE TRIM(ContactsFirstName || ' ' || ContactsLastName) END"

// ErrContactInLedger is the refusal to delete a contact with ledger entries. The apps know this sentence.
var ErrContactInLedger = errors.New("Can not delete contact. It is in use by a ledger entry.")

// generateAvatarsWorkerJob struct
// ContactUsage is a contact together with how the account has used it in the ledger.
type ContactUsage struct {
	Id         uint            `json:"id"`
	Name       string          `json:"name"`
	FirstName  string          `json:"first_name"`
	LastName   string          `json:"last_name"`
	Entries    int             `json:"entries"`
	LastDate   string          `json:"last_date"`
	Categories []CategoryUsage `json:"categories"`
}

type generateAvatarsWorkerJob struct {
	name      string
	count     int
	rowCount  int
	accountId uint
	id        uint
	email     string
}

//
// Set the table name.
//
func (Contact) TableName() string {
	return "Contacts"
}

//
// DisplayName returns the name a contact goes by: the company, or else the person.
//
func (a Contact) DisplayName() string {
	if name := strings.TrimSpace(a.Name); len(name) > 0 {
		return name
	}

	return strings.TrimSpace(a.FirstName + " " + a.LastName)
}

//
// Validate for this model.
//
func (a Contact) Validate(db Datastore, action string, userId uint, accountId uint, objId uint) error {

	return validation.ValidateStruct(&a,

		validation.Field(&a.Name,
			validation.By(func(value interface{}) error { return db.ValidateContactNameOrFirstLast(a, accountId, objId, action) }),
		),
	)
}

//
// CreateContact
//
func (db *DB) CreateContact(contact *Contact) error {
	// Run query to save
	if err := db.Create(&contact).Error; err != nil {
		return err
	}

	// Figure out name
	name := contact.Name

	if len(contact.Name) == 0 {
		name = fmt.Sprintf("%s %s", contact.FirstName, contact.LastName)
	}

	// Generate and Store avatar
	avatarPath, err := GenerateAndStoreAvatar(contact.AccountId, contact.Id, name, contact.Email)

	if err != nil {
		return err
	}

	// Update DB with the new path of avatar
	if err := db.saveContactAvatar(contact, avatarPath); err != nil {
		return err
	}

	// Add a signed avatar path
	contact.AvatarUrl = db.GetSignedFileUrl(contact.Avatar)

	// Return happy
	return nil
}

//
// Validate Duplicate Contact Name, First, Last
//
func (db *DB) ValidateContactNameOrFirstLast(contact Contact, accountId uint, objId uint, action string) error {

	// trim any white space
	contactName := strings.Trim(contact.Name, " ")
	contactFirstName := strings.Trim(contact.FirstName, " ")
	contactLastName := strings.Trim(contact.LastName, " ")

	// Make sure this category is not already in use.
	if action == "create" {

		c := Contact{}

		// IF we have a contact name we validate against that.
		if len(contactName) > 0 {

			if !db.New().Where("ContactsAccountId = ? AND ContactsName = ?", accountId, contactName).First(&c).RecordNotFound() {
				return errors.New("Contact name is already in use.")
			}

			// Double check casing
			if strings.ToLower(contactName) == strings.ToLower(c.Name) {
				return errors.New("Contact name is already in use.")
			}

		} else if (len(contactFirstName) > 0) && (len(contactLastName) > 0) { // Validate first / last

			if !db.New().Where("ContactsAccountId = ? AND ContactsFirstName = ? AND ContactsLastName = ?", accountId, contactFirstName, contactLastName).First(&c).RecordNotFound() {
				return errors.New("Contact first and last name is already in use.")
			}

			// Double check casing
			if strings.ToLower(contactFirstName) == strings.ToLower(c.FirstName) {
				return errors.New("Contact first and last name is already in use.")
			}

			if strings.ToLower(contactLastName) == strings.ToLower(c.LastName) {
				return errors.New("Contact first and last name is already in use.")
			}
		} else {
			return errors.New("A company name or contact first and last name is required.")
		}

	} else if action == "update" {

		c := Contact{}

		if !db.New().Where("ContactsAccountId = ? AND ContactsName = ? AND ContactsFirstName = ? AND ContactsLastName = ?", accountId, contactName, contactFirstName, contactLastName).First(&c).RecordNotFound() {

			// Make sure it is not the same id as the one we are updating
			if c.Id != objId {
				return errors.New("Contact company name, first, and last name is already in use.")
			}
		}

		// Double check casing
		if (c.Id != objId) && (strings.ToLower(contactName) == strings.ToLower(c.Name) && (strings.ToLower(contactFirstName) == strings.ToLower(c.FirstName)) && (strings.ToLower(contactLastName) == strings.ToLower(c.LastName))) {
			return errors.New("Contact company name, first, and last name is already in use.")
		}

	}

	// All good in the hood
	return nil
}

//
// GetContactByAccountAndId - Return a contact by account and id.
//
func (db *DB) GetContactByAccountAndId(accountId uint, conId uint) (Contact, error) {
	l := Contact{}

	// Make query
	if db.New().Where("ContactsAccountId = ? AND ContactsId = ?", accountId, conId).First(&l).RecordNotFound() {
		return Contact{}, errors.New("Contact not found.")
	}

	// Double check the contact has an avatar. This is just to double check.
	db.ConfirmContactAvatar(&l)

	// Add a signed avatar path
	l.AvatarUrl = db.GetSignedFileUrl(l.Avatar)

	// Return result
	return l, nil
}

//
// FindContact loads a contact with a plain query. GetContactByAccountAndId can upload an avatar, and nothing
// inside a transaction may use the network.
//
func (db *DB) FindContact(accountId uint, contactId uint) (Contact, error) {
	contact := Contact{}
	result := db.New().Where("ContactsAccountId = ? AND ContactsId = ?", accountId, contactId).First(&contact)

	if result.RecordNotFound() {
		return Contact{}, apperr.NotFound("Client")
	}

	return contact, result.Error
}

//
// SearchContactUsage finds the account's contacts whose name holds every word of the query, in
// any order and any letter case, so "depot home" finds "The Home Depot". The most used contacts
// come first. Each one says how many ledger entries it has, the date of the last one and the
// expense categories those entries went to most, which is what tells a new entry where to go.
//
func (db *DB) SearchContactUsage(accountId uint, query string, limit int) []ContactUsage {
	results := []ContactUsage{}
	words := strings.Fields(query)

	// A search for nothing would return the whole address book.
	if len(words) == 0 {
		return results
	}

	sql := "SELECT ContactsId AS id, ContactsName AS name, ContactsFirstName AS first_name, ContactsLastName AS last_name, "
	sql = sql + "COUNT(LedgerId) AS entries, COALESCE(SUBSTR(MAX(LedgerDate), 1, 10), '') AS last_date FROM Contacts "
	sql = sql + "LEFT JOIN Ledger ON Ledger.LedgerContactId = Contacts.ContactsId "
	sql = sql + "WHERE ContactsAccountId = ? "
	args := []interface{}{accountId}

	// The escape keeps a % or _ printed on a receipt from matching every contact.
	escaper := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

	for _, word := range words {
		sql = sql + `AND (ContactsName || ' ' || ContactsFirstName || ' ' || ContactsLastName) LIKE ? ESCAPE '\' `
		args = append(args, "%"+escaper.Replace(word)+"%")
	}

	sql = sql + "GROUP BY ContactsId ORDER BY entries DESC, ContactsName ASC LIMIT ?"
	args = append(args, limit)

	db.New().Raw(sql, args...).Scan(&results)

	// Add the expense categories each contact's entries went to most.
	catSql := "SELECT CategoriesName AS name, COUNT(LedgerId) AS count FROM Ledger "
	catSql = catSql + "INNER JOIN Categories ON Ledger.LedgerCategoryId = Categories.CategoriesId "
	catSql = catSql + "WHERE LedgerAccountId = ? AND LedgerContactId = ? AND CategoriesType = '1' "
	catSql = catSql + "GROUP BY CategoriesId ORDER BY count DESC, CategoriesName ASC LIMIT 3"

	for key, row := range results {
		results[key].Categories = []CategoryUsage{}
		db.New().Raw(catSql, accountId, row.Id).Scan(&results[key].Categories)
	}

	return results
}

//
// GetContactRecentLedgers returns the newest ledger entries of one contact, with the category
// and the labels of each.
//
func (db *DB) GetContactRecentLedgers(accountId uint, contactId uint, limit int) []Ledger {
	results := []Ledger{}

	db.New().Preload("Category").Preload("Labels").
		Where("LedgerAccountId = ? AND LedgerContactId = ?", accountId, contactId).
		Order("LedgerDate DESC, LedgerId DESC").Limit(limit).Find(&results)

	return results
}

//
// DeleteContactByAccountAndId deletes a contact and the people of a client. It refuses a contact that something
// refers to.
//
func (db *DB) DeleteContactByAccountAndId(accountId uint, contactId uint) error {
	return db.Transaction(func(tx Datastore) error { return deleteContact(tx, accountId, contactId) })
}

//
// ConfirmContactAvatar will just double check the contact has an avatar
//
func (db *DB) ConfirmContactAvatar(contact *Contact) error {
	// If this is not empty return
	if len(contact.Avatar) > 0 {
		return nil
	}

	// Figure out name
	name := contact.Name

	if len(contact.Name) == 0 {
		name = fmt.Sprintf("%s %s", contact.FirstName, contact.LastName)
	}

	// Guess we do not have an avatar.... create one.
	avatarPath, err := GenerateAndStoreAvatar(contact.AccountId, contact.Id, name, contact.Email)

	if err != nil {
		return err
	}

	// Update DB with the new path of avatar
	return db.saveContactAvatar(contact, avatarPath)
}

// -------------  helper Functions ------------------ //

//
// deleteContact does the work of DeleteContactByAccountAndId inside its transaction.
//
func deleteContact(tx Datastore, accountId uint, contactId uint) error {
	use, err := tx.GetContactUse(accountId, contactId)

	if err != nil {
		return err
	}

	if err := use.CheckDelete(); err != nil {
		return err
	}

	if err := tx.New().Where("account_id = ? AND contact_id = ?", accountId, contactId).Delete(ClientPerson{}).Error; err != nil {
		return err
	}

	return tx.New().Where("ContactsAccountId = ? AND ContactsId = ?", accountId, contactId).Delete(Contact{}).Error
}

//
// saveContactAvatar stores only the path of the picture. Making one can take seconds, and a save of the whole
// row would undo what somebody else changed in that time.
//
func (db *DB) saveContactAvatar(contact *Contact, path string) error {
	contact.Avatar = path

	return db.New().Model(&Contact{}).Where("ContactsId = ?", contact.Id).UpdateColumn("ContactsAvatar", path).Error
}

//
// GenerateAvatarsForAllMissing - run through all accounts and build an avatar for each contact. That does not have one.
// Currently this is called from the CLI.
//
// go run main.go --cmd=contacts-build-missing-avatars
//
func (db *DB) GenerateAvatarsForAllMissing() error {
	// Worker vars.
	jobs := make(chan generateAvatarsWorkerJob, 100000000)
	results := make(chan int, 100000000)

	// Build our our workers
	for w := 1; w <= 5; w++ {
		go db.GenerateAvatarsForAllMissingWoker(jobs, results)
	}

	// Contact var
	c := []Contact{}

	// Run query.
	db.New().Where("ContactsAvatar = ''").Find(&c)

	// Set total count
	count := len(c)

	// Loop through results and make avatar
	for key, row := range c {
		// Figure out name
		name := row.Name

		if len(row.Name) == 0 {
			name = fmt.Sprintf("%s %s", row.FirstName, row.LastName)
		}

		// Test for no name, no contact.
		if len(strings.Trim(name, " ")) == 0 {
			name = "UnKnown Contact"
		}

		// Insert job so worker can run with it.
		jobs <- generateAvatarsWorkerJob{
			name:      name,
			count:     count,
			rowCount:  (key + 1),
			accountId: row.AccountId,
			id:        row.Id,
			email:     row.Email,
		}

		// // Guess we do not have an avatar.... create one.
		// avatarPath, err := GenerateAndStoreAvatar(row.AccountId, row.Id, name, row.Email)
		//
		// if err != nil {
		// 	return err
		// }
		//
		// // Update DB with the new path of avatar
		// row.Avatar = avatarPath
		// db.Save(&row)
		//
		// // Log progress
		// services.Info(fmt.Errorf("Creating avatar for contact AccountId: %d, Id: %d - (%d/%d)", row.AccountId, row.Id, (key + 1), count))
	}

	// Close our jobs channel
	close(jobs)

	// Just pull in the jobs as they are done.
	for i := 1; i <= count; i++ {
		<-results
	}

	// Return happy.
	return nil
}

//
// GenerateAvatarsForAllMissingWoker - Worker to create avatar
//
func (db *DB) GenerateAvatarsForAllMissingWoker(jobs <-chan generateAvatarsWorkerJob, results chan<- int) {
	// Loop through the jobs in the queue.
	for j := range jobs {
		// Guess we do not have an avatar.... create one.
		avatarPath, err := GenerateAndStoreAvatar(j.accountId, j.id, j.name, j.email)

		if err != nil {
			services.Critical(err)
			continue
		}

		// Update DB with the new path of avatar
		if err := db.saveContactAvatar(&Contact{Id: j.id}, avatarPath); err != nil {
			services.Critical(err)
		}

		// Log progress
		services.Info(fmt.Errorf("Creating avatar for contact AccountId: %d, Id: %d - (%d/%d)", j.accountId, j.id, j.rowCount, j.count))

		// Return the job as done.
		results <- j.rowCount
	}
}

//
// GenerateAndStoreAvatar - Generate avatar
//
func GenerateAndStoreAvatar(accountId uint, contactId uint, name string, email string) (string, error) {
	// Skip avatar generation during testing
	if flag.Lookup("test.v") != nil {
		return fmt.Sprintf("accounts/%d/avatars/%d.png", accountId, contactId), nil
	}

	// Wehre we store before upload to S3
	up := ""
	filePath := ""

	// File cache dir.
	cacheDir := fmt.Sprintf("%s/avatars/%d", os.Getenv("CACHE_DIR"), accountId)

	// Make the directory we store this file to
	if _, err := os.Stat(cacheDir); os.IsNotExist(err) {
		os.MkdirAll(cacheDir, 0755)
	}

	// First we check gravatar
	if len(email) > 0 {
		g, err := gravatar.New()

		if err != nil {
			return "", err
		}

		// Set file file path
		filePath = fmt.Sprintf("%s/%d.jpg", cacheDir, contactId)

		// Get image from gravatar
		g.SetSize(uint(600))
		g.DownloadToDisk(email, filePath)

		// Set upload path
		up = fmt.Sprintf("accounts/%d/avatars/%d.jpg", accountId, contactId)

		// Check the hash of the gravatar to make sure it is not just the default image.
		if files.Md5(filePath) == "f26fffbc0d97cfbe47702676eb7ef799" {
			// Delete uploaded file
			err = os.Remove(filePath)

			if err != nil {
				services.Info(err)
			}

			filePath = ""
		}
	}

	// Build default Avatar
	if len(filePath) == 0 {
		filePath = fmt.Sprintf("%s/%d.png", cacheDir, contactId)
		err := avatar.ToDisk(name, filePath)

		if err != nil {
			return "", err
		}

		// Set upload path
		up = fmt.Sprintf("accounts/%d/avatars/%d.png", accountId, contactId)
	}

	// Upload file to our S3 store
	err := object.UploadObject(filePath, up)

	if err != nil {
		return "", fmt.Errorf("generateAndStoreAvatar: ContactId: %d, AccountId: %d Error: %s", contactId, accountId, err.Error())
	}

	// Delete uploaded file
	err = os.Remove(filePath)

	if err != nil {
		services.Info(err)
	}

	// Return happy
	return up, nil
}

/* End File */
