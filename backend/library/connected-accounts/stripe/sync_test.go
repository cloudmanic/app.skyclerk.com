//
// Date: 2020-06-07
// Author: Spicer Matthews (spicer@skyclerk.com)
// Last Modified by: Spicer Matthews
// Copyright: 2020 Cloudmanic Labs, LLC. All rights reserved.
//

package stripe

import (
	"fmt"
	"testing"

	"app.skyclerk.com/backend/library/fakestripe"
	"app.skyclerk.com/backend/library/stripe"
	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
	"github.com/nbio/st"
)

// newSyncTest stores account 33 with a connection to a Stripe account, and points Stripe's library at a fake.
func newSyncTest(t *testing.T, connection models.ConnectedAccounts) (*models.DB, *fakestripe.Server, models.ConnectedAccounts) {
	db, dbName, _ := models.NewTestDB("")
	t.Cleanup(func() { models.TestingTearDown(db, dbName) })

	user := test.GetRandomUser(33)
	db.Save(&user)

	account := test.GetRandomAccount(33)
	account.OwnerId = user.Id
	db.Save(&account)
	db.Save(&models.AcctToUsers{AccountId: account.Id, UserId: user.Id})

	connection.AccountID = 33
	connection.Connection = "Stripe"
	connection.StripeScope = "read_only"
	db.New().Save(&connection)

	fake := fakestripe.New(t)
	t.Cleanup(stripe.UseServer(fake.URL))

	return db, fake, connection
}

// ledger reads what the import wrote, oldest first.
func ledger(db *models.DB) []models.Ledger {
	l := []models.Ledger{}
	db.New().Preload("Contact").Preload("Category").Preload("Labels").Where("LedgerAccountId = ?", 33).Order("LedgerDate ASC").Find(&l)

	return l
}

// saved reads the connection back from the database.
func saved(db *models.DB, id uint) models.ConnectedAccounts {
	ca := models.ConnectedAccounts{}
	db.New().Find(&ca, id)

	return ca
}

// TestSync01 - a charge of a connected account becomes an income entry and a fee entry.
func TestSync01(t *testing.T) {
	db, fake, ac := newSyncTest(t, models.ConnectedAccounts{StripeUserID: "acct_1", StripeLastItem: 1487731749})
	fake.AddCustomer("acct_1", fakestripe.Customer{Id: "cus_1", Email: "jane@example.com"})
	fake.AddCharge("acct_1", fakestripe.Charge{Id: "ch_1", Customer: "cus_1", Amount: 1500, Fee: 74, Currency: "usd", Status: "succeeded", Created: 1487817600})

	// Seen before, never paid, and somebody else's.
	fake.AddCharge("acct_1", fakestripe.Charge{Id: "ch_old", Customer: "cus_1", Amount: 900, Currency: "usd", Status: "succeeded", Created: 1487731749})
	fake.AddCharge("acct_1", fakestripe.Charge{Id: "ch_failed", Customer: "cus_1", Amount: 900, Currency: "usd", Status: "failed", Created: 1487817601})
	fake.AddCharge("acct_2", fakestripe.Charge{Id: "ch_2", Customer: "cus_2", Amount: 900, Currency: "usd", Status: "succeeded", Created: 1487817600})

	Sync(db, ac)

	l := ledger(db)
	st.Assert(t, len(l), 2)
	st.Expect(t, l[0].StripeId, "ch_1")
	st.Expect(t, l[0].Note, "Stripe Import of charge - ch_1")
	st.Expect(t, l[0].Amount, 15.00)
	st.Expect(t, l[0].Date.Unix(), int64(1487817600))
	st.Expect(t, l[0].Category.Name, "Stripe Charges")
	st.Expect(t, l[0].Contact.Name, "Stripe Customer - cus_1")
	st.Expect(t, l[0].Contact.Email, "jane@example.com")
	st.Expect(t, l[0].Labels[0].Name, "stripe")
	st.Expect(t, l[1].StripeId, "ch_1")
	st.Expect(t, l[1].Note, "Stripe Fee of charge - ch_1")
	st.Expect(t, l[1].Amount, -0.74)
	st.Expect(t, l[1].Category.Name, "Payment Processing Fee")
	st.Expect(t, l[1].Contact.Name, "Stripe")
	st.Expect(t, l[1].Contact.Website, "https://stripe.com")
	st.Expect(t, l[1].Labels[0].Name, "stripe")

	// The next run starts after the newest charge that was imported.
	st.Expect(t, saved(db, ac.ID).StripeLastItem, int64(1487817600))
	st.Expect(t, saved(db, ac.ID).StripeLastSync.IsZero(), false)

	// Every call is made in the name of the connected account.
	st.Assert(t, len(fake.Requests), 3)
	st.Expect(t, fake.Requests[0].Form.Get("created[gt]"), "1487731749")

	for _, row := range fake.Requests {
		st.Expect(t, row.Header.Get("Stripe-Account"), "acct_1")
	}

	// A second run brings in nothing new.
	Sync(db, saved(db, ac.ID))
	st.Expect(t, len(ledger(db)), 2)
}

// TestSync02 - the connection "XXXX" is our own Stripe account, which needs no Stripe-Account header.
func TestSync02(t *testing.T) {
	db, fake, ac := newSyncTest(t, models.ConnectedAccounts{StripeUserID: "XXXX", StripeLastItem: 1591634741})
	fake.AddCustomer("", fakestripe.Customer{Id: "cus_1", Name: "Jane Wells"})
	fake.AddCharge("", fakestripe.Charge{Id: "ch_1", Customer: "cus_1", Amount: 800, AmountRefunded: 200, Fee: 47, Currency: "usd", Status: "succeeded", Created: 1591660800})

	Sync(db, ac)

	// What was given back is not income.
	l := ledger(db)
	st.Assert(t, len(l), 2)
	st.Expect(t, l[0].Amount, 6.00)
	st.Expect(t, l[0].Contact.Name, "Jane Wells")
	st.Expect(t, l[1].Amount, -0.47)

	for _, row := range fake.Requests {
		_, ok := row.Header["Stripe-Account"]
		st.Expect(t, ok, false)
	}
}

// TestSync03 - the entries go into the categories that were chosen for the connection.
func TestSync03(t *testing.T) {
	db, fake, ac := newSyncTest(t, models.ConnectedAccounts{StripeUserID: "XXXX", StripeIncomeCategoryID: 4, StripeExpenseCategoryID: 5})
	fake.AddCustomer("", fakestripe.Customer{Id: "cus_1"})
	fake.AddCharge("", fakestripe.Charge{Id: "ch_1", Customer: "cus_1", Amount: 600, Fee: 47, Currency: "usd", Status: "succeeded", Created: 1591660800})

	// The first two belong to another account.
	db.Save(&models.Category{AccountId: 34, Type: "1", Name: "No #1"})
	db.Save(&models.Category{AccountId: 34, Type: "1", Name: "No #2"})
	db.Save(&models.Category{AccountId: 33, Type: "1", Name: "Category #1"})
	db.Save(&models.Category{AccountId: 33, Type: "2", Name: "Category #2"})
	db.Save(&models.Category{AccountId: 33, Type: "1", Name: "Category #3"})

	Sync(db, ac)

	l := ledger(db)
	st.Assert(t, len(l), 2)
	st.Expect(t, l[0].CategoryId, uint(4))
	st.Expect(t, l[0].Category.Name, "Category #2")
	st.Expect(t, l[1].CategoryId, uint(5))
	st.Expect(t, l[1].Category.Name, "Category #3")
}

// TestSync04 - more charges than fit on one page are all imported.
func TestSync04(t *testing.T) {
	db, fake, ac := newSyncTest(t, models.ConnectedAccounts{StripeUserID: "acct_1"})
	fake.AddCustomer("acct_1", fakestripe.Customer{Id: "cus_1"})

	for i := 0; i < 205; i++ {
		fake.AddCharge("acct_1", fakestripe.Charge{Id: fmt.Sprintf("ch_%d", i), Customer: "cus_1", Amount: 100, Currency: "usd", Status: "succeeded", Created: 1591660800 + int64(i)})
	}

	Sync(db, ac)

	st.Expect(t, len(ledger(db)), 410)
	st.Expect(t, len(fake.Sent("GET", "/v1/charges")), 3)
	st.Expect(t, saved(db, ac.ID).StripeLastItem, int64(1591660800+204))
}

// TestSync05 - when a page cannot be read nothing is imported, and the next run does all of it.
func TestSync05(t *testing.T) {
	db, fake, ac := newSyncTest(t, models.ConnectedAccounts{StripeUserID: "acct_1", StripeLastItem: 1591660000})
	fake.AddCustomer("acct_1", fakestripe.Customer{Id: "cus_1"})

	for i := 0; i < 105; i++ {
		fake.AddCharge("acct_1", fakestripe.Charge{Id: fmt.Sprintf("ch_%d", i), Customer: "cus_1", Amount: 100, Currency: "usd", Status: "succeeded", Created: 1591660800 + int64(i)})
	}

	fake.OnRequest = func(r fakestripe.Request) {
		if r.Form.Has("starting_after") {
			fake.DropNext()
		}
	}

	Sync(db, ac)
	st.Expect(t, len(fake.Sent("GET", "/v1/charges")), 2)
	st.Expect(t, len(ledger(db)), 0)
	st.Expect(t, saved(db, ac.ID).StripeLastItem, int64(1591660000))

	fake.OnRequest = nil
	Sync(db, saved(db, ac.ID))
	st.Expect(t, len(ledger(db)), 210)
	st.Expect(t, saved(db, ac.ID).StripeLastItem, int64(1591660800+104))
}

// TestSync06 - the import waits at a charge without a customer, or without a balance transaction yet.
func TestSync06(t *testing.T) {
	for _, unready := range []fakestripe.Charge{
		{Id: "ch_2", Customer: "cus_1", Amount: 100, Currency: "usd", Status: "succeeded", Created: 1591660900, NoBalanceTransaction: true},
		{Id: "ch_2", Amount: 100, Currency: "usd", Status: "succeeded", Created: 1591660900},
	} {
		db, fake, ac := newSyncTest(t, models.ConnectedAccounts{StripeUserID: "acct_1"})
		fake.AddCustomer("acct_1", fakestripe.Customer{Id: "cus_1"})
		fake.AddCharge("acct_1", fakestripe.Charge{Id: "ch_1", Customer: "cus_1", Amount: 100, Currency: "usd", Status: "succeeded", Created: 1591660800})
		fake.AddCharge("acct_1", unready)
		fake.AddCharge("acct_1", fakestripe.Charge{Id: "ch_3", Customer: "cus_1", Amount: 100, Currency: "usd", Status: "succeeded", Created: 1591661000})

		Sync(db, ac)
		l := ledger(db)
		st.Assert(t, len(l), 2)
		st.Expect(t, l[0].StripeId, "ch_1")
		st.Expect(t, saved(db, ac.ID).StripeLastItem, int64(1591660800))

		// An entry that the owner deletes in the meantime stays deleted.
		db.New().Where("LedgerStripeId = ?", "ch_1").Delete(&models.Ledger{})
		Sync(db, saved(db, ac.ID))
		st.Expect(t, len(ledger(db)), 0)
		st.Expect(t, saved(db, ac.ID).StripeLastItem, int64(1591660800))
	}
}

// TestSync07 - without a key nothing is asked and nothing changes.
func TestSync07(t *testing.T) {
	db, fake, ac := newSyncTest(t, models.ConnectedAccounts{StripeUserID: "acct_1"})
	t.Setenv("STRIPE_SECRET_KEY", "")

	Sync(db, ac)

	st.Expect(t, len(fake.Requests), 0)
	st.Expect(t, saved(db, ac.ID).StripeLastSync.IsZero(), true)
}

// TestSync08 - a charge in the same second as the one we wait at is not lost either.
func TestSync08(t *testing.T) {
	db, fake, ac := newSyncTest(t, models.ConnectedAccounts{StripeUserID: "acct_1"})
	fake.AddCustomer("acct_1", fakestripe.Customer{Id: "cus_1"})
	fake.AddCharge("acct_1", fakestripe.Charge{Id: "ch_1", Customer: "cus_1", Amount: 100, Currency: "usd", Status: "succeeded", Created: 1591660800})
	fake.AddCharge("acct_1", fakestripe.Charge{Id: "ch_2", Amount: 100, Currency: "usd", Status: "succeeded", Created: 1591660800})

	Sync(db, ac)
	st.Expect(t, len(ledger(db)), 2)
	st.Expect(t, saved(db, ac.ID).StripeLastItem, int64(1591660799))
}

// TestSync09 - a fee or a customer that Stripe does not give does not stop the income from being booked.
func TestSync09(t *testing.T) {
	db, fake, ac := newSyncTest(t, models.ConnectedAccounts{StripeUserID: "acct_1"})
	fake.AddCustomer("acct_1", fakestripe.Customer{Id: "cus_1", Name: "Jane Wells"})
	fake.AddCharge("acct_1", fakestripe.Charge{Id: "ch_1", Customer: "cus_1", Amount: 1500, Fee: 74, Currency: "usd", Status: "succeeded", Created: 1591660800})
	fake.OnRequest = func(r fakestripe.Request) {
		if r.Path != "/v1/charges" {
			fake.DropNext()
		}
	}

	Sync(db, ac)
	l := ledger(db)
	st.Assert(t, len(l), 2)
	st.Expect(t, l[0].Amount, 15.00)
	st.Expect(t, l[0].Contact.Name, "Stripe Customer - cus_1")
	st.Expect(t, l[1].Amount == 0, true)
}
