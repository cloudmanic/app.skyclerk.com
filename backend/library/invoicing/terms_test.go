//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package invoicing

import (
	"fmt"
	"strings"
	"testing"

	"github.com/nbio/st"
)

//
// TestTerms01 - the list, with the days and the words of each.
//
func TestTerms01(t *testing.T) {
	lines := []string{}

	for _, term := range Terms {
		lines = append(lines, fmt.Sprintf("%s %d %s", term.Value, term.Days, term.Label))
	}

	st.Expect(t, strings.Join(lines, "\n"), strings.Join([]string{
		"upon_receipt 0 Due on receipt",
		"net_7 7 Net 7",
		"net_15 15 Net 15",
		"net_30 30 Net 30",
		"net_45 45 Net 45",
		"net_60 60 Net 60",
		"custom 0 ",
	}, "\n"))
}

//
// TestFindTerm01 - a value is found letter for letter, and only when it is on the list.
//
func TestFindTerm01(t *testing.T) {
	term, found := FindTerm("net_45")
	st.Expect(t, found, true)
	st.Expect(t, term.Days, 45)

	for _, value := range []string{"", "net_31", "Net 30", "NET_30"} {
		_, found := FindTerm(value)
		st.Expect(t, found, false)
	}
}

/* End File */
