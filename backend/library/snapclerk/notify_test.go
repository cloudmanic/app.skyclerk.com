//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package snapclerk

import (
	"testing"

	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
)

//
// TestNotify01 - both notices go out for an account with people on it, with and without a file
// to attach, and a receipt with no account is skipped without a crash.
//
func TestNotify01(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	user := test.GetRandomUser(33)
	db.Save(&user)
	db.Save(&models.AcctToUsers{AccountId: 33, UserId: user.Id})

	receipt := models.SnapClerk{Id: 1, AccountId: 33}
	ledger := test.GetRandomLedger(33)

	NotifyProcessed(db, receipt, ledger)
	NotifyRejected(db, receipt, test.GetTestFilePath("money-2724241_1920.jpg"))
	NotifyRejected(db, receipt, "")

	NotifyProcessed(db, models.SnapClerk{}, ledger)
	NotifyRejected(db, models.SnapClerk{}, "")
}

// booksDB is a database that fails the test when somebody asks it for everybody in a business.
type booksDB struct {
	models.Datastore
	t     *testing.T
	asked int
}

//
// GetUsersByAccount includes people who may not see a receipt.
//
func (b *booksDB) GetUsersByAccount(accountId uint) []models.User {
	b.t.Error("an email about a receipt would go to somebody who only tracks time")
	return nil
}

//
// GetUsersWhoSeeBooks counts how often the right people were asked for.
//
func (b *booksDB) GetUsersWhoSeeBooks(accountId uint) []models.User {
	b.asked++
	return b.Datastore.GetUsersWhoSeeBooks(accountId)
}

//
// TestNotify02 - both notices go only to people who may see the books.
//
func TestNotify02(t *testing.T) {
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	books := &booksDB{Datastore: db, t: t}
	NotifyProcessed(books, models.SnapClerk{Id: 1, AccountId: 33}, test.GetRandomLedger(33))
	NotifyRejected(books, models.SnapClerk{Id: 1, AccountId: 33}, "")

	if books.asked != 2 {
		t.Errorf("the people who see the books were asked for %d times and not 2", books.asked)
	}
}

/* End File */
