//
// Date: 2026-12-26
// Author(s): Spicer Matthews
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package reports

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"app.skyclerk.com/backend/library/helpers"
	"app.skyclerk.com/backend/models"
	"github.com/nbio/st"
)

//
// TestRenderIncomeStatementPDF01 renders the layouts most likely to break. Set PDF_OUT to a
// directory to keep the files and look at them.
//
func TestRenderIncomeStatementPDF01(t *testing.T) {
	usd := models.Account{Name: "Blue Heron Studio, LLC", Locale: "en-US", Currency: "USD"}
	start := helpers.ParseDateNoError("2026-01-01")
	end := helpers.ParseDateNoError("2026-12-31")

	normal := IncomeStatement{
		Start:         start,
		End:           end,
		Income:        []NameValue{{"Sales", 184250.75}, {"Stripe Charges", 42310.20}, {"Other Income", 1200}, {"Returns", -2150.50}},
		Expenses:      []NameValue{{"Contractors & Freelancers", 48200}, {"Rent Or Lease", 24000}, {"Office Expense", 6120.44}, {"Travel", 3985.10}, {"Payment Processing Fee", 1269.31}},
		TotalIncome:   225610.45,
		TotalExpenses: 83574.85,
		NetIncome:     142035.60,
	}

	// A loss that spans pages, with names that are hard to draw.
	long := IncomeStatement{Start: start, End: end, Income: []NameValue{{"Café ☕ 🎉 日本", 100}}, TotalIncome: 100}

	for i := 0; i < 70; i++ {
		long.Expenses = append(long.Expenses, NameValue{fmt.Sprintf("Category %d %s", i, strings.Repeat("long name ", i%12)), 12345678.9})
		long.TotalExpenses += 12345678.9
	}

	long.NetIncome = long.TotalIncome - long.TotalExpenses

	cases := []struct {
		name      string
		account   models.Account
		statement IncomeStatement
		pages     int
	}{
		{"normal", usd, normal, 1},
		{"empty", usd, IncomeStatement{Start: start, End: start}, 1},
		{"long", models.Account{Name: strings.Repeat("Very Long Company 🎉 ", 10), Locale: "de-DE", Currency: "EUR"}, long, 3},
	}

	for _, c := range cases {
		pdf, err := RenderIncomeStatementPDF(c.account, c.statement)

		st.Expect(t, err, nil)
		st.Expect(t, bytes.HasPrefix(pdf, []byte("%PDF-")), true)
		st.Expect(t, bytes.Count(pdf, []byte("/Type /Page\n")), c.pages)

		if dir := os.Getenv("PDF_OUT"); dir != "" {
			st.Expect(t, os.WriteFile(filepath.Join(dir, c.name+".pdf"), pdf, 0644), nil)
		}
	}
}

//
// TestMoneyFormatter01 checks negatives, locales, currencies without decimals and bad settings.
//
func TestMoneyFormatter01(t *testing.T) {
	st.Expect(t, newMoneyFormatter("en-US", "USD").format(1234567.5), "$1,234,567.50")
	st.Expect(t, newMoneyFormatter("en-US", "USD").format(-42), "($42.00)")
	st.Expect(t, newMoneyFormatter("de-DE", "EUR").format(1234.5), "€1.234,50")
	st.Expect(t, newMoneyFormatter("ja-JP", "JPY").format(1234), "¥1,234")
	st.Expect(t, newMoneyFormatter("", "nope").format(1), "$1.00")
	st.Expect(t, newMoneyFormatter("rm-CH", "CHF").symbol, "CHF\u00a0")
	st.Expect(t, newMoneyFormatter("th-TH", "THB").format(1234.5), "THB\u00a01,234.50")
	st.Expect(t, fontHas(robotoRegular, newMoneyFormatter("ar-EG", "EGP").format(1234567890)), true)
	st.Expect(t, newMoneyFormatter("en-US", "USD").percent(25, 200), "12.5%")
	st.Expect(t, newMoneyFormatter("en-US", "USD").percent(25, 0), "–")
	st.Expect(t, newMoneyFormatter("en-US", "USD").percent(-5000, 10), "(>999%)")
}

/* End File */
