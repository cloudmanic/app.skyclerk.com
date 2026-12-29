//
// Date: 3/29/2019
// Author(s): Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2019 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"app.skyclerk.com/backend/models"
	"github.com/gin-gonic/gin"
	"github.com/nbio/st"
)

//
// TestAuthMiddleware01 - Success login
//
func TestAuthMiddleware01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Create a test user in DB (this function is in oauth_test.go)
	user, account, app := createTestUserInDB(db)

	// Create a test session
	sess, err := db.CreateSession(user.Id, app.Id, "Test UserAgent", "1.2.3.4")
	st.Expect(t, err, nil)

	// Setup request
	req, _ := http.NewRequest("GET", fmt.Sprintf("/%d/ping", account.Id), nil)
	req.Header.Set("Authorization", "Bearer "+sess.AccessToken)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(c.AuthMiddleware())
	r.GET("/:account/ping", c.PingFromClient)
	r.ServeHTTP(w, req)

	// Validate results
	st.Expect(t, w.Body.String(), `{"error":"Account not found (001)."}`)
}

//
// TestTouchAccountActivity01 - Only the last activity time changes, even when the row changed since it was read
//
func TestTouchAccountActivity01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Create a test user in DB (this function is in oauth_test.go)
	_, account, _ := createTestUserInDB(db)

	// Another request renames the account and changes its currency.
	db.New().Model(&models.Account{}).Where("id = ?", account.Id).Updates(map[string]interface{}{"name": "Renamed Co", "currency": "EUR", "last_activity": time.Now().AddDate(0, 0, -3)})

	c.touchAccountActivity(int64(account.Id))

	// The rename is kept and the activity time is now.
	after := models.Account{}
	db.New().Find(&after, account.Id)
	st.Expect(t, after.Name, "Renamed Co")
	st.Expect(t, after.Currency, "EUR")
	st.Expect(t, time.Since(after.LastActivity) < time.Minute, true)
}

//
// TestAuthMiddleware02 - Failed login
//
func TestAuthMiddleware02(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Create a test user in DB (this function is in oauth_test.go)
	user, account, app := createTestUserInDB(db)

	// Create a test session
	_, err := db.CreateSession(user.Id, app.Id, "Test UserAgent", "1.2.3.4")
	st.Expect(t, err, nil)

	// Setup request
	req, _ := http.NewRequest("GET", fmt.Sprintf("/%d/ping", account.Id), nil)
	req.Header.Set("Authorization", "Bearer blahblahblah")

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(c.AuthMiddleware())
	r.GET("/:account/ping", c.PingFromClient)
	r.ServeHTTP(w, req)

	// Validate results
	st.Expect(t, w.Body.String(), `{"errors":{"system":"Authorization Failed (#003)"}}`)
}

//
// TestAuthMiddleware03 - Failed account
//
func TestAuthMiddleware03(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Create a test user in DB (this function is in oauth_test.go)
	user, _, app := createTestUserInDB(db)

	// Create a test session
	sess, err := db.CreateSession(user.Id, app.Id, "Test UserAgent", "1.2.3.4")
	st.Expect(t, err, nil)

	// Setup request
	req, _ := http.NewRequest("GET", fmt.Sprintf("/%d/ping", 99), nil)
	req.Header.Set("Authorization", "Bearer "+sess.AccessToken)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(c.AuthMiddleware())
	r.GET("/:account/ping", c.PingFromClient)
	r.ServeHTTP(w, req)

	// Validate results
	st.Expect(t, w.Body.String(), `{"errors":{"system":"Account Not Found - Unable to Authenticate (#006)"}}`)
}

//
// TestAuthMiddleware04 - No access token
//
func TestAuthMiddleware04(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Create a test user in DB (this function is in oauth_test.go)
	user, _, app := createTestUserInDB(db)

	// Create a test session
	_, err := db.CreateSession(user.Id, app.Id, "Test UserAgent", "1.2.3.4")
	st.Expect(t, err, nil)

	// Setup request - missing access token
	req, _ := http.NewRequest("GET", fmt.Sprintf("/%d/ping", 99), nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(c.AuthMiddleware())
	r.GET("/:account/ping", c.PingFromClient)
	r.ServeHTTP(w, req)

	// Validate results
	st.Expect(t, w.Body.String(), `{"errors":{"system":"Authorization Failed (#002)"}}`)
}

//
// TODO(spicer): Fix this up. Not sure ping is the correct end point to use. Ping is for logged in users with accounts only.
//
//
// //
// // TestAuthNoAccountMiddleware01 - Success login
// //
// func TestAuthNoAccountMiddleware01(t *testing.T) {
// 	// Start the db connection.
// 	db, dbName, _ := models.NewTestDB("")
// 	defer models.TestingTearDown(db, dbName)
//
// 	// Create controller
// 	c := &Controller{}
// 	c.SetDB(db)
//
// 	// Create a test user in DB (this function is in oauth_test.go)
// 	user, account, app := createTestUserInDB(db)
//
// 	// Create a test session
// 	sess, err := db.CreateSession(user.Id, app.Id, "Test UserAgent", "1.2.3.4")
// 	st.Expect(t, err, nil)
//
// 	// Setup request
// 	req, _ := http.NewRequest("GET", fmt.Sprintf("/api/v3/%d/ping", account.Id), nil)
// 	req.Header.Set("Authorization", "Bearer "+sess.AccessToken)
//
// 	// Setup writer.
// 	w := httptest.NewRecorder()
// 	gin.SetMode("release")
// 	gin.DisableConsoleColor()
//
// 	r := gin.New()
// 	r.Use(c.AuthNoAccountMiddleware())
// 	r.GET("/api/v3/:account/ping", c.PingFromClient)
// 	r.ServeHTTP(w, req)
//
// 	// Validate results
// 	st.Expect(t, w.Body.String(), `{"status":"ok"}`)
// }
//
// //
// // TestAuthNoAccountMiddleware02 - Failed login
// //
// func TestAuthNoAccountMiddleware02(t *testing.T) {
// 	// Start the db connection.
// 	db, dbName, _ := models.NewTestDB("")
// 	defer models.TestingTearDown(db, dbName)
//
// 	// Create controller
// 	c := &Controller{}
// 	c.SetDB(db)
//
// 	// Create a test user in DB (this function is in oauth_test.go)
// 	user, account, app := createTestUserInDB(db)
//
// 	// Create a test session
// 	_, err := db.CreateSession(user.Id, app.Id, "Test UserAgent", "1.2.3.4")
// 	st.Expect(t, err, nil)
//
// 	// Setup request
// 	req, _ := http.NewRequest("GET", fmt.Sprintf("/%d/ping", account.Id), nil)
// 	req.Header.Set("Authorization", "Bearer blahblahblah")
//
// 	// Setup writer.
// 	w := httptest.NewRecorder()
// 	gin.SetMode("release")
// 	gin.DisableConsoleColor()
//
// 	r := gin.New()
// 	r.Use(c.AuthNoAccountMiddleware())
// 	r.GET("/:account/ping", c.PingFromClient)
// 	r.ServeHTTP(w, req)
//
// 	// Validate results
// 	st.Expect(t, w.Body.String(), `{"errors":{"system":"Authorization Failed (#003)"}}`)
// }
//
// //
// // TestAuthNoAccountMiddleware03 - Failed account
// //
// func TestAuthNoAccountMiddleware03(t *testing.T) {
// 	// Start the db connection.
// 	db, dbName, _ := models.NewTestDB("")
// 	defer models.TestingTearDown(db, dbName)
//
// 	// Create controller
// 	c := &Controller{}
// 	c.SetDB(db)
//
// 	// Create a test user in DB (this function is in oauth_test.go)
// 	user, _, app := createTestUserInDB(db)
//
// 	// Create a test session
// 	_, err := db.CreateSession(user.Id, app.Id, "Test UserAgent", "1.2.3.4")
// 	st.Expect(t, err, nil)
//
// 	// Setup request - missing access token
// 	req, _ := http.NewRequest("GET", fmt.Sprintf("/%d/ping", 99), nil)
//
// 	// Setup writer.
// 	w := httptest.NewRecorder()
// 	gin.SetMode("release")
// 	gin.DisableConsoleColor()
//
// 	r := gin.New()
// 	r.Use(c.AuthNoAccountMiddleware())
// 	r.GET("/:account/ping", c.PingFromClient)
// 	r.ServeHTTP(w, req)
//
// 	// Validate results
// 	st.Expect(t, w.Body.String(), `{"errors":{"system":"Authorization Failed (#001)"}}`)
// }

/* End File */
