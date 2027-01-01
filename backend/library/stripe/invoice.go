//
// Date: 5/2/2020
// Author(s): Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2020 Cloudmanic Labs, LLC. All rights reserved.
//

package stripe

import (
	"time"

	stripe "github.com/stripe/stripe-go/v87"
)

// Invoice is what we show about the invoice that a charge paid.
type Invoice struct {
	ID  string
	PDF string

	// The period of the first line. Both are zero when the invoice has no lines.
	PeriodStart time.Time
	PeriodEnd   time.Time
}

// GetInvoicesByPayment returns a customer's invoices by what paid them: the id of a PaymentIntent, or
// of a charge that had none. A charge does not name its invoice, so this is the only way to find it.
func GetInvoicesByPayment(custID string) (map[string]Invoice, error) {
	client, err := Client()

	if err != nil {
		return nil, err
	}

	ctx, cancel := Context()
	defer cancel()

	params := &stripe.InvoiceListParams{Customer: stripe.String(custID)}
	params.Limit = stripe.Int64(100)
	params.AddExpand("data.payments")

	invoices := map[string]Invoice{}

	for row, err := range client.V1Invoices.List(ctx, params).All(ctx) {
		if err != nil {
			return nil, err
		}

		invoice := Invoice{ID: row.ID, PDF: row.InvoicePDF}

		if row.Lines != nil && len(row.Lines.Data) > 0 && row.Lines.Data[0].Period != nil {
			invoice.PeriodStart = toTime(row.Lines.Data[0].Period.Start)
			invoice.PeriodEnd = toTime(row.Lines.Data[0].Period.End)
		}

		if row.Payments == nil {
			continue
		}

		for _, paid := range row.Payments.Data {
			if paid.Payment == nil {
				continue
			}

			if paid.Payment.PaymentIntent != nil {
				invoices[paid.Payment.PaymentIntent.ID] = invoice
			}

			if paid.Payment.Charge != nil {
				invoices[paid.Payment.Charge.ID] = invoice
			}
		}
	}

	return invoices, nil
}
