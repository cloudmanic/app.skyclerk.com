//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package response

import (
	"errors"
	"fmt"
	"log"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/models"
)

// testRow is a row as an endpoint would return it.
type testRow struct {
	Id   int    `json:"id"`
	Name string `json:"name"`
}

//
// call runs one response function the way a request does, and returns what the client would get.
//
func call(address string, fn func(c *gin.Context)) *httptest.ResponseRecorder {
	gin.SetMode("release")

	w := httptest.NewRecorder()
	r := gin.New()
	r.GET("/", fn)
	r.ServeHTTP(w, httptest.NewRequest("GET", address, nil))

	return w
}

//
// TestResults01 - the old list reply is the bare rows, or a 404 with a general sentence.
//
func TestResults01(t *testing.T) {
	rows := []testRow{{Id: 1, Name: "One"}}

	w := call("/", func(c *gin.Context) { Results(c, rows, nil) })
	st.Expect(t, w.Code, 200)
	st.Expect(t, w.Body.String(), `[{"id":1,"name":"One"}]`)

	w = call("/?output=pretty", func(c *gin.Context) { Results(c, rows, nil) })
	st.Expect(t, w.Code, 200)
	st.Expect(t, w.Body.String(), "[\n\t{\n\t\t\"id\": 1,\n\t\t\"name\": \"One\"\n\t}\n]")

	w = call("/", func(c *gin.Context) { Results(c, rows, errors.New("no such column")) })
	st.Expect(t, w.Code, 404)
	st.Expect(t, w.Body.String(), `{"error":"There was an error. Please contact help@skyclerk.com for help."}`)
}

//
// TestResultsMeta01 - the old list reply passes the paging facts on as they are, also the
// "false" for an empty list.
//
func TestResultsMeta01(t *testing.T) {
	meta := models.QueryMetaData{Page: 1, Limit: 25, Offset: 0, PageCount: 0, LastPage: false, NoLimitCount: 0}

	w := call("/", func(c *gin.Context) { ResultsMeta(c, []testRow{}, nil, meta) })
	st.Expect(t, w.Code, 200)
	st.Expect(t, w.Body.String(), `[]`)
	st.Expect(t, w.Header().Get("X-Last-Page"), "false")
	st.Expect(t, w.Header().Get("X-Offset"), "0")
	st.Expect(t, w.Header().Get("X-Limit"), "25")
	st.Expect(t, w.Header().Get("X-No-Limit-Count"), "0")
}

//
// TestRespondCreated01 - the old reply to a create is 201 with the row, or 400 with the error text.
//
func TestRespondCreated01(t *testing.T) {
	w := call("/", func(c *gin.Context) { RespondCreated(c, testRow{Id: 1, Name: "One"}, nil) })
	st.Expect(t, w.Code, 201)
	st.Expect(t, w.Body.String(), `{"id":1,"name":"One"}`)

	w = call("/", func(c *gin.Context) { RespondCreated(c, nil, errors.New("Not today.")) })
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Not today."}`)
}

//
// TestRespondUpdated01 - the old reply to a change is 200 with the row, or 400 with the error text.
//
func TestRespondUpdated01(t *testing.T) {
	w := call("/", func(c *gin.Context) { RespondUpdated(c, testRow{Id: 1, Name: "One"}, nil) })
	st.Expect(t, w.Code, 200)
	st.Expect(t, w.Body.String(), `{"id":1,"name":"One"}`)

	w = call("/", func(c *gin.Context) { RespondUpdated(c, nil, errors.New("Not today.")) })
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Not today."}`)
}

//
// TestRespondDeleted01 - the old reply to a delete is 204 without a body, or 400 with the error text.
//
func TestRespondDeleted01(t *testing.T) {
	w := call("/", func(c *gin.Context) { RespondDeleted(c, nil) })
	st.Expect(t, w.Code, 204)
	st.Expect(t, w.Body.String(), "")

	w = call("/", func(c *gin.Context) { RespondDeleted(c, errors.New("Not today.")) })
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Not today."}`)
}

//
// TestRespondError01 - the old error reply is always 400 with the error text and no code.
//
func TestRespondError01(t *testing.T) {
	w := call("/", func(c *gin.Context) { RespondError(c, errors.New("Not today.")) })
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"error":"Not today."}`)
}

//
// TestList01 - an empty list is "[]" and its only page is the last one, also when it is nil.
//
func TestList01(t *testing.T) {
	var none []testRow
	meta := models.QueryMetaData{Page: 1, Limit: 100, LastPage: false}

	for _, rows := range []interface{}{[]testRow{}, none, &none, nil} {
		w := call("/", func(c *gin.Context) { List(c, rows, meta) })
		st.Expect(t, w.Code, 200)
		st.Expect(t, w.Body.String(), `[]`)
		st.Expect(t, w.Header().Get("X-Last-Page"), "true")
		st.Expect(t, w.Header().Get("X-No-Limit-Count"), "0")
		st.Expect(t, w.Header().Get("X-Limit"), "100")
		st.Expect(t, w.Header().Get("X-Offset"), "0")
	}
}

//
// TestList02 - a page before the end is not the last one; the end and every page after it are.
//
func TestList02(t *testing.T) {
	cases := []struct {
		page int
		last string
	}{{1, "false"}, {2, "true"}, {3, "true"}}

	for _, row := range cases {
		meta := models.QueryMetaData{Page: row.page, Limit: 1, Offset: row.page - 1, PageCount: 2, NoLimitCount: 2}

		w := call("/", func(c *gin.Context) { List(c, []testRow{{Id: 1, Name: "One"}}, meta) })
		st.Expect(t, w.Code, 200)
		st.Expect(t, w.Body.String(), `[{"id":1,"name":"One"}]`)
		st.Expect(t, w.Header().Get("X-Last-Page"), row.last)
		st.Expect(t, w.Header().Get("X-No-Limit-Count"), "2")
	}
}

//
// TestFail01 - each kind of refusal keeps its status, and the body has either "error" or "errors",
// and "details" only when there are some.
//
func TestFail01(t *testing.T) {
	cases := []struct {
		err    error
		status int
		body   string
	}{
		{apperr.BadInput("invalid_parameter", "The page parameter is wrong."), 400, `{"code":"invalid_parameter","error":"The page parameter is wrong."}`},
		{apperr.Invalid(map[string]string{"name": "The name field is required."}), 400, `{"code":"validation_failed","errors":{"name":"The name field is required."}}`},
		{apperr.Forbidden("Only an owner can do this."), 403, `{"code":"forbidden","error":"Only an owner can do this."}`},
		{apperr.NotFound("Project"), 404, `{"code":"not_found","error":"Project not found."}`},
		{apperr.Conflict("in_use", "In use.").With("time_entries", 42), 409, `{"code":"in_use","details":{"time_entries":42},"error":"In use."}`},
		{apperr.Refused("project_archived", "Archived."), 422, `{"code":"project_archived","error":"Archived."}`},
		{fmt.Errorf("saving: %w", apperr.NotFound("Project")), 404, `{"code":"not_found","error":"Project not found."}`},
	}

	for _, row := range cases {
		w := call("/", func(c *gin.Context) { Fail(c, row.err) })
		st.Expect(t, w.Code, row.status)
		st.Expect(t, w.Body.String(), row.body)
	}
}

//
// TestFail02 - an error that nobody made for the client is a 500. Its text goes to the log and not to
// the client. A refusal is normal and is not logged.
//
func TestFail02(t *testing.T) {
	logged := strings.Builder{}
	log.SetOutput(&logged)
	defer log.SetOutput(os.Stderr)

	call("/", func(c *gin.Context) { Fail(c, apperr.NotFound("Project")) })
	st.Expect(t, logged.String(), "")

	w := call("/", func(c *gin.Context) { Fail(c, errors.New("no such table: projects")) })
	st.Expect(t, w.Code, 500)
	st.Expect(t, strings.Contains(w.Body.String(), "projects"), false)
	st.Expect(t, strings.Contains(logged.String(), "[App:Critical]"), true)
	st.Expect(t, strings.Contains(logged.String(), "no such table: projects"), true)
	st.Expect(t, w.Body.String(), `{"code":"server_error","error":"Something went wrong on our side. Please try again."}`)
}

//
// TestFail03 - a middleware that refuses a request keeps the endpoint behind it from running.
//
func TestFail03(t *testing.T) {
	gin.SetMode("release")
	ran := false

	r := gin.New()
	r.Use(func(c *gin.Context) { Fail(c, apperr.Forbidden("Only an owner can do this.")) })
	r.GET("/", func(c *gin.Context) { ran = true })

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest("GET", "/", nil))
	st.Expect(t, w.Code, 403)
	st.Expect(t, ran, false)
}

/* End File */
