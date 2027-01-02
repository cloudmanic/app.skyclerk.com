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

	"app.skyclerk.com/backend/library/day"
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
// TestClearAccount01 - clearing the books keeps the people, with their roles and rates. The emails to the customers
// go, and those of another business stay.
//
func TestClearAccount01(t *testing.T) {
	db, owner, admin := newMemberTestDB(t)
	setRate(t, db, 33, admin.Id, 9000)
	newEmailMessage(t, db, nil)
	other := newEmailMessage(t, db, func(m *EmailMessage) { m.AccountId = 34 })

	db.ClearAccount(33)

	left := []EmailMessage{}
	st.Expect(t, db.New().Find(&left).Error, nil)
	st.Assert(t, len(left), 1)
	st.Expect(t, left[0].Id, other.Id)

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

//
// TestClearAccount03 - the people of the clients go too, and those of another business stay.
//
func TestClearAccount03(t *testing.T) {
	db, _, _ := newMemberTestDB(t)
	acme := addContact(t, db, Contact{Name: "Acme Studio", IsClient: true})
	strange := addContact(t, db, Contact{AccountId: 34, Name: "Acme Studio", IsClient: true})
	addClientPerson(t, db, 33, acme.Id, "Nora", "nora@acme.example", true)
	sue := addClientPerson(t, db, 34, strange.Id, "Sue", "sue@acme.example", true)

	db.ClearAccount(33)

	st.Expect(t, countPeople(t, db), 1)
	_, err := db.GetClientPersonByAccountAndId(34, sue.Id)
	st.Expect(t, err, nil)
}

//
// TestClearAccount02 - clearing the books removes the tasks of this business only.
//
func TestClearAccount02(t *testing.T) {
	db := newTaskTestDB(t)
	addTask(t, db, 33, "Design")
	addTask(t, db, 34, "Design")

	db.ClearAccount(33)

	st.Expect(t, taskNames(t, db, 33), "")
	st.Expect(t, taskNames(t, db, 34), "Design")
}

//
// TestClearAccount04 - clearing the books removes the projects with everything on them, also time that was deleted,
// and those of another business stay.
//
func TestClearAccount04(t *testing.T) {
	s := newProjectTest(t)
	draft := s.draft("Website")
	draft.Members = []ProjectMemberInput{{UserId: s.owner.Id, RateCents: cents(0)}}
	project, theirs := s.create(draft), s.project34("Theirs")
	deleted := s.time(project.Id, s.design.Id, nil)
	st.Assert(t, s.db.New().Delete(&deleted).Error, nil)
	s.time(theirs.Id, s.design.Id, func(e *TimeEntry) { e.AccountId = 34 })
	st.Assert(t, s.db.New().Create(&ProjectMember{AccountId: 34, ProjectId: theirs.Id, UserId: s.owner.Id, RateCents: cents(1)}).Error, nil)

	s.db.ClearAccount(33)
	st.Expect(t, s.rows(project.Id), "[0 0 0 0]")
	st.Expect(t, s.rows(theirs.Id), "[1 1 1 1]")
}

//
// TestClearAccount05 - clearing the books removes the time settings of this business only.
//
func TestClearAccount05(t *testing.T) {
	db := newTaskTestDB(t)
	st.Assert(t, db.New().Create(&TimeSettings{AccountId: 33, LockDate: "2027-02-28"}).Error, nil)
	st.Assert(t, db.New().Create(&TimeSettings{AccountId: 34, LockDate: "2027-02-28"}).Error, nil)

	db.ClearAccount(33)

	left := []TimeSettings{}
	st.Assert(t, db.New().Find(&left).Error, nil)
	st.Assert(t, len(left), 1)
	st.Expect(t, left[0].AccountId, uint(34))
}

//
// TestClearAccount06 - clearing the books removes the invoices with their lines and their settings, of this business only.
//
func TestClearAccount06(t *testing.T) {
	s := newInvoiceTest(t)
	s.numbered("HS-0001")
	s.worth(5000)
	theirs := s.worth(5000)
	st.Assert(t, s.db.New().Exec("UPDATE invoices SET account_id = 34 WHERE id = ?", theirs.Id).Error, nil)
	st.Assert(t, s.db.New().Exec("UPDATE invoice_lines SET account_id = 34 WHERE invoice_id = ?", theirs.Id).Error, nil)
	st.Assert(t, s.db.New().Create(&InvoiceSettings{AccountId: 34, NextNumber: 1}).Error, nil)

	count := func(table string, accountId uint) int {
		rows := 0
		st.Assert(t, s.db.New().Table(table).Where("account_id = ?", accountId).Count(&rows).Error, nil)

		return rows
	}

	tables := []string{"invoices", "invoice_lines", "invoice_settings"}

	for _, table := range tables {
		st.Expect(t, count(table, 33) > 0, true)
	}

	s.db.ClearAccount(33)

	for _, table := range tables {
		st.Expect(t, count(table, 33), 0)
		st.Expect(t, count(table, 34), 1)
	}
}

//
// TestToday01 - one moment falls on another day in each business. The first and the last zone are 25 hours apart.
//
func TestToday01(t *testing.T) {
	now := time.Date(2027, 3, 4, 10, 30, 0, 0, time.UTC)

	for zone, today := range map[string]day.Day{"Pacific/Kiritimati": "2027-03-05", "America/Los_Angeles": "2027-03-04", "Pacific/Pago_Pago": "2027-03-03"} {
		st.Expect(t, Account{TimeZone: zone}.Today(now), today)
	}
}

/* End File */
