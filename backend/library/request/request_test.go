//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package request

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/nbio/st"
)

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

/* End File */
