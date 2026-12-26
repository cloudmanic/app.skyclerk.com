//
// Date: 2026-12-26
// Author(s): Spicer Matthews
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package reports

import (
	"testing"

	"app.skyclerk.com/backend/library/helpers"
	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
	"github.com/nbio/st"
)

//
// addEntry stores one ledger entry with the given category, date and amount.
//
func addEntry(db *models.DB, accountId int64, date string, amount float64, name string, catType string) models.Ledger {
	l := test.GetRandomLedger(accountId)
	l.Date = helpers.ParseDateNoError(date)
	l.Amount = amount
	l.Category = models.Category{AccountId: uint(accountId), Name: name, Type: catType}
	db.LedgerCreate(&l)
	return l
}

//
// TestGetIncomeStatement01 checks sections, date edges, refunds, missing categories and account isolation.
//
func TestGetIncomeStatement01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// The first and last day both count. The days around them do not.
	addEntry(db, 33, "2019-02-28", 9000, "Sales", "2")
	addEntry(db, 33, "2019-03-01", 1000.10, "Sales", "2")
	addEntry(db, 33, "2019-03-31", 500.20, "Sales", "2")
	addEntry(db, 33, "2019-04-01", 9000, "Sales", "2")

	// Money given back to customers lowers income.
	addEntry(db, 33, "2019-03-10", -100, "Returns", "2")

	// A refund lowers its own expense.
	addEntry(db, 33, "2019-03-11", -300, "Travel", "1")
	addEntry(db, 33, "2019-03-12", 50, "Travel", "1")
	addEntry(db, 33, "2019-03-12", -400, "Rent", "1")

	// An entry with a missing category still counts.
	orphan := addEntry(db, 33, "2019-03-15", -25, "Gone", "1")
	db.New().Exec("DELETE FROM Categories WHERE CategoriesId = ?", orphan.CategoryId)

	// Another account.
	addEntry(db, 23, "2019-03-15", 7777, "Sales", "2")

	// Run function
	rt, err := GetIncomeStatement(db, 33, helpers.ParseDateNoError("2019-03-01"), helpers.ParseDateNoError("2019-03-31"))

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, rt.Income, []NameValue{{"Sales", 1500.30}, {"Returns", -100}})
	st.Expect(t, rt.Expenses, []NameValue{{"Rent", 400}, {"Travel", 250}, {"Uncategorized", 25}})
	st.Expect(t, rt.TotalIncome, 1400.30)
	st.Expect(t, rt.TotalExpenses, 675.00)
	st.Expect(t, rt.NetIncome, 725.30)
}

/* End File */
