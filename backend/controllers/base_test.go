//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	validation "github.com/go-ozzo/ozzo-validation"
	"github.com/nbio/st"

	"app.skyclerk.com/backend/models"
)

// oldJsonError is the sentence that old endpoints answer with when a body cannot be read.
const oldJsonError = `{"error":"Invalid JSON in body. There is a chance the JSON maybe valid but does not match the data type requirements. For example maybe you passed a string in for an integer."}`

// bodyForTest is a request body whose validation can be told what to answer.
type bodyForTest struct {
	Name  string `json:"name"`
	Count int    `json:"count"`

	refusal error
	seen    []interface{}
}

//
// Validate remembers what it was called with. It returns the error that the test asked for, and
// checks the name when the test asked for none.
//
func (b *bodyForTest) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	b.seen = []interface{}{action, userId, accountId, objId}

	if b.refusal != nil {
		return b.refusal
	}

	return validation.ValidateStruct(b,
		validation.Field(&b.Name, validation.Required.Error("The name field is required.")),
	)
}

//
// putBody sends a body to a handler that is signed in as user 109 of business 33.
//
func putBody(id string, body string, handler gin.HandlerFunc) *httptest.ResponseRecorder {
	gin.SetMode("release")
	gin.DisableConsoleColor()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("accountId", 33)
		c.Set("userId", 109)
	})
	r.PUT("/api/v3/:account/things/:id", handler)

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("PUT", "/api/v3/33/things/"+id, strings.NewReader(body))
	r.ServeHTTP(w, req)

	return w
}

//
// TestValidateRequest01 - the old reader of bodies answers 400 without a code.
//
func TestValidateRequest01(t *testing.T) {
	c := &Controller{}
	passed := false

	// handler does what every old endpoint does with a body.
	handler := func(g *gin.Context) {
		if c.ValidateRequest(g, &bodyForTest{}, "update") != nil {
			return
		}
		passed = true
		g.Status(http.StatusNoContent)
	}

	w := putBody("5", `{"name":`, handler)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), oldJsonError)

	w = putBody("5", `{"name":"Web","count":"many"}`, handler)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), oldJsonError)

	w = putBody("5", `{"name":""}`, handler)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"errors":{"name":"The name field is required."}}`)
	st.Expect(t, passed, false)

	w = putBody("5", `{"name":"Web"}`, handler)
	st.Expect(t, w.Code, 204)
	st.Expect(t, passed, true)
}

/* End File */
