//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"strings"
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

//
// TestDeleteAccount01 - the login of somebody who has another business stays, also when they are archived
// there. Everybody else who could open the deleted business loses theirs.
//
func TestDeleteAccount01(t *testing.T) {
	db, owner, admin := newMemberTestDB(t)
	archived, shared := addPerson(t, db, "archived"), addPerson(t, db, "shared")
	addBusiness(t, db, 34, addPerson(t, db, "other"), archived, shared)
	st.Assert(t, backfillAccountMembers(db.DB), nil)
	st.Assert(t, db.ArchiveMember(34, archived.Id), nil)

	for _, person := range []User{archived, shared} {
		_, err := db.AddUserToAccount(33, person.Id, RoleAdmin)
		st.Assert(t, err, nil)
	}

	for _, person := range []User{owner, archived} {
		st.Assert(t, db.New().Create(&Session{UserId: person.Id, AccessToken: person.Email}).Error, nil)
	}

	db.DeleteAccount(33)

	for _, person := range []User{owner, admin} {
		_, err := db.GetUserById(person.Id)
		st.Reject(t, err, nil)
	}

	for _, person := range []User{archived, shared} {
		_, err := db.GetUserById(person.Id)
		st.Expect(t, err, nil)
	}

	sessions := []Session{}
	st.Expect(t, db.New().Find(&sessions).Error, nil)
	st.Assert(t, len(sessions), 1)
	st.Expect(t, sessions[0].UserId, archived.Id)

	// Only the rows of the deleted business are gone.
	members := []AccountMember{}
	st.Expect(t, db.New().Find(&members).Error, nil)
	st.Expect(t, len(members), 3)

	for _, member := range members {
		st.Expect(t, member.AccountId, uint(34))
	}

	// With their last business gone, the archived person has no use for a login, and could not sign up again.
	db.DeleteAccount(34)

	logins := 0
	st.Expect(t, db.New().Model(&User{}).Count(&logins).Error, nil)
	st.Expect(t, logins, 0)
}

//
// TestClearAccount01 - clearing the books keeps the people, with their roles and rates.
//
func TestClearAccount01(t *testing.T) {
	db, owner, admin := newMemberTestDB(t)
	setRate(t, db, 33, admin.Id, 9000)

	db.ClearAccount(33)

	expectMember(t, db, 33, owner.Id, RoleOwner, 0, false)
	expectMember(t, db, 33, admin.Id, RoleAdmin, 9000, false)
	st.Expect(t, hasAccess(t, db, 33, admin.Id), true)
}

//
// TestBusinessLocation01 - a business has a time zone also when none was set, or when the stored one is unknown.
//
func TestBusinessLocation01(t *testing.T) {
	st.Expect(t, Account{TimeZone: "America/Denver"}.BusinessLocation().String(), "America/Denver")
	st.Expect(t, Account{}.BusinessLocation().String(), "America/Los_Angeles")
	st.Expect(t, Account{TimeZone: "Mars/Olympus"}.BusinessLocation().String(), "America/Los_Angeles")
	st.Expect(t, Account{TimeZone: "Local"}.BusinessLocation().String(), "America/Los_Angeles")
}

//
// TestAccountValidate01 - the limit of a name counts characters, so the form of the account takes every name
// that the business profile takes.
//
func TestAccountValidate01(t *testing.T) {
	db, owner, _ := newMemberTestDB(t)

	account := Account{Id: 33, OwnerId: owner.Id, Locale: "en-US", Currency: "USD", Name: strings.Repeat("é", 50)}
	st.Expect(t, account.Validate(db, "update", owner.Id, 33, 33), nil)

	account.Name += "é"
	st.Expect(t, account.Validate(db, "update", owner.Id, 33, 33).Error(), "name: The name is too long..")
}

/* End File */
