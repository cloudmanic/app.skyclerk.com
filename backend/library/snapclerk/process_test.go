//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package snapclerk

import (
	"errors"
	"os"
	"testing"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
)

//
// newTestProcessor returns a processor that talks to the stand-in API and takes the receipt file
// from the test files, not from the object store. downloads counts the files it was asked for.
//
func newTestProcessor(db *models.DB, api *fakeAPI, downloads *[]string) *Processor {
	return &Processor{DB: db, Reader: api.reader(), Download: func(objectPath string) (string, error) {
		*downloads = append(*downloads, objectPath)
		return test.GetTestFilePath("money-2724241_1920.jpg"), nil
	}}
}

//
// storedReceipt reads a receipt back from the database.
//
func storedReceipt(db *models.DB, id uint) models.SnapClerk {
	sc := models.SnapClerk{}
	db.New().Where("SnapClerkId = ?", id).First(&sc)
	return sc
}

//
// TestProcess01 - a receipt is read and filed: the ledger gets the entry under the existing
// contact and category, and the receipt is marked as processed.
//
func TestProcess01(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	b := newReaderBooks(db)
	db.New().Model(&models.SnapClerk{}).Where("SnapClerkId = ?", b.receipt.Id).Update("SnapClerkLabels", "Deck")

	api := newFakeAPI(t,
		reply("tool_use", toolUse("toolu_1", "file_receipt", map[string]interface{}{"contact_id": b.depot.Id, "category_id": b.tools.Id, "amount": 42.1, "date": "2026-04-01", "labels": []string{"rental house"}, "note": "for the deck"})),
	)

	downloads := []string{}
	err := newTestProcessor(db, api, &downloads).Process(b.receipt.Id)
	st.Expect(t, err, nil)
	st.Expect(t, downloads, []string{"accounts/33/1_receipt.jpeg"})

	// The receipt.
	sc := storedReceipt(db, b.receipt.Id)
	st.Expect(t, sc.Status, "Processed")
	st.Expect(t, sc.LedgerId > 0, true)
	st.Expect(t, sc.Amount, -42.1)
	st.Expect(t, sc.Contact, "Home Depot")
	st.Expect(t, sc.Category, "Tools")
	st.Expect(t, sc.Labels, "Deck,Rental House")
	st.Expect(t, sc.Note, "for the deck")
	st.Expect(t, sc.ReadAttempts, 1)
	st.Expect(t, sc.ProcessedAt.IsZero(), false)
	st.Expect(t, sc.CreatedAt.Format("2006-01-02"), "2026-04-02")
	st.Expect(t, sc.FileId, b.receipt.FileId)

	// The ledger entry.
	ledger, err := db.GetLedgerByAccountAndId(33, sc.LedgerId)
	st.Expect(t, err, nil)
	st.Expect(t, ledger.Amount, -42.1)
	st.Expect(t, ledger.Date.Format("2006-01-02"), "2026-04-01")
	st.Expect(t, ledger.Note, "for the deck")
	st.Expect(t, ledger.Contact.Id, b.depot.Id)
	st.Expect(t, ledger.Category.Id, b.tools.Id)
	st.Expect(t, ledger.AddedById, uint(1))
	st.Expect(t, len(ledger.Files), 1)
	st.Expect(t, ledger.Files[0].Id, b.receipt.FileId)

	names := map[string]bool{}

	for _, label := range ledger.Labels {
		names[label.Name] = true
	}

	st.Expect(t, names, map[string]bool{"Snap!Clerk": true, "Deck": true, "Rental House": true})

	// Nothing was doubled, and the contact kept what it had.
	contacts, categories, labels := 0, 0, 0
	db.New().Model(&models.Contact{}).Where("ContactsAccountId = ?", 33).Count(&contacts)
	db.New().Model(&models.Category{}).Where("CategoriesAccountId = ?", 33).Count(&categories)
	db.New().Model(&models.Label{}).Where("LabelsAccountId = ?", 33).Count(&labels)
	st.Expect(t, contacts, 2)
	st.Expect(t, categories, 3)
	st.Expect(t, labels, 3)

	depot := models.Contact{}
	db.New().Where("ContactsId = ?", b.depot.Id).First(&depot)
	st.Expect(t, depot.Name, "Home Depot")
	st.Expect(t, depot.Email, "keep@example.com")

	// The activity feed says the receipt was handled.
	activity := models.Activity{}
	db.New().Where("action = ? AND sub_action = ?", "snapclerk", "update").First(&activity)
	st.Expect(t, activity.SnapClerkId, b.receipt.Id)
	st.Expect(t, activity.LedgerId, sc.LedgerId)
	st.Expect(t, activity.AccountId, uint(33))

	// A second run finds nothing to do and asks the model nothing.
	st.Expect(t, newTestProcessor(db, api, &downloads).Process(b.receipt.Id), nil)
	st.Expect(t, len(api.bodies), 1)
	st.Expect(t, len(downloads), 1)
}

//
// TestProcess02 - a new contact and a new category are made, and a receipt with no printed date
// takes the day it was uploaded.
//
func TestProcess02(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	b := newReaderBooks(db)

	api := newFakeAPI(t,
		reply("tool_use", toolUse("toolu_1", "file_receipt", map[string]interface{}{"contact_name": "Corner Bistro", "category_name": "Travel", "amount": 63.6})),
	)

	downloads := []string{}
	st.Expect(t, newTestProcessor(db, api, &downloads).Process(b.receipt.Id), nil)

	sc := storedReceipt(db, b.receipt.Id)
	st.Expect(t, sc.Status, "Processed")
	st.Expect(t, sc.Contact, "Corner Bistro")
	st.Expect(t, sc.Category, "Travel")
	st.Expect(t, sc.Labels, "")

	ledger, err := db.GetLedgerByAccountAndId(33, sc.LedgerId)
	st.Expect(t, err, nil)
	st.Expect(t, ledger.Amount, -63.6)
	st.Expect(t, ledger.Date.Format("2006-01-02"), "2026-04-02")
	st.Expect(t, ledger.Contact.Name, "Corner Bistro")
	st.Expect(t, ledger.Contact.AccountId, uint(33))
	st.Expect(t, ledger.Category.Name, "Travel")
	st.Expect(t, ledger.Category.Type, "1")
	st.Expect(t, len(ledger.Labels), 1)
	st.Expect(t, ledger.Labels[0].Name, "Snap!Clerk")
}

//
// TestProcess03 - a rejected receipt is marked as rejected and nothing reaches the ledger.
//
func TestProcess03(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	b := newReaderBooks(db)
	api := newFakeAPI(t, reply("tool_use", toolUse("toolu_1", "reject_receipt", map[string]string{"reason": "This is a photo of a dog."})))

	downloads := []string{}
	st.Expect(t, newTestProcessor(db, api, &downloads).Process(b.receipt.Id), nil)

	sc := storedReceipt(db, b.receipt.Id)
	st.Expect(t, sc.Status, "Rejected")
	st.Expect(t, sc.LedgerId, uint(0))
	st.Expect(t, sc.ProcessedAt.IsZero(), false)

	count := 0
	db.New().Model(&models.Ledger{}).Count(&count)
	st.Expect(t, count, 3)

	activity := models.Activity{}
	db.New().Where("action = ?", "snapclerk").First(&activity)
	st.Expect(t, activity.SnapClerkId, b.receipt.Id)
	st.Expect(t, activity.LedgerId, uint(0))
}

//
// TestProcess04 - when the reading fails the receipt stays pending and the try is counted, so
// the sweep can come back to it and gives up after the limit.
//
func TestProcess04(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	b := newReaderBooks(db)
	downloads := []string{}

	// The API is down.
	api := newFakeAPI(t, "status:down")
	err := newTestProcessor(db, api, &downloads).Process(b.receipt.Id)
	st.Expect(t, err != nil, true)

	sc := storedReceipt(db, b.receipt.Id)
	st.Expect(t, sc.Status, "Pending")
	st.Expect(t, sc.ReadAttempts, 1)

	// The file can not be fetched.
	processor := newTestProcessor(db, api, &downloads)
	processor.Download = func(string) (string, error) { return "", errors.New("the store is down") }
	st.Expect(t, processor.Process(b.receipt.Id).Error(), "the store is down")

	// The file is not a picture.
	processor.Download = func(string) (string, error) { return test.GetTestFilePath("test01.txt"), nil }
	st.Expect(t, processor.Process(b.receipt.Id) != nil, true)

	sc = storedReceipt(db, b.receipt.Id)
	st.Expect(t, sc.Status, "Pending")
	st.Expect(t, sc.ReadAttempts, 3)
	st.Expect(t, len(api.bodies), 1)

	// A receipt that is being read is not read a second time.
	inFlight.Store(b.receipt.Id, true)
	st.Expect(t, newTestProcessor(db, api, &downloads).Process(b.receipt.Id), nil)
	inFlight.Delete(b.receipt.Id)
	st.Expect(t, storedReceipt(db, b.receipt.Id).ReadAttempts, 3)

	// A receipt that does not exist.
	st.Expect(t, newTestProcessor(db, api, &downloads).Process(9999), nil)

	// A receipt without a file.
	bare := models.SnapClerk{AccountId: 33, Status: "Pending"}
	db.Save(&bare)
	st.Expect(t, newTestProcessor(db, api, &downloads).Process(bare.Id).Error(), "the receipt has no file")
}

//
// TestProcess05 - a person who handles the receipt while the model reads it keeps the last word.
//
func TestProcess05(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	b := newReaderBooks(db)
	api := newFakeAPI(t, reply("tool_use", toolUse("toolu_1", "file_receipt", map[string]interface{}{"contact_id": b.depot.Id, "category_id": b.tools.Id, "amount": 5})))

	downloads := []string{}
	processor := newTestProcessor(db, api, &downloads)

	// The download runs before the reading, so it stands in for "meanwhile".
	processor.Download = func(string) (string, error) {
		db.New().Model(&models.SnapClerk{}).Where("SnapClerkId = ?", b.receipt.Id).Update("SnapClerkStatus", "Rejected")
		return test.GetTestFilePath("money-2724241_1920.jpg"), nil
	}

	st.Expect(t, processor.Process(b.receipt.Id), nil)
	st.Expect(t, storedReceipt(db, b.receipt.Id).Status, "Rejected")

	count := 0
	db.New().Model(&models.Ledger{}).Count(&count)
	st.Expect(t, count, 3)
}

//
// TestEnabled01 - tests never reach the real API, with or without a key, so the background
// reading and the sweep do nothing here.
//
func TestEnabled01(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	b := newReaderBooks(db)
	old := os.Getenv("ANTHROPIC_API_KEY")
	defer os.Setenv("ANTHROPIC_API_KEY", old)

	os.Setenv("ANTHROPIC_API_KEY", "")
	st.Expect(t, Enabled(), false)

	os.Setenv("ANTHROPIC_API_KEY", "a-key")
	st.Expect(t, Enabled(), false)

	ReadInBackground(db, b.receipt.Id)
	ReadPending(db)

	st.Expect(t, storedReceipt(db, b.receipt.Id).ReadAttempts, 0)

	// The processor for the real API takes its key and its file store from the environment.
	processor := NewProcessor(db)
	st.Expect(t, processor.Reader != nil, true)
	st.Expect(t, processor.Download != nil, true)
}

/* End File */
