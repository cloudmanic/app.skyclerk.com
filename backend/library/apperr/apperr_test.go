//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package apperr

import (
	"testing"

	"github.com/nbio/st"
)

//
// TestConstructors01 - each constructor gives its status, its code and its sentence.
//
func TestConstructors01(t *testing.T) {
	cases := []struct {
		err     *Error
		status  int
		code    string
		message string
	}{
		{BadInput("invalid_parameter", "The page parameter is wrong."), 400, "invalid_parameter", "The page parameter is wrong."},
		{Invalid(map[string]string{"name": "Required."}), 400, "validation_failed", "One or more fields are wrong."},
		{Unauthorized("Not allowed."), 401, "unauthorized", "Not allowed."},
		{Forbidden("Only an owner can do this."), 403, "forbidden", "Only an owner can do this."},
		{NotFound("Project"), 404, "not_found", "Project not found."},
		{Conflict("in_use", "This task has tracked time."), 409, "in_use", "This task has tracked time."},
		{Refused("project_archived", "This project is archived."), 422, "project_archived", "This project is archived."},
	}

	for _, row := range cases {
		st.Expect(t, row.err.Status, row.status)
		st.Expect(t, row.err.Code, row.code)
		st.Expect(t, row.err.Message, row.message)
		st.Expect(t, len(row.err.Details), 0)
	}

	st.Expect(t, cases[1].err.Fields, map[string]string{"name": "Required."})
	st.Expect(t, len(cases[0].err.Fields), 0)
}

//
// TestError01 - the text is the sentence, and for a validation error its fields in a fixed order.
//
func TestError01(t *testing.T) {
	st.Expect(t, NotFound("Project").Error(), "Project not found.")
	st.Expect(t, Invalid(nil).Error(), "One or more fields are wrong.")
	st.Expect(t, Invalid(map[string]string{"rate": "Too high.", "name": "Required."}).Error(), "name: Required. rate: Too high.")
}

//
// TestWith01 - facts are added to the error itself, one after the other.
//
func TestWith01(t *testing.T) {
	err := Conflict("in_use", "This project has tracked time.")

	st.Expect(t, err.With("time_entries", 42).With("invoices", 3) == err, true)
	st.Expect(t, err.Details, map[string]interface{}{"time_entries": 42, "invoices": 3})
}

/* End File */
