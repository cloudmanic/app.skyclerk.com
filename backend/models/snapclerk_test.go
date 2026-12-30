//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"testing"
	"time"

	"github.com/nbio/st"
)

//
// newTestReceipt stores a receipt with the given status, upload time and number of read tries.
//
func newTestReceipt(db *DB, accountId uint, status string, created time.Time, attempts int) SnapClerk {
	file := File{AccountId: accountId, Name: "receipt.jpeg", Path: "accounts/33/receipt.jpeg", Type: "image/jpeg"}
	db.Save(&file)

	sc := SnapClerk{AccountId: accountId, AddedById: 7, Status: status, FileId: file.Id, File: file, CreatedAt: created, UpdatedAt: created, ReadAttempts: attempts}
	db.Save(&sc)

	return sc
}

//
// TestGetSnapClerksToRead01 - only recent pending receipts with tries left come back, oldest
// first, with their file, and no more than the limit.
//
func TestGetSnapClerksToRead01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	now := time.Now()
	first := newTestReceipt(db, 33, "Pending", now.Add(-3*time.Hour), 0)
	newTestReceipt(db, 33, "Processed", now.Add(-2*time.Hour), 0)
	newTestReceipt(db, 33, "Rejected", now.Add(-2*time.Hour), 0)
	newTestReceipt(db, 33, "Pending", now.Add(-72*time.Hour), 0)
	newTestReceipt(db, 33, "Pending", now.Add(-time.Hour), 3)
	second := newTestReceipt(db, 34, "Pending", now.Add(-time.Hour), 2)
	third := newTestReceipt(db, 33, "Pending", now.Add(-time.Minute), 0)

	rows := db.GetSnapClerksToRead(now.Add(-48*time.Hour), 3, 25)
	st.Expect(t, len(rows), 3)
	st.Expect(t, rows[0].Id, first.Id)
	st.Expect(t, rows[1].Id, second.Id)
	st.Expect(t, rows[2].Id, third.Id)
	st.Expect(t, rows[0].File.Path, "accounts/33/receipt.jpeg")

	rows = db.GetSnapClerksToRead(now.Add(-48*time.Hour), 3, 2)
	st.Expect(t, len(rows), 2)

	rows = db.GetSnapClerksToRead(now.Add(-30*time.Minute), 3, 25)
	st.Expect(t, len(rows), 1)
	st.Expect(t, rows[0].Id, third.Id)
}

//
// TestAddSnapClerkReadAttempt01 - a try is counted on one receipt, and nothing else on it changes.
//
func TestAddSnapClerkReadAttempt01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	created := time.Date(2026, 4, 2, 15, 0, 0, 0, time.UTC)
	one := newTestReceipt(db, 33, "Pending", created, 0)
	two := newTestReceipt(db, 33, "Pending", created, 0)

	st.Expect(t, db.AddSnapClerkReadAttempt(one.Id), nil)
	st.Expect(t, db.AddSnapClerkReadAttempt(one.Id), nil)

	stored := SnapClerk{}
	db.New().Where("SnapClerkId = ?", one.Id).First(&stored)
	st.Expect(t, stored.ReadAttempts, 2)
	st.Expect(t, stored.Status, "Pending")
	st.Expect(t, stored.FileId, one.FileId)
	st.Expect(t, stored.CreatedAt.Equal(created), true)

	other := SnapClerk{}
	db.New().Where("SnapClerkId = ?", two.Id).First(&other)
	st.Expect(t, other.ReadAttempts, 0)
}

//
// TestFileSnapClerk01 - a receipt filed under a stored contact and category uses those rows as
// they are, and the entry takes its amount, date, note, labels and file from the receipt.
//
func TestFileSnapClerk01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	contact := Contact{AccountId: 33, Name: "Home Depot", Email: "keep@example.com", Phone: "555-1212", Avatar: "accounts/33/avatars/1.png"}
	db.Save(&contact)

	category := Category{AccountId: 33, Name: "Tools", Type: "1"}
	db.Save(&category)

	sc := newTestReceipt(db, 33, "Pending", time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC), 0)
	sc.Amount = -42.1
	sc.Note = "for the deck"
	sc.Labels = " Deck , ,Rental House"
	sc.Lat = "45.288"
	sc.Lon = "-122.934"

	ledger, err := db.FileSnapClerk(sc, contact, category)
	st.Expect(t, err, nil)

	stored, err := db.GetLedgerByAccountAndId(33, ledger.Id)
	st.Expect(t, err, nil)
	st.Expect(t, stored.Amount, -42.1)
	st.Expect(t, stored.Note, "for the deck")
	st.Expect(t, stored.Date.Format("2006-01-02"), "2026-04-01")
	st.Expect(t, stored.AddedById, uint(7))
	st.Expect(t, stored.Lat, 45.288)
	st.Expect(t, stored.Lon, -122.934)
	st.Expect(t, stored.Contact.Id, contact.Id)
	st.Expect(t, stored.Category.Id, category.Id)
	st.Expect(t, len(stored.Files), 1)
	st.Expect(t, stored.Files[0].Id, sc.FileId)

	names := map[string]bool{}

	for _, label := range stored.Labels {
		names[label.Name] = true
	}

	st.Expect(t, names, map[string]bool{"Snap!Clerk": true, "Deck": true, "Rental House": true})

	// The contact and the category were used, not copied or blanked.
	kept := Contact{}
	db.New().Where("ContactsId = ?", contact.Id).First(&kept)
	st.Expect(t, kept.Name, "Home Depot")
	st.Expect(t, kept.Email, "keep@example.com")
	st.Expect(t, kept.Phone, "555-1212")

	contacts, categories := 0, 0
	db.New().Model(&Contact{}).Count(&contacts)
	db.New().Model(&Category{}).Count(&categories)
	st.Expect(t, contacts, 1)
	st.Expect(t, categories, 1)

	// The activity feed shows the new expense.
	activity := Activity{}
	db.New().Where("action = ? AND sub_action = ?", "expense", "create").First(&activity)
	st.Expect(t, activity.LedgerId, ledger.Id)
	st.Expect(t, activity.Name, "Home Depot")
	st.Expect(t, activity.Amount, -42.1)
	st.Expect(t, activity.UserId, uint(7))
}

//
// TestConvertSnapclerkToLedger01 - a receipt converted by the names on it finds the contact and
// the category with those names, and makes them when the account has none.
//
func TestConvertSnapclerkToLedger01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	category := Category{AccountId: 33, Name: "Tools", Type: "1"}
	db.Save(&category)

	sc := newTestReceipt(db, 33, "Pending", time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC), 0)
	sc.Amount = -9
	sc.Contact = "Corner Bistro"
	sc.Category = "Tools"

	ledger, err := db.ConvertSnapclerkToLedger(sc)
	st.Expect(t, err, nil)

	stored, err := db.GetLedgerByAccountAndId(33, ledger.Id)
	st.Expect(t, err, nil)
	st.Expect(t, stored.Contact.Name, "Corner Bistro")
	st.Expect(t, stored.Contact.AccountId, uint(33))
	st.Expect(t, stored.Category.Id, category.Id)
	st.Expect(t, len(stored.Labels), 1)
	st.Expect(t, stored.Labels[0].Name, "Snap!Clerk")

	// A second receipt from the same place uses the contact that now exists.
	again := newTestReceipt(db, 33, "Pending", time.Date(2026, 4, 2, 0, 0, 0, 0, time.UTC), 0)
	again.Amount = -5
	again.Contact = "Corner Bistro"
	again.Category = "Meals"

	second, err := db.ConvertSnapclerkToLedger(again)
	st.Expect(t, err, nil)
	st.Expect(t, second.ContactId, stored.Contact.Id)

	contacts, categories := 0, 0
	db.New().Model(&Contact{}).Count(&contacts)
	db.New().Model(&Category{}).Count(&categories)
	st.Expect(t, contacts, 1)
	st.Expect(t, categories, 2)
}

/* End File */
