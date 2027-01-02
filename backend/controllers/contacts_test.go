//
// Date: 2019-01-13
// Author: Spicer Matthews (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Last Modified: 2019-01-13
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/library/files"
	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
)

//
// TestGetContacts01 Test get contacts 01
//
func TestGetContacts01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Test labels. -- First 2 are to make sure we don't get them as they are not our account.
	db.Save(&models.Contact{AccountId: 34, Name: "Apple Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 34, Name: "Matthews Etc. LLC", FirstName: "Spicer", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Jane", LastName: "Wells"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Mike", LastName: "Rosso"})
	db.Save(&models.Contact{AccountId: 33, Name: "Zoo Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 33, Name: "Abc Inc.", FirstName: "Katie", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "Dope Dealer, LLC", FirstName: "", LastName: ""})

	// Setup request
	req, _ := http.NewRequest("GET", "/api/v3/33/contacts", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", uint(109))
	})
	r.GET("/api/v3/:account/contacts", c.GetContacts)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	results := []models.Contact{}
	err := json.Unmarshal([]byte(w.Body.String()), &results)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, results[0].Id, uint(3))
	st.Expect(t, results[1].Id, uint(4))
	st.Expect(t, results[2].Id, uint(6))
	st.Expect(t, results[3].Id, uint(7))
	st.Expect(t, results[4].Id, uint(5))
	st.Expect(t, results[0].Name, "")
	st.Expect(t, results[1].Name, "")
	st.Expect(t, results[2].Name, "Abc Inc.")
	st.Expect(t, results[3].Name, "Dope Dealer, LLC")
	st.Expect(t, results[4].Name, "Zoo Inc.")
	st.Expect(t, true, strings.Contains(results[4].AvatarUrl, "accounts/33/avatars/5.png"))
}

//
// TestGetContacts02 Test get contacts 02
//
func TestGetContacts02(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Test labels. -- First 2 are to make sure we don't get them as they are not our account.
	db.Save(&models.Contact{AccountId: 34, Name: "Apple Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 34, Name: "Matthews Etc. LLC", FirstName: "Spicer", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Jane", LastName: "Wells"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Mike", LastName: "Rosso"})
	db.Save(&models.Contact{AccountId: 33, Name: "Zoo Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 33, Name: "Abc Inc.", FirstName: "Katie", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "Dope Dealer, LLC", FirstName: "", LastName: ""})

	// Setup request
	req, _ := http.NewRequest("GET", "/api/v3/33/contacts?sort=desc", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", uint(109))
	})
	r.GET("/api/v3/:account/contacts", c.GetContacts)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	results := []models.Contact{}
	err := json.Unmarshal([]byte(w.Body.String()), &results)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, results[0].Id, uint(5))
	st.Expect(t, results[1].Id, uint(7))
	st.Expect(t, results[2].Id, uint(6))
	st.Expect(t, results[3].Id, uint(3))
	st.Expect(t, results[4].Id, uint(4))
	st.Expect(t, results[0].Name, "Zoo Inc.")
	st.Expect(t, results[1].Name, "Dope Dealer, LLC")
	st.Expect(t, results[2].Name, "Abc Inc.")
	st.Expect(t, results[3].Name, "")
	st.Expect(t, results[4].Name, "")
}

//
// TestGetContacts03 Test get contacts 02 - Test search
//
func TestGetContacts03(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Test labels. -- First 2 are to make sure we don't get them as they are not our account.
	db.Save(&models.Contact{AccountId: 34, Name: "Apple Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 34, Name: "Matthews Etc. LLC", FirstName: "Spicer", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Jane", LastName: "Wells"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Mike", LastName: "Rosso"})
	db.Save(&models.Contact{AccountId: 33, Name: "Zoo Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 33, Name: "Abc Inc.", FirstName: "Katie", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "Dope Dealer, LLC", FirstName: "", LastName: ""})

	// Setup request
	req, _ := http.NewRequest("GET", "/api/v3/33/contacts?search=inc", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", uint(109))
	})
	r.GET("/api/v3/:account/contacts", c.GetContacts)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	results := []models.Contact{}
	err := json.Unmarshal([]byte(w.Body.String()), &results)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, len(results), 2)
	st.Expect(t, results[0].Name, "Abc Inc.")
	st.Expect(t, results[1].Name, "Zoo Inc.")
}

//
// TestGetContacts04 Test get contacts 04 - Test search, no results
//
func TestGetContacts04(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Test labels. -- First 2 are to make sure we don't get them as they are not our account.
	db.Save(&models.Contact{AccountId: 34, Name: "Apple Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 34, Name: "Matthews Etc. LLC", FirstName: "Spicer", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Jane", LastName: "Wells"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Mike", LastName: "Rosso"})
	db.Save(&models.Contact{AccountId: 33, Name: "Zoo Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 33, Name: "Abc Inc.", FirstName: "Katie", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "Dope Dealer, LLC", FirstName: "", LastName: ""})

	// Setup request
	req, _ := http.NewRequest("GET", "/api/v3/33/contacts?search=jsjsjjs", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", uint(109))
	})
	r.GET("/api/v3/:account/contacts", c.GetContacts)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	results := []models.Contact{}
	err := json.Unmarshal([]byte(w.Body.String()), &results)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, len(results), 0)
}

//
// TestGetContact01 Test get contacts 01
//
func TestGetContact01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// The figures of a client are in the currency and the time zone of the business.
	account := test.GetRandomAccount(33)
	db.Save(&account)

	// Test contacts. -- First 2 are to make sure we don't get them as they are not our account.
	db.Save(&models.Contact{AccountId: 34, Name: "Apple Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 34, Name: "Matthews Etc. LLC", FirstName: "Spicer", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Jane", LastName: "Wells"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Mike", LastName: "Rosso", Email: "spicer@cloudmanic.com"})
	db.Save(&models.Contact{AccountId: 33, Name: "Zoo Inc.", FirstName: "", LastName: "", Email: "spicer@cloudmanic.com"})
	db.Save(&models.Contact{AccountId: 33, Name: "Abc Inc.", FirstName: "Katie", LastName: "Matthews", Email: "booo@cloudmanic.com"})
	db.Save(&models.Contact{AccountId: 33, Name: "Dope Dealer, LLC", FirstName: "", LastName: ""})

	// Setup request
	req, _ := http.NewRequest("GET", "/api/v3/33/contacts/4", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", uint(109))
	})
	r.GET("/api/v3/:account/contacts/:id", c.GetContact)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	result := models.Contact{}
	err := json.Unmarshal([]byte(w.Body.String()), &result)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, result.Id, uint(4))
	st.Expect(t, result.FirstName, "Mike")
	st.Expect(t, result.LastName, "Rosso")
	st.Expect(t, true, strings.Contains(result.AvatarUrl, "accounts/33/avatars/4.png"))

	// Skip AWS-specific tests during test environment
	if len(os.Getenv("AWS_CLOUDFRONT_PRIVATE_SIGN_KEY")) > 0 && flag.Lookup("test.v") == nil {
		// From files_test.go
		err := downloadFile("/tmp/4.jpg", result.AvatarUrl)
		st.Expect(t, err, nil)
		st.Expect(t, "449669b9704e1d73894b13a882606bd2", files.Md5("/tmp/4.jpg"))

		// Remove test file
		err = os.Remove("/tmp/4.jpg")
		st.Expect(t, err, nil)
	}
}

//
// Test create Contact 01
//
func TestCreateContact01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// The figures of a client are in the currency and the time zone of the business.
	account := test.GetRandomAccount(33)
	db.Save(&account)

	// Post data
	post := models.Contact{Name: "Contact #1"}

	// Get JSON
	postStr, _ := json.Marshal(post)

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/contacts", bytes.NewBuffer(postStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", 109)
	})
	r.POST("/api/v3/33/contacts", c.CreateContact)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	result := models.Contact{}
	err := json.Unmarshal([]byte(w.Body.String()), &result)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, w.Code, 201)
	st.Expect(t, result.Name, "Contact #1")
	st.Expect(t, result.FirstName, "")
	st.Expect(t, result.LastName, "")
	st.Expect(t, true, strings.Contains(result.AvatarUrl, "accounts/33/avatars/1.png"))

	// Double check the db.
	contact := models.Contact{}
	db.First(&contact, 1)
	st.Expect(t, contact.Id, uint(1))
	st.Expect(t, contact.Name, "Contact #1")
	st.Expect(t, contact.FirstName, "")
	st.Expect(t, contact.LastName, "")
	st.Expect(t, contact.Avatar, "accounts/33/avatars/1.png")
}

//
// Test create Contact 02 - Duplicate Name
//
func TestCreateContact02(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Create test contact to conflict with
	db.Save(&models.Contact{AccountId: 33, Name: "Contact #1"})

	// Post data
	post := models.Contact{Name: "Contact #1"}

	// Get JSON
	postStr, _ := json.Marshal(post)

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/contacts", bytes.NewBuffer(postStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", 109)
	})
	r.POST("/api/v3/33/contacts", c.CreateContact)
	r.ServeHTTP(w, req)

	// Test results
	st.Expect(t, w.Code, 400)
	st.Expect(t, gjson.Get(w.Body.String(), "errors.name").String(), "Contact name is already in use.")
}

//
// Test create Contact 03 - Duplicate First / Last
//
func TestCreateContact03(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Create test contact to conflict with
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Jane", LastName: "Wells"})

	// Post data
	post := models.Contact{FirstName: "Jane", LastName: "Wells"}

	// Get JSON
	postStr, _ := json.Marshal(post)

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/contacts", bytes.NewBuffer(postStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", 109)
	})
	r.POST("/api/v3/33/contacts", c.CreateContact)
	r.ServeHTTP(w, req)

	// Test results
	st.Expect(t, w.Code, 400)
	st.Expect(t, gjson.Get(w.Body.String(), "errors.name").String(), "Contact first and last name is already in use.")
}

//
// Test create Contact 04 - Add first / last (with spaces)
//
func TestCreateContact04(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// The figures of a client are in the currency and the time zone of the business.
	account := test.GetRandomAccount(33)
	db.Save(&account)

	// Post data
	post := models.Contact{FirstName: " Jane ", LastName: "   Wells "}

	// Get JSON
	postStr, _ := json.Marshal(post)

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/contacts", bytes.NewBuffer(postStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", 109)
	})
	r.POST("/api/v3/33/contacts", c.CreateContact)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	result := models.Contact{}
	err := json.Unmarshal([]byte(w.Body.String()), &result)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, w.Code, 201)
	st.Expect(t, result.Name, "")
	st.Expect(t, result.FirstName, "Jane")
	st.Expect(t, result.LastName, "Wells")

	// Double check the db.
	contact := models.Contact{}
	db.First(&contact, 1)
	st.Expect(t, contact.Id, uint(1))
	st.Expect(t, contact.Name, "")
	st.Expect(t, contact.FirstName, "Jane")
	st.Expect(t, contact.LastName, "Wells")
}

//
// Test create Contact 05 - Full object test
//
func TestCreateContact05(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// The figures of a client are in the currency and the time zone of the business.
	account := test.GetRandomAccount(33)
	db.Save(&account)

	// Post data
	post := models.Contact{
		Name:          "ABC Inc.",
		FirstName:     "Jane",
		LastName:      "Wells",
		Address:       "123 West Main Street",
		City:          "Newberg",
		State:         "OR",
		Zip:           "13601",
		Phone:         "543-876-9872",
		Fax:           "777-888-666",
		Website:       "https://google.com",
		AccountNumber: "1234abc",
		Email:         "jane@gmail.com",
		Twitter:       "@spicermatthews",
		Facebook:      "http://www.facebook.com/user-profile",
		Linkedin:      "http://www.linkedin.com/your-profile",
		Country:       "United States",
	}

	// Get JSON
	postStr, _ := json.Marshal(post)

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/contacts", bytes.NewBuffer(postStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", 109)
	})
	r.POST("/api/v3/33/contacts", c.CreateContact)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	result := models.Contact{}
	err := json.Unmarshal([]byte(w.Body.String()), &result)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, w.Code, 201)
	st.Expect(t, result.Name, "ABC Inc.")
	st.Expect(t, result.FirstName, "Jane")
	st.Expect(t, result.LastName, "Wells")
	st.Expect(t, result.Address, "123 West Main Street")
	st.Expect(t, result.City, "Newberg")
	st.Expect(t, result.State, "OR")
	st.Expect(t, result.Zip, "13601")
	st.Expect(t, result.Country, "United States")
	st.Expect(t, result.Phone, "543-876-9872")
	st.Expect(t, result.Fax, "777-888-666")
	st.Expect(t, result.Website, "https://google.com")
	st.Expect(t, result.AccountNumber, "1234abc")
	st.Expect(t, result.Email, "jane@gmail.com")
	st.Expect(t, result.Twitter, "@spicermatthews")
	st.Expect(t, result.Facebook, "http://www.facebook.com/user-profile")
	st.Expect(t, result.Linkedin, "http://www.linkedin.com/your-profile")

	// Double check the db.
	contact := models.Contact{}
	db.First(&contact, 1)
	st.Expect(t, contact.Id, uint(1))
	st.Expect(t, contact.Name, "ABC Inc.")
	st.Expect(t, contact.FirstName, "Jane")
	st.Expect(t, contact.LastName, "Wells")
	st.Expect(t, contact.Address, "123 West Main Street")
	st.Expect(t, contact.City, "Newberg")
	st.Expect(t, contact.State, "OR")
	st.Expect(t, contact.Zip, "13601")
	st.Expect(t, contact.Country, "United States")
	st.Expect(t, contact.Phone, "543-876-9872")
	st.Expect(t, contact.Fax, "777-888-666")
	st.Expect(t, contact.Website, "https://google.com")
	st.Expect(t, contact.AccountNumber, "1234abc")
	st.Expect(t, contact.Email, "jane@gmail.com")
	st.Expect(t, contact.Twitter, "@spicermatthews")
	st.Expect(t, contact.Facebook, "http://www.facebook.com/user-profile")
	st.Expect(t, contact.Linkedin, "http://www.linkedin.com/your-profile")
}

//
// Test create Contact 06 - Empty fields
//
func TestCreateContact06(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Post data
	post := models.Contact{Name: "", FirstName: "", LastName: ""}

	// Get JSON
	postStr, _ := json.Marshal(post)

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/contacts", bytes.NewBuffer(postStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", 109)
	})
	r.POST("/api/v3/33/contacts", c.CreateContact)
	r.ServeHTTP(w, req)

	// Test results
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"errors":{"name":"A company name or contact first and last name is required."}}`)
}

//
// TestUpdateContact01 - Test update contact 01
//
func TestUpdateContact01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// The figures of a client are in the currency and the time zone of the business.
	account := test.GetRandomAccount(33)
	db.Save(&account)

	// Test contacts. -- First 2 are to make sure we don't get them as they are not our account.
	db.Save(&models.Contact{AccountId: 34, Name: "Apple Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 34, Name: "Matthews Etc. LLC", FirstName: "Spicer", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Jane", LastName: "Wells"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Mike", LastName: "Rosso"})
	db.Save(&models.Contact{AccountId: 33, Name: "Zoo Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 33, Name: "Abc Inc.", FirstName: "Katie", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "Dope Dealer, LLC", FirstName: "", LastName: ""})

	// Put data
	conPut := models.Contact{Name: "Wells Holdings, LLC", FirstName: "Jane", LastName: "Wells"}

	// Get JSON
	putStr, _ := json.Marshal(conPut)

	// Setup request
	req, _ := http.NewRequest("PUT", "/api/v3/33/contacts/3", bytes.NewBuffer(putStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", 109)
	})
	r.PUT("/api/v3/:account/contacts/:id", c.UpdateContact)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	result := models.Contact{}
	err := json.Unmarshal([]byte(w.Body.String()), &result)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, w.Code, 200)
	st.Expect(t, result.Name, "Wells Holdings, LLC")
	st.Expect(t, result.FirstName, "Jane")
	st.Expect(t, result.LastName, "Wells")

	// Double check the db.
	con := models.Contact{}
	db.First(&con, 3)
	st.Expect(t, con.Id, uint(3))
	st.Expect(t, con.Name, "Wells Holdings, LLC")
	st.Expect(t, con.FirstName, "Jane")
	st.Expect(t, con.LastName, "Wells")
}

//
// TestUpdateContact02 - Test update contact 02
//
func TestUpdateContact02(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Test contacts. -- First 2 are to make sure we don't get them as they are not our account.
	db.Save(&models.Contact{AccountId: 34, Name: "Apple Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 34, Name: "Matthews Etc. LLC", FirstName: "Spicer", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Jane", LastName: "Wells"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Mike", LastName: "Rosso"})
	db.Save(&models.Contact{AccountId: 33, Name: "Zoo Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 33, Name: "Abc Inc.", FirstName: "Katie", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "Dope Dealer, LLC", FirstName: "", LastName: ""})

	// Put data
	conPut := models.Contact{Name: "Abc Inc.", FirstName: "Katie", LastName: "Matthews"}

	// Get JSON
	putStr, _ := json.Marshal(conPut)

	// Setup request
	req, _ := http.NewRequest("PUT", "/api/v3/33/contacts/3", bytes.NewBuffer(putStr))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", 109)
	})
	r.PUT("/api/v3/:account/contacts/:id", c.UpdateContact)
	r.ServeHTTP(w, req)

	// Test results
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"errors":{"name":"Contact company name, first, and last name is already in use."}}`)
}

//
// TestDeleteContact01 - Test delete Contact 01
//
func TestDeleteContact01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Test contacts. -- First 2 are to make sure we don't get them as they are not our account.
	db.Save(&models.Contact{AccountId: 34, Name: "Apple Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 34, Name: "Matthews Etc. LLC", FirstName: "Spicer", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Jane", LastName: "Wells"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Mike", LastName: "Rosso"})
	db.Save(&models.Contact{AccountId: 33, Name: "Zoo Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 33, Name: "Abc Inc.", FirstName: "Katie", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "Dope Dealer, LLC", FirstName: "", LastName: ""})

	// Make sure our delete record is in the DB
	con1 := models.Contact{}
	db.Find(&con1, 5)
	st.Expect(t, con1.Id, uint(5))

	// Setup request
	req, _ := http.NewRequest("DELETE", "/api/v3/33/contacts/5", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", 109)
	})
	r.DELETE("/api/v3/:account/contacts/:id", c.DeleteContact)
	r.ServeHTTP(w, req)

	// Test results
	st.Expect(t, w.Code, 204)

	// Double check the db.
	cons := []models.Contact{}
	db.Find(&cons)
	st.Expect(t, len(cons), 6)
	st.Expect(t, cons[3].Id, uint(4))
	st.Expect(t, cons[3].Name, "")
	st.Expect(t, cons[4].Id, uint(6))
	st.Expect(t, cons[4].Name, "Abc Inc.")
	st.Expect(t, cons[5].Id, uint(7))
	st.Expect(t, cons[5].Name, "Dope Dealer, LLC")

	// More double check
	con := models.Contact{}
	db.Find(&con, 5)
	st.Expect(t, con.Id, uint(0))
}

//
// TestDeleteContact02 - Already part of a ledger.
//
func TestDeleteContact02(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Test contacts. -- First 2 are to make sure we don't get them as they are not our account.
	db.Save(&models.Contact{AccountId: 34, Name: "Apple Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 34, Name: "Matthews Etc. LLC", FirstName: "Spicer", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Jane", LastName: "Wells"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Mike", LastName: "Rosso"})
	db.Save(&models.Contact{AccountId: 33, Name: "Zoo Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 33, Name: "Abc Inc.", FirstName: "Katie", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "Dope Dealer, LLC", FirstName: "", LastName: ""})

	// Create test ledger
	db.Save(&models.Ledger{AccountId: 33, ContactId: 5})

	// Setup request
	req, _ := http.NewRequest("DELETE", "/api/v3/33/contacts/5", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", 109)
	})
	r.DELETE("/api/v3/:account/contacts/:id", c.DeleteContact)
	r.ServeHTTP(w, req)

	// Test results
	st.Expect(t, w.Code, 400)
	st.Expect(t, gjson.Get(w.Body.String(), "error").String(), "Can not delete contact. It is in use by a ledger entry.")
}

//
// TestDeleteContact03 - Failed account
//
func TestDeleteContact03(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Test contacts. -- First 2 are to make sure we don't get them as they are not our account.
	db.Save(&models.Contact{AccountId: 34, Name: "Apple Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 34, Name: "Matthews Etc. LLC", FirstName: "Spicer", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Jane", LastName: "Wells"})
	db.Save(&models.Contact{AccountId: 33, Name: "", FirstName: "Mike", LastName: "Rosso"})
	db.Save(&models.Contact{AccountId: 33, Name: "Zoo Inc.", FirstName: "", LastName: ""})
	db.Save(&models.Contact{AccountId: 33, Name: "Abc Inc.", FirstName: "Katie", LastName: "Matthews"})
	db.Save(&models.Contact{AccountId: 33, Name: "Dope Dealer, LLC", FirstName: "", LastName: ""})

	// Setup request
	req, _ := http.NewRequest("DELETE", "/api/v3/33/contacts/1", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", 109)
	})
	r.DELETE("/api/v3/:account/contacts/:id", c.DeleteContact)
	r.ServeHTTP(w, req)

	// Test results
	st.Expect(t, w.Code, 400)
	st.Expect(t, gjson.Get(w.Body.String(), "error").String(), "Contact not found.")
}

//
// contactNames reads a list of contacts and returns their display names, in the order of the reply.
//
func (s *roleTest) contactNames(query string) string {
	w := s.call(s.owner, "GET", "/33/contacts?"+query, "")
	st.Expect(s.t, w.Code, 200)

	names := []string{}

	for _, row := range gjson.Parse(w.Body.String()).Array() {
		contact := models.Contact{Name: row.Get("name").String(), FirstName: row.Get("first_name").String(), LastName: row.Get("last_name").String()}
		names = append(names, contact.DisplayName())
	}

	return strings.Join(names, ", ")
}

//
// putContact sends a change to a contact.
//
func (s *roleTest) putContact(id uint, body string) *httptest.ResponseRecorder {
	return s.call(s.owner, "PUT", fmt.Sprintf("/33/contacts/%d", id), body)
}

//
// TestGetContactsOld01 - without kind, the rows, the order and the headers are those the apps know, with an archived
// client in the list. A row has the fields of a contact and nothing else.
//
func TestGetContactsOld01(t *testing.T) {
	s := newRoleTest(t)
	s.fourContacts()
	s.contact(models.Contact{FirstName: "Zoe", LastName: "Baker", Email: "zoe@acme.example"})

	w := s.call(s.owner, "GET", "/33/contacts", "")
	st.Expect(t, w.Code, 200)
	st.Expect(t, w.Header().Get("X-Limit"), "500")
	st.Expect(t, w.Header().Get("X-Offset"), "0")
	st.Expect(t, w.Header().Get("X-No-Limit-Count"), "4")
	st.Expect(t, w.Header().Get("X-Last-Page"), "true")

	// Ordered by company name, so a person comes first.
	st.Expect(t, s.contactNames(""), "Zoe Baker, Acme Studio, Brightside, Hilltop Air")
	st.Expect(t, s.contactNames("kind="), "Zoe Baker, Acme Studio, Brightside, Hilltop Air")
	st.Expect(t, s.contactNames("sort=DESC&limit=2"), "Hilltop Air, Brightside")
	st.Expect(t, s.contactNames("order=ContactsId&sort=DESC"), "Zoe Baker, Hilltop Air, Brightside, Acme Studio")
	st.Expect(t, s.contactNames("limit=0"), "Zoe Baker, Acme Studio, Brightside, Hilltop Air")

	rows := []map[string]interface{}{}
	st.Assert(t, json.Unmarshal(w.Body.Bytes(), &rows), nil)
	st.Assert(t, len(rows), 4)
	names := []string{}

	for name := range rows[0] {
		names = append(names, name)
	}

	sort.Strings(names)
	st.Expect(t, strings.Join(names, " "), "account_id account_number address address2 archived_at avatar_url city country created_at email "+
		"facebook fax first_name id is_client last_name linkedin name phone state twitter updated_at website zip")
	st.Expect(t, strings.HasSuffix(rows[0]["updated_at"].(string), "Z"), true)

	// The search looks in the names only. Without a result, the count is that of all contacts.
	st.Expect(t, s.contactNames("search=ACME"), "Acme Studio")
	st.Expect(t, s.contactNames("search=zoe@"), "")
	w = s.call(s.owner, "GET", "/33/contacts?search=zoe@", "")
	st.Expect(t, w.Body.String(), "[]")
	st.Expect(t, w.Header().Get("X-No-Limit-Count"), "4")

	// An order that does not exist.
	w = s.call(s.owner, "GET", "/33/contacts?order=name", "")
	st.Expect(t, w.Code, 404)
	st.Expect(t, w.Body.String(), `{"error":"There was an error. Please contact help@skyclerk.com for help."}`)
}

//
// TestGetContactsKind01 - each kind, with a client, an archived client, a vendor and a client of another business.
//
func TestGetContactsKind01(t *testing.T) {
	s := newRoleTest(t)
	acme, _, _, _ := s.fourContacts()

	st.Expect(t, s.contactNames("kind=clients"), "Acme Studio")
	st.Expect(t, s.contactNames("kind=archived"), "Brightside")
	st.Expect(t, s.contactNames("kind=all"), "Acme Studio, Hilltop Air")

	w := s.call(s.owner, "GET", "/33/contacts?kind=all&limit=1", "")
	st.Expect(t, w.Header().Get("X-No-Limit-Count"), "2")
	st.Expect(t, w.Header().Get("X-Last-Page"), "false")
	st.Expect(t, gjson.Get(w.Body.String(), "#").Int(), int64(1))

	// A row is the client object: the same as the reply for the one contact. A signed address differs per call.
	row := map[string]interface{}{}
	one := map[string]interface{}{}
	st.Assert(t, json.Unmarshal([]byte(gjson.Get(w.Body.String(), "0").Raw), &row), nil)
	st.Assert(t, json.Unmarshal(s.call(s.owner, "GET", fmt.Sprintf("/33/contacts/%d", acme.Id), "").Body.Bytes(), &one), nil)
	st.Expect(t, strings.Contains(row["avatar_url"].(string), "accounts/33/avatars/5.png"), true)
	delete(row, "avatar_url")
	delete(one, "avatar_url")
	st.Expect(t, row, one)
	st.Expect(t, row["display_name"], "Acme Studio")
	st.Expect(t, row["late_cents"], float64(0))

	// An empty list is still a list, and its page is the last one.
	w = s.call(s.owner, "GET", "/33/contacts?kind=clients&search=nobody", "")
	st.Expect(t, w.Body.String(), "[]")
	st.Expect(t, w.Header().Get("X-No-Limit-Count"), "0")
	st.Expect(t, w.Header().Get("X-Last-Page"), "true")

	w = s.call(s.owner, "GET", "/33/contacts?kind=vendors", "")
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"code":"invalid_parameter","error":"The kind parameter must be one of: clients, archived, all."}`)
}

//
// TestGetContactsOrder01 - companies and persons are mixed by the name they go by, whatever the letter case. Clients
// stay first in both directions.
//
func TestGetContactsOrder01(t *testing.T) {
	s := newRoleTest(t)
	s.contact(models.Contact{Name: "delta Cafe"})
	s.contact(models.Contact{FirstName: "Carl", LastName: "Young", IsClient: true})
	s.contact(models.Contact{Name: "Bright Side", FirstName: "Zoe", LastName: "Zimmer"})
	s.contact(models.Contact{Name: "Echo", IsClient: true})
	s.contact(models.Contact{FirstName: "anna", LastName: "Abbott"})

	for query, want := range map[string]string{
		"order=display_name":                          "anna Abbott, Bright Side, Carl Young, delta Cafe, Echo",
		"order=display_name&sort=DESC":                "Echo, delta Cafe, Carl Young, Bright Side, anna Abbott",
		"kind=all&order=display_name&sort=asc":        "anna Abbott, Bright Side, Carl Young, delta Cafe, Echo",
		"kind=clients&order=display_name":             "Carl Young, Echo",
		"order=clients_first":                         "Carl Young, Echo, anna Abbott, Bright Side, delta Cafe",
		"kind=all&order=clients_first&sort=desc":      "Echo, Carl Young, delta Cafe, Bright Side, anna Abbott",
		"kind=all&order=clients_first&limit=2&page=2": "anna Abbott, Bright Side",
	} {
		if got := s.contactNames(query); got != want {
			t.Errorf("%q gives %q and not %q", query, got, want)
		}
	}
}

//
// TestGetContactsSearch01 - with kind, a search also finds the email of the contact and the name and email of its
// people. A person in another business with the same contact id finds nothing.
//
func TestGetContactsSearch01(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio", Email: "hello@studio.example", IsClient: true})
	s.contact(models.Contact{FirstName: "Carl", LastName: "Young", Email: "carl@young.example", IsClient: true})
	air := s.contact(models.Contact{Name: "Hilltop Air"})
	s.person(acme.Id, "Nora", "Quist", "pay@billing.example")

	strange := models.ClientPerson{AccountId: 34, ContactId: air.Id, FirstName: "Sue", Email: "sue@strange.example"}
	st.Assert(t, s.db.New().Create(&strange).Error, nil)

	for query, want := range map[string]string{
		"kind=clients&search=PAY@billing":                "Acme Studio",
		"kind=all&search=nora%20q":                       "Acme Studio",
		"kind=all&search=hello@":                         "Acme Studio",
		"kind=all&search=carl%20young":                   "Carl Young",
		"kind=all&search=%20air%20":                      "Hilltop Air",
		"kind=archived&search=pay@billing":               "",
		"kind=all&search=strange":                        "",
		"search=pay@billing":                             "",
		"search=hello@":                                  "",
		"search=young":                                   "Carl Young",
		"kind=all&order=clients_first&search=a&limit=20": "Acme Studio, Carl Young, Hilltop Air",
	} {
		if got := s.contactNames(query); got != want {
			t.Errorf("%q gives %q and not %q", query, got, want)
		}
	}
}

//
// TestGetContactsUpdatedSince01 - a contact is found after it was archived and after it became a client. All the
// others were changed an hour ago.
//
func TestGetContactsUpdatedSince01(t *testing.T) {
	s := newRoleTest(t)
	acme, _, air, _ := s.fourContacts()
	query := "updated_since=" + url.QueryEscape(time.Now().Add(-time.Minute).UTC().Format(time.RFC3339))

	st.Expect(t, s.contactNames(query), "")
	st.Assert(t, s.db.ArchiveClient(33, acme.Id), nil)
	st.Expect(t, s.contactNames(query), "Acme Studio")
	st.Expect(t, s.contactNames("kind=archived&"+query), "Acme Studio")

	st.Assert(t, s.db.MarkContactAsClient(33, air.Id), nil)
	st.Expect(t, s.contactNames("order=ContactsUpdatedAt&sort=ASC&"+query), "Acme Studio, Hilltop Air")
	st.Expect(t, s.contactNames("order=ContactsUpdatedAt&sort=DESC&"+query), "Hilltop Air, Acme Studio")

	// When nothing has changed, the empty page is the last one.
	for _, more := range []string{"", "&search=acme", "&search=nobody", "&kind=all"} {
		w := s.call(s.owner, "GET", "/33/contacts?updated_since=2100-01-01T00:00:00Z"+more, "")
		st.Expect(t, w.Body.String(), "[]")
		st.Expect(t, w.Header().Get("X-Last-Page"), "true")
		st.Expect(t, w.Header().Get("X-No-Limit-Count"), "0")
	}

	w := s.call(s.owner, "GET", "/33/contacts?updated_since=yesterday", "")
	st.Expect(t, w.Code, 400)
	st.Expect(t, gjson.Get(w.Body.String(), "code").String(), "invalid_parameter")
}

//
// TestGetContactClient01 - one contact is the client object, also when it is no client. A missing one keeps its old
// reply.
//
func TestGetContactClient01(t *testing.T) {
	s := newRoleTest(t)
	_, brightside, air, strange := s.fourContacts()
	jane := s.contact(models.Contact{FirstName: "Jane", LastName: "Baker"})

	expectClient(t, s.call(s.owner, "GET", fmt.Sprintf("/33/contacts/%d", brightside.Id), ""), 200, "Brightside", true, true)
	expectClient(t, s.call(s.owner, "GET", fmt.Sprintf("/33/contacts/%d", air.Id), ""), 200, "Hilltop Air", false, false)
	expectClient(t, s.call(s.owner, "GET", fmt.Sprintf("/33/contacts/%d", jane.Id), ""), 200, "Jane Baker", false, false)

	w := s.call(s.owner, "GET", fmt.Sprintf("/33/contacts/%d", strange.Id), "")
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Contact not found."}`)
}

//
// TestCreateContactClient01 - a new client. The id, the archive date and the moments in the body are ignored.
//
func TestCreateContactClient01(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio"})

	w := s.call(s.owner, "POST", "/33/contacts", fmt.Sprintf(`{"id": %d, "account_id": 34, "name": "Northwind Traders", "address": "9 Harbor Street", "address2": " Floor 2 ",
		"is_client": true, "archived_at": "2020-01-01T00:00:00Z", "created_at": "2020-01-01T00:00:00Z", "updated_at": "2020-01-01T00:00:00Z"}`, acme.Id))
	reply := expectClient(t, w, 201, "Northwind Traders", true, false)
	st.Expect(t, reply.Get("address2").String(), "Floor 2")
	st.Expect(t, reply.Get("account_id").Int(), int64(33))
	st.Expect(t, strings.Contains(reply.Get("avatar_url").String(), "accounts/33/avatars/"), true)

	stored := s.stored(uint(reply.Get("id").Uint()))
	st.Expect(t, stored.Id != acme.Id, true)
	st.Expect(t, stored.IsClient, true)
	st.Expect(t, stored.ArchivedAt == nil, true)
	st.Expect(t, stored.Address2, "Floor 2")
	st.Expect(t, time.Since(stored.CreatedAt) < time.Minute, true)
	st.Expect(t, time.Since(stored.UpdatedAt) < time.Minute, true)
	st.Expect(t, s.stored(acme.Id).Name, "Acme Studio")

	// Without the new fields it is a plain contact.
	expectClient(t, s.call(s.owner, "POST", "/33/contacts", `{"first_name": "Jane", "last_name": "Baker"}`), 201, "Jane Baker", false, false)
}

//
// TestUpdateContactClient01 - an app that does not know the new fields keeps the client, its archive date and its
// second address line, and still empties an old field that it leaves out. Null counts as left out.
//
func TestUpdateContactClient01(t *testing.T) {
	s := newRoleTest(t)
	archivedAt := time.Now().Add(-24 * time.Hour)
	acme := s.contact(models.Contact{Name: "Acme Studio", Phone: "555-0188", City: "Portland", Address2: "Floor 2", Fax: "555-0100", StripeCustID: "cus_1", IsClient: true, ArchivedAt: &archivedAt})

	for _, body := range []string{
		`{"name": "Acme Studio", "first_name": "", "last_name": "", "email": "", "phone": "555-0199", "address": "", "state": "", "zip": "", "country": "", "website": "", "twitter": "", "facebook": "", "linkedin": ""}`,
		`{"name": "Acme Studio", "phone": "555-0199", "is_client": null, "address2": null, "archived_at": null}`,
	} {
		w := s.putContact(acme.Id, body)
		reply := expectClient(t, w, 200, "Acme Studio", true, true)
		st.Expect(t, reply.Get("archived_at").String(), archivedAt.UTC().Format("2006-01-02T15:04:05Z"))
		st.Expect(t, reply.Get("address2").String(), "Floor 2")
		st.Expect(t, strings.Contains(reply.Get("avatar_url").String(), "accounts/33/avatars/5.png"), true)

		stored := s.stored(acme.Id)
		st.Expect(t, stored.IsClient, true)
		st.Expect(t, stored.ArchivedAt != nil && stored.ArchivedAt.Equal(archivedAt), true)
		st.Expect(t, stored.Address2, "Floor 2")
		st.Expect(t, stored.Phone, "555-0199")
		st.Expect(t, stored.City, "")
		st.Expect(t, stored.Fax, "555-0100")
		st.Expect(t, stored.StripeCustID, "cus_1")
		st.Expect(t, time.Since(stored.UpdatedAt) < time.Minute, true)
	}
}

//
// TestUpdateContactClient02 - a contact becomes a client and back. Taking it away clears the archive date, and the
// people stay. A blank second address line is a value too.
//
func TestUpdateContactClient02(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio"})
	s.person(acme.Id, "Nora", "Quist", "nora@acmestudio.example")

	reply := expectClient(t, s.putContact(acme.Id, `{"name": "Acme Studio", "is_client": true, "address2": " Floor 2 "}`), 200, "Acme Studio", true, false)
	st.Expect(t, reply.Get("address2").String(), "Floor 2")

	// The body cannot archive a client.
	expectClient(t, s.putContact(acme.Id, `{"name": "Acme Studio", "is_client": true, "archived_at": "2020-01-01T00:00:00Z"}`), 200, "Acme Studio", true, false)

	st.Assert(t, s.db.ArchiveClient(33, acme.Id), nil)
	reply = expectClient(t, s.putContact(acme.Id, `{"name": "Acme Studio", "is_client": false, "address2": ""}`), 200, "Acme Studio", false, false)
	st.Expect(t, reply.Get("address2").String(), "")

	stored := s.stored(acme.Id)
	st.Expect(t, stored.IsClient, false)
	st.Expect(t, stored.ArchivedAt == nil, true)

	count := 0
	s.db.New().Model(&models.ClientPerson{}).Where("contact_id = ?", acme.Id).Count(&count)
	st.Expect(t, count, 1)
}

//
// TestUpdateContactClient03 - the old refusals keep their replies, and a fault of the database is not a success.
//
func TestUpdateContactClient03(t *testing.T) {
	s := newRoleTest(t)
	acme, _, _, strange := s.fourContacts()

	w := s.putContact(strange.Id, `{"name": "Mallory"}`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Contact not found."}`)
	st.Expect(t, s.stored(strange.Id).Name, "Acme Studio")

	w = s.putContact(acme.Id, `{"name": "Acme Studio", "is_client": "yes"}`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, strings.HasPrefix(w.Body.String(), `{"error":"Invalid JSON in body.`), true)

	w = s.putContact(acme.Id, `{"name": "Hilltop Air"}`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"errors":{"name":"Contact company name, first, and last name is already in use."}}`)

	// An archived client still owns its name.
	w = s.call(s.owner, "POST", "/33/contacts", `{"name": "Brightside"}`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"errors":{"name":"Contact name is already in use."}}`)

	st.Assert(t, s.db.New().Exec("CREATE TRIGGER stop BEFORE UPDATE ON Contacts BEGIN SELECT RAISE(ABORT, 'stop'); END").Error, nil)
	w = s.putContact(acme.Id, `{"name": "Acme Studio", "is_client": false}`)
	st.Expect(t, w.Code, 500)
	st.Expect(t, gjson.Get(w.Body.String(), "code").String(), "server_error")
	st.Expect(t, s.stored(acme.Id).IsClient, true)
}

// busyStore is a database in which every client has work: it has the same use and the same figures. A test can set
// something to happen just before a transaction starts.
type busyStore struct {
	models.Datastore
	use    models.ContactUse
	before func()
}

//
// GetContactUse gives the fixed answer.
//
func (b busyStore) GetContactUse(accountId uint, contactId uint) (models.ContactUse, error) {
	return b.use, nil
}

//
// DeleteContactByAccountAndId gives the refusal for the fixed answer.
//
func (b busyStore) DeleteContactByAccountAndId(accountId uint, contactId uint) error {
	return b.use.CheckDelete()
}

//
// FillClientFigures gives every client the same figures.
//
func (b busyStore) FillClientFigures(accountId uint, clients []models.Client, now time.Time) error {
	for key := range clients {
		clients[key].ActiveProjectCount, clients[key].UnbilledCents = 2, 103125
		clients[key].OutstandingCents, clients[key].LateCents = 250000, 1200
	}

	return nil
}

//
// Transaction keeps the fixed answers inside a transaction.
//
func (b busyStore) Transaction(fn func(tx models.Datastore) error) error {
	if b.before != nil {
		b.before()
	}

	return b.Datastore.Transaction(func(tx models.Datastore) error { return fn(busyStore{Datastore: tx, use: b.use}) })
}

//
// useStore puts another database behind the contact endpoints.
//
func (s *roleTest) useStore(store models.Datastore) {
	c := &Controller{}
	c.SetDB(store)

	s.router = gin.New()
	s.router.Use(func(g *gin.Context) {
		g.Set("accountId", 33)
		g.Set("userId", int(s.owner.Id))
	})
	s.router.GET("/api/v3/:account/contacts", c.GetContacts)
	s.router.POST("/api/v3/:account/contacts", c.CreateContact)
	s.router.GET("/api/v3/:account/contacts/:id", c.GetContact)
	s.router.PUT("/api/v3/:account/contacts/:id", c.UpdateContact)
	s.router.DELETE("/api/v3/:account/contacts/:id", c.DeleteContact)
	s.router.POST("/api/v3/:account/contacts/:id/archive", c.ArchiveClient)
}

//
// TestClientFigures01 - every reply with a client object has the figures, and a list without kind has none.
//
func TestClientFigures01(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio", IsClient: true})
	s.useStore(busyStore{Datastore: s.db})
	path := fmt.Sprintf("/33/contacts/%d", acme.Id)

	for _, client := range []string{
		gjson.Get(s.call(s.owner, "GET", "/33/contacts?kind=clients", "").Body.String(), "0").Raw,
		s.call(s.owner, "GET", path, "").Body.String(),
		s.call(s.owner, "POST", "/33/contacts", `{"name": "Northwind"}`).Body.String(),
		s.putContact(acme.Id, `{"name": "Acme Studio"}`).Body.String(),
		s.call(s.owner, "POST", path+"/archive", "").Body.String(),
	} {
		st.Expect(t, gjson.Get(client, "active_project_count").Int(), int64(2))
		st.Expect(t, gjson.Get(client, "unbilled_cents").Int(), int64(103125))
		st.Expect(t, gjson.Get(client, "outstanding_cents").Int(), int64(250000))
		st.Expect(t, gjson.Get(client, "late_cents").Int(), int64(1200))
	}

	st.Expect(t, gjson.Get(s.call(s.owner, "GET", "/33/contacts", "").Body.String(), "0.late_cents").Exists(), false)
}

//
// TestUpdateContactClient04 - a client with projects or invoices stays a client, and nothing else of the body is saved
// either. Without a change to is_client, they are not in the way.
//
func TestUpdateContactClient04(t *testing.T) {
	s := newRoleTest(t)
	acme, _, air, _ := s.fourContacts()
	s.useStore(busyStore{Datastore: s.db, use: models.ContactUse{Projects: 3, TimeEntries: 42, Invoices: 2}})

	w := s.putContact(acme.Id, `{"name": "Acme Studio", "phone": "555-0199", "is_client": false}`)
	st.Expect(t, w.Code, 409)
	st.Expect(t, w.Body.String(), `{"code":"in_use","details":{"invoices":2,"projects":3},"error":"This client has projects or invoices, so it stays a client."}`)
	st.Expect(t, s.stored(acme.Id).IsClient, true)
	st.Expect(t, s.stored(acme.Id).Phone, "")

	st.Expect(t, s.putContact(acme.Id, `{"name": "Acme Studio", "phone": "555-0199", "is_client": true}`).Code, 200)
	st.Expect(t, s.putContact(acme.Id, `{"name": "Acme Studio"}`).Code, 200)
	st.Expect(t, s.putContact(air.Id, `{"name": "Hilltop Air", "is_client": false}`).Code, 200)
	st.Expect(t, s.stored(acme.Id).IsClient, true)
}

//
// TestUpdateContactClient05 - a client that is archived after the contact was read, and before it is saved, stays
// archived.
//
func TestUpdateContactClient05(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio", IsClient: true})
	s.useStore(busyStore{Datastore: s.db, before: func() { st.Assert(t, s.db.ArchiveClient(33, acme.Id), nil) }})

	w := s.putContact(acme.Id, `{"name": "Acme Studio", "phone": "555-0199"}`)
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), "archived_at").Raw != "null", true)
	st.Expect(t, s.stored(acme.Id).ArchivedAt != nil, true)
	st.Expect(t, s.stored(acme.Id).Phone, "555-0199")
}

//
// TestUpdateContactFax01 - the fax and the account number are saved when they are sent, also as blank. An app that
// leaves them out does not lose them.
//
func TestUpdateContactFax01(t *testing.T) {
	s := newRoleTest(t)

	w := s.call(s.owner, "POST", "/33/contacts", `{"name": "Acme Studio", "fax": " 555-0100 ", "account_number": " A-1 "}`)
	acme := uint(expectClient(t, w, 201, "Acme Studio", false, false).Get("id").Uint())
	st.Expect(t, s.stored(acme).Fax, "555-0100")
	st.Expect(t, s.stored(acme).AccountNumber, "A-1")

	reply := expectClient(t, s.putContact(acme, `{"name": "Acme Studio", "fax": " 555-0111 ", "account_number": " B-2 "}`), 200, "Acme Studio", false, false)
	st.Expect(t, reply.Get("fax").String(), "555-0111")
	st.Expect(t, reply.Get("account_number").String(), "B-2")

	expectClient(t, s.putContact(acme, `{"name": "Acme Studio", "fax": null}`), 200, "Acme Studio", false, false)
	st.Expect(t, s.stored(acme).Fax, "555-0111")
	st.Expect(t, s.stored(acme).AccountNumber, "B-2")

	expectClient(t, s.putContact(acme, `{"name": "Acme Studio", "fax": "", "account_number": ""}`), 200, "Acme Studio", false, false)
	st.Expect(t, s.stored(acme).Fax, "")
	st.Expect(t, s.stored(acme).AccountNumber, "")
}

//
// TestDeleteContactClient02 - a client with work is refused with the counts.
//
func TestDeleteContactClient02(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio", IsClient: true})
	s.useStore(busyStore{Datastore: s.db, use: models.ContactUse{Projects: 3, TimeEntries: 42, Invoices: 2}})

	w := s.call(s.owner, "DELETE", fmt.Sprintf("/33/contacts/%d", acme.Id), "")
	st.Expect(t, w.Code, 409)
	st.Expect(t, w.Body.String(), `{"code":"in_use","details":{"invoices":2,"projects":3,"time_entries":42},"error":"This client has projects, time or invoices. Archive it instead."}`)
}

//
// TestDeleteContactClient01 - a client goes with its people. While the ledger uses it, the reply is the one the apps
// know, without a code.
//
func TestDeleteContactClient01(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio", IsClient: true})
	s.person(acme.Id, "Nora", "Quist", "nora@acmestudio.example")
	path := fmt.Sprintf("/33/contacts/%d", acme.Id)

	entry := models.Ledger{AccountId: 33, ContactId: acme.Id, Amount: 10, Date: time.Now()}
	st.Assert(t, s.db.New().Save(&entry).Error, nil)

	w := s.call(s.owner, "DELETE", path, "")
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Can not delete contact. It is in use by a ledger entry."}`)

	st.Assert(t, s.db.DeleteLedgerByAccountAndId(33, entry.Id), nil)
	w = s.call(s.owner, "DELETE", path, "")
	st.Expect(t, w.Code, 204)

	count := 0
	s.db.New().Model(&models.ClientPerson{}).Count(&count)
	st.Expect(t, count, 0)
	st.Expect(t, s.contactNames(""), "")
}

/* End File */
