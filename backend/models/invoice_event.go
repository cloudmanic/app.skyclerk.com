//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

// The kinds of events in the history of an invoice.
const (
	InvoiceEventCreated     = "created"
	InvoiceEventUpdated     = "updated"
	InvoiceEventMarkedSent  = "marked_sent"
	InvoiceEventMarkedDraft = "marked_draft"
	InvoiceEventWrittenOff  = "written_off"
	InvoiceEventReopened    = "reopened"
)

// onInvoiceEvent hears of every event. Nil = nobody listens. Only tests set it, because no event is stored.
var onInvoiceEvent func(invoice Invoice, kind string, actorUserId uint, detail map[string]interface{})

//
// RecordInvoiceEvent is called in the transaction of every change to an invoice, so that the history can never miss one.
// The detail holds the facts that the sentence about the event needs. There is no table for the history, so it stores
// nothing.
//
func RecordInvoiceEvent(tx Datastore, invoice Invoice, kind string, actorUserId uint, detail map[string]interface{}) error {
	if onInvoiceEvent != nil {
		onInvoiceEvent(invoice, kind, actorUserId, detail)
	}

	return nil
}

/* End File */
