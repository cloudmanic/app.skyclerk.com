//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"testing"

	"github.com/nbio/st"
)

//
// TestGetLabelsByAccount01 - every label of the account comes back in name order, also the ones
// no entry uses, and no label of another account.
//
func TestGetLabelsByAccount01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	db.Save(&Label{AccountId: 33, Name: "Rental House"})
	db.Save(&Label{AccountId: 33, Name: "Deck"})
	db.Save(&Label{AccountId: 34, Name: "Other Account"})

	rows := db.GetLabelsByAccount(33)
	st.Expect(t, len(rows), 2)
	st.Expect(t, rows[0].Name, "Deck")
	st.Expect(t, rows[1].Name, "Rental House")

	st.Expect(t, len(db.GetLabelsByAccount(99)), 0)
}

/* End File */
