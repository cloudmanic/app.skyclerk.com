//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

// The kinds of events in the history of an invoice.
const (
	InvoiceEventCreated = "created"
	InvoiceEventUpdated = "updated"
)

//
// RecordInvoiceEvent is called in the transaction of every change to an invoice, so that the history can never miss one.
// The detail holds the facts that the sentence about the event needs. There is no table for the history, so it stores
// nothing.
//
func RecordInvoiceEvent(tx Datastore, invoice Invoice, kind string, actorUserId uint, detail map[string]interface{}) error {
	return nil
}

/* End File */
