//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"io"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/response"
)

// postmarkEventsUser is the user name in the address of the webhook.
const postmarkEventsUser = "postmark"

// maxEventBytes is the largest report that is read. A report is small, and anybody can call this address.
const maxEventBytes = 1 << 20

// bouncesThatAreNone are reports that come as a bounce while the email may still arrive, or that are not about
// delivery at all.
var bouncesThatAreNone = map[string]bool{
	"Transient":     true,
	"AutoResponder": true,
	"Subscribe":     true,
	"Unsubscribe":   true,
	"AddressChange": true,
}

//
// DoPostmarkEventsWebhook stores what the mail provider says about an email to a customer: it arrived, it came back,
// or it was marked as spam.
//
// An email that we do not know gets a 200 too. The provider repeats a report until it gets one, and Skyclerk's
// emails to its own users are not stored.
//
func (t *Controller) DoPostmarkEventsWebhook(c *gin.Context) {
	user, password, _ := c.Request.BasicAuth()

	if !sameText(postmarkEventsUser, user) || !isSecret("POSTMARK_WEBHOOK_SECRET", password) {
		response.Fail(c, apperr.Unauthorized("Not allowed."))
		return
	}

	body, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, maxEventBytes))

	if err != nil || !gjson.ValidBytes(body) {
		response.Fail(c, apperr.BadInput(apperr.CodeInvalidJson, "The body is not valid JSON."))
		return
	}

	if err := t.storeEmailEvent(gjson.ParseBytes(body)); err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{})
}

//
// storeEmailEvent changes the status of the email that a report is about.
//
func (t *Controller) storeEmailEvent(event gjson.Result) error {
	kind := event.Get("RecordType").String()
	isBounce := kind == "Bounce" && !bouncesThatAreNone[event.Get("Type").String()]
	isSpam := kind == "SpamComplaint"

	if kind != "Delivery" && !isBounce && !isSpam {
		return nil
	}

	m, found, err := t.db.GetReportedEmailMessage(event.Get("MessageID").String(), uint(event.Get("Metadata.email_message_id").Uint()))

	if err != nil || !found {
		return err
	}

	if kind == "Delivery" {
		return t.db.SetEmailMessageDelivered(m.Id, eventTime(event, "DeliveredAt"))
	}

	reason := event.Get("Description").String()

	if isSpam {
		reason = "marked as spam"
	}

	return t.db.SetEmailMessageBounced(m.Id, eventTime(event, "BouncedAt"), event.Get("Email").String()+": "+reason)
}

//
// eventTime reads a moment of a report. One that cannot be read becomes now, because the report itself still counts.
//
func eventTime(event gjson.Result, field string) time.Time {
	moment, err := time.Parse(time.RFC3339, event.Get(field).String())

	if err != nil {
		return time.Now()
	}

	return moment
}

/* End File */
