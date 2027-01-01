//
// Date: 2018-03-22
// Author: Spicer Matthews (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Last Modified: 2018-12-29
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package response

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"reflect"
	"strconv"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/models"
	"app.skyclerk.com/backend/services"
	"github.com/gin-gonic/gin"
)

//
// Add paging info to the response.
//
func AddPagingInfoToHeaders(c *gin.Context, meta models.QueryMetaData) {
	c.Writer.Header().Set("X-Last-Page", strconv.FormatBool(meta.LastPage))
	c.Writer.Header().Set("X-Offset", strconv.Itoa(meta.Offset))
	c.Writer.Header().Set("X-Limit", strconv.Itoa(meta.Limit))
	c.Writer.Header().Set("X-No-Limit-Count", strconv.Itoa(meta.NoLimitCount))
}

//
// Results with meta in the header
//
func ResultsMeta(c *gin.Context, results interface{}, err error, meta models.QueryMetaData) {

	// Put meta data in header.
	AddPagingInfoToHeaders(c, meta)

	// Results
	Results(c, results, err)
}

//
// This is used when we are returning a list of results. Should
// almost never error. If no results are found it will be an empty array.
//
func Results(c *gin.Context, results interface{}, err error) {

	// Return json based on if this was a good result or not.
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "There was an error. Please contact help@skyclerk.com for help."})
	} else {
		if c.DefaultQuery("output", "json") == "pretty" {
			c.String(http.StatusOK, interfaceToPretty(results))
		} else {
			c.JSON(http.StatusOK, results)
		}
	}

}

//
// Respond with an error or object. When we create a new object in the system
//
func RespondCreated(c *gin.Context, payload interface{}, err error) {
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
	} else {
		c.JSON(http.StatusCreated, payload)
	}
}

//
// Respond with an error or object. When we update an object in the system
//
func RespondUpdated(c *gin.Context, payload interface{}, err error) {
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
	} else {
		c.JSON(http.StatusOK, payload)
	}
}

//
// Respond with an error or object. When we deleted the object in the system
//
func RespondDeleted(c *gin.Context, err error) {
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
	} else {
		c.JSON(http.StatusNoContent, nil)
	}
}

//
// Respond with an error.
//
func RespondError(c *gin.Context, err error) {
	c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
}

//
// List writes a page of results with the paging headers. A page at or after the end is the last
// one, also when there are no rows, so a client that loads "until the last page" always stops.
//
func List(c *gin.Context, results interface{}, meta models.QueryMetaData) {
	meta.LastPage = meta.Page >= meta.PageCount
	AddPagingInfoToHeaders(c, meta)

	// Nil would be "null" in the JSON, and a client expects a list.
	if rows := reflect.Indirect(reflect.ValueOf(results)); !rows.IsValid() || (rows.Kind() == reflect.Slice && rows.IsNil()) {
		results = []interface{}{}
	}

	Results(c, results, nil)
}

//
// Fail writes the reply for an error. An apperr.Error keeps its own status and code. Every other error
// is logged and answered with 500, so a client never sees a database message. It also stops the
// handlers that come next, so a check in a middleware cannot be passed by accident.
//
func Fail(c *gin.Context, err error) {
	var refusal *apperr.Error

	if !errors.As(err, &refusal) {
		services.Critical(err)
		refusal = &apperr.Error{
			Status:  http.StatusInternalServerError,
			Code:    apperr.CodeServerError,
			Message: "Something went wrong on our side. Please try again.",
		}
	}

	body := gin.H{"code": refusal.Code}

	if len(refusal.Fields) > 0 {
		body["errors"] = refusal.Fields
	} else {
		body["error"] = refusal.Message
	}

	if len(refusal.Details) > 0 {
		body["details"] = refusal.Details
	}

	c.AbortWithStatusJSON(refusal.Status, body)
}

//
// Take an interface and return a pretty print version in json.
//
func interfaceToPretty(results interface{}) string {

	json, _ := json.Marshal(results)

	return jsonPrettyPrint(string(json))
}

//
// Take Json and and pretty print it.
//
func jsonPrettyPrint(in string) string {
	var out bytes.Buffer

	err := json.Indent(&out, []byte(in), "", "\t")

	if err != nil {
		return in
	}

	return out.String()
}

/* End File */
