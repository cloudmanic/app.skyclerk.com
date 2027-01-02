//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package invoicing

// The payment terms that the code names. The others are only in Terms.
const (
	TermsNet30  = "net_30"
	TermsCustom = "custom" // Somebody chose the due date
)

// Term says when an invoice is due.
type Term struct {
	Value string
	Days  int    // From the issue date to the due date. Without a meaning for custom
	Label string // On the screen and on paper. Blank for custom, which shows only the day
}

// Terms is the list to choose from, in the order in which a screen shows it.
var Terms = []Term{
	{Value: "upon_receipt", Days: 0, Label: "Due on receipt"},
	{Value: "net_7", Days: 7, Label: "Net 7"},
	{Value: "net_15", Days: 15, Label: "Net 15"},
	{Value: TermsNet30, Days: 30, Label: "Net 30"},
	{Value: "net_45", Days: 45, Label: "Net 45"},
	{Value: "net_60", Days: 60, Label: "Net 60"},
	{Value: TermsCustom},
}

//
// FindTerm returns the term with this value, and false for a value that is not on the list.
//
func FindTerm(value string) (Term, bool) {
	for _, term := range Terms {
		if term.Value == value {
			return term, true
		}
	}

	return Term{}, false
}

/* End File */
