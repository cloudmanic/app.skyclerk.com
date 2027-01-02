//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package stripe

import (
	"fmt"
	"testing"
	"time"

	"app.skyclerk.com/backend/library/fakestripe"
	"github.com/nbio/st"
)

// TestGetInvoicesByPayment01 - an invoice is found by its PaymentIntent, or by its charge when there is none.
func TestGetInvoicesByPayment01(t *testing.T) {
	fake := useFake(t)
	fake.AddInvoice("", fakestripe.Invoice{Id: "in_1", Customer: "cus_1", PDF: "https://pay.stripe.com/1.pdf", PaymentIntent: "pi_1", PeriodStart: 1767268800, PeriodEnd: 1769947200})
	fake.AddInvoice("", fakestripe.Invoice{Id: "in_2", Customer: "cus_1", PDF: "https://pay.stripe.com/2.pdf", Charge: "ch_2", NoLines: true})
	fake.AddInvoice("", fakestripe.Invoice{Id: "in_3", Customer: "cus_1", PDF: "https://pay.stripe.com/3.pdf"})
	fake.AddInvoice("", fakestripe.Invoice{Id: "in_4", Customer: "cus_2", PDF: "https://pay.stripe.com/4.pdf", PaymentIntent: "pi_4"})

	invoices, err := GetInvoicesByPayment("cus_1")
	st.Expect(t, err, nil)
	st.Expect(t, invoices, map[string]Invoice{
		"pi_1": {ID: "in_1", PDF: "https://pay.stripe.com/1.pdf", PeriodStart: time.Unix(1767268800, 0), PeriodEnd: time.Unix(1769947200, 0)},
		"ch_2": {ID: "in_2", PDF: "https://pay.stripe.com/2.pdf"},
	})
}

// TestGetInvoicesByPayment02 - all pages are read, and a page that fails is an error.
func TestGetInvoicesByPayment02(t *testing.T) {
	fake := useFake(t)

	for i := 0; i < 101; i++ {
		fake.AddInvoice("", fakestripe.Invoice{Id: fmt.Sprintf("in_%d", i), Customer: "cus_1", PaymentIntent: fmt.Sprintf("pi_%d", i), Created: 1767268800 + int64(i)})
	}

	invoices, err := GetInvoicesByPayment("cus_1")
	st.Expect(t, err, nil)
	st.Expect(t, len(invoices), 101)
	st.Expect(t, len(fake.Requests), 2)

	fake.FailNext(500, `{"error": {"type": "api_error", "message": "Something went wrong."}}`)
	_, err = GetInvoicesByPayment("cus_1")
	st.Expect(t, err != nil, true)
}
