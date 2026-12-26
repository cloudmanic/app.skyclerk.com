//
// Date: 2026-12-26
// Author(s): Spicer Matthews
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package reports

import (
	"bytes"
	_ "embed"
	"fmt"
	"math"
	"strings"
	"unicode"

	"github.com/go-pdf/fpdf"
	"golang.org/x/image/font/sfnt"
	"golang.org/x/text/currency"
	"golang.org/x/text/language"
	"golang.org/x/text/message"
	"golang.org/x/text/number"

	"app.skyclerk.com/backend/models"
)

//go:embed fonts/Roboto-Regular.ttf
var robotoRegular []byte

//go:embed fonts/Roboto-Bold.ttf
var robotoBold []byte

// Page geometry in points, for US Letter.
const (
	pdfFont         = "Roboto"
	pdfMargin       = 54.0
	pdfWidth        = 504.0
	pdfBottom       = 720.0
	pdfAmountWidth  = 120.0
	pdfPercentWidth = 80.0
	pdfRowHeight    = 22.0
)

// rgb is a color in the PDF.
type rgb struct{ r, g, b int }

var (
	colorInk    = rgb{27, 33, 37}
	colorMuted  = rgb{112, 120, 125}
	colorRule   = rgb{220, 220, 219}
	colorPanel  = rgb{246, 247, 247}
	colorAccent = rgb{237, 177, 1}
	colorGreen  = rgb{81, 124, 53}
	colorRed    = rgb{203, 13, 13}
)

// moneyFormatter prints amounts the way the account's locale and currency expect.
type moneyFormatter struct {
	printer  *message.Printer
	currency string
	symbol   string
	scale    int
}

// statementPDF carries the state shared by the drawing functions.
type statementPDF struct {
	*fpdf.Fpdf
	money     moneyFormatter
	statement IncomeStatement
}

//
// RenderIncomeStatementPDF draws an income statement and returns the PDF file's bytes.
//
func RenderIncomeStatementPDF(account models.Account, statement IncomeStatement) ([]byte, error) {
	p := statementPDF{
		Fpdf:      fpdf.New("P", "pt", "Letter", ""),
		money:     newMoneyFormatter(account.Locale, account.Currency),
		statement: statement,
	}

	name := cleanText(account.Name)
	period := formatPeriod(statement)

	p.AddUTF8FontFromBytes(pdfFont, "", robotoRegular)
	p.AddUTF8FontFromBytes(pdfFont, "B", robotoBold)
	p.SetTitle("Income Statement - "+name, true)
	p.SetMargins(pdfMargin, pdfMargin, pdfMargin)
	p.SetCellMargin(0)

	// Page breaks are handled by ensureSpace so a heading is never split from its rows.
	p.SetAutoPageBreak(false, 0)
	p.AliasNbPages("{pages}")
	p.SetFooterFunc(func() { p.drawFooter(name, period) })

	p.AddPage()
	p.drawHeader(name, period)
	p.drawSummary()
	p.drawColumnHeadings()
	p.drawSection("Income", statement.Income, "Total income", statement.TotalIncome)
	p.drawSection("Expenses", statement.Expenses, "Total expenses", statement.TotalExpenses)
	p.drawNetIncome()

	var buf bytes.Buffer

	if err := p.Output(&buf); err != nil {
		return nil, err
	}

	// Return happy.
	return buf.Bytes(), nil
}

//
// drawHeader draws the title block at the top of the first page.
//
func (p *statementPDF) drawHeader(name string, period string) {
	p.fill(colorAccent)
	p.Rect(pdfMargin, pdfMargin, 36, 4, "F")

	p.SetXY(pdfMargin, pdfMargin+16)
	p.text("B", 24, colorInk)
	p.CellFormat(pdfWidth, 30, "Income Statement", "", 1, "L", false, 0, "")

	p.text("B", 12, colorInk)
	p.CellFormat(pdfWidth, 18, p.fit(name, pdfWidth), "", 1, "L", false, 0, "")

	p.text("", 10, colorMuted)
	p.CellFormat(pdfWidth, 16, period, "", 1, "L", false, 0, "")
	p.Ln(16)
}

//
// drawSummary draws the three headline numbers.
//
func (p *statementPDF) drawSummary() {
	const gap, height = 12.0, 58.0
	width := (pdfWidth - 2*gap) / 3
	top := p.GetY()

	netColor := colorGreen
	if p.statement.NetIncome < 0 {
		netColor = colorRed
	}

	tiles := []struct {
		label  string
		amount float64
		color  rgb
	}{
		{"Total income", p.statement.TotalIncome, colorInk},
		{"Total expenses", p.statement.TotalExpenses, colorInk},
		{netLabel(p.statement.NetIncome), p.statement.NetIncome, netColor},
	}

	for i, tile := range tiles {
		x := pdfMargin + float64(i)*(width+gap)

		p.fill(colorPanel)
		p.Rect(x, top, width, height, "F")

		p.SetXY(x+12, top+10)
		p.text("", 9, colorMuted)
		p.CellFormat(width-24, 12, tile.label, "", 0, "L", false, 0, "")

		p.SetXY(x+12, top+26)
		amount := p.money.format(tile.amount)
		p.text("B", 16, tile.color)

		p.shrinkToFit(amount, width-24)
		p.CellFormat(width-24, 20, amount, "", 0, "L", false, 0, "")
	}

	p.SetXY(pdfMargin, top+height+20)
}

//
// drawColumnHeadings labels the columns. It runs at the top of the table on every page.
//
func (p *statementPDF) drawColumnHeadings() {
	p.text("", 8.5, colorMuted)
	p.CellFormat(pdfWidth-pdfAmountWidth-pdfPercentWidth, 16, "Category", "", 0, "L", false, 0, "")
	p.CellFormat(pdfAmountWidth, 16, "Amount ("+p.money.currency+")", "", 0, "R", false, 0, "")
	p.CellFormat(pdfPercentWidth, 16, "% of income", "", 1, "R", false, 0, "")
	p.rule(colorInk, 0.8)
}

//
// drawSection draws a heading, its category rows and its total.
//
func (p *statementPDF) drawSection(title string, lines []NameValue, totalLabel string, total float64) {
	// Leave room for the heading, one row and the total.
	p.ensureSpace(38 + 2*pdfRowHeight)
	p.Ln(10)
	p.text("B", 12, colorInk)
	p.CellFormat(pdfWidth, 24, title, "", 1, "L", false, 0, "")

	if len(lines) == 0 {
		p.text("", 10, colorMuted)
		p.CellFormat(pdfWidth, pdfRowHeight, "Nothing recorded in this period", "", 1, "L", false, 0, "")
	}

	for i, line := range lines {
		// Keep the last row with the total so a total never sits alone on a page.
		needed := pdfRowHeight
		if i == len(lines)-1 {
			needed += pdfRowHeight + 4
		}

		p.ensureSpace(needed)
		p.text("", 10, colorInk)
		p.amountRow(cleanText(line.Name), line.Amount, pdfRowHeight)
		p.rule(colorRule, 0.4)
	}

	p.rule(colorInk, 0.8)
	p.text("B", 10, colorInk)
	p.amountRow(totalLabel, total, pdfRowHeight+4)
}

//
// drawNetIncome draws the bottom line with the double underline accountants expect.
//
func (p *statementPDF) drawNetIncome() {
	p.ensureSpace(56)
	p.Ln(14)
	p.rule(colorInk, 0.8)
	p.text("B", 13, colorInk)
	p.amountRow(netLabel(p.statement.NetIncome), p.statement.NetIncome, 32)
	p.rule(colorInk, 0.8)
	p.Ln(2.5)
	p.rule(colorInk, 0.8)
}

//
// drawFooter identifies every page, so a loose printed page can still be placed.
//
func (p *statementPDF) drawFooter(name string, period string) {
	p.SetXY(pdfMargin, 744)
	p.text("", 8, colorMuted)
	p.CellFormat(pdfWidth-80, 12, p.fit(name, 220)+"  |  "+period, "", 0, "L", false, 0, "")

	// The library aligns using the placeholder's width, so widen the cell by the difference
	// to put the real page count against the margin.
	extra := p.GetStringWidth("{pages}") - p.GetStringWidth("0")
	p.CellFormat(80+extra, 12, fmt.Sprintf("Page %d of {pages}", p.PageNo()), "", 0, "R", false, 0, "")
}

//
// amountRow draws a label, an amount and that amount's share of income in the current font.
//
func (p *statementPDF) amountRow(label string, amount float64, height float64) {
	labelWidth := pdfWidth - pdfAmountWidth - pdfPercentWidth

	p.CellFormat(labelWidth, height, p.fit(label, labelWidth-12), "", 0, "L", false, 0, "")

	money := p.money.format(amount)
	size, _ := p.GetFontSize()
	p.shrinkToFit(money, pdfAmountWidth)
	p.CellFormat(pdfAmountWidth, height, money, "", 0, "R", false, 0, "")
	p.SetFontSize(size)

	p.CellFormat(pdfPercentWidth, height, p.money.percent(amount, p.statement.TotalIncome), "", 1, "R", false, 0, "")
}

//
// ensureSpace starts a new page when the given height does not fit on this one.
//
func (p *statementPDF) ensureSpace(height float64) {
	if p.GetY()+height > pdfBottom {
		p.AddPage()
		p.drawColumnHeadings()
	}
}

//
// rule draws a full width line at the current position.
//
func (p *statementPDF) rule(color rgb, weight float64) {
	p.SetDrawColor(color.r, color.g, color.b)
	p.SetLineWidth(weight)
	p.Line(pdfMargin, p.GetY(), pdfMargin+pdfWidth, p.GetY())
}

//
// text sets the font style, size and color for the text that follows.
//
func (p *statementPDF) text(style string, size float64, color rgb) {
	p.SetFont(pdfFont, style, size)
	p.SetTextColor(color.r, color.g, color.b)
}

//
// fill sets the color for the shapes that follow.
//
func (p *statementPDF) fill(color rgb) {
	p.SetFillColor(color.r, color.g, color.b)
}

//
// fit shortens text with an ellipsis until it fits the width in the current font.
//
func (p *statementPDF) fit(s string, width float64) string {
	if p.GetStringWidth(s) <= width {
		return s
	}

	runes := []rune(s)

	for len(runes) > 0 && p.GetStringWidth(string(runes)+"…") > width {
		runes = runes[:len(runes)-1]
	}

	return strings.TrimSpace(string(runes)) + "…"
}

//
// shrinkToFit lowers the font size when text is too wide, so a large amount is never cut or overlapped.
//
func (p *statementPDF) shrinkToFit(s string, width float64) {
	size, _ := p.GetFontSize()

	if w := p.GetStringWidth(s); w > width {
		p.SetFontSize(size * width / w)
	}
}

//
// newMoneyFormatter builds a formatter, using US English and US dollars for unknown values.
//
func newMoneyFormatter(locale string, code string) moneyFormatter {
	tag, err := language.Parse(locale)

	if err != nil {
		tag = language.AmericanEnglish
	}

	// The PDF font has no other digits, such as the Arabic ones some locales default to.
	if latin, err := tag.SetTypeForKey("nu", "latn"); err == nil {
		tag = latin
	}

	unit, err := currency.ParseISO(code)

	if err != nil {
		unit = currency.USD
	}

	// Some currencies, such as the yen, have no decimals.
	scale, _ := currency.Standard.Rounding(unit)

	return moneyFormatter{
		printer:  message.NewPrinter(tag),
		currency: unit.String(),
		symbol:   currencySymbol(unit),
		scale:    scale,
	}
}

//
// currencySymbol returns the text to put before an amount. It falls back to the currency code
// when the PDF font cannot draw the symbol, and adds a space after letters, as in "CHF 10.00".
//
func currencySymbol(unit currency.Unit) string {
	symbol := message.NewPrinter(language.AmericanEnglish).Sprint(currency.NarrowSymbol(unit))

	if !fontHas(robotoRegular, symbol) || !fontHas(robotoBold, symbol) {
		symbol = unit.String()
	}

	if last := []rune(symbol); len(last) > 0 && unicode.IsLetter(last[len(last)-1]) {
		symbol += "\u00a0"
	}

	return symbol
}

//
// fontHas reports whether a font can draw every character of the text.
//
func fontHas(ttf []byte, s string) bool {
	font, err := sfnt.Parse(ttf)

	if err != nil {
		return false
	}

	var buf sfnt.Buffer

	for _, r := range s {
		if index, err := font.GlyphIndex(&buf, r); err != nil || index == 0 {
			return false
		}
	}

	return true
}

//
// format prints an amount with its currency symbol, with parentheses around negatives as accountants do.
//
func (m moneyFormatter) format(v float64) string {
	s := m.symbol + m.printer.Sprint(number.Decimal(math.Abs(v), number.Scale(m.scale)))

	if v < 0 {
		return "(" + s + ")"
	}

	return s
}

//
// percent prints an amount as a share of income. Without income there is no meaningful share.
//
func (m moneyFormatter) percent(v float64, income float64) string {
	if income <= 0 {
		return "–"
	}

	share := math.Abs(v / income * 100)
	s := m.printer.Sprint(number.Decimal(share, number.Scale(1))) + "%"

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

//
// cleanText drops characters the PDF library cannot draw, such as emoji and line breaks.
//
func cleanText(s string) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) {
			return ' '
		}
		if r > 0xFFFF || !unicode.IsPrint(r) {
			return -1
		}
		return r
	}, s)

	return strings.Join(strings.Fields(s), " ")
}

/* End File */
