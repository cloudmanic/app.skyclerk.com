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
// newStarTestAccount stores an account with the given id and name and returns it.
//
func newStarTestAccount(db *DB, id uint, name string) Account {
	account := Account{Id: id, OwnerId: 1, Name: name, Locale: "en-US", Currency: "USD", LastActivity: time.Now()}
	db.Save(&account)
	return account
}

//
// TestSetAccountStarred01 - the star goes on and off, and nothing else on the account changes.
//
func TestSetAccountStarred01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	// Setup test data
	newStarTestAccount(db, 33, "Account One")
	newStarTestAccount(db, 34, "Account Two")

	// A new account has no star.
	fresh, err := db.GetAccountById(33)
	st.Expect(t, err, nil)
	st.Expect(t, fresh.Starred, false)

	// Turn the star on.
	on, err := db.SetAccountStarred(33, true)
	st.Expect(t, err, nil)
	st.Expect(t, on.Id, uint(33))
	st.Expect(t, on.Starred, true)
	st.Expect(t, on.Name, "Account One")
	st.Expect(t, on.Currency, "USD")
	st.Expect(t, on.OwnerId, uint(1))

	// The other account is not touched.
	other, err := db.GetAccountById(34)
	st.Expect(t, err, nil)
	st.Expect(t, other.Starred, false)

	// Turn the star off.
	off, err := db.SetAccountStarred(33, false)
	st.Expect(t, err, nil)
	st.Expect(t, off.Starred, false)
	st.Expect(t, off.Name, "Account One")

	stored, err := db.GetAccountById(33)
	st.Expect(t, err, nil)
	st.Expect(t, stored.Starred, false)
}

//
// TestSetAccountStarred02 - an account that does not exist gives an error and nothing is stored.
//
func TestSetAccountStarred02(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	// Setup test data
	newStarTestAccount(db, 33, "Account One")

	_, err := db.SetAccountStarred(99, true)
	st.Expect(t, err != nil, true)

	stored, err := db.GetAccountById(33)
	st.Expect(t, err, nil)
	st.Expect(t, stored.Starred, false)
}

/* End File */
