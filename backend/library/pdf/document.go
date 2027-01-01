//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

// Package pdf has the parts that every PDF of the app is drawn with: pages with a footer, text that
// wraps, pictures and tables. It draws what it is given and knows nothing about the database.
package pdf

import (
	"bytes"
	_ "embed"
	"encoding/hex"
	"fmt"
	"sort"
	"strings"

	"github.com/go-pdf/fpdf"
)

//go:embed fonts/Roboto-Regular.ttf
var robotoRegular []byte

//go:embed fonts/Roboto-Bold.ttf
var robotoBold []byte

// FooterSize is the font size of the footer, for a caller that shortens a part of its text.
const FooterSize = 8.0

// Page geometry in points.
const (
	fontName     = "Roboto"
	pageMargin   = 54.0
	belowContent = 72.0
	belowFooter  = 48.0
	footerRight  = 80.0
	pageCount    = "{pages}"
)

// Color is a color in red, green and blue, each from 0 to 255.
type Color struct{ R, G, B int }

// The colors that documents share.
var (
	Ink      = Color{27, 33, 37}
	Muted    = Color{112, 120, 125}
	RuleGrey = Color{220, 220, 219}
	Panel    = Color{246, 247, 247}
	Accent   = Color{237, 177, 1}
	Green    = Color{81, 124, 53}
	Red      = Color{203, 13, 13}
)

// Options describes a new document.
type Options struct {
	Title    string // shown by the PDF viewer
	PageSize string // "letter" (default) or "a4"
}

// Document is a PDF in points, with Roboto loaded and page breaks under the caller's control.
type Document struct {
	*fpdf.Fpdf
	Margin float64 // on every side
	Width  float64 // the width between the margins
	Bottom float64 // the lowest position for content; the footer is below it

	footer  string
	onPage  func()
	drawing bool    // true while onPage runs
	style   string  // the style that Text was given last, because fpdf does not tell it
	top     float64 // where the content of this page starts
	file    []byte  // the finished file, because fpdf writes it only once
}

//
// New returns a document with its first page open.
//
func New(o Options) *Document {
	size := "Letter"

	if strings.EqualFold(o.PageSize, "a4") {
		size = "A4"
	}

	d := &Document{Fpdf: fpdf.New("P", "pt", size, ""), Margin: pageMargin, top: pageMargin}
	width, height := d.GetPageSize()
	d.Width = width - 2*pageMargin
	d.Bottom = height - belowContent

	d.AddUTF8FontFromBytes(fontName, "", robotoRegular)
	d.AddUTF8FontFromBytes(fontName, "B", robotoBold)
	d.SetTitle(drawable(o.Title), true)
	d.SetMargins(pageMargin, pageMargin, pageMargin)
	d.SetCellMargin(0)

	// An automatic break would split what belongs together, such as a heading and its rows.
	d.SetAutoPageBreak(false, 0)
	d.AliasNbPages(pageCount)
	d.SetFooterFunc(d.drawFooter)
	d.AddPage()

	return d
}

//
// ParseColor reads a color such as "#2F6FDE". A bad value gives the fallback.
//
func ParseColor(hexColor string, fallback Color) Color {
	parts, err := hex.DecodeString(strings.TrimPrefix(hexColor, "#"))

	if err != nil || len(parts) != 3 {
		return fallback
	}

	return Color{int(parts[0]), int(parts[1]), int(parts[2])}
}

//
// OnPage sets what is drawn at the top of every page after the first, such as column headings. What
// follows starts at the position where it ends, and in the text style that it leaves.
//
func (d *Document) OnPage(draw func()) {
	d.onPage = draw
}

//
// AddPage starts a new page. It hides the one of fpdf, so that no page misses what OnPage draws. A page
// that OnPage itself starts, because its text is too long, does not run it again: that would never end.
//
func (d *Document) AddPage() {
	// The footer of the page that ends here changes the style, and fpdf sets only its own one back.
	style := d.style
	d.Fpdf.AddPage()
	d.style = style

	if d.PageNo() > 1 && d.onPage != nil && !d.drawing {
		d.drawing = true
		d.onPage()
		d.drawing = false
	}

	d.top = d.GetY()
}

//
// Footer sets the text at the left of every page's footer. "Page x of y" is at the right.
//
func (d *Document) Footer(text string) {
	d.footer = drawable(text)
}

//
// EnsureSpace starts a new page when the height does not fit on this one. It returns true when it did.
// A page that is still empty is kept, because a new one has no more room.
//
func (d *Document) EnsureSpace(height float64) bool {
	if d.GetY()+height <= d.Bottom || d.GetY() <= d.top {
		return false
	}

	d.AddPage()

	return true
}

//
// Rule draws a line from margin to margin at the current position.
//
func (d *Document) Rule(color Color, weight float64) {
	d.SetDrawColor(color.R, color.G, color.B)
	d.SetLineWidth(weight)
	d.Line(d.Margin, d.GetY(), d.Margin+d.Width, d.GetY())
}

//
// Text sets the style ("" or "B"), size and color of the text that follows. Use it and not SetFont, or a
// text that goes on over pages loses its style. It hides the one of fpdf, which draws a text at a position
// and is still there as d.Fpdf.Text.
//
func (d *Document) Text(style string, size float64, color Color) {
	d.style = style
	d.SetFont(fontName, style, size)
	d.SetTextColor(color.R, color.G, color.B)
}

//
// Fill sets the color of the shapes that follow.
//
func (d *Document) Fill(color Color) {
	d.SetFillColor(color.R, color.G, color.B)
}

//
// GetStringWidth measures a text in the current font. It hides the one of fpdf, which crashes when no
// font was set yet.
//
func (d *Document) GetStringWidth(s string) float64 {
	d.needFont()

	return d.Fpdf.GetStringWidth(s)
}

//
// Fit shortens a text with an ellipsis until it fits the width in the current font. Clean the text first.
//
func (d *Document) Fit(s string, width float64) string {
	if d.GetStringWidth(s) <= width {
		return s
	}

	// The first length that is too long. A text has no limit, so trying every length could take seconds.
	runes := []rune(s)
	tooLong := sort.Search(len(runes), func(n int) bool {
		return d.GetStringWidth(string(runes[:n])+"…") > width
	})

	return strings.TrimSpace(string(runes[:max(0, tooLong-1)])) + "…"
}

//
// ShrinkToFit lowers the font size when a text is too wide, so that an amount is never cut or runs into
// the next column. Clean the text first.
//
func (d *Document) ShrinkToFit(s string, width float64) {
	size, _ := d.GetFontSize()

	if w := d.GetStringWidth(s); w > width {
		d.SetFontSize(size * width / w)
	}
}

//
// Bytes finishes the document and returns the file.
//
func (d *Document) Bytes() ([]byte, error) {
	if d.file != nil {
		return d.file, nil
	}

	var buf bytes.Buffer

	if err := d.Output(&buf); err != nil {
		return nil, err
	}

	d.file = buf.Bytes()

	return d.file, nil
}

//
// needFont sets the usual text style when the document has no font yet. New cannot do it, because every
// change of the font is written into the page.
//
func (d *Document) needFont() {
	if d.GetFontDesc("", "").Ascent == 0 {
		d.Text("", 10, Ink)
	}
}

//
// drawFooter identifies every page, so that a loose printed page can still be placed.
//
func (d *Document) drawFooter() {
	_, height := d.GetPageSize()

	d.SetXY(d.Margin, height-belowFooter)
	d.Text("", FooterSize, Muted)
	d.CellFormat(d.Width-footerRight, 12, d.Fit(d.footer, d.Width-footerRight), "", 0, "L", false, 0, "")

	// The library aligns with the width of the placeholder, so widen the cell by the difference to put
	// the real page count against the margin.
	extra := d.GetStringWidth(pageCount) - d.GetStringWidth("0")
	d.CellFormat(footerRight+extra, 12, fmt.Sprintf("Page %d of %s", d.PageNo(), pageCount), "", 0, "R", false, 0, "")
}

/* End File */
