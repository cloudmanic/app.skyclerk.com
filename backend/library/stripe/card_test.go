//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package stripe

import (
	"testing"

	"github.com/nbio/st"
)

// TestCreditCards01 - cards can be added, listed and deleted.
func TestCreditCards01(t *testing.T) {
	fake := useFake(t)
	custID, _ := AddCustomer("Jane", "Wells", "jane@example.com", 33)

	visa, err := AddCreditCardByToken(custID, "tok_visa")
	st.Expect(t, err, nil)
	amex, err := AddCreditCardByToken(custID, "tok_amex")
	st.Expect(t, err, nil)
	st.Expect(t, fake.Sent("POST", "/v1/customers/"+custID+"/sources")[0].Form.Get("source"), "tok_visa")

	cards, err := ListAllCreditCards(custID)
	st.Expect(t, err, nil)
	st.Expect(t, cards, []string{amex, visa})
	st.Expect(t, fake.Sent("GET", "/v1/customers/"+custID+"/sources")[0].Form.Get("limit"), "100")

	st.Expect(t, DeleteCreditCard(custID, visa), nil)
	cards, err = ListAllCreditCards(custID)
	st.Expect(t, err, nil)
	st.Expect(t, cards, []string{amex})
}

// TestCreditCards02 - errors come back, also the one of a list.
func TestCreditCards02(t *testing.T) {
	fake := useFake(t)
	custID, _ := AddCustomer("Jane", "Wells", "jane@example.com", 33)

	fake.DeclineNextCard("Your card was declined.")
	_, err := AddCreditCardByToken(custID, "tok_visa")
	st.Expect(t, DeclineMessage(err), "Your card was declined.")

	_, err = ListAllCreditCards("cus_unknown")
	st.Expect(t, err != nil, true)
	st.Expect(t, DeleteCreditCard(custID, "card_unknown") != nil, true)
}
