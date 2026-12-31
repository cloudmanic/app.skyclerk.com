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
// newTestEntry stores a ledger entry for a contact under a category on a day of March 2026.
//
func newTestEntry(db *DB, accountId uint, contactId uint, categoryId uint, day int) Ledger {
	entry := Ledger{AccountId: accountId, Date: time.Date(2026, 3, day, 0, 0, 0, 0, time.UTC), Amount: -10, ContactId: contactId, CategoryId: categoryId}
	db.Save(&entry)
	return entry
}

//
// TestSearchContactUsage01 - a search matches every word in any order and letter case, stays in
// its account, puts the most used contact first and says how each contact was filed before.
//
func TestSearchContactUsage01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	depot := Contact{AccountId: 33, Name: "The Home Depot", Avatar: "a.png"}
	office := Contact{AccountId: 33, Name: "Office Depot", Avatar: "a.png"}
	person := Contact{AccountId: 33, FirstName: "Jane", LastName: "Homewood", Avatar: "a.png"}
	odd := Contact{AccountId: 33, Name: "100% Pure_Juice", Avatar: "a.png"}
	other := Contact{AccountId: 34, Name: "Home Depot Pro", Avatar: "a.png"}

	for _, row := range []*Contact{&depot, &office, &person, &odd, &other} {
		db.Save(row)
	}

	tools := Category{AccountId: 33, Name: "Tools", Type: "1"}
	meals := Category{AccountId: 33, Name: "Meals", Type: "1"}
	sales := Category{AccountId: 33, Name: "Sales", Type: "2"}

	for _, row := range []*Category{&tools, &meals, &sales} {
		db.Save(row)
	}

	newTestEntry(db, 33, depot.Id, tools.Id, 1)
	newTestEntry(db, 33, depot.Id, tools.Id, 9)
	newTestEntry(db, 33, depot.Id, meals.Id, 4)
	newTestEntry(db, 33, depot.Id, sales.Id, 2)
	newTestEntry(db, 33, office.Id, meals.Id, 5)
	newTestEntry(db, 34, other.Id, tools.Id, 20)

	// One word: both depots, the busier one first.
	rows := db.SearchContactUsage(33, "DEPOT", 10)
	st.Expect(t, len(rows), 2)
	st.Expect(t, rows[0].Id, depot.Id)
	st.Expect(t, rows[0].Name, "The Home Depot")
	st.Expect(t, rows[0].Entries, 4)
	st.Expect(t, rows[0].LastDate, "2026-03-09")
	st.Expect(t, rows[0].Categories, []CategoryUsage{{Name: "Tools", Count: 2}, {Name: "Meals", Count: 1}})
	st.Expect(t, rows[1].Id, office.Id)
	st.Expect(t, rows[1].Entries, 1)

	// Two words in the other order: only the contact that has both.
	rows = db.SearchContactUsage(33, " depot   home ", 10)
	st.Expect(t, len(rows), 1)
	st.Expect(t, rows[0].Id, depot.Id)

	// A person is found by first or last name, and a contact without entries says so.
	rows = db.SearchContactUsage(33, "jane home", 10)
	st.Expect(t, len(rows), 1)
	st.Expect(t, rows[0].Id, person.Id)
	st.Expect(t, rows[0].FirstName, "Jane")
	st.Expect(t, rows[0].Entries, 0)
	st.Expect(t, rows[0].LastDate, "")
	st.Expect(t, rows[0].Categories, []CategoryUsage{})

	// The limit.
	st.Expect(t, len(db.SearchContactUsage(33, "o", 2)), 2)

	// The signs a search pattern gives a meaning to are only letters here.
	st.Expect(t, len(db.SearchContactUsage(33, "%", 10)), 1)
	st.Expect(t, len(db.SearchContactUsage(33, "_", 10)), 1)
	st.Expect(t, db.SearchContactUsage(33, "100%", 10)[0].Id, odd.Id)

	// Nothing to look for, and nothing found.
	st.Expect(t, len(db.SearchContactUsage(33, "   ", 10)), 0)
	st.Expect(t, len(db.SearchContactUsage(33, "walmart", 10)), 0)

	// Another account sees only its own.
	rows = db.SearchContactUsage(34, "depot", 10)
	st.Expect(t, len(rows), 1)
	st.Expect(t, rows[0].Id, other.Id)
}

//
// TestGetContactRecentLedgers01 - the newest entries of one contact come back first, with the
// category and labels of each, and only for the account that asks.
//
func TestGetContactRecentLedgers01(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	depot := Contact{AccountId: 33, Name: "Home Depot", Avatar: "a.png"}
	office := Contact{AccountId: 33, Name: "Office Depot", Avatar: "a.png"}
	db.Save(&depot)
	db.Save(&office)

	tools := Category{AccountId: 33, Name: "Tools", Type: "1"}
	db.Save(&tools)

	label := Label{AccountId: 33, Name: "Rental House"}
	db.Save(&label)

	old := newTestEntry(db, 33, depot.Id, tools.Id, 1)
	newest := newTestEntry(db, 33, depot.Id, tools.Id, 9)
	middle := newTestEntry(db, 33, depot.Id, tools.Id, 4)
	newTestEntry(db, 33, office.Id, tools.Id, 20)
	db.Save(&LabelsToLedger{LabelsToLedgerLabelId: label.Id, LabelsToLedgerLedgerId: newest.Id})

	rows := db.GetContactRecentLedgers(33, depot.Id, 10)
	st.Expect(t, len(rows), 3)
	st.Expect(t, rows[0].Id, newest.Id)
	st.Expect(t, rows[1].Id, middle.Id)
	st.Expect(t, rows[2].Id, old.Id)
	st.Expect(t, rows[0].Category.Name, "Tools")
	st.Expect(t, len(rows[0].Labels), 1)
	st.Expect(t, rows[0].Labels[0].Name, "Rental House")
	st.Expect(t, len(rows[1].Labels), 0)

	st.Expect(t, len(db.GetContactRecentLedgers(33, depot.Id, 2)), 2)
	st.Expect(t, len(db.GetContactRecentLedgers(34, depot.Id, 10)), 0)
	st.Expect(t, len(db.GetContactRecentLedgers(33, 9999, 10)), 0)
}

/* End File */
