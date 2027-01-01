//
// Date: 2020-06-07
// Author: Spicer Matthews (spicer@skyclerk.com)
// Last Modified by: Spicer Matthews
// Copyright: 2020 Cloudmanic Labs, LLC. All rights reserved.
//

package stripe

import (
	"fmt"
	"time"

	"app.skyclerk.com/backend/library/stripe"
	"app.skyclerk.com/backend/models"
	"app.skyclerk.com/backend/services"
	stripeapi "github.com/stripe/stripe-go/v87"
)

//
// Sync will bring in all transactions for a stripe account.
//
func Sync(db models.Datastore, connectedAccount models.ConnectedAccounts) {
	// Make sure we have a STRIPE_SECRET_KEY
	client, err := stripe.Client()

	if err != nil {
		services.LogInfo("No STRIPE_SECRET_KEY found in stripe.sync.")
		return
	}

	// Logging
	services.InfoMsg(fmt.Sprintf("Starting syncing Stripe items - Name: %s, Account: %d", connectedAccount.Name, connectedAccount.AccountID))

	// Track last item
	lastItem := int64(0)
	processCount := 0

	// Set parms. Single means that we turn the pages ourselves.
	params := &stripeapi.ChargeListParams{
		CreatedRange: &stripeapi.RangeQueryParams{
			GreaterThan: connectedAccount.StripeLastItem,
		},
	}
	params.Limit = stripeapi.Int64(100)
	params.Single = true

	// Account we are trying to access. (XXX is Cloudmanic account)
	if connectedAccount.StripeUserID != "XXXX" {
		params.SetStripeAccount(connectedAccount.StripeUserID)
	}

	charges := []*stripeapi.Charge{}

	// This will bering in all charges, page by page, so that each page gets its own time limit.
	for {
		ctx, cancel := stripe.Context()
		page := client.V1Charges.List(ctx, params)
		cancel()

		// The older charges are on the later pages. Going on without them would skip them for good, so the
		// account stays as it was and the next sync tries again.
		if err := page.Err(); err != nil {
			services.Critical(fmt.Errorf("Error with Stripe charges - Name: %s, Account: %d - %s", connectedAccount.Name, connectedAccount.AccountID, err.Error()))
			return
		}

		charges = append(charges, page.Data()...)

		if !page.Meta().HasMore || len(page.Data()) == 0 {
			break
		}

		params.StartingAfter = stripeapi.String(charges[len(charges)-1].ID)
	}

	// Stripe sends the newest first. We go the other way, so that we can stop at any charge with everything
	// before it done and everything after it still to come.
	for i := len(charges) - 1; i >= 0; i-- {
		c := charges[i]

		// Only collect succeeded charges
		if c.Status != stripeapi.ChargeStatusSucceeded {
			continue
		}

		// Without these two we know neither the fee nor who paid. Passing the charge would lose it, and coming
		// back to it later would also bring back entries that the owner deleted. So the import waits here.
		if c.BalanceTransaction == nil || c.Customer == nil {
			services.Critical(fmt.Errorf("The Stripe import waits at a charge without a balance transaction or a customer - Charge: %s, Account: %d", c.ID, connectedAccount.AccountID))

			// The next sync asks for what came after the last item, which must not be this same second.
			if lastItem == c.Created {
				lastItem--
			}

			break
		}

		fee := getFee(client, connectedAccount, c.BalanceTransaction.ID)
		cust := getCustomer(client, connectedAccount, c.Customer.ID)

		// Process this transaction
		processTransaction(db, connectedAccount, c.ID, (c.Amount - c.AmountRefunded), fee, c.Created, c.Customer.ID, cust.Email, cust.Name, cust.Description)

		// Flag the last item.
		lastItem = c.Created

		// Counter
		processCount++
	}

	// Update sync info.
	connectedAccount.StripeLastSync = time.Now()

	// Only set this when we have new items
	if lastItem > 0 {
		connectedAccount.StripeLastItem = lastItem
	}

	// Update connected app database entry.
	db.New().Save(&connectedAccount)

	// Logging
	services.InfoMsg(fmt.Sprintf("Processed %d Stripe items - Name: %s, Account: %d, Last Item: %d", processCount, connectedAccount.Name, connectedAccount.AccountID, lastItem))
}

//
// getFee returns what Stripe kept of a charge, in cents. It is zero when Stripe does not tell.
//
func getFee(client *stripeapi.Client, connectedAccount models.ConnectedAccounts, ID string) int64 {
	params := &stripeapi.BalanceTransactionRetrieveParams{}

	// XXX is Cloudmanic account
	if connectedAccount.StripeUserID != "XXXX" {
		params.SetStripeAccount(connectedAccount.StripeUserID)
	}

	ctx, cancel := stripe.Context()
	defer cancel()

	bt, err := client.V1BalanceTransactions.Retrieve(ctx, ID, params)

	if err != nil {
		services.Critical(fmt.Errorf("Error with Stripe balance transaction %s - %s", ID, err.Error()))
		return 0
	}

	return bt.Fee
}

//
// getCustomer returns who paid. It is an empty customer when Stripe does not tell.
//
func getCustomer(client *stripeapi.Client, connectedAccount models.ConnectedAccounts, ID string) *stripeapi.Customer {
	params := &stripeapi.CustomerRetrieveParams{}

	// XXX is Cloudmanic account
	if connectedAccount.StripeUserID != "XXXX" {
		params.SetStripeAccount(connectedAccount.StripeUserID)
	}

	ctx, cancel := stripe.Context()
	defer cancel()

	cust, err := client.V1Customers.Retrieve(ctx, ID, params)

	if err != nil {
		services.Critical(fmt.Errorf("Error with Stripe customer %s - %s", ID, err.Error()))
		return &stripeapi.Customer{}
	}

	return cust
}

//
// processTransaction will store the transaction in the database.
//
func processTransaction(
	db models.Datastore,
	connectedAccount models.ConnectedAccounts,
	tranID string,
	amount int64,
	fee int64,
	createdAt int64,
	custID string,
	custEmail string,
	custName string,
	custDesc string) {
	// Do a quick check to make sure we do not already have this ledger entry.
	lg := models.Ledger{}
	db.New().Where("LedgerAccountId = ? AND LedgerStripeId = ?", connectedAccount.AccountID, tranID).First(&lg)

	if lg.Id > 0 {
		services.LogInfo("Stripe entry already in ledger: " + tranID)
		return
	}

	// Figure out the customer name
	name := ""

	if len(custName) > 0 {
		name = custName
	} else {
		name = "Stripe Customer - " + custID
	}

	// Setup the new contact.
	contact := models.Contact{}

	// See if we have this record.
	db.New().Where("ContactsAccountId = ? AND stripe_cust_id = ?", connectedAccount.AccountID, custID).First(&contact)

	// Update record and save.
	if contact.Id == 0 {
		contact.AccountId = connectedAccount.AccountID
		contact.Name = name
		contact.Email = custEmail
		contact.StripeCustID = custID
		db.New().Save(&contact)
	}

	// Setup the new contact for Stripe
	feeContact := models.Contact{}

	// See if we have this record.
	db.New().Where("ContactsAccountId = ? AND ContactsName = ?", connectedAccount.AccountID, "Stripe").First(&feeContact)

	// Update record and save.
	if feeContact.Id == 0 {
		feeContact.AccountId = connectedAccount.AccountID
		feeContact.Name = "Stripe"
		feeContact.Website = "https://stripe.com"
		db.New().Save(&feeContact)
	}

	// Get income category
	incomeCat := models.Category{}

	// Get the category by or create a new one.
	if connectedAccount.StripeIncomeCategoryID > 0 {
		ic, err := db.GetCategoryByAccountAndId(connectedAccount.AccountID, connectedAccount.StripeIncomeCategoryID)

		if err != nil {
			services.Critical(err)
			return
		}

		incomeCat = ic
	} else {
		ic := db.GetOrCreateCategory(connectedAccount.AccountID, "Stripe Charges", "2")
		incomeCat = ic
	}

	// Get the fee category by or create a new one.
	feeCat := models.Category{}

	if connectedAccount.StripeExpenseCategoryID > 0 {
		ec, err := db.GetCategoryByAccountAndId(connectedAccount.AccountID, connectedAccount.StripeExpenseCategoryID)

		if err != nil {
			services.Critical(err)
			return
		}

		feeCat = ec
	} else {
		ec := db.GetOrCreateCategory(connectedAccount.AccountID, "Payment Processing Fee", "1")
		feeCat = ec
	}

	// Create or get label
	label := db.GetOrCreateLabel(connectedAccount.AccountID, "stripe")

	// Add the ledger entry to the database
	ledger := models.Ledger{
		AccountId:  connectedAccount.AccountID,
		ContactId:  contact.Id,
		Date:       time.Unix(createdAt, 0),
		Amount:     float64(float64(amount) / float64(100)),
		CategoryId: incomeCat.Id,
		StripeId:   tranID,
		Note:       "Stripe Import of charge - " + tranID,
		Labels:     []models.Label{label},
	}
	db.New().Save(&ledger)

	// Insert the stripe fee.
	feeObj := models.Ledger{
		AccountId:  connectedAccount.AccountID,
		ContactId:  feeContact.Id,
		Date:       time.Unix(createdAt+1, 0), // Just so it is created after the entry in our DB.
		Amount:     float64(float64(fee)/float64(100)) * -1,
		CategoryId: feeCat.Id,
		StripeId:   tranID,
		Note:       "Stripe Fee of charge - " + tranID,
		Labels:     []models.Label{label},
	}
	db.New().Save(&feeObj)

}

/* End File */
