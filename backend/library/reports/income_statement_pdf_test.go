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
	"regexp"
	"strconv"
	"strings"
	"testing"

	"app.skyclerk.com/backend/library/helpers"
	"app.skyclerk.com/backend/models"
	"github.com/go-pdf/fpdf"
	"github.com/nbio/st"
)

// pageStream finds the parts of an uncompressed PDF that hold drawing commands or other data.
var pageStream = regexp.MustCompile(`(?s)>>\nstream\n(.*?)\nendstream`)

// statementCase is one income statement, and the number of pages it takes.
type statementCase struct {
	name      string
	account   models.Account
	statement IncomeStatement
	pages     int
}

//
// statementCases returns the layouts most likely to break.
//
func statementCases() []statementCase {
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

	return []statementCase{
		{"normal", usd, normal, 1},
		{"empty", usd, IncomeStatement{Start: start, End: start}, 1},
		{"long", models.Account{Name: strings.Repeat("Very Long Company 🎉 ", 10), Locale: "de-DE", Currency: "EUR"}, long, 3},
	}
}

//
// TestRenderIncomeStatementPDF01 renders every case. Set PDF_OUT to a directory to keep the files and
// look at them.
//
func TestRenderIncomeStatementPDF01(t *testing.T) {
	for _, c := range statementCases() {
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
// TestIncomeStatementLayout01 compares the drawing commands of every page with the files in testdata.
// They hold each text with its font, size, color and position, so equal commands mean an equal page.
// Run with UPDATE_GOLDEN=1 to write the files after a wanted change of the layout.
//
func TestIncomeStatementLayout01(t *testing.T) {
	fpdf.SetDefaultCompression(false)
	fpdf.SetDefaultCatalogSort(true)

	defer fpdf.SetDefaultCompression(true)
	defer fpdf.SetDefaultCatalogSort(false)

	for _, c := range statementCases() {
		pdf, err := RenderIncomeStatementPDF(c.account, c.statement)
		st.Expect(t, err, nil)

		got := drawingCommands(pdf)
		st.Expect(t, strings.Count(got, "page "), c.pages)

		file := filepath.Join("testdata", "income_statement_"+c.name+".txt")

		if os.Getenv("UPDATE_GOLDEN") != "" {
			st.Expect(t, os.MkdirAll("testdata", 0755), nil)
			st.Expect(t, os.WriteFile(file, []byte(got), 0644), nil)
		}

		want, err := os.ReadFile(file)
		st.Expect(t, err, nil)

		if got != string(want) {
			t.Errorf("%s: %s", file, firstDifference(got, string(want)))
		}
	}
}

//
// drawingCommands returns the commands of every page, one on a line. They are quoted, because the PDF
// holds its texts in two bytes a letter, which git would treat as a binary file.
//
func drawingCommands(pdf []byte) string {
	var out strings.Builder
	page := 0

	for _, stream := range pageStream.FindAllSubmatch(pdf, -1) {
		if !bytes.Contains(stream[1], []byte(" Tf ET")) {
			continue
		}

		page++
		fmt.Fprintf(&out, "page %d\n", page)

		for _, line := range strings.Split(string(stream[1]), "\n") {
			out.WriteString(strings.Trim(strconv.QuoteToASCII(line), `"`) + "\n")
		}
	}

	return out.String()
}

//
// firstDifference names the first line that is not the same, because a whole page is too long to read.
//
func firstDifference(got string, want string) string {
	gotLines, wantLines := strings.Split(got, "\n"), strings.Split(want, "\n")

	for i := 0; i < min(len(gotLines), len(wantLines)); i++ {
		if gotLines[i] != wantLines[i] {
			return fmt.Sprintf("line %d is %s, want %s", i+1, gotLines[i], wantLines[i])
		}
	}

	return fmt.Sprintf("%d lines, want %d", len(gotLines), len(wantLines))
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
