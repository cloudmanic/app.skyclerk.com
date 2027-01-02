//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

// invoiceMover is a call of the model that brings an invoice to another state.
type invoiceMover func(accountId uint, userId uint, id uint, now time.Time) error

// invoiceCopyInput is the body of a duplicate.
type invoiceCopyInput struct {
	models.InvoiceCopyInput
}

//
// Validate has nothing to check. The model does it with everything else that a new invoice needs.
//
func (i *invoiceCopyInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	return nil
}

//
// MarkInvoiceSent marks a draft as sent for an owner who gives it to the client by hand. Skyclerk sends nothing.
//
func (t *Controller) MarkInvoiceSent(c *gin.Context) {
	t.moveInvoice(c, models.InvoiceActionMarkSent, nil, t.db.MarkInvoiceSentByHand)
}

//
// MarkInvoiceDraft takes a sent invoice back to draft.
//
func (t *Controller) MarkInvoiceDraft(c *gin.Context) {
	t.moveInvoice(c, models.InvoiceActionMarkDraft, nil, t.db.MarkInvoiceDraft)
}

//
// WriteOffInvoice closes an invoice whose money nobody expects any more. The body, with a note, can be left out.
//
func (t *Controller) WriteOffInvoice(c *gin.Context) {
	input := models.InvoiceWriteOffInput{}

	t.moveInvoice(c, models.InvoiceActionWriteOff, &input, func(accountId uint, userId uint, id uint, now time.Time) error {
		return t.db.WriteOffInvoice(accountId, userId, id, input.Note, now)
	})
}

//
// ReopenInvoice makes an invoice that was written off one that is owed again.
//
func (t *Controller) ReopenInvoice(c *gin.Context) {
	t.moveInvoice(c, models.InvoiceActionReopen, nil, t.db.ReopenInvoice)
}

//
// DuplicateInvoice makes a new draft with the content of the invoice in the address.
//
func (t *Controller) DuplicateInvoice(c *gin.Context) {
	id, ok := t.findInvoice(c)

	if !ok {
		return
	}

	// Without a body the day is missing, and the reply then says so.
	input := invoiceCopyInput{}
	allowNoBody(c)

	if !t.bindAndValidate(c, &input, "create") {
		return
	}

	invoice, created, err := t.db.DuplicateInvoice(uint(c.MustGet("accountId").(int)), uint(c.MustGet("userId").(int)), id, input.InvoiceCopyInput)

	if err != nil {
		response.Fail(c, err)
		return
	}

	t.replyInvoice(c, createdStatus(created), invoice.Id)
}

// ------------------ Helper Functions --------------------- //

//
// moveInvoice brings the invoice in the address to another state and answers with it. An invoice that is there already stays
// as it is and gets the same reply, so a client can send the request again. The body is read into input after the state is
// checked. Nil = the action has no body.
//
func (t *Controller) moveInvoice(c *gin.Context, action string, input ValidateRequest, move invoiceMover) {
	accountId := uint(c.MustGet("accountId").(int))
	id, ok := idInAddress(c)

	if !ok {
		return
	}

	needed, err := t.db.CheckInvoiceAction(accountId, id, action)

	if err == nil && needed && input != nil {
		allowNoBody(c)

		if !t.bindAndValidate(c, input, "update") {
			return
		}
	}

	// As in UpdateInvoice, a check that uses the network belongs here. The move checks the state again, because it can have
	// changed since.
	if err == nil && needed {
		err = move(accountId, uint(c.MustGet("userId").(int)), id, t.now())
	}

	if err != nil {
		response.Fail(c, err)
		return
	}

	t.replyInvoice(c, http.StatusOK, id)
}

/* End File */
