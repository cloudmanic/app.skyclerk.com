//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/jinzhu/gorm"
	"github.com/nbio/st"
)

//
// newTestEntry stores a ledger entry for a contact under a category on a day of March 2026.
//
func newTestEntry(db *DB, accountId uint, contactId uint, categoryId uint, day int) Ledger {
	entry := Ledger{AccountId: accountId, Date: time.Date(2026, 3, day, 0, 0, 0, 0, time.UTC), Amount: -10, ContactId: contactId, CategoryId: categoryId}
	db.Save(&entry)
	return entry
}

//
// TestSearchContactUsage01 - a search matches every word in any order and letter case, stays in
// its account, puts the most used contact first and says how each contact was filed before.
//
func TestSearchContactUsage01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	depot := Contact{AccountId: 33, Name: "The Home Depot", Avatar: "a.png"}
	office := Contact{AccountId: 33, Name: "Office Depot", Avatar: "a.png"}
	person := Contact{AccountId: 33, FirstName: "Jane", LastName: "Homewood", Avatar: "a.png"}
	odd := Contact{AccountId: 33, Name: "100% Pure_Juice", Avatar: "a.png"}
	other := Contact{AccountId: 34, Name: "Home Depot Pro", Avatar: "a.png"}

	for _, row := range []*Contact{&depot, &office, &person, &odd, &other} {
		db.Save(row)
	}

	tools := Category{AccountId: 33, Name: "Tools", Type: "1"}
	meals := Category{AccountId: 33, Name: "Meals", Type: "1"}
	sales := Category{AccountId: 33, Name: "Sales", Type: "2"}

	for _, row := range []*Category{&tools, &meals, &sales} {
		db.Save(row)
	}

	newTestEntry(db, 33, depot.Id, tools.Id, 1)
	newTestEntry(db, 33, depot.Id, tools.Id, 9)
	newTestEntry(db, 33, depot.Id, meals.Id, 4)
	newTestEntry(db, 33, depot.Id, sales.Id, 2)
	newTestEntry(db, 33, office.Id, meals.Id, 5)
	newTestEntry(db, 34, other.Id, tools.Id, 20)

	// One word: both depots, the busier one first.
	rows := db.SearchContactUsage(33, "DEPOT", 10)
	st.Expect(t, len(rows), 2)
	st.Expect(t, rows[0].Id, depot.Id)
	st.Expect(t, rows[0].Name, "The Home Depot")
	st.Expect(t, rows[0].Entries, 4)
	st.Expect(t, rows[0].LastDate, "2026-03-09")
	st.Expect(t, rows[0].Categories, []CategoryUsage{{Name: "Tools", Count: 2}, {Name: "Meals", Count: 1}})
	st.Expect(t, rows[1].Id, office.Id)
	st.Expect(t, rows[1].Entries, 1)

	// Two words in the other order: only the contact that has both.
	rows = db.SearchContactUsage(33, " depot   home ", 10)
	st.Expect(t, len(rows), 1)
	st.Expect(t, rows[0].Id, depot.Id)

	// A person is found by first or last name, and a contact without entries says so.
	rows = db.SearchContactUsage(33, "jane home", 10)
	st.Expect(t, len(rows), 1)
	st.Expect(t, rows[0].Id, person.Id)
	st.Expect(t, rows[0].FirstName, "Jane")
	st.Expect(t, rows[0].Entries, 0)
	st.Expect(t, rows[0].LastDate, "")
	st.Expect(t, rows[0].Categories, []CategoryUsage{})

	// The limit.
	st.Expect(t, len(db.SearchContactUsage(33, "o", 2)), 2)

	// The signs a search pattern gives a meaning to are only letters here.
	st.Expect(t, len(db.SearchContactUsage(33, "%", 10)), 1)
	st.Expect(t, len(db.SearchContactUsage(33, "_", 10)), 1)
	st.Expect(t, db.SearchContactUsage(33, "100%", 10)[0].Id, odd.Id)

	// Nothing to look for, and nothing found.
	st.Expect(t, len(db.SearchContactUsage(33, "   ", 10)), 0)
	st.Expect(t, len(db.SearchContactUsage(33, "walmart", 10)), 0)

	// Another account sees only its own.
	rows = db.SearchContactUsage(34, "depot", 10)
	st.Expect(t, len(rows), 1)
	st.Expect(t, rows[0].Id, other.Id)
}

//
// TestGetContactRecentLedgers01 - the newest entries of one contact come back first, with the
// category and labels of each, and only for the account that asks.
//
func TestGetContactRecentLedgers01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	depot := Contact{AccountId: 33, Name: "Home Depot", Avatar: "a.png"}
	office := Contact{AccountId: 33, Name: "Office Depot", Avatar: "a.png"}
	db.Save(&depot)
	db.Save(&office)

	tools := Category{AccountId: 33, Name: "Tools", Type: "1"}
	db.Save(&tools)

	label := Label{AccountId: 33, Name: "Rental House"}
	db.Save(&label)

	old := newTestEntry(db, 33, depot.Id, tools.Id, 1)
	newest := newTestEntry(db, 33, depot.Id, tools.Id, 9)
	middle := newTestEntry(db, 33, depot.Id, tools.Id, 4)
	newTestEntry(db, 33, office.Id, tools.Id, 20)
	db.Save(&LabelsToLedger{LabelsToLedgerLabelId: label.Id, LabelsToLedgerLedgerId: newest.Id})

	rows := db.GetContactRecentLedgers(33, depot.Id, 10)
	st.Expect(t, len(rows), 3)
	st.Expect(t, rows[0].Id, newest.Id)
	st.Expect(t, rows[1].Id, middle.Id)
	st.Expect(t, rows[2].Id, old.Id)
	st.Expect(t, rows[0].Category.Name, "Tools")
	st.Expect(t, len(rows[0].Labels), 1)
	st.Expect(t, rows[0].Labels[0].Name, "Rental House")
	st.Expect(t, len(rows[1].Labels), 0)

	st.Expect(t, len(db.GetContactRecentLedgers(33, depot.Id, 2)), 2)
	st.Expect(t, len(db.GetContactRecentLedgers(34, depot.Id, 10)), 0)
	st.Expect(t, len(db.GetContactRecentLedgers(33, 9999, 10)), 0)
}

//
// TestDisplayName01 - the company, or else the person. The SQL gives the same name.
//
func TestDisplayName01(t *testing.T) {
	db := newClientTestDB(t)

	for want, contact := range map[string]Contact{
		"Acme Studio": {Name: "Acme Studio", FirstName: "Ana", LastName: "Ruiz"},
		"Jane Baker":  {FirstName: "Jane", LastName: "Baker"},
		"Priya":       {FirstName: "Priya"},
		"Nair":        {LastName: "Nair"},
		"":            {},
	} {
		st.Expect(t, contact.DisplayName(), want)

		names := []string{}
		id := addContact(t, db, contact).Id
		st.Expect(t, db.New().Model(&Contact{}).Where("ContactsId = ?", id).Pluck(ContactDisplayNameSql, &names).Error, nil)
		st.Expect(t, names, []string{want})
	}
}

//
// TestFindContact01 - a contact of this business, and a refusal for any other id.
//
func TestFindContact01(t *testing.T) {
	db := newClientTestDB(t)
	acme := addContact(t, db, Contact{Name: "Acme Studio"})

	found, err := db.FindContact(33, acme.Id)
	st.Expect(t, err, nil)
	st.Expect(t, found, acme)

	_, err = db.FindContact(34, acme.Id)
	expectRefusal(t, err, 404, "not_found")
	st.Expect(t, err.Error(), "Client not found.")

	// A fault of the database is not a missing contact.
	st.Assert(t, db.New().DropTable(&Contact{}).Error, nil)
	_, err = db.FindContact(33, acme.Id)
	st.Reject(t, err, nil)
	st.Reject(t, err.Error(), "Client not found.")
}

//
// TestCreateContact01 - a contact that is not saved is an error, and the picture of a saved one is stored without
// moving updated_at.
//
func TestCreateContact01(t *testing.T) {
	db := newClientTestDB(t)
	acme := Contact{AccountId: 33, Name: "Acme Studio", Address2: "Floor 2", IsClient: true}
	st.Expect(t, db.CreateContact(&acme), nil)

	stored := loadContact(t, db, acme.Id)
	st.Expect(t, stored.Avatar, "accounts/33/avatars/1.png")
	st.Expect(t, stored.Address2, "Floor 2")
	st.Expect(t, stored.IsClient, true)
	st.Expect(t, stored.UpdatedAt.Equal(acme.UpdatedAt), true)

	failWrites(t, db, "INSERT ON Contacts")
	st.Reject(t, db.CreateContact(&Contact{AccountId: 33, Name: "Northwind"}), nil)
}

//
// TestConfirmContactAvatar01 - a picture that is made for an old copy of the row does not undo what changed since.
//
func TestConfirmContactAvatar01(t *testing.T) {
	db := newClientTestDB(t)
	acme := Contact{AccountId: 33, Name: "Acme Studio"}
	st.Assert(t, db.New().Create(&acme).Error, nil)
	old := loadContact(t, db, acme.Id)

	st.Assert(t, db.MarkContactAsClient(33, acme.Id), nil)
	st.Expect(t, db.ConfirmContactAvatar(&old), nil)
	st.Expect(t, old.Avatar, "accounts/33/avatars/1.png")

	stored := loadContact(t, db, acme.Id)
	st.Expect(t, stored.Avatar, "accounts/33/avatars/1.png")
	st.Expect(t, stored.IsClient, true)

	// An entry whose contact is gone asks for a picture too. That makes no contact.
	st.Expect(t, db.ConfirmContactAvatar(&Contact{}), nil)
	count := 0
	st.Expect(t, db.New().Model(&Contact{}).Count(&count).Error, nil)
	st.Expect(t, count, 1)
}

//
// TestDeleteContactByAccountAndId01 - the people of the contact go with it, and nobody else. When the contact
// cannot be deleted, the people stay.
//
func TestDeleteContactByAccountAndId01(t *testing.T) {
	db := newClientTestDB(t)
	acme := addContact(t, db, Contact{Name: "Acme Studio", IsClient: true})
	other := addContact(t, db, Contact{Name: "Northwind", IsClient: true})
	addClientPerson(t, db, 33, acme.Id, "Nora", "nora@acme.example", true)
	addClientPerson(t, db, 33, acme.Id, "Leo", "leo@acme.example", true)
	addClientPerson(t, db, 33, other.Id, "Ana", "ana@northwind.example", true)

	entry := newTestEntry(db, 33, acme.Id, 1, 1)
	st.Expect(t, db.DeleteContactByAccountAndId(33, acme.Id), ErrContactInLedger)
	st.Expect(t, countPeople(t, db), 3)
	st.Assert(t, db.DeleteLedgerByAccountAndId(33, entry.Id), nil)

	// The id of a contact in another business.
	st.Expect(t, db.DeleteContactByAccountAndId(34, acme.Id), nil)
	st.Expect(t, countPeople(t, db), 3)
	st.Expect(t, loadContact(t, db, acme.Id), acme)

	failWrites(t, db, "DELETE ON Contacts")
	st.Reject(t, db.DeleteContactByAccountAndId(33, acme.Id), nil)
	st.Expect(t, countPeople(t, db), 3)
	st.Assert(t, db.New().Exec("DROP TRIGGER stop").Error, nil)

	st.Expect(t, db.DeleteContactByAccountAndId(33, acme.Id), nil)
	st.Expect(t, db.New().Where("ContactsId = ?", acme.Id).First(&Contact{}).RecordNotFound(), true)
	st.Expect(t, countPeople(t, db), 1)
	st.Expect(t, loadContact(t, db, other.Id), other)
}

//
// TestSaveLedgerContact01 - an entry writes only the name and the email of its contact. What somebody else changed
// after the entry was read stays, when the entry is made, changed or gets a file.
//
func TestSaveLedgerContact01(t *testing.T) {
	db := newClientTestDB(t)
	acme := addContact(t, db, Contact{Name: "Acme Studio", Phone: "555-0188", IsClient: true})

	entry := Ledger{AccountId: 33, Date: time.Now(), Amount: 10, Contact: Contact{Id: acme.Id, Name: " Acme ", FirstName: "Ana", LastName: "Ruiz", Email: "ana@acme.example"}, Category: Category{Name: "Sales", Type: "2"}}

	// Archive the client at the last moment before the entry is written.
	db.Callback().Create().Before("gorm:save_before_associations").Register("test:archive", func(scope *gorm.Scope) {
		if scope.TableName() == "Ledger" {
			scope.Err(scope.NewDB().Exec("UPDATE Contacts SET archived_at = ? WHERE ContactsId = ?", time.Now(), acme.Id).Error)
		}
	})
	defer db.Callback().Create().Remove("test:archive")

	st.Expect(t, db.LedgerCreate(&entry), nil)
	st.Expect(t, entry.ContactId, acme.Id)
	st.Expect(t, entry.Contact.Phone, "555-0188")

	stored := loadContact(t, db, acme.Id)
	st.Expect(t, stored.ArchivedAt != nil, true)
	st.Expect(t, stored.IsClient, true)
	st.Expect(t, stored.Name, "Acme")
	st.Expect(t, stored.DisplayName(), "Acme")
	st.Expect(t, stored.FirstName+" "+stored.LastName, "Ana Ruiz")
	st.Expect(t, stored.Email, "ana@acme.example")
	st.Expect(t, stored.Phone, "555-0188")
	st.Expect(t, justNow(stored.UpdatedAt), true)

	// The entry still has its old copy of the contact here.
	st.Assert(t, entry.Contact.ArchivedAt == nil, true)
	st.Expect(t, db.LedgerUpdate(&entry), nil)
	st.Expect(t, loadContact(t, db, acme.Id).ArchivedAt != nil, true)

	file := File{AccountId: 33, Name: "receipt.jpg"}
	st.Assert(t, db.New().Create(&file).Error, nil)
	st.Expect(t, db.AddFileToLedgerEntry(33, entry.Id, file.Id), nil)
	st.Expect(t, loadContact(t, db, acme.Id).ArchivedAt != nil, true)
}

//
// TestSaveLedgerContact02 - an id that is not of this business is not used. The entry gets a contact by its name.
//
func TestSaveLedgerContact02(t *testing.T) {
	db := newClientTestDB(t)
	strange := addContact(t, db, Contact{AccountId: 34, Name: "Acme Studio", Phone: "555-0188", IsClient: true})
	air := addContact(t, db, Contact{Name: "Hilltop Air"})

	for _, id := range []uint{strange.Id, 9999} {
		entry := Ledger{AccountId: 33, Date: time.Now(), Amount: 10, Contact: Contact{Id: id, Name: "Hilltop Air", Email: "new@air.example"}, Category: Category{Name: "Travel", Type: "1"}}
		st.Expect(t, db.LedgerCreate(&entry), nil)
		st.Expect(t, entry.ContactId, air.Id)
		st.Expect(t, entry.Contact.Phone, "")
	}

	entry := Ledger{AccountId: 33, Date: time.Now(), Amount: 10, Contact: Contact{Id: strange.Id, Name: "Northwind"}, Category: Category{Name: "Travel", Type: "1"}}
	st.Expect(t, db.LedgerCreate(&entry), nil)
	made := loadContact(t, db, entry.ContactId)
	st.Expect(t, made.AccountId, uint(33))
	st.Expect(t, made.Name, "Northwind")
	st.Expect(t, made.IsClient, false)

	st.Expect(t, loadContact(t, db, strange.Id), strange)
}

// contactBeforeClients is the table of contacts as it is in a database without the columns of a client.
type contactBeforeClients struct {
	Id            uint      `gorm:"primary_key;column:ContactsId"`
	AccountId     uint      `gorm:"column:ContactsAccountId" sql:"not null"`
	UpdatedAt     time.Time `gorm:"column:ContactsUpdatedAt" sql:"not null"`
	CreatedAt     time.Time `gorm:"column:ContactsCreatedAt" sql:"not null"`
	Name          string    `gorm:"column:ContactsName" sql:"not null"`
	FirstName     string    `gorm:"column:ContactsFirstName" sql:"not null"`
	LastName      string    `gorm:"column:ContactsLastName" sql:"not null"`
	Address       string    `gorm:"column:ContactsAddress" sql:"not null"`
	City          string    `gorm:"column:ContactsCity" sql:"not null"`
	State         string    `gorm:"column:ContactsState" sql:"not null"`
	Zip           string    `gorm:"column:ContactsZip" sql:"not null"`
	Phone         string    `gorm:"column:ContactsPhone" sql:"not null"`
	Fax           string    `gorm:"column:ContactsFax" sql:"not null"`
	Website       string    `gorm:"column:ContactsWebsite" sql:"not null"`
	AccountNumber string    `gorm:"column:ContactsAccountNumber" sql:"not null"`
	Avatar        string    `gorm:"column:ContactsAvatar" sql:"not null"`
	AvatarChecked string    `gorm:"column:ContactsAvatarChecked" sql:"not null;default:'No'"`
	Email         string    `gorm:"column:ContactsEmail" sql:"not null"`
	Twitter       string    `gorm:"column:ContactsTwitter" sql:"not null"`
	Facebook      string    `gorm:"column:ContactsFacebook" sql:"not null"`
	Linkedin      string    `gorm:"column:ContactsLinkedin" sql:"not null"`
	HrId          uint64    `gorm:"column:ContactsHrId" sql:"not null"`
	PricingPlanId uint      `gorm:"column:ContactsPricingPlanId" sql:"not null"`
	GatewayId     uint      `gorm:"column:ContactsGatewayId" sql:"not null"`
	CardMask      string    `gorm:"column:ContactsCardMask" sql:"not null"`
	CardType      string    `gorm:"column:ContactsCardType" sql:"not null"`
	CardExpire    string    `gorm:"column:ContactsCardExpire" sql:"not null"`
	Country       string    `gorm:"column:ContactsCountry" sql:"not null"`
	StripeCustID  string    `sql:"not null"`
}

//
// TableName gives the old struct the name of the real table.
//
func (contactBeforeClients) TableName() string {
	return "Contacts"
}

//
// TestContactColumns01 - a server that starts on a database with contacts adds the three columns. The rows keep
// everything and read as plain contacts, and the next start changes nothing.
//
func TestContactColumns01(t *testing.T) {
	t.Setenv("DB_PATH", filepath.Join(t.TempDir(), "books.db"))

	db, err := NewDB()
	st.Assert(t, err, nil)
	st.Assert(t, db.New().DropTable(&Contact{}).Error, nil)
	st.Assert(t, db.New().AutoMigrate(&contactBeforeClients{}).Error, nil)

	old := contactBeforeClients{AccountId: 33, Name: "Acme Studio", Address: "22 Mill Road", Avatar: "a.png", StripeCustID: "cus_1"}
	st.Assert(t, db.New().Create(&old).Error, nil)
	st.Expect(t, db.New().Where("is_client = ?", false).First(&Contact{}).Error == nil, false)
	db.Close()

	for i := 0; i < 2; i++ {
		db, err = NewDB()
		st.Assert(t, err, nil)

		contact := loadContact(t, db, old.Id)
		st.Expect(t, contact.IsClient, false)
		st.Expect(t, contact.ArchivedAt == nil, true)
		st.Expect(t, contact.Address2, "")
		st.Expect(t, contact.Name, "Acme Studio")
		st.Expect(t, contact.Address, "22 Mill Road")
		st.Expect(t, contact.StripeCustID, "cus_1")

		// A filter on the new columns finds the old rows, so they hold a value and not NULL.
		count := 0
		st.Expect(t, db.New().Model(&Contact{}).Where("is_client = ? AND address2 = ''", false).Count(&count).Error, nil)
		st.Expect(t, count, 1)
		db.Close()
	}

	db, err = NewDB()
	st.Assert(t, err, nil)
	defer db.Close()

	st.Expect(t, db.MarkContactAsClient(33, old.Id), nil)
	st.Expect(t, db.ArchiveClient(33, old.Id), nil)
	st.Expect(t, loadContact(t, db, old.Id).ArchivedAt != nil, true)
}

/* End File */
