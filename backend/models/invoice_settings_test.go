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
// TestGetInvoiceSettings01 - a business without a row gets the defaults, and reading them stores nothing. A zero in a row
// is a choice and not a missing value.
//
func TestGetInvoiceSettings01(t *testing.T) {
	s := newInvoiceTest(t)
	settings, err := s.db.GetInvoiceSettings(33)
	st.Expect(t, err, nil)
	st.Expect(t, settings, InvoiceSettings{AccountId: 33, NumberPrefix: "", NextNumber: 1, NumberPadding: 4})

	count := 0
	st.Expect(t, s.db.New().Model(&InvoiceSettings{}).Count(&count).Error, nil)
	st.Expect(t, count, 0)

	st.Assert(t, s.db.New().Create(&InvoiceSettings{AccountId: 33, NumberPadding: 0, NextNumber: 0}).Error, nil)
	settings, err = s.db.GetInvoiceSettings(33)
	st.Expect(t, err, nil)
	st.Expect(t, []int64{settings.NextNumber, int64(settings.NumberPadding)}, []int64{0, 0})
	s.expectNext("1")
}

//
// TestFollowTypedNumber01 - a typed number changes only the style of the series, in the row that is there or in a new one,
// and only for its own business.
//
func TestFollowTypedNumber01(t *testing.T) {
	s := newInvoiceTest(t)
	st.Assert(t, s.db.New().Create(&InvoiceSettings{AccountId: 34, NumberPrefix: "T-", NextNumber: 5, NumberPadding: 2}).Error, nil)

	expect := func(accountId uint, prefix string, next int64, padding int) {
		t.Helper()
		settings, err := s.db.GetInvoiceSettings(accountId)
		st.Expect(t, err, nil)
		st.Expect(t, settings.NumberPrefix, prefix)
		st.Expect(t, settings.NextNumber, next)
		st.Expect(t, settings.NumberPadding, padding)
	}

	s.numbered("HS-001")
	expect(33, "HS-", 1, 3)
	s.numbered("HS-00200")
	expect(33, "HS-", 1, 5)
	s.numbered("HS-7")
	expect(33, "HS-", 1, 5)
	expect(34, "T-", 5, 2)

	count := 0
	st.Expect(t, s.db.New().Model(&InvoiceSettings{}).Where("account_id = 33").Count(&count).Error, nil)
	st.Expect(t, count, 1)
}

//
// TestNumbersInUse01 - letters must match exactly, and the numbers of another business and of the invoice itself do not
// count.
//
func TestNumbersInUse01(t *testing.T) {
	s := newInvoiceTest(t)
	first := s.numbered("HS-0042")
	s.write(s.numbered("HS-0099").Id, map[string]interface{}{"account_id": 34})

	expect := func(used numbersInUse, number string, taken bool, highest int64) {
		t.Helper()
		has, err := used.Has(number)
		st.Expect(t, err, nil)
		st.Expect(t, has, taken)
		value, err := used.Highest("HS-")
		st.Expect(t, err, nil)
		st.Expect(t, value, highest)
	}

	used := numbersInUse{db: s.db, table: "invoices", accountId: 33}
	expect(used, "HS-0042", true, 42)
	expect(used, "hs-0042", false, 42)
	expect(used, "HS-0099", false, 42)
	used.exceptId = first.Id
	expect(used, "HS-0042", false, 0)
}

/* End File */
