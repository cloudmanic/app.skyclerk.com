//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	validation "github.com/go-ozzo/ozzo-validation"
	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/library/apperr"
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

//
// bindBody runs bindAndValidate on a body and returns the reply, and whether the handler may go on.
//
func bindBody(id string, body string, obj *bodyForTest, action string) (*httptest.ResponseRecorder, bool) {
	c := &Controller{}
	passed := false

	w := putBody(id, body, func(g *gin.Context) {
		if passed = c.bindAndValidate(g, obj, action); passed {
			g.Status(http.StatusNoContent)
		}
	})

	return w, passed
}

//
// TestBindAndValidate01 - a good body is read, and its checks get the person, the business and the row.
//
func TestBindAndValidate01(t *testing.T) {
	obj := &bodyForTest{}
	w, passed := bindBody("5", `{"name":"Web","count":3}`, obj, "update")
	st.Expect(t, passed, true)
	st.Expect(t, w.Code, 204)
	st.Expect(t, obj.Name, "Web")
	st.Expect(t, obj.Count, 3)
	st.Expect(t, obj.seen, []interface{}{"update", uint(109), uint(33), uint(5)})

	// A create has no row yet.
	obj = &bodyForTest{}
	_, passed = bindBody("5", `{"name":"Web"}`, obj, "create")
	st.Expect(t, passed, true)
	st.Expect(t, obj.seen, []interface{}{"create", uint(109), uint(33), uint(0)})
}

//
// TestBindAndValidate02 - a body that cannot be read is invalid_json, and its checks do not run.
//
func TestBindAndValidate02(t *testing.T) {
	for _, body := range []string{`{"name":`, `{"name":"Web","count":"many"}`, `{"name":"Web","count":1.5}`, `[]`, ``} {
		obj := &bodyForTest{}
		w, passed := bindBody("5", body, obj, "update")
		st.Expect(t, passed, false)
		st.Expect(t, w.Code, 400)
		st.Expect(t, w.Body.String(), `{"code":"invalid_json","error":"The body is not valid JSON, or a value in it has the wrong type."}`)
		st.Expect(t, len(obj.seen), 0)
	}
}

//
// TestBindAndValidate03 - a field that fails its check is named in the reply, also when it sits in a
// list inside the body.
//
func TestBindAndValidate03(t *testing.T) {
	w, passed := bindBody("5", `{"name":""}`, &bodyForTest{}, "update")
	st.Expect(t, passed, false)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"code":"validation_failed","errors":{"name":"The name field is required."}}`)

	refusal := validation.Errors{
		"number": errors.New("This number is taken."),
		"lines":  validation.Errors{"2": validation.Errors{"description": errors.New("Write what this line is for.")}},
	}
	w, passed = bindBody("5", `{"name":"Web"}`, &bodyForTest{refusal: refusal}, "update")
	st.Expect(t, passed, false)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"code":"validation_failed","errors":{"lines.2.description":"Write what this line is for.","number":"This number is taken."}}`)
}

//
// TestBindAndValidate04 - a refusal from Validate is sent as it is, and any other error is a 500
// that does not show its text.
//
func TestBindAndValidate04(t *testing.T) {
	refusal := apperr.Conflict("locked", "This week is approved.").With("week", "2027-03-01")

	for _, err := range []error{refusal, fmt.Errorf("checking: %w", refusal)} {
		w, passed := bindBody("5", `{"name":"Web"}`, &bodyForTest{refusal: err}, "update")
		st.Expect(t, passed, false)
		st.Expect(t, w.Code, 409)
		st.Expect(t, w.Body.String(), `{"code":"locked","details":{"week":"2027-03-01"},"error":"This week is approved."}`)
	}

	w, passed := bindBody("5", `{"name":"Web"}`, &bodyForTest{refusal: errors.New("no such table: things")}, "update")
	st.Expect(t, passed, false)
	st.Expect(t, w.Code, 500)
	st.Expect(t, strings.Contains(w.Body.String(), "things"), false)
}

//
// TestBindAndValidate05 - an id in the address that no row can have is refused.
//
func TestBindAndValidate05(t *testing.T) {
	for _, id := range []string{"web", "-5"} {
		obj := &bodyForTest{}
		w, passed := bindBody(id, `{"name":"Web"}`, obj, "update")
		st.Expect(t, passed, false)
		st.Expect(t, w.Code, 400)
		st.Expect(t, w.Body.String(), `{"code":"invalid_parameter","error":"The id in the address must be a whole number."}`)
		st.Expect(t, len(obj.seen), 0)
	}
}

//
// TestBindAndValidate06 - a check that names its own field gives that field one plain message, and
// a refusal without fields gives its sentence.
//
func TestBindAndValidate06(t *testing.T) {
	word := "abc"
	_, uuidError := models.CleanClientUuid(&word)

	refusal := validation.Errors{
		"client_uuid": uuidError,
		"date":        apperr.BadInput("invalid_date", "Use a date such as 2027-03-02."),
		"client":      apperr.Invalid(map[string]string{"name": "Give the client a name."}),
	}

	w, passed := bindBody("5", `{"name":"Web"}`, &bodyForTest{refusal: refusal}, "update")
	st.Expect(t, passed, false)
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"code":"validation_failed","errors":{"client.name":"Give the client a name.","client_uuid":"The client_uuid field must be a UUID.","date":"Use a date such as 2027-03-02."}}`)
}

//
// TestBindAndValidate07 - a page for customers has nobody signed in, and settings have no id in their
// address. Both can still read a body.
//
func TestBindAndValidate07(t *testing.T) {
	gin.SetMode("release")
	c := &Controller{}
	obj := &bodyForTest{}

	r := gin.New()
	r.PUT("/public/things/:token", func(g *gin.Context) {
		if c.bindAndValidate(g, obj, "update") {
			g.Status(http.StatusNoContent)
		}
	})

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest("PUT", "/public/things/secret", strings.NewReader(`{"name":"Web"}`)))
	st.Expect(t, w.Code, 204)
	st.Expect(t, obj.seen, []interface{}{"update", uint(0), uint(0), uint(0)})
}

//
// TestBindOptional01 - no body at all is a body without fields, and a wrong one is still an error.
//
func TestBindOptional01(t *testing.T) {
	c := &Controller{}
	noName := `{"code":"validation_failed","errors":{"name":"The name field is required."}}`

	for _, row := range []struct{ body, reply string }{{`{"name":"Web"}`, ""}, {"", noName}, {" \n", noName}, {"{}", noName}} {
		w := putBody("5", row.body, func(g *gin.Context) { c.bindOptional(g, &bodyForTest{}, "update") })
		st.Expect(t, w.Body.String(), row.reply)
	}

	for _, body := range []string{"{", `{"name":5}`} {
		w := putBody("5", body, func(g *gin.Context) { c.bindOptional(g, &bodyForTest{}, "update") })
		st.Expect(t, w.Code, 400)
		st.Expect(t, gjson.Get(w.Body.String(), "code").String(), "invalid_json")
	}
}

//
// TestNow01 - the clock of the server, unless a test sets one.
//
func TestNow01(t *testing.T) {
	st.Expect(t, time.Since((&Controller{}).now()) < time.Minute, true)
	moment := time.Date(2027, 3, 2, 18, 10, 0, 0, time.UTC)
	st.Expect(t, (&Controller{clock: func() time.Time { return moment }}).now(), moment)
}

//
// TestAddMiddleware01 - a page on another address may ask whether its copy is still good, and may read the ETag. An id
// in the address must be a number.
//
func TestAddMiddleware01(t *testing.T) {
	t.Setenv("SITE_URL", "https://app.skyclerk.example")
	t.Setenv("LOCAL_IP", "127.0.0.1")
	gin.SetMode("release")

	c := &Controller{}
	r := gin.New()
	c.addMiddleware(r)
	r.GET("/things/:id", func(g *gin.Context) { g.Header("ETag", `W/"abc"`) })

	// send makes a request from the address of the web app.
	send := func(method string, path string, headers map[string]string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, nil)
		req.Header.Set("Origin", "https://app.skyclerk.example")

		for name, value := range headers {
			req.Header.Set(name, value)
		}

		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		return w
	}

	w := send("OPTIONS", "/things/5", map[string]string{"Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization,if-none-match"})
	st.Expect(t, w.Code < 300, true)
	st.Expect(t, w.Header().Get("Access-Control-Allow-Origin"), "https://app.skyclerk.example")
	allowed := strings.Split(strings.ToLower(w.Header().Get("Access-Control-Allow-Headers")), ",")
	st.Expect(t, slices.Contains(allowed, "if-none-match"), true)
	st.Expect(t, slices.Contains(allowed, "authorization"), true)

	w = send("GET", "/things/5", nil)
	st.Expect(t, w.Code, 200)
	exposed := strings.Split(strings.ToLower(w.Header().Get("Access-Control-Expose-Headers")), ",")
	st.Expect(t, slices.Contains(exposed, "etag"), true)
	st.Expect(t, slices.Contains(exposed, "x-last-page"), true)

	st.Expect(t, send("GET", "/things/web", nil).Code, 400)
}

/* End File */
