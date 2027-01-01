//
// Date: 2019-09-16
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2019 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"errors"
	"fmt"
	"io/ioutil"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"app.skyclerk.com/backend/library/realip"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/library/sendy"
	"app.skyclerk.com/backend/library/slack"
	"app.skyclerk.com/backend/library/stripe"
	"app.skyclerk.com/backend/models"
	"app.skyclerk.com/backend/services"

	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"
)

//
// GetAccount returns the account for the logged in user.
//
func (t *Controller) GetAccount(c *gin.Context) {
	// Get account id
	accountID := uint(c.MustGet("accountId").(int))

	// Get account.
	account, err := t.db.GetAccountById(accountID)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found."})
		return
	}

	// Return happy JSON
	c.JSON(200, account)
}

//
// UpdateAccount - Update a account.
//
func (t *Controller) UpdateAccount(c *gin.Context) {
	// Make sure the UserId is correct.
	userId := c.MustGet("userId").(int)

	// Get account id
	accountId := uint(c.MustGet("accountId").(int))

	// Get account.
	account, err := t.db.GetAccountById(accountId)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found."})
		return
	}

	// We must be the account owner to proceed
	if account.OwnerId != uint(userId) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "You must be the account owner."})
		return
	}

	// we are only allowed to update certain things.
	body, _ := ioutil.ReadAll(c.Request.Body)
	name := gjson.Get(string(body), "name").String()
	currency := gjson.Get(string(body), "currency").String()
	locale := gjson.Get(string(body), "locale").String()
	ownerId := gjson.Get(string(body), "owner_id").Int()

	// Update object
	isNewOwner := account.OwnerId != uint(ownerId)
	account.OwnerId = uint(ownerId)
	account.Name = strings.Trim(name, " ")
	account.Locale = strings.Trim(locale, " ")
	account.Currency = strings.Trim(currency, " ")

	// Valdate the data in the model.
	err2 := account.Validate(t.db, "update", uint(userId), accountId, account.Id)

	// If we had validation errors return them and do no more.
	if err2 != nil {
		c.JSON(http.StatusBadRequest, gin.H{"errors": err2})
		return
	}

	// Only these columns are written. Saving the whole row could bring back the owner of a moment ago, when
	// another request has just handed the account over.
	err = t.db.Transaction(func(tx models.Datastore) error {
		if isNewOwner {
			if err := tx.TransferOwnership(accountId, account.OwnerId); err != nil {
				return err
			}
		}

		changes := map[string]interface{}{"name": account.Name, "locale": account.Locale, "currency": account.Currency}

		return tx.New().Model(&models.Account{}).Where("id = ?", accountId).Updates(changes).Error
	})

	if err != nil {
		response.Fail(c, err)
		return
	}

	// Get account - Refresh the data.
	accountNew, err := t.db.GetAccountById(accountId)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found."})
		return
	}

	// Return happy.
	response.RespondUpdated(c, accountNew, nil)
}

//
// StarAccount turns the star of the account on or off. The body is {"starred": true} or {"starred": false}.
// A star only changes where the account shows in lists, so any member of the account may set it.
//
func (t *Controller) StarAccount(c *gin.Context) {
	// Get account id
	accountID := uint(c.MustGet("accountId").(int))

	// A missing or mistyped value must not quietly clear the star.
	body, _ := ioutil.ReadAll(c.Request.Body)
	starred := gjson.Get(string(body), "starred")

	if starred.Type != gjson.True && starred.Type != gjson.False {
		c.JSON(http.StatusBadRequest, gin.H{"errors": gin.H{"starred": "The starred field must be true or false."}})
		return
	}

	// Store the star.
	account, err := t.db.SetAccountStarred(accountID, starred.Bool())

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found."})
		return
	}

	// Return happy.
	response.RespondUpdated(c, account, nil)
}

//
// ClearAccount - Clear account.
//
func (t *Controller) ClearAccount(c *gin.Context) {
	// Make sure the UserId is correct.
	userId := c.MustGet("userId").(int)

	// Get account id
	accountId := uint(c.MustGet("accountId").(int))

	// Get account.
	account, err := t.db.GetAccountById(accountId)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found."})
		return
	}

	// We must be the account owner to proceed
	if account.OwnerId != uint(userId) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "You must be the account owner."})
		return
	}

	// Clear the account.
	t.db.ClearAccount(account.Id)

	// Put default categories back in.
	t.db.LoadDefaultCategories(account.Id)

	// The next start adds the tasks when this fails, so it does not stop the request.
	if err := t.db.LoadDefaultTasks(account.Id); err != nil {
		services.Critical(err)
	}

	// Return happy.
	c.JSON(http.StatusNoContent, nil)
}

//
// DeleteAccount - Delete account.
//
func (t *Controller) DeleteAccount(c *gin.Context) {
	// Make sure the UserId is correct.
	userID := c.MustGet("userId").(int)

	// Get account id
	accountID := uint(c.MustGet("accountId").(int))

	// Get account.
	account, err := t.db.GetAccountById(accountID)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found."})
		return
	}

	// We must be the account owner to proceed
	if account.OwnerId != uint(userID) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "You must be the account owner."})
		return
	}

	// Get the user attached to this account.
	user, err := t.db.GetUserById(uint(userID))

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not user."})
		return
	}

	// Clear the account.
	t.db.ClearAccount(account.Id)

	// Delete the account.
	t.db.DeleteAccount(account.Id)

	// Get the accounts left for this user.
	u, _ := t.db.GetUserById(uint(userID))

	// Hack for empty accounts.
	if u.Accounts == nil {
		u.Accounts = []models.Account{}
	}

	// Send Slack hook.
	go slack.Notify("#events", fmt.Sprintf("Skyclerk Account Deleted. Account: %d, Email: %s", accountID, user.Email))

	// Some logging
	services.InfoMsg(fmt.Sprintf("Skyclerk Account Deleted. Account: %d, Email: %s", accountID, user.Email))

	// Return happy JSON
	c.JSON(200, u.Accounts)
}

//
// createAccount stores a new account and lets its owner in. Both succeed or both fail, because nobody could
// open an account without an owner.
//
func (t *Controller) createAccount(acct *models.Account) error {
	return t.db.Transaction(func(tx models.Datastore) error {
		if err := tx.New().Save(acct).Error; err != nil {
			return err
		}

		_, err := tx.AddUserToAccount(acct.Id, acct.OwnerId, models.RoleOwner)

		return err
	})
}

//
// NewAccount will create a new account from an account that is already set.
// Sometimes users want to have more accounts under the same billing profile.
//
func (t *Controller) NewAccount(c *gin.Context) {
	// Get body of JSON
	body, _ := ioutil.ReadAll(c.Request.Body)
	name := gjson.Get(string(body), "name").String()

	defer c.Request.Body.Close()

	// Make sure the UserId is correct.
	userID := c.MustGet("userId").(int)

	// Get account id
	accountID := uint(c.MustGet("accountId").(int))

	// Create new account.
	acct := models.Account{
		OwnerId:      uint(userID),
		Name:         strings.Trim(name, " "),
		LastActivity: time.Now(),
	}

	if err := t.createAccount(&acct); err != nil {
		response.Fail(c, err)
		return
	}

	// Get Billing profile by account id.
	billing, err := t.db.GetBillingByAccountId(accountID)

	if err != nil {
		services.Critical(errors.New(fmt.Sprintf("Billing account not found. AccountId: %d", accountID)))
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found (001)."})
		return
	}

	// Update account with billing profile.
	acct.BillingId = billing.Id
	t.db.New().Save(&acct)

	// Put default categories in.
	t.db.LoadDefaultCategories(acct.Id)

	// The next start adds the tasks when this fails, so it does not stop the request.
	if err := t.db.LoadDefaultTasks(acct.Id); err != nil {
		services.Critical(err)
	}

	// Get the new account.
	a, err := t.db.GetAccountById(acct.Id)

	if err != nil {
		services.Critical(errors.New(fmt.Sprintf("New account not found. AccountId: %d", accountID)))
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found (002)."})
		return
	}

	// Return happy JSON
	c.JSON(200, a)
}

//
// NewStripeToken will update the credit card on file with stripe.
//
func (t *Controller) NewStripeToken(c *gin.Context) {
	// we are only allowed to update certain things.
	body, _ := ioutil.ReadAll(c.Request.Body)
	plan := gjson.Get(string(body), "plan").String()
	token := gjson.Get(string(body), "token").String()

	// Make sure the UserId is correct.
	userID := c.MustGet("userId").(int)

	// Get account id
	accountID := uint(c.MustGet("accountId").(int))

	// Get account.
	account, err := t.db.GetAccountById(accountID)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found."})
		return
	}

	// We must be the account owner to proceed
	if account.OwnerId != uint(userID) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "You must be the account owner."})
		return
	}

	// Get the user attached to this account.
	user, err := t.db.GetUserById(uint(userID))

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not user."})
		return
	}

	// Make sure we have a token
	if len(token) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "You must include a token."})
		return
	}

	// Only now read the billing profile, so that a second press sees what the first one did.
	defer lockBilling(account.BillingId)()

	// Get Billing profile by account id.
	billing, err := t.db.GetBillingByAccountId(accountID)

	if err != nil {
		services.Critical(errors.New(fmt.Sprintf("NewStripeToken: Billing account not found. AccountId: %d", accountID)))
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found (001)."})
		return
	}

	// Create a new stripe customer.
	custID := billing.StripeCustomer
	isNew := len(custID) == 0

	if isNew {
		custID, err = stripe.AddCustomer(user.FirstName, user.LastName, user.Email, int(accountID))

		if err != nil {
			services.Critical(errors.New(fmt.Sprintf("Error with Stripe new account. AccountId: %d - %s", accountID, err.Error())))
			c.JSON(http.StatusBadRequest, gin.H{"error": "Unknown error. Please contact help@skyclerk.com."})
			return
		}
	}

	// Add the new card before the old ones go, so that a card that is declined changes nothing.
	cardID, err := stripe.AddCreditCardByToken(custID, token)

	if err != nil {
		services.Critical(fmt.Errorf("Error with Stripe new card. AccountId: %d - %s", accountID, err.Error()))
		if isNew {
			dropNewCustomer(accountID, custID)
		}

		// The bank's own words help the owner. Any other message is about our request.
		message := stripe.DeclineMessage(err)

		if len(message) == 0 {
			message = "Unknown error. Please contact help@skyclerk.com."
		}

		c.JSON(http.StatusBadRequest, gin.H{"error": message})
		return
	}

	// Delete the other cards on file. Stripe charges the one that is left.
	if !isNew {
		cards, err := stripe.ListAllCreditCards(custID)

		if err != nil {
			services.Critical(errors.New(fmt.Sprintf("Error with Stripe listng cards. AccountId: %d - %s", accountID, err.Error())))
			c.JSON(http.StatusBadRequest, gin.H{"error": "Unknown error. Please contact help@skyclerk.com."})
			return
		}

		for _, row := range cards {
			if row == cardID {
				continue
			}

			err = stripe.DeleteCreditCard(custID, row)

			if err != nil {
				services.Critical(errors.New(fmt.Sprintf("Error with Stripe delete card. AccountId: %d - %s", accountID, err.Error())))
				c.JSON(http.StatusBadRequest, gin.H{"error": "Unknown error. Please contact help@skyclerk.com."})
				return
			}
		}
	}

	// Get planID yearly or monthly
	planID := os.Getenv("STRIPE_MONTHLY_PLAN")
	billing.Subscription = "Monthly"
	if plan == "Yearly" {
		planID = os.Getenv("STRIPE_YEARLY_PLAN")
		billing.Subscription = "Yearly"
	}

	// Create a new subscription if need be
	subID := billing.StripeSubscription

	if len(billing.StripeSubscription) == 0 {
		subID, err = stripe.AddSubscription(custID, planID, "", false)

		if err != nil {
			// When only Stripe's answer got lost, the first charge was made. The customer's id is how to find it.
			services.Critical(fmt.Errorf("Error with Stripe new subscription, look for a charge to refund. AccountId: %d, Customer: %s - %s", accountID, custID, err.Error()))
			if isNew {
				dropNewCustomer(accountID, custID)
			}

			c.JSON(http.StatusBadRequest, gin.H{"error": "Unknown error. Please contact help@skyclerk.com."})
			return
		}
	}

	// Update billing profile.
	billing.Status = "Active"
	billing.PaymentProcessor = "Stripe"
	billing.StripeCustomer = custID
	billing.StripeSubscription = subID
	t.db.New().Save(&billing)

	// Send Slack hook
	go slack.Notify("#events", fmt.Sprintf("Skyclerk Upgraded: Account: %d, Email: %s", accountID, user.Email))

	// Mark this user as paid in sendy.
	go sendy.Subscribe("subscribers", user.Email, user.FirstName, user.LastName, realip.RealIP(c.Request), "Yes")

	// Return happy.
	c.JSON(http.StatusNoContent, nil)
}

//
// dropNewCustomer deletes a customer that a failed request made. We keep no note of that customer, so a
// subscription that Stripe did start would be charged without anyone here knowing.
//
func dropNewCustomer(accountID uint, custID string) {
	if err := stripe.DeleteCustomer(custID); err != nil {
		services.Critical(fmt.Errorf("Error with Stripe delete customer. AccountId: %d, Customer: %s - %s", accountID, custID, err.Error()))
	}
}

// billingLocks holds one lock for each billing profile.
var billingLocks sync.Map

//
// lockBilling lets one request at a time change a billing profile, and returns the function that ends its
// turn. Two at once would each start a subscription, or delete each other's card.
//
func lockBilling(ID uint) func() {
	lock, _ := billingLocks.LoadOrStore(ID, &sync.Mutex{})
	lock.(*sync.Mutex).Lock()

	return lock.(*sync.Mutex).Unlock
}

//
// ChangeSubscription will change the plan the user is on.
//
func (t *Controller) ChangeSubscription(c *gin.Context) {
	// we are only allowed to update certain things.
	body, _ := ioutil.ReadAll(c.Request.Body)
	plan := gjson.Get(string(body), "plan").String()

	// Make sure the UserId is correct.
	userID := c.MustGet("userId").(int)

	// Get the user attached to this account.
	user, err := t.db.GetUserById(uint(userID))

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not user."})
		return
	}

	// Get account id
	accountID := uint(c.MustGet("accountId").(int))

	// Get account.
	account, err := t.db.GetAccountById(accountID)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found."})
		return
	}

	// We must be the account owner to proceed
	if account.OwnerId != uint(userID) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "You must be the account owner."})
		return
	}

	defer lockBilling(account.BillingId)()

	// Get Billing profile by account id.
	billing, err := t.db.GetBillingByAccountId(accountID)

	if err != nil {
		services.Critical(errors.New(fmt.Sprintf("ChangeSubscription: Billing account not found. AccountId: %d", accountID)))
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found (001)."})
		return
	}

	// Make sure we currently have a subscription
	if (len(billing.StripeCustomer) == 0) || (len(billing.StripeSubscription) == 0) {
		services.Critical(errors.New(fmt.Sprintf("ChangeSubscription: Billing account not found. AccountId: %d", accountID)))
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found (002)."})
		return
	}

	// Get planID yearly or monthly
	planID := os.Getenv("STRIPE_MONTHLY_PLAN")
	billing.Subscription = "Monthly"
	if plan == "Yearly" {
		planID = os.Getenv("STRIPE_YEARLY_PLAN")
		billing.Subscription = "Yearly"
	}

	// Update subscription
	subID, err := stripe.UpdateSubscription(billing.StripeSubscription, planID)

	if err != nil {
		services.Critical(fmt.Errorf("Error with Stripe update subscription. AccountId: %d - %s", accountID, err.Error()))
		c.JSON(http.StatusBadRequest, gin.H{"error": "Unknown error. Please contact help@skyclerk.com."})
		return
	}

	// Update billing profile.
	billing.Status = "Active"
	billing.StripeSubscription = subID
	t.db.New().Save(&billing)

	// Send Slack hook
	go slack.Notify("#events", fmt.Sprintf("Skyclerk Plan Change: Account: %d, Email: %s, Plan: %s", accountID, user.Email, billing.Subscription))

	// Return happy.
	c.JSON(http.StatusNoContent, nil)
}

//
// GetBilling will return the billing informaton for the account.
//
func (t *Controller) GetBilling(c *gin.Context) {
	// Get account id
	accountID := uint(c.MustGet("accountId").(int))

	// Get account.
	_, err := t.db.GetAccountById(accountID)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found."})
		return
	}

	// Get Billing profile by account id.
	billing, err := t.db.GetBillingByAccountId(accountID)

	if err != nil {
		services.Critical(fmt.Errorf("GetBilling: Billing account not found. AccountId: %d", accountID))
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found (001)."})
		return
	}

	// If we have a stripe user
	if len(billing.StripeCustomer) == 0 {
		// No stripe user.
		c.JSON(200, billing)
		return
	}

	// Get stripe customer
	stripeCustomer, err := stripe.GetCustomer(billing.StripeCustomer)

	if err != nil {
		// No stripe user.
		c.JSON(200, billing)
		return
	}

	// Statement stuff. A plan that has ended has no period that is paid for.
	if len(billing.StripeSubscription) > 0 && !stripeCustomer.Deleted {
		subscription, err := stripe.GetSubscription(billing.StripeSubscription)

		if err != nil {
			services.Critical(fmt.Errorf("GetBilling: Error with Stripe subscription. AccountId: %d - %s", accountID, err.Error()))
		} else if !subscription.Ended {
			billing.CurrentPeriodStart = subscription.PeriodStart
			billing.CurrentPeriodEnd = subscription.PeriodEnd
		}
	}

	// The card is empty when there is none on file.
	billing.CardBrand = stripeCustomer.Card.Brand
	billing.CardLast4 = stripeCustomer.Card.Last4
	billing.CardExpMonth = stripeCustomer.Card.ExpMonth
	billing.CardExpYear = stripeCustomer.Card.ExpYear

	// Return happy JSON
	c.JSON(200, billing)
}

//
// GetBillingHistory will return the billing history
//
func (t *Controller) GetBillingHistory(c *gin.Context) {
	// Get account id
	accountID := uint(c.MustGet("accountId").(int))

	// Get account.
	_, err := t.db.GetAccountById(accountID)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found."})
		return
	}

	// Get Billing profile by account id.
	billing, err := t.db.GetBillingByAccountId(accountID)

	if err != nil {
		services.Critical(fmt.Errorf("GetBillingHistory: Billing account not found. AccountId: %d", accountID))
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found (001)."})
		return
	}

	type Invoice struct {
		Date          time.Time `json:"date"`
		Amount        float64   `json:"amount"`
		Transaction   string    `json:"transaction"`
		PaymentMethod string    `json:"payment_method"`
		InvoiceURL    string    `json:"invoice_url"`
	}

	invoices := []Invoice{}

	// Add trial period
	invoices = append(invoices, Invoice{
		Date:          billing.CreatedAt,
		Amount:        0,
		Transaction:   "Trial Period " + billing.CreatedAt.Format("1/2/06") + " - " + billing.TrialExpire.Format("1/2/06"),
		PaymentMethod: "",
		InvoiceURL:    "",
	})

	// Without a customer nothing was ever charged.
	if len(billing.StripeCustomer) == 0 {
		c.JSON(200, invoices)
		return
	}

	// Get charges by customer
	charges, err := stripe.GetChargesByCustomer(billing.StripeCustomer)

	if errors.Is(err, stripe.ErrNotConfigured) {
		c.JSON(200, invoices)
		return
	}

	if err != nil {
		services.Critical(fmt.Errorf("GetChargesByCustomer: Error with Stripe charges. AccountId: %d - %s", accountID, err.Error()))
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found (001)."})
		return
	}

	// The charges are worth showing without their links, so this error does not stop us.
	paid, err := stripe.GetInvoicesByPayment(billing.StripeCustomer)

	if err != nil {
		services.Critical(fmt.Errorf("GetBillingHistory: Error with Stripe invoices. AccountId: %d - %s", accountID, err.Error()))
	}

	// Loop through and add invoices
	for _, row := range charges {

		// Build invoice object
		tmp := Invoice{
			Date:          row.Created,
			Amount:        float64(row.Amount) / 100,
			Transaction:   "Charge",
			PaymentMethod: "",
			InvoiceURL:    "",
		}

		// Something other than a card can pay too.
		if len(row.CardLast4) > 0 {
			tmp.PaymentMethod = row.CardBrand + " ending " + row.CardLast4
		}

		// is this a refund?
		if row.Refunded {
			tmp.Amount = float64(row.AmountRefunded) / 100 * -1
			tmp.Transaction = tmp.Transaction + " Refund"
		}

		// Add invoice information
		inv, found := paid[row.PaymentIntentID]

		if !found {
			inv, found = paid[row.ID]
		}

		if found {
			tmp.InvoiceURL = inv.PDF

			// Get the date range
			if !inv.PeriodStart.IsZero() && !inv.PeriodEnd.IsZero() {
				tmp.Transaction = "Subscription " + inv.PeriodStart.Format("1/2/06") + " - " + inv.PeriodEnd.Format("1/2/06")
			}
		}

		invoices = append(invoices, tmp)
	}

	// Return happy JSON
	c.JSON(200, invoices)
}

//
// UpdateAccountAppleInApp set a subscription to Apple In App
//
func (t *Controller) UpdateAccountAppleInApp(c *gin.Context) {
	// we are only allowed to update certain things.
	body, _ := ioutil.ReadAll(c.Request.Body)
	plan := gjson.Get(string(body), "plan").String()
	active := gjson.Get(string(body), "active").String()

	// Make sure the UserId is correct.
	userID := c.MustGet("userId").(int)

	// Get account id
	accountID := uint(c.MustGet("accountId").(int))

	// Get account.
	account, err := t.db.GetAccountById(accountID)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found."})
		return
	}

	// We must be the account owner to proceed
	if account.OwnerId != uint(userID) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "You must be the account owner."})
		return
	}

	// Get the user attached to this account.
	user, err := t.db.GetUserById(uint(userID))

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not user."})
		return
	}

	// Get Billing profile by account id.
	billing, err := t.db.GetBillingByAccountId(accountID)

	if err != nil {
		services.Critical(fmt.Errorf("UpdateAccountAppleInApp: Billing account not found. AccountId: %d", accountID))
		c.JSON(http.StatusBadRequest, gin.H{"error": "Account not found (001)."})
		return
	}

	// Set plan. Really does not mean much with apple. Just record what they are doing on their end.
	if plan == "Yearly" {
		billing.Subscription = "Yearly"
	} else {
		billing.Subscription = "Monthly"
	}

	// Update billing profile.
	if active == "yes" {
		billing.Status = "Active"
		billing.PaymentProcessor = "Apple In-App"
	} else {
		billing.Status = "Trial"
		billing.PaymentProcessor = "None"
	}
	t.db.New().Save(&billing)

	// Send Slack hook
	go slack.Notify("#events", fmt.Sprintf("Apple In-App Upgrade. Account: %d, Email: %s", accountID, user.Email))

	// Mark this user as paid in sendy.
	go sendy.Subscribe("subscribers", user.Email, user.FirstName, user.LastName, realip.RealIP(c.Request), "Yes")

	// Some logging
	services.InfoMsg(fmt.Sprintf("Apple In-App Upgrade. Account: %d, Email: %s", accountID, user.Email))

	// Return happy.
	c.JSON(http.StatusNoContent, nil)
}

/* End File */
