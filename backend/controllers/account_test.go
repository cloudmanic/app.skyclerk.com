//
// Date: 2019-09-16
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2019 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"app.skyclerk.com/backend/library/fakestripe"
	"app.skyclerk.com/backend/library/stripe"
	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
	"github.com/gin-gonic/gin"
	"github.com/nbio/st"
	"github.com/tidwall/gjson"
)

//
// TestGetAccount01 - test account
//
func TestGetAccount01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user := test.GetRandomUser(33)
	db.Save(&user)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user.Id
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user.Id})

	account2 := test.GetRandomAccount(34)
	account2.OwnerId = user.Id
	db.Save(&account2)
	db.Save(&models.AcctToUsers{AccountId: account2.Id, UserId: user.Id})

	account3 := test.GetRandomAccount(105)
	account3.OwnerId = user.Id
	db.Save(&account3)
	db.Save(&models.AcctToUsers{AccountId: account3.Id, UserId: user.Id})

	// Setup request
	req, _ := http.NewRequest("GET", "/api/v3/33/account", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", uint(109))
	})
	r.GET("/api/v3/33/account", c.GetAccount)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	result := models.Account{}
	err := json.Unmarshal([]byte(w.Body.String()), &result)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, result.Id, uint(33))
	st.Expect(t, result.OwnerId, uint(1))
	st.Expect(t, result.Name, account1.Name)
	st.Expect(t, result.Locale, "en-US")
	st.Expect(t, result.Currency, "USD")
}

//
// TestUpdateAccount01 - update account
//
func TestUpdateAccount01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user := test.GetRandomUser(33)
	db.Save(&user)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user.Id
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user.Id})

	account2 := test.GetRandomAccount(34)
	account2.OwnerId = user.Id
	db.Save(&account2)
	db.Save(&models.AcctToUsers{AccountId: account2.Id, UserId: user.Id})

	// Change account data.
	account1.Name = "Unit Test"
	account1.Currency = "BRL"
	account1.Locale = "pt-BR"

	// Get JSON
	putStr, _ := json.Marshal(account1)

	// Setup request
	req, _ := http.NewRequest("PUT", "/api/v3/33/account", bytes.NewBuffer(putStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(user.Id))
	})
	r.PUT("/api/v3/33/account", c.UpdateAccount)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	result := models.Account{}
	err := json.Unmarshal([]byte(w.Body.String()), &result)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, result.Id, uint(33))
	st.Expect(t, result.OwnerId, uint(1))
	st.Expect(t, result.Name, "Unit Test")
	st.Expect(t, result.Locale, "pt-BR")
	st.Expect(t, result.Currency, "BRL")

	// Check database
	a := models.Account{}
	db.New().Find(&a, 33)

	// Test results.
	st.Expect(t, a.Id, uint(33))
	st.Expect(t, a.OwnerId, uint(1))
	st.Expect(t, a.Name, "Unit Test")
	st.Expect(t, a.Locale, "pt-BR")
	st.Expect(t, a.Currency, "BRL")
}

//
// TestUpdateAccount02 - update account - errors
//
func TestUpdateAccount02(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user := test.GetRandomUser(33)
	db.Save(&user)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user.Id
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user.Id})

	// Change account data.
	account1.Name = ""
	account1.Currency = ""
	account1.Locale = ""

	// Get JSON
	putStr, _ := json.Marshal(account1)

	// Setup request
	req, _ := http.NewRequest("PUT", "/api/v3/33/account", bytes.NewBuffer(putStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(user.Id))
	})
	r.PUT("/api/v3/33/account", c.UpdateAccount)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	result := models.Account{}
	err := json.Unmarshal([]byte(w.Body.String()), &result)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, w.Body.String(), `{"errors":{"currency":"The currency field is required.","locale":"The locale field is required.","name":"The name field is required."}}`)
}

//
// TestUpdateAccount03 - Not Owner - errors
//
func TestUpdateAccount03(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user := test.GetRandomUser(33)
	db.Save(&user)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = uint(55)
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user.Id})

	// Change account data.
	account1.Name = ""
	account1.Currency = ""
	account1.Locale = ""

	// Get JSON
	putStr, _ := json.Marshal(account1)

	// Setup request
	req, _ := http.NewRequest("PUT", "/api/v3/33/account", bytes.NewBuffer(putStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(user.Id))
	})
	r.PUT("/api/v3/33/account", c.UpdateAccount)
	r.ServeHTTP(w, req)

	// Test results
	st.Expect(t, w.Body.String(), `{"error":"You must be the account owner."}`)
}

//
// TestUpdateAccount04 - Get updating account owner
//
func TestUpdateAccount04(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user1 := test.GetRandomUser(33)
	user2 := test.GetRandomUser(33)
	user3 := test.GetRandomUser(33)
	db.Save(&user1)
	db.Save(&user2)
	db.Save(&user3)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user1.Id
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user1.Id})
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user2.Id})
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user3.Id})

	// Change account data.
	account1.OwnerId = user3.Id

	// Get JSON
	putStr, _ := json.Marshal(account1)

	// Setup request
	req, _ := http.NewRequest("PUT", "/api/v3/33/account", bytes.NewBuffer(putStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(user1.Id))
	})
	r.PUT("/api/v3/33/account", c.UpdateAccount)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	result := models.Account{}
	err := json.Unmarshal([]byte(w.Body.String()), &result)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, result.Id, uint(33))
	st.Expect(t, result.OwnerId, uint(3))

	// Check database
	a := models.Account{}
	db.New().Find(&a, 33)

	// Test results.
	st.Expect(t, a.Id, uint(33))
	st.Expect(t, a.OwnerId, uint(3))
}

//
// TestUpdateAccount05 - Get updating account owner - error
//
func TestUpdateAccount05(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user1 := test.GetRandomUser(33)
	user2 := test.GetRandomUser(33)
	user3 := test.GetRandomUser(33)
	db.Save(&user1)
	db.Save(&user2)
	db.Save(&user3)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user1.Id
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user1.Id})
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user2.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(44), UserId: user3.Id})

	// Change account data.
	account1.OwnerId = user3.Id

	// Get JSON
	putStr, _ := json.Marshal(account1)

	// Setup request
	req, _ := http.NewRequest("PUT", "/api/v3/33/account", bytes.NewBuffer(putStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(user1.Id))
	})
	r.PUT("/api/v3/33/account", c.UpdateAccount)
	r.ServeHTTP(w, req)

	// Test results
	st.Expect(t, w.Body.String(), `{"errors":{"owner_id":"Invalid owner_id was posted."}}`)
}

//
// TestUpdateAccount06 - Get updating account owner - error, more than one field.
//
func TestUpdateAccount06(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user1 := test.GetRandomUser(33)
	user2 := test.GetRandomUser(33)
	user3 := test.GetRandomUser(33)
	db.Save(&user1)
	db.Save(&user2)
	db.Save(&user3)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user1.Id
	account1.Name = ""
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user1.Id})
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user2.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(44), UserId: user3.Id})

	// Change account data.
	account1.OwnerId = user3.Id

	// Get JSON
	putStr, _ := json.Marshal(account1)

	// Setup request
	req, _ := http.NewRequest("PUT", "/api/v3/33/account", bytes.NewBuffer(putStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(user1.Id))
	})
	r.PUT("/api/v3/33/account", c.UpdateAccount)
	r.ServeHTTP(w, req)

	// Test results
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"errors":{"name":"The name field is required.","owner_id":"Invalid owner_id was posted."}}`)
}

//
// TestClearAccount01 - Clear account.
//
func TestClearAccount01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user1 := test.GetRandomUser(33)
	user2 := test.GetRandomUser(33)
	user3 := test.GetRandomUser(33)
	db.Save(&user1)
	db.Save(&user2)
	db.Save(&user3)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user1.Id
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user1.Id})
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user2.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(44), UserId: user3.Id})

	// Create like 10 ledger entries.
	for i := 0; i < 10; i++ {
		l := test.GetRandomLedger(33)
		db.LedgerCreate(&l)
	}

	// Create like 10 ledger entries. - Different account.
	for i := 0; i < 10; i++ {
		l := test.GetRandomLedger(34)
		db.LedgerCreate(&l)
	}

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/account/clear", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(user1.Id))
	})
	r.POST("/api/v3/33/account/clear", c.ClearAccount)
	r.ServeHTTP(w, req)

	// Get the ledger entries. There should not be any with account 33
	l := []models.Ledger{}
	db.Find(&l)
	for _, row := range l {
		st.Expect(t, (row.AccountId == uint(33)), false)
	}

	// Get the Category entries.
	cats := []models.Category{}
	db.Where("CategoriesAccountId = ?", 33).Find(&cats)

	// Test results
	st.Expect(t, w.Code, 204)
	st.Expect(t, len(l), 10)
	st.Expect(t, len(cats), 23)
}

//
// TestClearAccount02 - Clear account - not owner.
//
func TestClearAccount02(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user1 := test.GetRandomUser(33)
	user2 := test.GetRandomUser(33)
	user3 := test.GetRandomUser(33)
	db.Save(&user1)
	db.Save(&user2)
	db.Save(&user3)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user1.Id
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user1.Id})
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user2.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(44), UserId: user3.Id})

	// Create like 5 ledger entries.
	for i := 0; i < 5; i++ {
		l := test.GetRandomLedger(33)
		db.LedgerCreate(&l)
	}

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/account/clear", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(user2.Id))
	})
	r.POST("/api/v3/33/account/clear", c.ClearAccount)
	r.ServeHTTP(w, req)

	// Test results
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"You must be the account owner."}`)

	// Get the ledger entries. There should not be any with account 33
	l := []models.Ledger{}
	db.Find(&l)

	// Test results
	st.Expect(t, len(l), 5)
}

//
// TestDeleteAccount01 - Delete account.
//
func TestDeleteAccount01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user1 := test.GetRandomUser(33)
	user2 := test.GetRandomUser(33)
	user3 := test.GetRandomUser(33)
	user4 := test.GetRandomUser(33)
	db.Save(&user1)
	db.Save(&user2)
	db.Save(&user3)
	db.Save(&user4)

	billing1 := models.Billing{}
	db.Save(&billing1)
	billing2 := models.Billing{}
	db.Save(&billing2)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user1.Id
	account1.BillingId = billing1.Id
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user1.Id})
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user2.Id})
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user4.Id})

	account2 := test.GetRandomAccount(34)
	account2.OwnerId = user1.Id
	account2.BillingId = billing2.Id
	db.Save(&account2)
	db.Save(&models.AcctToUsers{AccountId: account2.Id, UserId: user1.Id})
	db.Save(&models.AcctToUsers{AccountId: account2.Id, UserId: user2.Id})

	// Create like 10 ledger entries.
	for i := 0; i < 10; i++ {
		l := test.GetRandomLedger(33)
		db.LedgerCreate(&l)
	}

	// Create like 10 ledger entries. - Different account.
	for i := 0; i < 10; i++ {
		l := test.GetRandomLedger(34)
		db.LedgerCreate(&l)
	}

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/account/delete", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(user1.Id))
	})
	r.POST("/api/v3/33/account/delete", c.DeleteAccount)
	r.ServeHTTP(w, req)

	// Get the ledger entries. There should not be any with account 33
	l := []models.Ledger{}
	db.Find(&l)
	for _, row := range l {
		st.Expect(t, (row.AccountId == uint(33)), false)
	}

	// Get the Category entries.
	cats := []models.Category{}
	db.Where("CategoriesAccountId = ?", 33).Find(&cats)

	// Get the AcctToUsers entries.
	a2u := []models.AcctToUsers{}
	db.Where("account_id = ?", 33).Find(&a2u)

	// Get the Account entries.
	acc := []models.Account{}
	db.Where("id = ?", 33).Find(&acc)

	// Grab result and convert to strut
	results := []models.Account{}
	err := json.Unmarshal([]byte(w.Body.String()), &results)

	// We should only have one billings not 2
	bs := []models.Billing{}
	db.Find(&bs)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, w.Code, 200)
	st.Expect(t, len(l), 10)
	st.Expect(t, len(a2u), 0)
	st.Expect(t, len(acc), 0)
	st.Expect(t, len(cats), 0)
	st.Expect(t, len(results), 1)
	st.Expect(t, len(bs), 1)
	st.Expect(t, bs[0].Id, uint(2))
}

//
// TestDeleteAccount02 - Delete account.
//
func TestDeleteAccount02(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user1 := test.GetRandomUser(33)
	db.Save(&user1)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user1.Id
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user1.Id})

	// Create like 10 ledger entries.
	for i := 0; i < 10; i++ {
		l := test.GetRandomLedger(33)
		db.LedgerCreate(&l)
	}

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/account/delete", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(user1.Id))
	})
	r.POST("/api/v3/33/account/delete", c.DeleteAccount)
	r.ServeHTTP(w, req)

	// Get the Category entries.
	cats := []models.Category{}
	db.Where("CategoriesAccountId = ?", 33).Find(&cats)

	// Get the AcctToUsers entries.
	a2u := []models.AcctToUsers{}
	db.Where("account_id = ?", 33).Find(&a2u)

	// Get the Account entries.
	acc := []models.Account{}
	db.Where("id = ?", 33).Find(&acc)

	// Grab result and convert to strut
	results := []models.Account{}
	err := json.Unmarshal([]byte(w.Body.String()), &results)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, w.Code, 200)
	st.Expect(t, len(a2u), 0)
	st.Expect(t, len(acc), 0)
	st.Expect(t, len(cats), 0)
	st.Expect(t, len(results), 0)
}

//
// TestNewAccount01 - Add new account.
//
func TestNewAccount01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user1 := test.GetRandomUser(33)
	db.Save(&user1)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user1.Id
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user1.Id})

	// Add billing profile
	b := models.Billing{}
	db.Save(&b)

	// Add account to billing
	account1.BillingId = b.Id
	db.Save(&account1)

	// Get JSON
	postStr := fmt.Sprintf(`{ "name": "%s" }`, "Unit Test Account")

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/account/new", bytes.NewBuffer([]byte(postStr)))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(user1.Id))
	})
	r.POST("/api/v3/33/account/new", c.NewAccount)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	result := models.Account{}
	err := json.Unmarshal([]byte(w.Body.String()), &result)

	// Get the Account entries.
	au := []models.AcctToUsers{}
	db.Where("account_id = ?", 34).Find(&au)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, w.Code, 200)
	st.Expect(t, result.Name, "Unit Test Account")
	st.Expect(t, result.Id, uint(34))
	st.Expect(t, len(au), 1)
	st.Expect(t, au[0].UserId, uint(1))
}

//
// useFakeStripe sends every Stripe call of a test to a fake Stripe.
//
func useFakeStripe(t *testing.T) *fakestripe.Server {
	fake := fakestripe.New(t)
	t.Cleanup(stripe.UseServer(fake.URL))

	return fake
}

// stripeTest is one account with a billing profile, the routes that talk to Stripe, and a fake Stripe.
type stripeTest struct {
	t      *testing.T
	db     *models.DB
	fake   *fakestripe.Server
	user   models.User
	router *gin.Engine
}

//
// newStripeTest stores an account whose owner has not paid yet, and points Stripe's library at a fake.
//
func newStripeTest(t *testing.T) *stripeTest {
	t.Setenv("STRIPE_MONTHLY_PLAN", "plan_monthly")
	t.Setenv("STRIPE_YEARLY_PLAN", "plan_yearly")

	db, dbName, _ := models.NewTestDB("")
	t.Cleanup(func() { models.TestingTearDown(db, dbName) })

	s := &stripeTest{t: t, db: db, fake: useFakeStripe(t)}

	s.user = test.GetRandomUser(33)
	db.Save(&s.user)

	billing := test.GetRandomBilling(5, 33)
	billing.StripeCustomer = ""
	billing.Status = "Trial"
	db.Save(&billing)

	account := test.GetRandomAccount(33)
	account.OwnerId = s.user.Id
	account.BillingId = 5
	db.Save(&account)
	db.Save(&models.AcctToUsers{AccountId: account.Id, UserId: s.user.Id})

	c := &Controller{}
	c.SetDB(db)

	gin.SetMode("release")
	gin.DisableConsoleColor()

	s.router = gin.New()
	s.router.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(s.user.Id))
	})
	s.router.POST("/account/stripe-token", c.NewStripeToken)
	s.router.PUT("/account/subscription", c.ChangeSubscription)
	s.router.GET("/account/billing", c.GetBilling)
	s.router.GET("/account/billing-history", c.GetBillingHistory)
	s.router.POST("/account/delete", c.DeleteAccount)

	return s
}

//
// call sends one request to the API and returns the answer.
//
func (s *stripeTest) call(method string, path string, body string) *httptest.ResponseRecorder {
	req, _ := http.NewRequest(method, path, strings.NewReader(body))
	w := httptest.NewRecorder()
	s.router.ServeHTTP(w, req)

	return w
}

//
// billing reads the billing profile from the database.
//
func (s *stripeTest) billing() models.Billing {
	b := models.Billing{}
	s.db.New().Find(&b, 5)

	return b
}

//
// pay adds a card and starts a plan through the API, and returns the billing profile that results.
//
func (s *stripeTest) pay(token string, plan string) models.Billing {
	w := s.call("POST", "/account/stripe-token", `{ "token": "`+token+`", "plan": "`+plan+`" }`)
	st.Assert(s.t, w.Code, 204)

	return s.billing()
}

//
// history reads the billing history through the API.
//
func (s *stripeTest) history() []map[string]interface{} {
	w := s.call("GET", "/account/billing-history", "")
	st.Assert(s.t, w.Code, 200)

	rows := []map[string]interface{}{}
	st.Assert(s.t, json.Unmarshal(w.Body.Bytes(), &rows), nil)

	return rows
}

//
// TestUpdateAccountStripeToken01 - the first card makes a customer, puts the card on it and starts the plan.
//
func TestUpdateAccountStripeToken01(t *testing.T) {
	s := newStripeTest(t)
	b := s.pay("tok_amex", "Monthly")

	// The billing profile.
	st.Expect(t, b.PaymentProcessor, "Stripe")
	st.Expect(t, b.Subscription, "Monthly")
	st.Expect(t, b.Status, "Active")
	st.Assert(t, len(b.StripeCustomer) > 0, true)
	st.Assert(t, len(b.StripeSubscription) > 0, true)

	// The customer.
	sent := s.fake.Sent("POST", "/v1/customers")
	st.Assert(t, len(sent), 1)
	st.Expect(t, sent[0].Form.Get("email"), s.user.Email)
	st.Expect(t, sent[0].Form.Get("metadata[FirstName]"), s.user.FirstName)
	st.Expect(t, sent[0].Form.Get("metadata[LastName]"), s.user.LastName)
	st.Expect(t, sent[0].Form.Get("metadata[AccountId]"), "33")

	// The card.
	cards, err := stripe.ListAllCreditCards(b.StripeCustomer)
	st.Expect(t, err, nil)
	st.Expect(t, len(cards), 1)

	// The subscription.
	sent = s.fake.Sent("POST", "/v1/subscriptions")
	st.Assert(t, len(sent), 1)
	st.Expect(t, sent[0].Form.Get("customer"), b.StripeCustomer)
	st.Expect(t, sent[0].Form.Get("items[0][plan]"), "plan_monthly")
	st.Expect(t, sent[0].Form.Get("trial_from_plan"), "false")
	st.Expect(t, sent[0].Form.Get("billing_mode[type]"), "classic")
}

//
// TestUpdateAccountStripeToken02 - a second card takes the place of the first. The plan goes on as it was.
//
func TestUpdateAccountStripeToken02(t *testing.T) {
	s := newStripeTest(t)
	before := s.pay("tok_mastercard", "Monthly")
	old, _ := stripe.ListAllCreditCards(before.StripeCustomer)
	after := s.pay("tok_amex", "Monthly")

	st.Expect(t, after.StripeCustomer, before.StripeCustomer)
	st.Expect(t, after.StripeSubscription, before.StripeSubscription)
	st.Expect(t, after.Status, "Active")
	st.Expect(t, len(s.fake.Sent("POST", "/v1/customers")), 1)
	st.Expect(t, len(s.fake.Sent("POST", "/v1/subscriptions")), 1)

	cards, err := stripe.ListAllCreditCards(after.StripeCustomer)
	st.Expect(t, err, nil)
	st.Assert(t, len(cards), 1)
	st.Expect(t, cards[0] == old[0], false)
}

//
// TestUpdateAccountStripeToken03 - the yearly plan sends the yearly plan id.
//
func TestUpdateAccountStripeToken03(t *testing.T) {
	s := newStripeTest(t)
	b := s.pay("tok_visa", "Yearly")

	st.Expect(t, b.Subscription, "Yearly")
	st.Expect(t, s.fake.Sent("POST", "/v1/subscriptions")[0].Form.Get("items[0][plan]"), "plan_yearly")
}

//
// TestUpdateAccountStripeToken04 - a declined first card leaves nothing behind, and the bank's words reach the owner.
//
func TestUpdateAccountStripeToken04(t *testing.T) {
	s := newStripeTest(t)
	s.fake.DeclineNextCard("Your card was declined.")

	w := s.call("POST", "/account/stripe-token", `{ "token": "tok_visa", "plan": "Monthly" }`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Your card was declined."}`)

	b := s.billing()
	st.Expect(t, b.StripeCustomer, "")
	st.Expect(t, b.StripeSubscription, "")
	st.Expect(t, b.Status, "Trial")
	st.Expect(t, len(s.fake.Sent("POST", "/v1/subscriptions")), 0)

	last := s.fake.Requests[len(s.fake.Requests)-1]
	st.Expect(t, last.Method, "DELETE")
	customer, err := stripe.GetCustomer(strings.TrimPrefix(last.Path, "/v1/customers/"))
	st.Expect(t, err, nil)
	st.Expect(t, customer.Deleted, true)

	// The next try starts over and works.
	st.Expect(t, s.pay("tok_visa", "Monthly").Status, "Active")
}

//
// TestUpdateAccountStripeToken05 - a declined replacement card changes nothing for someone who pays.
//
func TestUpdateAccountStripeToken05(t *testing.T) {
	s := newStripeTest(t)
	before := s.pay("tok_visa", "Monthly")
	s.fake.DeclineNextCard("Your card has insufficient funds.")

	w := s.call("POST", "/account/stripe-token", `{ "token": "tok_amex", "plan": "Yearly" }`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Your card has insufficient funds."}`)

	after := s.billing()
	st.Expect(t, after.StripeCustomer, before.StripeCustomer)
	st.Expect(t, after.StripeSubscription, before.StripeSubscription)
	st.Expect(t, after.Subscription, "Monthly")
	st.Expect(t, after.Status, "Active")

	customer, err := stripe.GetCustomer(before.StripeCustomer)
	st.Expect(t, err, nil)
	st.Expect(t, customer.Deleted, false)
	st.Expect(t, customer.Card.Last4, "4242")

	subscription, err := stripe.GetSubscription(before.StripeSubscription)
	st.Expect(t, err, nil)
	st.Expect(t, subscription.Ended, false)
}

//
// TestUpdateAccountStripeToken06 - when Stripe breaks off at any step there is an answer, and nobody who pays
// loses the card that works.
//
func TestUpdateAccountStripeToken06(t *testing.T) {
	// The steps of a first payment.
	for _, path := range []string{"/v1/customers", "/sources", "/v1/subscriptions"} {
		s := newStripeTest(t)
		s.fake.OnRequest = func(r fakestripe.Request) {
			if r.Method == "POST" && strings.HasSuffix(r.Path, path) {
				s.fake.DropNext()
			}
		}

		w := s.call("POST", "/account/stripe-token", `{ "token": "tok_visa", "plan": "Monthly" }`)
		st.Expect(t, w.Code, 400)
		st.Expect(t, w.Body.String(), `{"error":"Unknown error. Please contact help@skyclerk.com."}`)
		st.Expect(t, s.billing().StripeCustomer, "")

		// The customer that we lost track of is not left at Stripe.
		sent := s.fake.Sent("", "")
		last := sent[len(sent)-1]
		st.Expect(t, last.Method == "DELETE", path != "/v1/customers")
	}

	// The steps of a replacement: add the new card, list the cards, delete the old one.
	for _, step := range []string{"POST", "GET", "DELETE"} {
		s := newStripeTest(t)
		b := s.pay("tok_visa", "Monthly")
		s.fake.OnRequest = func(r fakestripe.Request) {
			if r.Method == step {
				s.fake.DropNext()
			}
		}

		w := s.call("POST", "/account/stripe-token", `{ "token": "tok_amex", "plan": "Monthly" }`)
		st.Expect(t, w.Code, 400)
		st.Expect(t, w.Body.String(), `{"error":"Unknown error. Please contact help@skyclerk.com."}`)

		// The step was reached. After it the fake works again.
		st.Expect(t, len(s.fake.Sent(step, "")) > 0, true)
		s.fake.OnRequest = nil
		cards, err := stripe.ListAllCreditCards(b.StripeCustomer)
		st.Expect(t, err, nil)
		st.Expect(t, len(cards) > 0, true)
		st.Expect(t, s.billing().StripeSubscription, b.StripeSubscription)
	}
}

//
// TestUpdateAccountStripeToken07 - any other refusal is not shown, because it is about our request.
//
func TestUpdateAccountStripeToken07(t *testing.T) {
	s := newStripeTest(t)

	w := s.call("POST", "/account/stripe-token", `{ "token": "tok_unknown", "plan": "Monthly" }`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Unknown error. Please contact help@skyclerk.com."}`)
}

//
// TestUpdateAccountStripeToken08 - when only Stripe's answer is lost, the subscription that did start ends again.
//
func TestUpdateAccountStripeToken08(t *testing.T) {
	s := newStripeTest(t)
	s.fake.OnRequest = func(r fakestripe.Request) {
		if r.Path == "/v1/subscriptions" {
			s.fake.DropNextReply()
		}
	}

	w := s.call("POST", "/account/stripe-token", `{ "token": "tok_visa", "plan": "Monthly" }`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, s.billing().StripeSubscription, "")

	custID := s.fake.Sent("POST", "/v1/subscriptions")[0].Form.Get("customer")
	customer, err := stripe.GetCustomer(custID)
	st.Expect(t, err, nil)
	st.Expect(t, customer.Deleted, true)
}

//
// TestUpdateAccountStripeToken09 - two requests at once start one subscription, and leave one card.
//
func TestUpdateAccountStripeToken09(t *testing.T) {
	s := newStripeTest(t)

	// Slow enough that the second request arrives while the first is still at work.
	s.fake.OnRequest = func(r fakestripe.Request) { time.Sleep(10 * time.Millisecond) }

	// The first payment, and after it a new card.
	for i := 0; i < 2; i++ {
		var wait sync.WaitGroup

		for _, token := range []string{"tok_visa", "tok_amex"} {
			wait.Add(1)

			go func() {
				defer wait.Done()
				st.Expect(t, s.call("POST", "/account/stripe-token", `{ "token": "`+token+`", "plan": "Monthly" }`).Code, 204)
			}()
		}

		wait.Wait()

		st.Expect(t, len(s.fake.Sent("POST", "/v1/customers")), 1)
		st.Expect(t, len(s.fake.Sent("POST", "/v1/subscriptions")), 1)

		cards, err := stripe.ListAllCreditCards(s.billing().StripeCustomer)
		st.Expect(t, err, nil)
		st.Expect(t, len(cards), 1)
	}
}

//
// TestStripeNotConfigured01 - without a key the billing endpoints still answer, and nobody is upgraded.
//
func TestStripeNotConfigured01(t *testing.T) {
	s := newStripeTest(t)
	b := s.pay("tok_visa", "Monthly")
	s.fake.AddCharge("", fakestripe.Charge{Id: "ch_1", Customer: b.StripeCustomer, Amount: 600, Currency: "usd", Status: "succeeded", Brand: "visa", Last4: "4242"})
	before := len(s.fake.Requests)
	t.Setenv("STRIPE_SECRET_KEY", "")

	w := s.call("POST", "/account/stripe-token", `{ "token": "tok_visa", "plan": "Monthly" }`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Unknown error. Please contact help@skyclerk.com."}`)

	w = s.call("PUT", "/account/subscription", `{ "plan": "Yearly" }`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, s.billing().Subscription, "Monthly")

	w = s.call("GET", "/account/billing", "")
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), "card_brand").String(), "")
	st.Expect(t, gjson.Get(w.Body.String(), "status").String(), "Active")

	st.Expect(t, len(s.history()), 1)
	st.Expect(t, s.call("POST", "/account/delete", "").Code, 200)
	st.Expect(t, len(s.fake.Requests), before)
}

//
// TestChangeSubscription01 - another plan moves the item that is there, and charges for the difference.
//
func TestChangeSubscription01(t *testing.T) {
	s := newStripeTest(t)
	before := s.pay("tok_amex", "Monthly")

	w := s.call("PUT", "/account/subscription", `{ "plan": "Yearly" }`)
	after := s.billing()

	st.Expect(t, w.Code, 204)
	st.Expect(t, after.Subscription, "Yearly")
	st.Expect(t, after.Status, "Active")
	st.Expect(t, after.StripeCustomer, before.StripeCustomer)
	st.Expect(t, after.StripeSubscription, before.StripeSubscription)

	sent := s.fake.Sent("POST", "/v1/subscriptions/"+before.StripeSubscription)
	st.Assert(t, len(sent), 1)
	st.Expect(t, strings.HasPrefix(sent[0].Form.Get("items[0][id]"), "si_"), true)
	st.Expect(t, sent[0].Form.Get("items[0][plan]"), "plan_yearly")
	st.Expect(t, sent[0].Form.Get("proration_behavior"), "create_prorations")
	st.Expect(t, sent[0].Form.Get("cancel_at_period_end"), "false")

	// Only a new subscription may name the billing mode. This one keeps the one it has.
	st.Expect(t, sent[0].Form.Has("billing_mode[type]"), false)
}

//
// TestChangeSubscription02 - when Stripe does not answer, or the subscription has no plan, the plan stays.
//
func TestChangeSubscription02(t *testing.T) {
	s := newStripeTest(t)
	b := s.pay("tok_visa", "Monthly")

	s.fake.DropNext()
	w := s.call("PUT", "/account/subscription", `{ "plan": "Yearly" }`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Unknown error. Please contact help@skyclerk.com."}`)

	s.fake.ChangeSubscription("", b.StripeSubscription, func(sub *fakestripe.Subscription) { sub.NoItems = true })
	w = s.call("PUT", "/account/subscription", `{ "plan": "Yearly" }`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, s.billing().Subscription, "Monthly")
}

//
// TestGetBilling01 - the billing page shows the period that is paid for and the card on file.
//
func TestGetBilling01(t *testing.T) {
	s := newStripeTest(t)
	b := s.pay("tok_amex", "Monthly")

	s.fake.ChangeSubscription("", b.StripeSubscription, func(sub *fakestripe.Subscription) {
		sub.PeriodStart, sub.PeriodEnd = 1767268800, 1769947200
	})

	w := s.call("GET", "/account/billing", "")
	result := models.Billing{}
	st.Expect(t, json.Unmarshal(w.Body.Bytes(), &result), nil)

	st.Expect(t, w.Code, 200)
	st.Expect(t, result.Id, uint(5))
	st.Expect(t, result.PaymentProcessor, "Stripe")
	st.Expect(t, result.Status, "Active")
	st.Expect(t, result.Subscription, "Monthly")
	st.Expect(t, result.CurrentPeriodStart.Unix(), int64(1767268800))
	st.Expect(t, result.CurrentPeriodEnd.Unix(), int64(1769947200))
	st.Expect(t, result.CardBrand, "American Express")
	st.Expect(t, result.CardLast4, "8431")
	st.Expect(t, result.CardExpMonth, 8)
	st.Expect(t, result.CardExpYear, 2030)

	// Stripe's own ids stay on the server.
	st.Expect(t, strings.Contains(w.Body.String(), b.StripeCustomer), false)
}

//
// bareBilling checks that the billing page opens with what we know ourselves, without a card or a period.
//
func (s *stripeTest) bareBilling(card string, hasPeriod bool) {
	w := s.call("GET", "/account/billing", "")
	result := models.Billing{}
	st.Assert(s.t, json.Unmarshal(w.Body.Bytes(), &result), nil)

	st.Expect(s.t, w.Code, 200)
	st.Expect(s.t, result.Id, uint(5))
	st.Expect(s.t, result.CardLast4, card)
	st.Expect(s.t, !result.CurrentPeriodStart.IsZero(), hasPeriod)
	st.Expect(s.t, !result.CurrentPeriodEnd.IsZero(), hasPeriod)
}

//
// TestGetBilling02 - whatever is missing at Stripe is empty, and the page still opens.
//
func TestGetBilling02(t *testing.T) {
	// Someone who never paid. Stripe is not asked.
	s := newStripeTest(t)
	s.bareBilling("", false)
	st.Expect(t, len(s.fake.Requests), 0)

	// No card.
	b := s.pay("tok_visa", "Monthly")
	cards, _ := stripe.ListAllCreditCards(b.StripeCustomer)
	st.Expect(t, stripe.DeleteCreditCard(b.StripeCustomer, cards[0]), nil)
	s.bareBilling("", true)

	// A subscription without a period, without an item, and one that ended.
	s = newStripeTest(t)
	b = s.pay("tok_visa", "Monthly")
	s.fake.ChangeSubscription("", b.StripeSubscription, func(sub *fakestripe.Subscription) { sub.PeriodStart, sub.PeriodEnd = 0, 0 })
	s.bareBilling("4242", false)
	s.fake.ChangeSubscription("", b.StripeSubscription, func(sub *fakestripe.Subscription) { sub.NoItems = true })
	s.bareBilling("4242", false)
	s.fake.ChangeSubscription("", b.StripeSubscription, func(sub *fakestripe.Subscription) {
		sub.NoItems, sub.PeriodStart, sub.PeriodEnd, sub.Status = false, 1767268800, 1769947200, "canceled"
	})
	s.bareBilling("4242", false)

	// No subscription.
	b.StripeSubscription = ""
	s.db.New().Save(&b)
	s.bareBilling("4242", false)

	// A customer that was deleted at Stripe.
	s = newStripeTest(t)
	b = s.pay("tok_visa", "Monthly")
	st.Expect(t, stripe.DeleteCustomer(b.StripeCustomer), nil)
	s.bareBilling("", false)
}

//
// TestGetBilling03 - the page opens when Stripe does not answer, or answers with an error.
//
func TestGetBilling03(t *testing.T) {
	s := newStripeTest(t)
	s.pay("tok_visa", "Monthly")

	s.fake.DropNext()
	s.bareBilling("", false)

	s.fake.FailNext(500, `{"error": {"type": "api_error", "message": "Something went wrong."}}`)
	s.bareBilling("", false)

	// Only the second call fails.
	s.fake.OnRequest = func(r fakestripe.Request) {
		if strings.HasPrefix(r.Path, "/v1/subscriptions/") {
			s.fake.DropNext()
		}
	}
	s.bareBilling("4242", false)
}

//
// TestGetBillingHistory01 - the trial comes first, then each charge, newest first.
//
func TestGetBillingHistory01(t *testing.T) {
	s := newStripeTest(t)
	b := s.pay("tok_visa", "Monthly")

	s.fake.AddInvoice("", fakestripe.Invoice{Id: "in_1", Customer: b.StripeCustomer, PDF: "https://pay.stripe.com/1.pdf", PaymentIntent: "pi_1", PeriodStart: 1767268800, PeriodEnd: 1769947200})
	s.fake.AddInvoice("", fakestripe.Invoice{Id: "in_2", Customer: b.StripeCustomer, PDF: "https://pay.stripe.com/2.pdf", Charge: "ch_2", PeriodStart: 1767268800, PeriodEnd: 1769947200})
	s.fake.AddCharge("", fakestripe.Charge{Id: "ch_1", Customer: b.StripeCustomer, PaymentIntent: "pi_1", Amount: 600, Currency: "usd", Status: "succeeded", Created: 1767268800, Brand: "visa", Last4: "4242"})
	s.fake.AddCharge("", fakestripe.Charge{Id: "ch_2", Customer: b.StripeCustomer, Amount: 600, Currency: "usd", Status: "succeeded", Created: 1767355200, Brand: "amex", Last4: "8431"})
	s.fake.AddCharge("", fakestripe.Charge{Id: "ch_3", Customer: b.StripeCustomer, PaymentIntent: "pi_3", Amount: 800, AmountRefunded: 800, Currency: "usd", Status: "succeeded", Created: 1767441600, Brand: "mastercard", Last4: "4444"})
	s.fake.AddCharge("", fakestripe.Charge{Id: "ch_other", Customer: "cus_other", Amount: 900, Currency: "usd", Status: "succeeded", Created: 1767441600, Brand: "visa", Last4: "4242"})

	rows := s.history()
	period := "Subscription " + time.Unix(1767268800, 0).Format("1/2/06") + " - " + time.Unix(1769947200, 0).Format("1/2/06")

	st.Assert(t, len(rows), 4)
	st.Expect(t, strings.HasPrefix(rows[0]["transaction"].(string), "Trial Period "), true)
	st.Expect(t, rows[0]["amount"], 0.0)

	// A refund is negative.
	st.Expect(t, rows[1]["transaction"], "Charge Refund")
	st.Expect(t, rows[1]["amount"], -8.0)
	st.Expect(t, rows[1]["payment_method"], "MasterCard ending 4444")
	st.Expect(t, rows[1]["invoice_url"], "")

	// Found by the charge's own id, as for invoices from before PaymentIntents.
	st.Expect(t, rows[2]["transaction"], period)
	st.Expect(t, rows[2]["amount"], 6.0)
	st.Expect(t, rows[2]["payment_method"], "American Express ending 8431")
	st.Expect(t, rows[2]["invoice_url"], "https://pay.stripe.com/2.pdf")

	// Found by the PaymentIntent.
	st.Expect(t, rows[3]["transaction"], period)
	st.Expect(t, rows[3]["amount"], 6.0)
	st.Expect(t, rows[3]["payment_method"], "Visa ending 4242")
	st.Expect(t, rows[3]["invoice_url"], "https://pay.stripe.com/1.pdf")
}

//
// TestGetBillingHistory02 - someone who never paid has only the trial.
//
func TestGetBillingHistory02(t *testing.T) {
	s := newStripeTest(t)
	s.fake.AddCharge("", fakestripe.Charge{Id: "ch_other", Customer: "cus_other", Amount: 900, Currency: "usd", Status: "succeeded", Brand: "visa", Last4: "4242"})

	rows := s.history()
	st.Assert(t, len(rows), 1)
	st.Expect(t, rows[0]["amount"], 0.0)
}

//
// TestGetBillingHistory03 - amounts keep their cents, also for a refund.
//
func TestGetBillingHistory03(t *testing.T) {
	s := newStripeTest(t)
	b := s.pay("tok_visa", "Monthly")

	s.fake.AddCharge("", fakestripe.Charge{Id: "ch_1", Customer: b.StripeCustomer, Amount: 650, Currency: "usd", Status: "succeeded", Created: 1767268800, Brand: "visa", Last4: "4242"})
	s.fake.AddCharge("", fakestripe.Charge{Id: "ch_2", Customer: b.StripeCustomer, Amount: 1999, AmountRefunded: 1999, Currency: "usd", Status: "succeeded", Created: 1767355200, Brand: "visa", Last4: "4242"})

	rows := s.history()
	st.Assert(t, len(rows), 3)
	st.Expect(t, rows[1]["amount"], -19.99)
	st.Expect(t, rows[2]["amount"], 6.5)
}

//
// TestGetBillingHistory04 - a charge is listed whatever is missing from it or from its invoice.
//
func TestGetBillingHistory04(t *testing.T) {
	s := newStripeTest(t)
	b := s.pay("tok_visa", "Monthly")

	s.fake.AddInvoice("", fakestripe.Invoice{Id: "in_2", Customer: b.StripeCustomer, PDF: "https://pay.stripe.com/2.pdf", PaymentIntent: "pi_2", NoLines: true})
	s.fake.AddInvoice("", fakestripe.Invoice{Id: "in_unpaid", Customer: b.StripeCustomer, PDF: "https://pay.stripe.com/3.pdf"})
	s.fake.AddCharge("", fakestripe.Charge{Id: "ch_1", Customer: b.StripeCustomer, Amount: 600, Currency: "usd", Status: "succeeded", Created: 1767268800})
	s.fake.AddCharge("", fakestripe.Charge{Id: "ch_2", Customer: b.StripeCustomer, PaymentIntent: "pi_2", Amount: 600, Currency: "usd", Status: "succeeded", Created: 1767355200, Brand: "visa", Last4: "4242"})

	rows := s.history()
	st.Assert(t, len(rows), 3)
	st.Expect(t, rows[1]["transaction"], "Charge")
	st.Expect(t, rows[1]["invoice_url"], "https://pay.stripe.com/2.pdf")
	st.Expect(t, rows[2]["transaction"], "Charge")
	st.Expect(t, rows[2]["payment_method"], "")
	st.Expect(t, rows[2]["invoice_url"], "")
}

//
// TestGetBillingHistory05 - all pages of charges are read, and a page that fails is an error, not a shorter list.
//
func TestGetBillingHistory05(t *testing.T) {
	s := newStripeTest(t)
	b := s.pay("tok_visa", "Monthly")

	for i := 0; i < 205; i++ {
		s.fake.AddCharge("", fakestripe.Charge{Id: fmt.Sprintf("ch_%d", i), Customer: b.StripeCustomer, Amount: 600, Currency: "usd", Status: "succeeded", Created: 1767268800 + int64(i), Brand: "visa", Last4: "4242"})
	}

	st.Expect(t, len(s.history()), 206)
	st.Expect(t, len(s.fake.Sent("GET", "/v1/charges")), 3)

	s.fake.OnRequest = func(r fakestripe.Request) {
		if r.Path == "/v1/charges" && r.Form.Has("starting_after") {
			s.fake.DropNext()
		}
	}

	w := s.call("GET", "/account/billing-history", "")
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Account not found (001)."}`)
}

//
// TestGetBillingHistory06 - without the invoices the charges are still worth showing.
//
func TestGetBillingHistory06(t *testing.T) {
	s := newStripeTest(t)
	b := s.pay("tok_visa", "Monthly")
	s.fake.AddCharge("", fakestripe.Charge{Id: "ch_1", Customer: b.StripeCustomer, Amount: 600, Currency: "usd", Status: "succeeded", Brand: "visa", Last4: "4242"})
	s.fake.OnRequest = func(r fakestripe.Request) {
		if r.Path == "/v1/invoices" {
			s.fake.DropNext()
		}
	}

	rows := s.history()
	st.Assert(t, len(rows), 2)
	st.Expect(t, rows[1]["transaction"], "Charge")
}

//
// TestDeleteAccount03 - deleting the account deletes the customer at Stripe, which ends the subscription.
//
func TestDeleteAccount03(t *testing.T) {
	s := newStripeTest(t)
	b := s.pay("tok_visa", "Monthly")

	w := s.call("POST", "/account/delete", "")

	st.Expect(t, w.Code, 200)
	st.Expect(t, len(s.fake.Sent("DELETE", "/v1/customers/"+b.StripeCustomer)), 1)

	customer, err := stripe.GetCustomer(b.StripeCustomer)
	st.Expect(t, err, nil)
	st.Expect(t, customer.Deleted, true)
}

//
// TestUpdateAccountAppleInApp01 will set an account paid or not paid via Apple In-App
//
func TestUpdateAccountAppleInApp01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user := test.GetRandomUser(33)
	db.Save(&user)

	billing1 := test.GetRandomBilling(5, 33)
	billing1.StripeCustomer = ""
	db.Save(&billing1)
	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user.Id
	account1.BillingId = 5
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user.Id})

	account2 := test.GetRandomAccount(34)
	account2.OwnerId = user.Id
	db.Save(&account2)
	db.Save(&models.AcctToUsers{AccountId: account2.Id, UserId: user.Id})

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/account/apple-in-app", bytes.NewBuffer([]byte(`{ "plan": "Monthly", "active": "yes" }`)))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(user.Id))
	})
	r.POST("/api/v3/33/account/apple-in-app", c.UpdateAccountAppleInApp)
	r.ServeHTTP(w, req)

	// Check database
	a := models.Billing{}
	db.New().Find(&a, 5)

	// Test results.
	st.Expect(t, w.Code, 204)
	st.Expect(t, a.Id, uint(5))
	st.Expect(t, a.PaymentProcessor, "Apple In-App")
	st.Expect(t, a.Subscription, "Monthly")
	st.Expect(t, len(a.StripeCustomer) == 0, true)
	st.Expect(t, len(a.StripeSubscription) == 0, true)
	st.Expect(t, a.Status, "Active")
}

//
// starAccountRequest sends a star request for account 33 as the given user and returns the response.
//
func starAccountRequest(c *Controller, userId uint, body string) *httptest.ResponseRecorder {
	req, _ := http.NewRequest("PUT", "/api/v3/33/account/star", bytes.NewBuffer([]byte(body)))

	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(userId))
	})
	r.PUT("/api/v3/33/account/star", c.StarAccount)
	r.ServeHTTP(w, req)

	return w
}

//
// TestStarAccount01 - a member who is not the owner turns the star on, and only that account changes.
//
func TestStarAccount01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	owner := test.GetRandomUser(33)
	db.Save(&owner)

	member := test.GetRandomUser(33)
	db.Save(&member)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = owner.Id
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: owner.Id})
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: member.Id})

	account2 := test.GetRandomAccount(34)
	account2.OwnerId = owner.Id
	db.Save(&account2)
	db.Save(&models.AcctToUsers{AccountId: account2.Id, UserId: owner.Id})

	// Run the request.
	w := starAccountRequest(c, member.Id, `{ "starred": true }`)

	// Grab result and convert to strut
	result := models.Account{}
	err := json.Unmarshal([]byte(w.Body.String()), &result)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, w.Code, 200)
	st.Expect(t, result.Id, uint(33))
	st.Expect(t, result.Starred, true)
	st.Expect(t, result.Name, account1.Name)
	st.Expect(t, result.OwnerId, owner.Id)

	// Check database
	a := models.Account{}
	db.New().Find(&a, 33)
	st.Expect(t, a.Starred, true)
	st.Expect(t, a.Name, account1.Name)
	st.Expect(t, a.Currency, account1.Currency)

	b := models.Account{}
	db.New().Find(&b, 34)
	st.Expect(t, b.Starred, false)
}

//
// TestStarAccount02 - turn the star off, and the answer of the account says so.
//
func TestStarAccount02(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user := test.GetRandomUser(33)
	db.Save(&user)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user.Id
	account1.Starred = true
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user.Id})

	// The star is stored before the request.
	before := models.Account{}
	db.New().Find(&before, 33)
	st.Expect(t, before.Starred, true)

	// Run the request.
	w := starAccountRequest(c, user.Id, `{ "starred": false }`)

	// Grab result and convert to strut
	result := models.Account{}
	err := json.Unmarshal([]byte(w.Body.String()), &result)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, w.Code, 200)
	st.Expect(t, result.Id, uint(33))
	st.Expect(t, result.Starred, false)

	// Check database
	a := models.Account{}
	db.New().Find(&a, 33)
	st.Expect(t, a.Starred, false)
	st.Expect(t, a.Name, account1.Name)

	// The account lists of the user carry the star too.
	starAccountRequest(c, user.Id, `{ "starred": true }`)
	u, err := db.GetUserById(user.Id)
	st.Expect(t, err, nil)
	st.Expect(t, len(u.Accounts), 1)
	st.Expect(t, u.Accounts[0].Starred, true)
}

//
// TestStarAccount03 - a body without a true or false value is refused and the star stays as it was.
//
func TestStarAccount03(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Setup test data
	user := test.GetRandomUser(33)
	db.Save(&user)

	account1 := test.GetRandomAccount(33)
	account1.OwnerId = user.Id
	account1.Starred = true
	db.Save(&account1)
	db.Save(&models.AcctToUsers{AccountId: account1.Id, UserId: user.Id})

	// Run the requests.
	for _, body := range []string{``, `{}`, `{ "starred": "yes" }`, `{ "starred": 1 }`, `{ "starred": null }`, `not json`} {
		w := starAccountRequest(c, user.Id, body)

		st.Expect(t, w.Code, 400)
		st.Expect(t, w.Body.String(), `{"errors":{"starred":"The starred field must be true or false."}}`)

		a := models.Account{}
		db.New().Find(&a, 33)
		st.Expect(t, a.Starred, true)
	}
}

//
// TestStarAccount04 - an account that is not in the database gives an error.
//
func TestStarAccount04(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Run the request.
	w := starAccountRequest(c, 1, `{ "starred": true }`)

	// Test results
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Account not found."}`)
}

//
// TestUpdateAccount07 - handing the business over changes both records, and the old owner stays as an admin.
//
func TestUpdateAccount07(t *testing.T) {
	s := newRoleTest(t)
	s.setRates(s.owner, 12500, 0)

	// update sends the business with a new name and the given owner.
	update := func(user models.User, name string, owner models.User) *httptest.ResponseRecorder {
		return s.call(user, "PUT", "/33/account", fmt.Sprintf(`{"name":"%s","locale":"de-DE","currency":"EUR","owner_id":%d}`, name, owner.Id))
	}

	// expectOwner checks that both records name the same owner.
	expectOwner := func(name string, owner models.User, other models.User) {
		account, err := s.db.GetAccountById(33)
		st.Expect(t, err, nil)
		st.Expect(t, account.Name, name)
		st.Expect(t, account.OwnerId, owner.Id)

		role, err := s.db.GetMemberRole(33, owner.Id)
		st.Expect(t, err, nil)
		st.Expect(t, role, models.RoleOwner)

		role, err = s.db.GetMemberRole(33, other.Id)
		st.Expect(t, err, nil)
		st.Expect(t, role, models.RoleAdmin)
	}

	// Without a new owner only the business changes.
	st.Expect(t, update(s.owner, "First", s.owner).Code, 200)
	expectOwner("First", s.owner, s.admin)

	// When the hand-over fails, the name does not change either.
	st.Assert(t, s.db.New().Exec("CREATE TRIGGER stop BEFORE UPDATE ON account_members BEGIN SELECT RAISE(ABORT, 'stop'); END").Error, nil)
	st.Expect(t, update(s.owner, "Second", s.admin).Code, 500)
	expectOwner("First", s.owner, s.admin)
	st.Assert(t, s.db.New().Exec("DROP TRIGGER stop").Error, nil)

	w := update(s.owner, "Third", s.admin)
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), "owner_id").Uint(), uint64(s.admin.Id))
	st.Expect(t, gjson.Get(w.Body.String(), "currency").String(), "EUR")
	st.Expect(t, gjson.Get(w.Body.String(), "locale").String(), "de-DE")
	expectOwner("Third", s.admin, s.owner)

	member, err := s.db.GetAccountMember(33, s.owner.Id)
	st.Expect(t, err, nil)
	st.Expect(t, member.DefaultRateCents, int64(12500))

	// The old owner can now be removed, and then cannot become the owner again.
	st.Expect(t, update(s.owner, "Fourth", s.owner).Body.String(), ownerOnlyReply)
	st.Expect(t, s.call(s.admin, "DELETE", fmt.Sprintf("/33/users/%d", s.owner.Id), "").Code, 204)
	st.Expect(t, update(s.admin, "Fifth", s.owner).Body.String(), `{"errors":{"owner_id":"Invalid owner_id was posted."}}`)
}

//
// TestNewAccount02 - an admin who adds a business owns it, and stays an admin of the first one.
//
func TestNewAccount02(t *testing.T) {
	s := newRoleTest(t)

	w := s.call(s.admin, "POST", "/33/account/new", `{"name":"Second Studio"}`)
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), "owner_id").Uint(), uint64(s.admin.Id))

	id := uint(gjson.Get(w.Body.String(), "id").Uint())
	member, err := s.db.GetAccountMember(id, s.admin.Id)
	st.Expect(t, err, nil)
	st.Expect(t, member.Role, models.RoleOwner)
	st.Expect(t, s.call(s.admin, "GET", fmt.Sprintf("/%d/ping", id), "").Code, 200)

	member, err = s.db.GetAccountMember(33, s.admin.Id)
	st.Expect(t, err, nil)
	st.Expect(t, member.Role, models.RoleAdmin)
}

//
// TestNewAccount03 - when its owner cannot be let in, there is no new business either.
//
func TestNewAccount03(t *testing.T) {
	s := newRoleTest(t)
	st.Assert(t, s.db.New().Exec("CREATE TRIGGER stop BEFORE INSERT ON account_members BEGIN SELECT RAISE(ABORT, 'stop'); END").Error, nil)

	st.Expect(t, s.call(s.owner, "POST", "/33/account/new", `{"name":"Second Studio"}`).Code, 500)

	count := 0
	st.Expect(t, s.db.New().Model(&models.Account{}).Count(&count).Error, nil)
	st.Expect(t, count, 1)
}

//
// TestNewAccount04 - a new business starts with six tasks.
//
func TestNewAccount04(t *testing.T) {
	s := newRoleTest(t)

	w := s.call(s.owner, "POST", "/33/account/new", `{"name":"Second Studio"}`)
	st.Expect(t, w.Code, 200)
	s.expectFirstTasks(uint(gjson.Get(w.Body.String(), "id").Uint()))
}

//
// TestClearAccount03 - a business that is cleared starts with six tasks again, and keeps none of its own. Other
// businesses keep theirs. A fault with the tasks does not stop the clearing.
//
func TestClearAccount03(t *testing.T) {
	s := newRoleTest(t)
	s.business(34, s.owner)
	st.Assert(t, s.db.LoadDefaultTasks(33), nil)
	s.addTask(`{"name":"Gardening"}`)
	st.Expect(t, s.call(s.owner, "POST", "/34/tasks", `{"name":"Photography"}`).Code, 201)

	st.Expect(t, s.call(s.owner, "POST", "/33/account/clear", "").Code, 204)
	s.expectFirstTasks(33)
	st.Expect(t, s.taskList(s.owner, 34, "status=all"), "Photography")

	st.Assert(t, s.db.New().Exec("CREATE TRIGGER stop BEFORE INSERT ON tasks BEGIN SELECT RAISE(ABORT, 'stop'); END").Error, nil)
	st.Expect(t, s.call(s.owner, "POST", "/33/account/clear", "").Code, 204)
	st.Expect(t, s.taskList(s.owner, 33, "status=all"), "")
}

// handingOverDB is a database in which another request hands the business over while this one is being checked.
type handingOverDB struct {
	models.Datastore
	newOwnerId uint
}

//
// ValidateOwnerId runs between the moment the business is read and the moment it is saved.
//
func (h *handingOverDB) ValidateOwnerId(acct models.Account, accountId uint, objId uint, action string) error {
	if err := h.Datastore.TransferOwnership(accountId, h.newOwnerId); err != nil {
		return err
	}

	return h.Datastore.ValidateOwnerId(acct, accountId, objId, action)
}

//
// TestUpdateAccount08 - saving the name does not bring back the owner of a moment ago.
//
func TestUpdateAccount08(t *testing.T) {
	s := newRoleTest(t)
	c := &Controller{}
	c.SetDB(&handingOverDB{Datastore: s.db, newOwnerId: s.admin.Id})

	r := gin.New()
	r.Use(func(g *gin.Context) {
		g.Set("accountId", 33)
		g.Set("userId", int(s.owner.Id))
	})
	r.PUT("/account", c.UpdateAccount)

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("PUT", "/account", strings.NewReader(fmt.Sprintf(`{"name":"Renamed","locale":"en-US","currency":"USD","owner_id":%d}`, s.owner.Id)))
	r.ServeHTTP(w, req)
	st.Expect(t, w.Code, 200)

	account, err := s.db.GetAccountById(33)
	st.Expect(t, err, nil)
	st.Expect(t, account.Name, "Renamed")
	st.Expect(t, account.OwnerId, s.admin.Id)

	role, err := s.db.GetMemberRole(33, s.admin.Id)
	st.Expect(t, err, nil)
	st.Expect(t, role, models.RoleOwner)
}

//
// TestUpdateAccount09 - saving the account leaves the business profile alone, and its reply has none of it.
//
func TestUpdateAccount09(t *testing.T) {
	s := newRoleTest(t)
	st.Assert(t, s.call(s.owner, "PUT", "/33/business-profile", fullProfile).Code, 200)
	_, err := s.db.SetBusinessLogo(33, 77)
	st.Assert(t, err, nil)
	before := s.account()

	w := s.call(s.owner, "PUT", "/33/account", fmt.Sprintf(`{"name":"Renamed","locale":"de-DE","currency":"EUR","owner_id":%d,"tax_id":"x","time_zone":"UTC"}`, s.owner.Id))
	st.Expect(t, w.Code, 200)
	st.Expect(t, w.Body.String(), fmt.Sprintf(`{"id":33,"owner_id":%d,"name":"Renamed","locale":"de-DE","currency":"EUR","starred":false}`, s.owner.Id))

	after := s.account()
	st.Expect(t, after.Name, "Renamed")
	before.Name, before.Locale, before.Currency = after.Name, after.Locale, after.Currency
	before.UpdatedAt = after.UpdatedAt
	st.Expect(t, after, before)
}

//
// TestClearAccount04 - clearing the books deletes the file of the logo, so the profile forgets it and keeps the rest.
//
func TestClearAccount04(t *testing.T) {
	s := newRoleTest(t)
	newFakeStore(t)
	st.Assert(t, s.call(s.owner, "PUT", "/33/business-profile", fullProfile).Code, 200)
	st.Assert(t, s.upload(s.owner, "logo.png", picture(t, "png", 40, 10)).Code, 200)

	st.Expect(t, s.call(s.owner, "POST", "/33/account/clear", "").Code, 204)

	account := s.account()
	st.Expect(t, account.LogoFileId, uint(0))
	st.Expect(t, account.TaxId, "EIN 12-3456789")
	st.Expect(t, account.TimeZone, "America/Denver")
}

/* End File */
