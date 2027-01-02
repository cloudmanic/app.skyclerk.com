//
// Date: 2026-12-26
// Author(s): Spicer Matthews
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package reports

import (
	"math"
	"strconv"

	"app.skyclerk.com/backend/library/money"
	"app.skyclerk.com/backend/library/pdf"
	"app.skyclerk.com/backend/models"
)

// Sizes of the statement's table and footer, in points.
const (
	pdfAmountWidth  = 120.0
	pdfPercentWidth = 80.0
	pdfRowHeight    = 22.0
	pdfFooterName   = 220.0
)

// statementPDF carries the state shared by the drawing functions.
type statementPDF struct {
	*pdf.Document
	money     money.Formatter
	statement IncomeStatement
}

//
// RenderIncomeStatementPDF draws an income statement and returns the PDF file's bytes.
//
func RenderIncomeStatementPDF(account models.Account, statement IncomeStatement) ([]byte, error) {
	name := pdf.CleanText(account.Name)

	p := statementPDF{
		Document:  pdf.New(pdf.Options{Title: "Income Statement - " + name}),
		money:     pdf.NewMoney(account.Locale, account.Currency),
		statement: statement,
	}

	p.OnPage(p.drawColumnHeadings)
	p.drawHeader(name, formatPeriod(statement))
	p.drawSummary()
	p.drawColumnHeadings()
	p.drawSection("Income", statement.Income, "Total income", statement.TotalIncome)
	p.drawSection("Expenses", statement.Expenses, "Total expenses", statement.TotalExpenses)
	p.drawNetIncome()

	return p.Bytes()
}

//
// drawHeader draws the title block at the top of the first page.
//
func (p *statementPDF) drawHeader(name string, period string) {
	p.Fill(pdf.Accent)
	p.Rect(p.Margin, p.Margin, 36, 4, "F")

	p.SetXY(p.Margin, p.Margin+16)
	p.Text("B", 24, pdf.Ink)
	p.CellFormat(p.Width, 30, "Income Statement", "", 1, "L", false, 0, "")

	p.Text("B", 12, pdf.Ink)
	p.CellFormat(p.Width, 18, p.Fit(name, p.Width), "", 1, "L", false, 0, "")

	p.Text("", 10, pdf.Muted)
	p.CellFormat(p.Width, 16, period, "", 1, "L", false, 0, "")
	p.Ln(16)

	// The name is shortened so that the period always fits behind it. It is measured in the font size of
	// this line, with a width that grows with it, because a change of size is written into the page.
	size, _ := p.GetFontSize()
	p.Footer(p.Fit(name, pdfFooterName*size/pdf.FooterSize) + "  |  " + period)
}

//
// drawSummary draws the three headline numbers.
//
func (p *statementPDF) drawSummary() {
	const gap, height = 12.0, 58.0
	width := (p.Width - 2*gap) / 3
	top := p.GetY()

	netColor := pdf.Green
	if p.statement.NetIncome < 0 {
		netColor = pdf.Red
	}

	tiles := []struct {
		label  string
		amount float64
		color  pdf.Color
	}{
		{"Total income", p.statement.TotalIncome, pdf.Ink},
		{"Total expenses", p.statement.TotalExpenses, pdf.Ink},
		{netLabel(p.statement.NetIncome), p.statement.NetIncome, netColor},
	}

	for i, tile := range tiles {
		x := p.Margin + float64(i)*(width+gap)

		p.Fill(pdf.Panel)
		p.Rect(x, top, width, height, "F")

		p.SetXY(x+12, top+10)
		p.Text("", 9, pdf.Muted)
		p.CellFormat(width-24, 12, tile.label, "", 0, "L", false, 0, "")

		p.SetXY(x+12, top+26)
		amount := p.format(tile.amount)
		p.Text("B", 16, tile.color)

		p.ShrinkToFit(amount, width-24)
		p.CellFormat(width-24, 20, amount, "", 0, "L", false, 0, "")
	}

	p.SetXY(p.Margin, top+height+20)
}

//
// drawColumnHeadings labels the columns. It runs at the top of the table on every page.
//
func (p *statementPDF) drawColumnHeadings() {
	p.Text("", 8.5, pdf.Muted)
	p.CellFormat(p.Width-pdfAmountWidth-pdfPercentWidth, 16, "Category", "", 0, "L", false, 0, "")
	p.CellFormat(pdfAmountWidth, 16, "Amount ("+p.money.Currency()+")", "", 0, "R", false, 0, "")
	p.CellFormat(pdfPercentWidth, 16, "% of income", "", 1, "R", false, 0, "")
	p.Rule(pdf.Ink, 0.8)
}

//
// drawSection draws a heading, its category rows and its total.
//
func (p *statementPDF) drawSection(title string, lines []NameValue, totalLabel string, total float64) {
	// Leave room for the heading, one row and the total.
	p.EnsureSpace(38 + 2*pdfRowHeight)
	p.Ln(10)
	p.Text("B", 12, pdf.Ink)
	p.CellFormat(p.Width, 24, title, "", 1, "L", false, 0, "")

	if len(lines) == 0 {
		p.Text("", 10, pdf.Muted)
		p.CellFormat(p.Width, pdfRowHeight, "Nothing recorded in this period", "", 1, "L", false, 0, "")
	}

	for i, line := range lines {
		// Keep the last row with the total so a total never sits alone on a page.
		needed := pdfRowHeight
		if i == len(lines)-1 {
			needed += pdfRowHeight + 4
		}

		p.EnsureSpace(needed)
		p.Text("", 10, pdf.Ink)
		p.amountRow(pdf.CleanText(line.Name), line.Amount, pdfRowHeight)
		p.Rule(pdf.RuleGrey, 0.4)
	}

	p.Rule(pdf.Ink, 0.8)
	p.Text("B", 10, pdf.Ink)
	p.amountRow(totalLabel, total, pdfRowHeight+4)
}

//
// drawNetIncome draws the bottom line with the double underline accountants expect.
//
func (p *statementPDF) drawNetIncome() {
	p.EnsureSpace(56)
	p.Ln(14)
	p.Rule(pdf.Ink, 0.8)
	p.Text("B", 13, pdf.Ink)
	p.amountRow(netLabel(p.statement.NetIncome), p.statement.NetIncome, 32)
	p.Rule(pdf.Ink, 0.8)
	p.Ln(2.5)
	p.Rule(pdf.Ink, 0.8)
}

//
// amountRow draws a label, an amount and that amount's share of income in the current font.
//
func (p *statementPDF) amountRow(label string, amount float64, height float64) {
	labelWidth := p.Width - pdfAmountWidth - pdfPercentWidth

	p.CellFormat(labelWidth, height, p.Fit(label, labelWidth-12), "", 0, "L", false, 0, "")

	printed := p.format(amount)
	size, _ := p.GetFontSize()
	p.ShrinkToFit(printed, pdfAmountWidth)
	p.CellFormat(pdfAmountWidth, height, printed, "", 0, "R", false, 0, "")
	p.SetFontSize(size)

	p.CellFormat(pdfPercentWidth, height, percent(p.money, amount, p.statement.TotalIncome), "", 1, "R", false, 0, "")
}

//
// format prints an amount with its currency symbol, with parentheses around negatives as accountants do.
// The statement's amounts have two decimals already, so nothing is lost in cents.
//
func (p *statementPDF) format(v float64) string {
	return p.money.FormatAccounting(int64(math.Round(v * 100)))
}

//
// percent prints an amount as a share of income. Without income there is no meaningful share.
//
func percent(m money.Formatter, v float64, income float64) string {
	if income <= 0 {
		return "–"
	}

	share := math.Abs(v / income * 100)

	// Number would round the decimal digits, which gives 0.1 more for some shares. Rounding the value
	// itself keeps a statement equal to the copy of it that somebody has printed.
	rounded, _ := strconv.ParseFloat(strconv.FormatFloat(share, 'f', 1, 64), 64)
	s := m.Number(rounded, 1) + "%"

	// Tiny income gives huge shares that say nothing and do not fit the column.
	if share >= 1000 {
		s = ">999%"
	}

	if v < 0 {
		return "(" + s + ")"
	}

	return s
}

//
// netLabel names the bottom line.
//
func netLabel(net float64) string {
	if net < 0 {
		return "Net loss"
	}

	return "Net income"
}

//
// formatPeriod describes the dates the statement covers.
//
func formatPeriod(statement IncomeStatement) string {
	const layout = "January 2, 2006"

	if statement.Start.Equal(statement.End) {
		return statement.Start.Format(layout)
	}

	return statement.Start.Format(layout) + " – " + statement.End.Format(layout)
}

/* End File */
