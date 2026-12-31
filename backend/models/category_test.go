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
// TestGetExpenseCategoriesByAccount01 - only the account's expense categories come back, in name
// order, each with the number of entries filed under it.
//
func TestGetExpenseCategoriesByAccount01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	tools := Category{AccountId: 33, Name: "Tools", Type: "1"}
	meals := Category{AccountId: 33, Name: "Meals", Type: "1"}
	unused := Category{AccountId: 33, Name: "Advertising", Type: "1"}
	sales := Category{AccountId: 33, Name: "Sales", Type: "2"}
	other := Category{AccountId: 34, Name: "Other Account", Type: "1"}

	for _, row := range []*Category{&tools, &meals, &unused, &sales, &other} {
		db.Save(row)
	}

	for _, categoryId := range []uint{tools.Id, tools.Id, meals.Id, sales.Id} {
		db.Save(&Ledger{AccountId: 33, Date: time.Now(), Amount: -1, ContactId: 1, CategoryId: categoryId})
	}

	db.Save(&Ledger{AccountId: 34, Date: time.Now(), Amount: -1, ContactId: 1, CategoryId: other.Id})

	rows := db.GetExpenseCategoriesByAccount(33)
	st.Expect(t, len(rows), 3)
	st.Expect(t, rows[0].Name, "Advertising")
	st.Expect(t, rows[0].Count, 0)
	st.Expect(t, rows[1].Id, meals.Id)
	st.Expect(t, rows[1].Count, 1)
	st.Expect(t, rows[2].Id, tools.Id)
	st.Expect(t, rows[2].Count, 2)

	st.Expect(t, len(db.GetExpenseCategoriesByAccount(99)), 0)
}

/* End File */
