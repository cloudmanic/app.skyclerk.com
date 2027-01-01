//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package response

import (
	"errors"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/nbio/st"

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

/* End File */
