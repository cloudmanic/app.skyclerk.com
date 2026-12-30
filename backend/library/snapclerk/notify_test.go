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

/* End File */
