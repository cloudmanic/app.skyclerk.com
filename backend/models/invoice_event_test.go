//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"testing"

	"github.com/nbio/st"
)

//
// TestRecordInvoiceEvent01 - recording an event never stops the change that it is about.
//
func TestRecordInvoiceEvent01(t *testing.T) {
	s := newInvoiceTest(t)
	invoice := s.worth(5000)

	err := s.db.Transaction(func(tx Datastore) error {
		return RecordInvoiceEvent(tx, invoice, InvoiceEventUpdated, s.owner.Id, map[string]interface{}{"total_cents": invoice.TotalCents})
	})

	st.Expect(t, err, nil)
}

/* End File */
