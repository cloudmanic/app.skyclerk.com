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
// TestSetMessage01 - a reprice says what it changed with a sign, and without an amount when the money stays the same.
// Another line about a project has no sentence, and the lines of the ledger stay as they are.
//
func TestSetMessage01(t *testing.T) {
	jane := User{Id: 7, FirstName: "Jane"}

	for _, row := range []struct {
		line Activity
		want string
	}{
		{Activity{User: jane, Action: "project", SubAction: "reprice", Name: "Website refresh", Amount: 310}, "Jane updated the rate of unbilled time on Website refresh (+310.00)."},
		{Activity{User: jane, Action: "project", SubAction: "reprice", Name: "Website refresh", Amount: -1234.5}, "Jane updated the rate of unbilled time on Website refresh (\u22121234.50)."},
		{Activity{User: jane, Action: "project", SubAction: "reprice", Name: "Website refresh"}, "Jane updated the rate of unbilled time on Website refresh."},
		{Activity{Action: "project", SubAction: "reprice", Name: "100% Brand", Amount: 0.01}, "Unknown updated the rate of unbilled time on 100% Brand (+0.01)."},
		{Activity{User: jane, Action: "project", SubAction: "other", Name: "Website refresh"}, ""},
		{Activity{User: jane, Action: "expense", SubAction: "create", Name: "Home Depot", Amount: -84.12, LedgerId: 912}, "Jane created an expense ledger entry of -84.12 from Home Depot."},
	} {
		row.line.SetMessage()
		st.Expect(t, row.line.Message, row.want)
	}
}

/* End File */
