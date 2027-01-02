//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/response"
)

//
// GetTimerPicker returns every project and task that somebody can track time to, and what the caller used last. It is
// open to every role, so it never shows money or contact details.
//
func (t *Controller) GetTimerPicker(c *gin.Context) {
	accountId := uint(c.MustGet("accountId").(int))
	userId := uint(c.MustGet("userId").(int))

	picker, err := t.db.GetTimerPicker(accountId, userId, strings.TrimSpace(c.Query("search")))

	if err != nil {
		response.Fail(c, err)
		return
	}

	respondWithETag(c, picker)
}

//
// respondWithETag writes the payload with an ETag made from its JSON. The client may keep it, but must ask before using it.
//
func respondWithETag(c *gin.Context, payload interface{}) {
	body, err := json.Marshal(payload)

	if err != nil {
		response.Fail(c, err)
		return
	}

	respondWithVersion(c, body, body, "private, no-cache")
}

//
// respondWithVersion writes a JSON body with an ETag made from its version, which leaves out what changes with every
// request. When the client has this version already, the reply is a 304 without a body.
//
func respondWithVersion(c *gin.Context, body []byte, version []byte, cacheControl string) {
	sum := sha256.Sum256(version)
	tag := hex.EncodeToString(sum[:])[:32]

	c.Header("ETag", `W/"`+tag+`"`)
	c.Header("Cache-Control", cacheControl)

	if hasETag(c.Request.Header["If-None-Match"], tag) {
		// The gzip middleware has set this already, and some clients would try to unpack the missing body.
		c.Writer.Header().Del("Content-Encoding")
		c.Status(http.StatusNotModified)

		return
	}

	c.Data(http.StatusOK, "application/json; charset=utf-8", body)
}

//
// hasETag says whether the values of an If-None-Match header name this version. Only the text between the quotes
// counts, because a proxy may add or remove the W/ in front.
//
func hasETag(headers []string, tag string) bool {
	for _, header := range headers {
		if strings.TrimSpace(header) == "*" {
			return true
		}

		// Every second part is between quotes.
		for key, part := range strings.Split(header, `"`) {
			if key%2 == 1 && part == tag {
				return true
			}
		}
	}

	return false
}

/* End File */
