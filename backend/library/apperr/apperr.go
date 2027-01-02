//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

// Package apperr holds the errors that the API shows to a client as they are. It imports nothing
// from this repo, so models, libraries and controllers can all return its errors.
package apperr

import (
	"net/http"
	"sort"
	"strings"
)

// The codes that more than one endpoint uses. A client compares them letter for letter, so each
// has one spelling, here. A code that only one endpoint uses is written where it is used.
const (
	CodeValidationFailed = "validation_failed"
	CodeInvalidJson      = "invalid_json"
	CodeInvalidParameter = "invalid_parameter"
	CodeUnauthorized     = "unauthorized"
	CodeForbidden        = "forbidden"
	CodeNotFound         = "not_found"
	CodeInUse            = "in_use"
	CodeLocked           = "locked"
	CodeDuplicate        = "duplicate"
	CodeClientUuidInUse  = "client_uuid_in_use"
	CodeOwnerRequired    = "owner_required"
	CodeTimerRunning     = "timer_running"
	CodeTaskArchived     = "task_archived"
	CodeTaskNotOnProject = "task_not_on_project"
	CodeProjectArchived  = "project_archived"
	CodeHasInvoices      = "has_invoices"
	CodeClientArchived   = "client_archived"
	CodeChangedElsewhere = "changed_elsewhere"
	CodeWrongState       = "wrong_state"
	CodeTooManyRequests  = "too_many_requests"
	CodeServerError      = "server_error"
)

// Error is a refusal that the API can show to a client as it is.
type Error struct {
	Status  int                    // HTTP status
	Code    string                 // machine code, snake_case
	Message string                 // one sentence for a person
	Fields  map[string]string      // field name -> message, only for validation
	Details map[string]interface{} // extra facts, such as counts; optional
}

//
// Error returns the sentence for a person. A validation error lists its fields, because its own
// sentence does not say in a log or an import what is wrong.
//
func (e *Error) Error() string {
	if len(e.Fields) == 0 {
		return e.Message
	}

	lines := []string{}

	for name, message := range e.Fields {
		lines = append(lines, name+": "+message)
	}

	sort.Strings(lines)

	return strings.Join(lines, " ")
}

//
// With adds a fact to Details and returns the same error, so it can follow a constructor.
//
func (e *Error) With(key string, value interface{}) *Error {
	if e.Details == nil {
		e.Details = map[string]interface{}{}
	}

	e.Details[key] = value

	return e
}

//
// BadInput is for a request that is wrong as a whole, such as a query parameter that cannot be read.
//
func BadInput(code string, message string) *Error {
	return &Error{Status: http.StatusBadRequest, Code: code, Message: message}
}

//
// Invalid is for fields of a body that did not pass their checks.
//
func Invalid(fields map[string]string) *Error {
	return &Error{Status: http.StatusBadRequest, Code: CodeValidationFailed, Message: "One or more fields are wrong.", Fields: fields}
}

//
// Unauthorized is for a call from another service that does not know the shared secret.
//
func Unauthorized(message string) *Error {
	return &Error{Status: http.StatusUnauthorized, Code: CodeUnauthorized, Message: message}
}

//
// Forbidden is for a person whose role may not do this.
//
func Forbidden(message string) *Error {
	return &Error{Status: http.StatusForbidden, Code: CodeForbidden, Message: message}
}

//
// NotFound is for a row that does not exist in this business. A row of another business gives the
// same error, so the reply does not reveal that it exists.
//
func NotFound(what string) *Error {
	return &Error{Status: http.StatusNotFound, Code: CodeNotFound, Message: what + " not found."}
}

//
// Conflict is for a row whose state does not allow the change: in use, locked or a duplicate.
//
func Conflict(code string, message string) *Error {
	return &Error{Status: http.StatusConflict, Code: code, Message: message}
}

//
// Refused is for a request that is well formed but that a business rule does not allow.
//
func Refused(code string, message string) *Error {
	return &Error{Status: http.StatusUnprocessableEntity, Code: code, Message: message}
}

/* End File */
