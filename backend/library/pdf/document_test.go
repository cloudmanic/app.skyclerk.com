//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package pdf

import (
	"bytes"
	"errors"
	"fmt"
	"image/color"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"unicode/utf16"

	"github.com/nbio/st"
)

var (
	pageStream = regexp.MustCompile(`(?s)>>\nstream\n(.*?)\nendstream`)
	textInPage = regexp.MustCompile(`(?s)BT /F(\w+) ([0-9.]+) Tf ET|BT (-?[0-9.]+) (-?[0-9.]+) Td \((.*?)\)Tj ET`)
	ruleInPage = regexp.MustCompile(`([0-9. ]+) RG\n([0-9.]+) w\n([0-9.]+) ([0-9.]+) m ([0-9.]+) ([0-9.]+) l S`)
	unescape   = strings.NewReplacer(`\\`, `\`, `\(`, `(`, `\)`, `)`, `\r`, "\r")
)

// printed is one text on a page. Y counts from the bottom of the page, as a PDF does. The font is the
// code that the PDF gives it, so it can only be compared with that of another text.
type printed struct {
	text string
	x, y float64
	font string
	size float64
}

//
// newTestDocument returns a document whose pages can be read back.
//
func newTestDocument(pageSize string) *Document {
	d := New(Options{Title: "Test", PageSize: pageSize})
	d.SetCompression(false)

	return d
}

//
// finish checks that the document is a PDF and returns the texts of its pages. Set PDF_OUT to a directory
// to keep the file and look at it.
//
func finish(t *testing.T, d *Document, name string) [][]printed {
	t.Helper()

	var pages [][]printed

	for _, commands := range pageCommands(save(t, d, name)) {
		pages = append(pages, textsOf(t, commands))
	}

	return pages
}

//
// save checks that the document is a PDF, keeps the file when PDF_OUT is set, and returns it.
//
func save(t *testing.T, d *Document, name string) []byte {
	t.Helper()

	file, err := d.Bytes()
	st.Assert(t, err, nil)
	st.Assert(t, bytes.HasPrefix(file, []byte("%PDF-")), true)

	if dir := os.Getenv("PDF_OUT"); dir != "" {
		st.Assert(t, os.WriteFile(filepath.Join(dir, name+".pdf"), file, 0644), nil)
	}

	return file
}

//
// pageCommands returns the drawing commands of every page.
//
func pageCommands(file []byte) [][]byte {
	var pages [][]byte

	for _, stream := range pageStream.FindAllSubmatch(file, -1) {
		if bytes.Contains(stream[1], []byte(" Tf ET")) {
			pages = append(pages, stream[1])
		}
	}

	return pages
}

//
// textsOf reads the texts of a page, each with the font that was set before it.
//
func textsOf(t *testing.T, commands []byte) []printed {
	t.Helper()

	var texts []printed
	font, size := "", 0.0

	for _, match := range textInPage.FindAllSubmatch(commands, -1) {
		if len(match[1]) > 0 {
			font, size = string(match[1]), number(t, match[2])
			continue
		}

		raw := unescape.Replace(string(match[5]))
		units := make([]uint16, len(raw)/2)

		for i := range units {
			units[i] = uint16(raw[2*i])<<8 | uint16(raw[2*i+1])
		}

		texts = append(texts, printed{string(utf16.Decode(units)), number(t, match[3]), number(t, match[4]), font, size})
	}

	return texts
}

//
// number reads a number of a PDF command.
//
func number(t *testing.T, text []byte) float64 {
	t.Helper()

	value, err := strconv.ParseFloat(string(text), 64)
	st.Assert(t, err, nil)

	return value
}

//
// find returns the places on a page where a text is printed.
//
func find(page []printed, text string) []printed {
	var found []printed

	for _, p := range page {
		if p.text == text {
			found = append(found, p)
		}
	}

	return found
}

//
// near compares positions, which a PDF holds with two decimals.
//
func near(a float64, b float64) bool {
	return math.Abs(a-b) < 0.011
}

//
// TestNew01 - the sizes of both papers, and Letter for an unknown one.
//
func TestNew01(t *testing.T) {
	cases := []struct {
		size                         string
		pageWidth, pageHeight, width float64
		bottom                       float64
	}{
		{"letter", 612, 792, 504, 720},
		{"", 612, 792, 504, 720},
		{"tabloid", 612, 792, 504, 720},
		{"a4", 595.28, 841.89, 487.28, 769.89},
		{"A4", 595.28, 841.89, 487.28, 769.89},
	}

	for _, c := range cases {
		d := newTestDocument(c.size)
		width, height := d.GetPageSize()

		st.Expect(t, near(width, c.pageWidth), true)
		st.Expect(t, near(height, c.pageHeight), true)
		st.Expect(t, d.Margin, 54.0)
		st.Expect(t, near(d.Width, c.width), true)
		st.Expect(t, near(d.Bottom, c.bottom), true)
		st.Expect(t, d.PageNo(), 1)
		st.Expect(t, len(finish(t, d, "new-"+c.size)), 1)
	}
}

//
// TestNew02 - the title is in the file without its emoji, as a text in two bytes a letter.
//
func TestNew02(t *testing.T) {
	d := New(Options{Title: "Né 🎉7"})
	d.SetCompression(false)

	st.Expect(t, bytes.Contains(save(t, d, "title"), []byte("/Title (\xfe\xff\x00N\x00\xe9\x00 \x007)")), true)
}

//
// TestBytes01 - the file can be asked for twice, and an error of the library comes through.
//
func TestBytes01(t *testing.T) {
	d := newTestDocument("letter")
	first, err := d.Bytes()
	st.Expect(t, err, nil)
	second, err := d.Bytes()
	st.Expect(t, err, nil)
	st.Expect(t, bytes.Equal(first, second), true)
	st.Expect(t, bytes.HasPrefix(second, []byte("%PDF-")), true)

	d = newTestDocument("letter")
	d.SetError(errors.New("broken"))
	file, err := d.Bytes()
	st.Expect(t, err.Error(), "broken")
	st.Expect(t, len(file), 0)
}

//
// TestParseColor01 - with and without the sign, and values that are no color.
//
func TestParseColor01(t *testing.T) {
	blue := Color{47, 111, 222}

	st.Expect(t, ParseColor("#2F6FDE", Ink), blue)
	st.Expect(t, ParseColor("2f6fde", Ink), blue)

	for _, bad := range []string{"", "#", "#12", "#12345", "#GGGGGG", "##2F6FDE", "#2F6FDE00", "blue"} {
		st.Expect(t, ParseColor(bad, Accent), Accent)
	}
}

//
// TestEnsureSpace01 - a page starts only when it is needed, and OnPage runs on every page but the first.
//
func TestEnsureSpace01(t *testing.T) {
	d := newTestDocument("letter")
	runs := 0

	d.OnPage(func() {
		runs++
		d.Text("", 9, Muted)
		d.CellFormat(d.Width, 16, "Heading", "", 1, "L", false, 0, "")
	})

	// No page is high enough, and this one is still empty.
	st.Expect(t, d.EnsureSpace(5000), false)

	d.SetY(700)
	st.Expect(t, d.EnsureSpace(20), false)
	st.Expect(t, d.PageNo(), 1)
	st.Expect(t, runs, 0)

	st.Expect(t, d.EnsureSpace(20.5), true)
	st.Expect(t, d.PageNo(), 2)
	st.Expect(t, runs, 1)
	st.Expect(t, d.GetY(), 70.0)
	st.Expect(t, d.EnsureSpace(5000), false)

	d.AddPage()
	st.Expect(t, runs, 2)

	pages := finish(t, d, "ensure-space")
	st.Assert(t, len(pages), 3)
	st.Expect(t, len(find(pages[0], "Heading")), 0)
	st.Expect(t, len(find(pages[1], "Heading")), 1)
	st.Expect(t, len(find(pages[2], "Heading")), 1)
}

//
// TestOnPage01 - what OnPage draws may be longer than a page. It goes on, and does not run itself again.
//
func TestOnPage01(t *testing.T) {
	d := newTestDocument("letter")
	d.OnPage(func() {
		d.Text("", 10, Ink)
		d.WrappedText(strings.Repeat("Terms\n", 60), d.Width, 14, "L")
	})

	d.AddPage()
	d.AddPage()

	pages := finish(t, d, "on-page-long")
	st.Assert(t, len(pages), 5)

	for i, lines := range []int{0, 47, 13, 47, 13} {
		st.Expect(t, len(find(pages[i], "Terms")), lines)
	}
}

//
// TestFooter01 - every page has the text, its number and the number of pages, at the height of its paper.
//
func TestFooter01(t *testing.T) {
	for size, top := range map[string]float64{"letter": 744, "a4": 793.89} {
		d := newTestDocument(size)
		d.Footer("Hilltop 🎉Studio  |  Invoice 7")

		for i := 0; i < 11; i++ {
			d.AddPage()
		}

		_, height := d.GetPageSize()
		pages := finish(t, d, "footer-"+size)
		st.Assert(t, len(pages), 12)

		for i, page := range pages {
			left := find(page, "Hilltop Studio  |  Invoice 7")
			right := find(page, fmt.Sprintf("Page %d of 12", i+1))

			st.Assert(t, len(left), 1)
			st.Assert(t, len(right), 1)
			st.Expect(t, left[0].x, 54.0)

			// The text stands in the middle of a cell of 12 points.
			st.Expect(t, near(height-left[0].y, top+6+0.3*FooterSize), true)
			st.Expect(t, left[0].y, right[0].y)
		}
	}
}

//
// TestFooter02 - a long text gets an ellipsis and does not run into the page number.
//
func TestFooter02(t *testing.T) {
	d := newTestDocument("letter")
	d.Footer(strings.Repeat("Long name ", 40))

	page := finish(t, d, "footer-long")[0]
	st.Assert(t, len(page), 2)
	st.Expect(t, strings.HasSuffix(page[0].text, "…"), true)

	d = newTestDocument("letter")
	d.Text("", FooterSize, Muted)
	st.Expect(t, d.GetStringWidth(page[0].text) <= 424, true)
}

//
// TestGetStringWidth01 - a text can be measured before a style was set, and is then drawn in the usual one.
//
func TestGetStringWidth01(t *testing.T) {
	measures := []func(d *Document){
		func(d *Document) { d.Footer(d.Fit("Hilltop Studio", 220)) },
		func(d *Document) { d.ShrinkToFit("Hilltop Studio", 220) },
		func(d *Document) { d.Wrap("Hilltop Studio", 220) },
		func(d *Document) { d.WrappedText("Hilltop Studio", 220, 14, "L") },
	}

	for _, measure := range measures {
		d := newTestDocument("letter")
		measure(d)

		size, _ := d.GetFontSize()
		st.Expect(t, size, 10.0)
		st.Expect(t, len(finish(t, d, "measure-first")), 1)
	}
}

//
// TestFit01 - a text that fits stays as it is, and a longer one ends with an ellipsis inside the width.
//
func TestFit01(t *testing.T) {
	d := newTestDocument("letter")
	d.Text("", 10, Ink)

	st.Expect(t, d.Fit("Short", 100), "Short")
	st.Expect(t, d.Fit("", 100), "")

	long := d.Fit("Café de la Grande Place", 60)
	st.Expect(t, strings.HasPrefix(long, "Café"), true)
	st.Expect(t, strings.HasSuffix(long, "…"), true)
	st.Expect(t, d.GetStringWidth(long) <= 60, true)
	st.Expect(t, d.Fit("Café", 1), "…")

	// One letter more would be too wide.
	letters := d.Fit(strings.Repeat("x", 500), 100)
	st.Expect(t, d.GetStringWidth(letters) <= 100, true)
	st.Expect(t, d.GetStringWidth("x"+letters) > 100, true)
	finish(t, d, "fit")
}

//
// TestShrinkToFit01 - the font gets smaller only for a text that is too wide.
//
func TestShrinkToFit01(t *testing.T) {
	d := newTestDocument("letter")
	d.Text("B", 16, Ink)

	d.ShrinkToFit("$1.00", 100)
	size, _ := d.GetFontSize()
	st.Expect(t, size, 16.0)

	d.ShrinkToFit("$1,000,000,000,000.00", 100)
	size, _ = d.GetFontSize()
	st.Expect(t, size < 16, true)
	st.Expect(t, near(d.GetStringWidth("$1,000,000,000,000.00"), 100), true)
	finish(t, d, "shrink-to-fit")
}

//
// TestSampleDocument01 draws one document with every part on both papers, for a person to look at.
//
func TestSampleDocument01(t *testing.T) {
	logo, err := LoadImage(writePicture(t, "logo.png", encodePNG(t, sampleLogo(1400, 420))))
	st.Assert(t, err, nil)

	tall, err := LoadImage(writePicture(t, "tall.jpg", encodeJPEG(t, gradient(60, 180, color.NRGBA{47, 111, 222, 255}))))
	st.Assert(t, err, nil)

	note := "Thank you for your business! 🎉\r\n\r\n\r\n\r\n" +
		strings.Repeat("Please pay within 30 days. Ask us when something is not clear, for example about a line that you did not expect — we answer on the same day. ", 6) +
		"\nhttps://example.com/" + strings.Repeat("a-very-long-address-without-a-space", 8) + "\nÀ bientôt, Zoë"

	for _, size := range []string{"letter", "a4"} {
		d := New(Options{Title: "Sample", PageSize: size})
		d.Footer("Hilltop Studio  |  Sample document")
		d.OnPage(func() {
			d.Text("B", 9, Accent)
			d.CellFormat(d.Width, 14, "Goes on from the page before", "", 1, "R", false, 0, "")
		})

		_, height := d.DrawImage(logo, d.Margin, d.Margin, 160, 48, "L")
		d.DrawImage(tall, d.Margin+d.Width-160, d.Margin, 160, 48, "R")
		st.Expect(t, height, 48.0)

		d.SetXY(d.Margin, d.Margin+height+12)
		d.Text("B", 24, ParseColor("#2F6FDE", Ink))
		d.CellFormat(d.Width, 30, "Sample document", "", 1, "L", false, 0, "")
		d.Ln(8)

		// A block at the right, as an address has.
		d.SetX(d.Margin + d.Width/2)
		d.Text("", 9, Muted)
		d.WrappedText("Hilltop Studio\n100 Main Street, Suite 200, a name of a street that needs more than one line\nNewberg, OR 97132", d.Width/2, 13, "R")
		d.Ln(12)

		baht, euro := NewMoney("th-TH", "THB"), NewMoney("de-DE", "EUR")
		rows := []Row{{Cells: []string{"Everything at once", "1,00", euro.Format(99_999_999_999_999), baht.Format(-123450)}, Bold: true}}

		for i := 1; i <= 45; i++ {
			text := "Design work"

			if i%5 == 0 {
				text = "Design work\n" + strings.Repeat("with a longer description that runs over the width of its column ", 1+i%3)
			}

			rows = append(rows, Row{Cells: []string{text, "12,50", euro.Format(int64(i) * 123456), baht.Format(int64(i) * 98765)}})
		}

		d.DrawTable(Table{Columns: []Column{
			{Title: "What for", Wrap: true},
			{Title: "Qty", Width: 54, Align: "R"},
			{Title: "Price (EUR)", Width: 80, Align: "R"},
			{Title: "Amount (THB)", Width: 96, Align: "R"},
		}}, rows)

		d.Ln(20)
		d.EnsureSpace(60)
		d.Text("", 9, Muted)
		d.CellFormat(d.Width, 14, "Note", "", 1, "L", false, 0, "")
		d.Text("", 9.5, Ink)
		d.WrappedText(note, d.Width, 14, "L")

		st.Expect(t, d.PageNo() > 2, true)
		finish(t, d, "sample-"+size)
	}
}

/* End File */
