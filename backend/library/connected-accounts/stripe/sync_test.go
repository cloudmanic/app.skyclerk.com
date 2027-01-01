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
	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
	"github.com/nbio/st"
	stripe70 "github.com/stripe/stripe-go"
)

// useFakeStripe points the old library at a fake.
func useFakeStripe(t *testing.T) *fakestripe.Server {
	fake := fakestripe.New(t)
	stripe70.SetBackend(stripe70.APIBackend, stripe70.GetBackendWithConfig(stripe70.APIBackend, &stripe70.BackendConfig{URL: fake.URL}))
	return fake
}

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

	return db, useFakeStripe(t), connection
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
