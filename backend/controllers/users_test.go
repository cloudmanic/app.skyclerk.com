//
// Date: 2018-03-22
// Author: Spicer Matthews (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Last Modified: 2018-12-29
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
	"github.com/gin-gonic/gin"
	"github.com/nbio/st"
	"github.com/tidwall/gjson"
)

//
// Test get a users 01
//
func TestGetUsers01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Create test users.
	u1 := test.GetRandomUser(33)
	u2 := test.GetRandomUser(33)
	u3 := test.GetRandomUser(33)
	u4 := test.GetRandomUser(33)
	u5 := test.GetRandomUser(33)
	u6 := test.GetRandomUser(22)
	u7 := test.GetRandomUser(22)

	db.Save(&u1)
	db.Save(&u2)
	db.Save(&u3)
	db.Save(&u4)
	db.Save(&u5)
	db.Save(&u6)
	db.Save(&u7)

	db.Save(&models.AcctToUsers{AccountId: uint(33), UserId: u1.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(33), UserId: u2.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(33), UserId: u3.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(33), UserId: u4.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(33), UserId: u5.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(22), UserId: u6.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(22), UserId: u7.Id})

	// Setup request
	req, _ := http.NewRequest("GET", "/api/v3/33/users", nil)

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", uint(109))
	})
	r.GET("/api/v3/:account/users", c.GetUsers)
	r.ServeHTTP(w, req)

	// Grab result and convert to strut
	results := []models.User{}
	err := json.Unmarshal([]byte(w.Body.String()), &results)

	// Test results
	st.Expect(t, err, nil)
	st.Expect(t, len(results), 5)
	st.Expect(t, results[0].Id, u1.Id)
	st.Expect(t, results[1].Id, u2.Id)
	st.Expect(t, results[2].Id, u3.Id)
	st.Expect(t, results[3].Id, u4.Id)
	st.Expect(t, results[4].Id, u5.Id)
	st.Expect(t, results[0].Email, u1.Email)
	st.Expect(t, results[1].Email, u2.Email)
	st.Expect(t, results[2].Email, u3.Email)
	st.Expect(t, results[3].Email, u4.Email)
	st.Expect(t, results[4].Email, u5.Email)
}

//
// Test invite user 01
//
func TestInviteUser01(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Create account.
	acct := test.GetRandomAccount(33)
	db.Save(&acct)

	// Create test users.
	u1 := test.GetRandomUser(33)
	u2 := test.GetRandomUser(22)
	u3 := test.GetRandomUser(33)

	db.Save(&u1)
	db.Save(&u2)
	db.Save(&u3)

	db.Save(&models.AcctToUsers{AccountId: uint(33), UserId: u1.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(22), UserId: u2.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(33), UserId: u3.Id})

	// Get JSON
	postStr := fmt.Sprintf(`{ "first_name": "%s", "last_name": "%s", "email": "%s", "message": "Woots this is a message." }`, u2.FirstName, u2.LastName, u2.Email)

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/users/invite", bytes.NewBuffer([]byte(postStr)))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(u1.Id))
	})
	r.POST("/api/v3/33/users/invite", c.InviteUser)
	r.ServeHTTP(w, req)

	// Check the database that proper entries where created
	u := models.AcctToUsers{}
	db.Where("account_id = ? AND user_id = ?", 33, u2.Id).First(&u)

	// Test results
	st.Expect(t, w.Code, 204)
	st.Expect(t, u.AccountId, uint(33))
	st.Expect(t, u.UserId, u2.Id)
}

//
// Test invite user 02
//
func TestInviteUser02(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Create account.
	acct := test.GetRandomAccount(33)
	db.Save(&acct)

	// Create test users.
	u1 := test.GetRandomUser(33)
	u2 := test.GetRandomUser(22)
	u3 := test.GetRandomUser(33)

	db.Save(&u1)
	db.Save(&u2)
	db.Save(&u3)

	db.Save(&models.AcctToUsers{AccountId: uint(33), UserId: u1.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(22), UserId: u2.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(33), UserId: u3.Id})

	// Get JSON
	postStr := fmt.Sprintf(`{ "first_name": "%s", "last_name": "%s", "email": "%s", "message": "Woots this is a message." }`, "Bob", "Rosso", "bob@example.com")

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/users/invite", bytes.NewBuffer([]byte(postStr)))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(u1.Id))
	})
	r.POST("/api/v3/33/users/invite", c.InviteUser)
	r.ServeHTTP(w, req)

	// Check the database that proper entries where created
	i := models.Invite{}
	db.Where("account_id = ?", 33).First(&i)

	// Check the database that proper entries where created
	u := models.AcctToUsers{}
	db.Where("account_id = ? AND user_id = ?", 33, u2.Id).First(&u)

	// Test results
	st.Expect(t, w.Code, 204)
	st.Expect(t, i.AccountId, uint(33))
	st.Expect(t, u.AccountId, uint(0))
	st.Expect(t, u.UserId, uint(0))
}

//
// Test invite user 03 -- Message with new line.
//
func TestInviteUser03(t *testing.T) {
	// Start the db connection.
	db, dbName, _ := models.NewTestDB("")
	defer models.TestingTearDown(db, dbName)

	// Create controller
	c := &Controller{}
	c.SetDB(db)

	// Create account.
	acct := test.GetRandomAccount(33)
	db.Save(&acct)

	// Create test users.
	u1 := test.GetRandomUser(33)
	u2 := test.GetRandomUser(22)
	u3 := test.GetRandomUser(33)

	db.Save(&u1)
	db.Save(&u2)
	db.Save(&u3)

	db.Save(&models.AcctToUsers{AccountId: uint(33), UserId: u1.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(22), UserId: u2.Id})
	db.Save(&models.AcctToUsers{AccountId: uint(33), UserId: u3.Id})

	// Multi line message with bad HTML.
	msg := `
		line #1
		line #2
		line #3
		<script>alert("bad js")</script>
		line #4
		line #5
	`

	// Get JSON
	postStr := fmt.Sprintf(`{ "first_name": "%s", "last_name": "%s", "email": "%s", "message": "%s" }`, u2.FirstName, u2.LastName, u2.Email, msg)

	// Setup request
	req, _ := http.NewRequest("POST", "/api/v3/33/users/invite", bytes.NewBuffer([]byte(postStr)))

	// Setup writer.
	w := httptest.NewRecorder()
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", int(u1.Id))
	})
	r.POST("/api/v3/33/users/invite", c.InviteUser)
	r.ServeHTTP(w, req)

	// Check the database that proper entries where created
	u := models.AcctToUsers{}
	db.Where("account_id = ? AND user_id = ?", 33, u2.Id).First(&u)

	// Test results
	st.Expect(t, w.Code, 204)
	st.Expect(t, u.AccountId, uint(33))
	st.Expect(t, u.UserId, u2.Id)
}

//
// TestInviteUser04 - the role of an invitation waits with it. Without one it is admin, and a role that nobody
// can give is refused.
//
func TestInviteUser04(t *testing.T) {
	s := newRoleTest(t)

	// invite sends an invitation to a new person, with the end of the body given by the test.
	invite := func(email string, role string) *httptest.ResponseRecorder {
		return s.call(s.admin, "POST", "/33/users/invite", `{"first_name":"New","last_name":"Person","email":"`+email+`"`+role+`}`)
	}

	st.Expect(t, invite("one@example.com", `,"role":"member"`).Code, 204)
	st.Expect(t, invite("two@example.com", ``).Code, 204)
	st.Expect(t, invite("three@example.com", `,"role":""`).Code, 204)

	for _, role := range []string{"boss", "owner"} {
		w := invite("four@example.com", `,"role":"`+role+`"`)
		st.Expect(t, w.Code, 400)
		st.Expect(t, w.Body.String(), `{"error":"The role must be admin or member."}`)
	}

	list := gjson.Parse(s.call(s.admin, "GET", "/33/users/invite", "").Body.String())
	st.Expect(t, list.Get("#").Int(), int64(3))
	st.Expect(t, list.Get(`#(email=="one@example.com").role`).String(), "member")
	st.Expect(t, list.Get(`#(email=="two@example.com").role`).String(), "admin")
	st.Expect(t, list.Get(`#(email=="three@example.com").role`).String(), "admin")
}

//
// TestInviteUser05 - a person who has a login joins at once with the role. Somebody who was archived comes back
// with their rates.
//
func TestInviteUser05(t *testing.T) {
	s := newRoleTest(t)
	s.setRates(s.admin, 9000, 4500)
	sam := s.login("Sam", "Ortiz", "sam@example.com")
	st.Assert(t, s.db.ArchiveMember(33, s.admin.Id), nil)

	// invite sends an invitation to somebody who can already sign in.
	invite := func(user models.User, role string) *httptest.ResponseRecorder {
		return s.call(s.owner, "POST", "/33/users/invite", fmt.Sprintf(`{"first_name":"A","last_name":"B","email":"%s"%s}`, user.Email, role))
	}

	st.Expect(t, invite(sam, ``).Code, 204)
	st.Expect(t, invite(s.admin, `,"role":"member"`).Code, 204)

	member, err := s.db.GetAccountMember(33, sam.Id)
	st.Expect(t, err, nil)
	st.Expect(t, member.Role, models.RoleAdmin)
	st.Expect(t, s.call(sam, "GET", "/33/ledger", "").Code, 200)

	member, err = s.db.GetAccountMember(33, s.admin.Id)
	st.Expect(t, err, nil)
	st.Expect(t, member.Role, models.RoleMember)
	st.Expect(t, member.DefaultRateCents, int64(9000))
	st.Expect(t, member.ArchivedAt == nil, true)
	st.Expect(t, s.call(s.admin, "GET", "/33/ping", "").Code, 200)

	w := invite(sam, `,"role":"member"`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"User is already part of this account."}`)
}

//
// TestDeleteUser01 - removing a person archives them. The owner is refused, and an id of nobody is no error.
//
func TestDeleteUser01(t *testing.T) {
	s := newRoleTest(t)
	s.setRates(s.admin, 9000, 4500)

	w := s.call(s.owner, "DELETE", fmt.Sprintf("/33/users/%d", s.admin.Id), "")
	st.Expect(t, w.Code, 204)
	st.Expect(t, s.call(s.admin, "GET", "/33/ping", "").Code, 401)
	st.Expect(t, s.names(s.owner, "status=archived"), "Adam")

	member, err := s.db.GetAccountMember(33, s.admin.Id)
	st.Expect(t, err, nil)
	st.Expect(t, member.DefaultRateCents, int64(9000))

	w = s.call(s.owner, "DELETE", fmt.Sprintf("/33/users/%d", s.owner.Id), "")
	st.Expect(t, w.Code, 409)
	st.Expect(t, w.Body.String(), `{"code":"owner_required","error":"A business needs an owner. Hand it over to somebody else first."}`)
	st.Expect(t, s.call(s.owner, "GET", "/33/ping", "").Code, 200)

	for _, id := range []string{"999999", "0", "-1"} {
		st.Expect(t, s.call(s.owner, "DELETE", "/33/users/"+id, "").Code, 204)
	}
}

/* End File */
