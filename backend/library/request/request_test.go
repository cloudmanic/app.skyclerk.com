//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package request

import (
	"errors"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
)

// testOptions is what a list of projects could allow.
var testOptions = ListOptions{
	Order:        map[string]string{"name": "name COLLATE NOCASE", "updated_at": "projects.updated_at"},
	DefaultOrder: "name",
	DefaultSort:  "asc",
}

//
// newContext returns the context of a GET request with this query string.
//
func newContext(query string) *gin.Context {
	gin.SetMode("release")

	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("GET", "/?"+query, nil)

	return c
}

//
// TestGetSetPagingParms01 - the old lists have a default and a maximum of 100 rows, and repair a
// wrong value without an error.
//
func TestGetSetPagingParms01(t *testing.T) {
	cases := []struct {
		query               string
		page, limit, offset int
	}{
		{"", 1, 100, 0},
		{"page=3&limit=25&offset=10", 3, 25, 10},
		{"limit=900", 1, 100, 0},
		{"page=0&limit=0&offset=-5", 1, 100, 0},
		{"page=abc&limit=abc&offset=abc", 1, 100, 0},
	}

	for _, row := range cases {
		page, limit, offset := GetSetPagingParms(newContext(row.query))
		st.Expect(t, page, row.page)
		st.Expect(t, limit, row.limit)
		st.Expect(t, offset, row.offset)
	}
}

//
// TestGetListParams01 - what a list gets when the client sends nothing.
//
func TestGetListParams01(t *testing.T) {
	params, err := GetListParams(newContext(""), testOptions)
	st.Expect(t, err, nil)
	st.Expect(t, params, ListParams{Page: 1, Limit: 100, Order: "name COLLATE NOCASE", Sort: "ASC"})
}

//
// TestGetListParams02 - every parameter is read and cleaned.
//
func TestGetListParams02(t *testing.T) {
	params, err := GetListParams(newContext("page=3&limit=500&order=updated_at&sort=Desc&search=%20web%20site%20"), testOptions)
	st.Expect(t, err, nil)
	st.Expect(t, params, ListParams{Page: 3, Limit: 500, Order: "projects.updated_at", Sort: "DESC", Search: "web site"})

	// Every list can be sorted by id, also when the endpoint does not name it.
	params, err = GetListParams(newContext("order=id&limit=1&search=%20"), testOptions)
	st.Expect(t, err, nil)
	st.Expect(t, params, ListParams{Page: 1, Limit: 1, Order: "id", Sort: "ASC"})
}

//
// TestGetListParams03 - a limit that is too high becomes 500, and a page that no database can count
// to is a page past the end and not the first one.
//
func TestGetListParams03(t *testing.T) {
	for _, limit := range []string{"501", "900", "99999999999999999999999"} {
		params, err := GetListParams(newContext("limit="+limit), testOptions)
		st.Expect(t, err, nil)
		st.Expect(t, params.Limit, 500)
	}

	params, err := GetListParams(newContext("limit=500&page=99999999999999999999999"), testOptions)
	st.Expect(t, err, nil)
	st.Expect(t, params.Page*params.Limit > 0, true)
	st.Expect(t, params.Page > 1000000, true)
}

//
// TestGetListParams04 - a wrong value is a 400 that names the parameter.
//
func TestGetListParams04(t *testing.T) {
	cases := []struct{ query, name string }{
		{"limit=0", "limit"},
		{"limit=-1", "limit"},
		{"limit=abc", "limit"},
		{"limit=1.5", "limit"},
		{"page=0", "page"},
		{"page=-99999999999999999999999", "page"},
		{"page=two", "page"},
		{"order=rate", "order"},
		{"order=name%20COLLATE%20NOCASE", "order"},
		{"sort=up", "sort"},
		{"updated_since=yesterday", "updated_since"},
		{"updated_since=2027-03-02", "updated_since"},
		{"updated_since=2027-03-02T09:00:00", "updated_since"},
	}

	for _, row := range cases {
		params, err := GetListParams(newContext(row.query), testOptions)
		st.Expect(t, params, ListParams{})

		var refusal *apperr.Error
		st.Assert(t, errors.As(err, &refusal), true)
		st.Expect(t, refusal.Status, 400)
		st.Expect(t, refusal.Code, "invalid_parameter")
		st.Expect(t, strings.Contains(refusal.Message, "The "+row.name+" parameter"), true)
	}

	_, err := GetListParams(newContext("order=rate"), testOptions)
	st.Expect(t, err.Error(), "The order parameter must be one of: id, name, updated_at.")
}

//
// TestGetListParams05 - updated_since is one moment, in whatever zone it is written.
//
func TestGetListParams05(t *testing.T) {
	moment := time.Date(2027, 3, 2, 17, 0, 0, 250000000, time.UTC)

	for _, value := range []string{"2027-03-02T09:00:00.25-08:00", "2027-03-02T17:00:00.25Z", "2027-03-03T02:00:00.25%2B09:00"} {
		params, err := GetListParams(newContext("updated_since="+value), testOptions)
		st.Expect(t, err, nil)
		st.Assert(t, params.UpdatedSince != nil, true)
		st.Expect(t, params.UpdatedSince.Equal(moment), true)
	}
}

//
// TestGetUpdatedSince01 - an older list reads this parameter alone: not sent, a moment, and not a moment.
//
func TestGetUpdatedSince01(t *testing.T) {
	since, err := GetUpdatedSince(newContext("limit=abc"))
	st.Expect(t, err, nil)
	st.Expect(t, since == nil, true)

	since, err = GetUpdatedSince(newContext("updated_since=2027-03-02T09:00:00-08:00"))
	st.Expect(t, err, nil)
	st.Assert(t, since != nil, true)
	st.Expect(t, since.Equal(time.Date(2027, 3, 2, 17, 0, 0, 0, time.UTC)), true)

	since, err = GetUpdatedSince(newContext("updated_since=yesterday"))
	st.Expect(t, since == nil, true)

	var refusal *apperr.Error
	st.Assert(t, errors.As(err, &refusal), true)
	st.Expect(t, refusal.Code, "invalid_parameter")
}

//
// TestGetListParams06 - the endpoint chooses the first direction, a blank parameter counts as not
// sent, and every list can be sorted by id and updated_at without naming them.
//
func TestGetListParams06(t *testing.T) {
	options := ListOptions{DefaultOrder: "id", DefaultSort: "desc"}

	params, err := GetListParams(newContext("page=&limit=&order=&sort=&search=&updated_since="), options)
	st.Expect(t, err, nil)
	st.Expect(t, params, ListParams{Page: 1, Limit: 100, Order: "id", Sort: "DESC"})

	params, err = GetListParams(newContext("order=updated_at&sort=ASC"), options)
	st.Expect(t, err, nil)
	st.Expect(t, params, ListParams{Page: 1, Limit: 100, Order: "updated_at", Sort: "ASC"})

	// A report whose rows have no updated_at takes it off the list.
	options.Order = map[string]string{"updated_at": ""}
	_, err = GetListParams(newContext("order=updated_at"), options)
	st.Assert(t, err != nil, true)
	st.Expect(t, err.Error(), "The order parameter must be one of: id.")
}

//
// TestGetListParams07 - a sort over several columns turns around as a whole. The last column has no
// direction here, because the query helper adds that one.
//
func TestGetListParams07(t *testing.T) {
	cases := []struct{ sql, order string }{
		{"head", "head"},
		{"head, number", "head DESC, number"},
		{"COALESCE(company, last_name) COLLATE NOCASE, first_name, id", "COALESCE(company, last_name) COLLATE NOCASE DESC, first_name DESC, id"},
		{"due_on IS NULL ASC, due_on", "due_on IS NULL ASC, due_on"},
		{"starred desc, name", "starred desc, name"},
	}

	for _, row := range cases {
		options := ListOptions{Order: map[string]string{"name": row.sql}, DefaultOrder: "name", DefaultSort: "asc"}
		params, err := GetListParams(newContext("sort=desc"), options)
		st.Expect(t, err, nil)
		st.Expect(t, params.Order, row.order)
		st.Expect(t, params.Sort, "DESC")
	}
}

/* End File */
