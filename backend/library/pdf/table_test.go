//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package pdf

import (
	"fmt"
	"strconv"
	"strings"
	"testing"

	"github.com/nbio/st"
)

// invoiceColumns are the columns of a usual document: one that wraps and three with numbers.
var invoiceColumns = []Column{
	{Title: "What for", Wrap: true},
	{Title: "Qty", Width: 54, Align: "R"},
	{Title: "Price", Width: 80, Align: "R"},
	{Title: "Amount", Width: 96, Align: "R"},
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
// TestColumnWidths01 - with the gaps, the columns always fill the page.
//
func TestColumnWidths01(t *testing.T) {
	cases := []struct {
		columns []Column
		widths  []float64
	}{
		{[]Column{{Width: 100}}, []float64{504}},
		{[]Column{{Width: 200}, {Width: 296}}, []float64{200, 296}},
		{[]Column{{Width: 100}, {Width: 300}}, []float64{124, 372}},
		{[]Column{{Width: 400}, {Width: 592}}, []float64{200, 296}},
		{[]Column{{}, {Width: 100}}, []float64{396, 100}},
		{[]Column{{}, {Width: 54}, {Width: 80}, {Width: 96}}, []float64{250, 54, 80, 96}},
		{[]Column{{}, {Width: 100}, {}}, []float64{194, 100, 194}},
	}

	for _, size := range []string{"letter", "a4"} {
		d := newTestDocument(size)

		for _, c := range cases {
			widths := d.columnWidths(c.columns)
			total := columnGap * float64(len(widths)-1)

			for i, width := range widths {
				total += width

				if size == "letter" {
					st.Expect(t, near(width, c.widths[i]), true)
				}
			}

			st.Expect(t, near(total, d.Width), true)
		}
	}
}

//
// TestDrawTable01 - the headings are on every page, no row is divided or lost, and the position ends
// under the last rule.
//
func TestDrawTable01(t *testing.T) {
	d := newTestDocument("letter")
	d.SetXY(300, 200)

	var rows []Row

	for i := 1; i <= 40; i++ {
		rows = append(rows, Row{Cells: []string{fmt.Sprintf("a%d\nb%d\nc%d", i, i, i), "1", "–", fmt.Sprintf("$%d.00", i)}})
	}

	d.DrawTable(Table{Columns: invoiceColumns}, rows)

	// Each row is 3 × 14 + 2 × 4 = 50 high: 10 rows fit on page one and 13 on every other.
	st.Expect(t, d.PageNo(), 4)
	st.Expect(t, d.GetX(), 54.0)
	st.Expect(t, near(d.GetY(), 54+16+4*50), true)

	seen := 0

	for _, page := range finish(t, d, "table-pages") {
		for _, column := range invoiceColumns {
			st.Expect(t, len(find(page, column.Title)), 1)
		}

		for i := 1; i <= 40; i++ {
			a, b, c := find(page, fmt.Sprintf("a%d", i)), find(page, fmt.Sprintf("b%d", i)), find(page, fmt.Sprintf("c%d", i))
			amount := find(page, fmt.Sprintf("$%d.00", i))
			st.Expect(t, len(a) == len(b) && len(b) == len(c), true)

			if len(a) == 0 {
				continue
			}

			seen++
			st.Expect(t, near(a[0].y-b[0].y, 14), true)
			st.Expect(t, near(b[0].y-c[0].y, 14), true)
			st.Expect(t, c[0].y > 792-d.Bottom, true)

			// Every cell starts at the top of the row.
			st.Assert(t, len(amount), 1)
			st.Expect(t, amount[0].y, a[0].y)
		}
	}

	st.Expect(t, seen, 40)
}

//
// TestDrawTable02 - a row that is higher than a page is divided between its lines. It starts on the page
// where the table is, and the row after it follows as usual.
//
func TestDrawTable02(t *testing.T) {
	d := newTestDocument("letter")
	d.SetY(600)

	var lines []string

	for i := 1; i <= 120; i++ {
		lines = append(lines, fmt.Sprintf("Line %d", i))
	}

	d.DrawTable(Table{Columns: invoiceColumns}, []Row{
		{Cells: []string{strings.Join(lines, "\n"), "1", "$1.00", "$7.00"}},
		{Cells: []string{"After", "1", "$1.00", "$8.00"}},
	})

	var got []string
	pages := finish(t, d, "table-high-row")
	st.Assert(t, len(pages), 4)

	for _, page := range pages {
		st.Expect(t, len(find(page, "What for")), 1)

		for _, p := range page {
			if strings.HasPrefix(p.text, "Line ") {
				got = append(got, p.text)
				st.Expect(t, p.y > 792-d.Bottom, true)
			}
		}
	}

	st.Expect(t, got, lines)
	st.Expect(t, len(find(pages[0], "Line 1")), 1)
	st.Expect(t, len(find(pages[0], "$7.00")), 1)
	st.Expect(t, len(find(pages[1], "$7.00")), 0)
	st.Expect(t, len(find(pages[3], "After")), 1)
}

//
// TestDrawTable03 - an amount that is too wide shrinks and stays in its column, and the next row has the
// usual size again.
//
func TestDrawTable03(t *testing.T) {
	d := newTestDocument("letter")
	huge := NewMoney("en-US", "KWD").Format(-999_999_999_999_999_999)

	d.DrawTable(Table{Columns: invoiceColumns}, []Row{
		{Cells: []string{"Work", "1", huge, huge}},
		{Cells: []string{"Work", "1", "$1.00", "$1.00"}, Bold: true},
	})

	size, _ := d.GetFontSize()
	st.Expect(t, size, 10.0)

	// The price is from 374 to 454 and the amount from 462 to 558.
	page := finish(t, d, "table-large-amount")[0]
	found := find(page, CleanText(huge))
	st.Assert(t, len(found), 2)
	st.Expect(t, near(found[0].x, 374), true)
	st.Expect(t, near(found[1].x, 462), true)

	d = newTestDocument("letter")
	d.Text("B", 10, Ink)
	normal := find(page, "$1.00")
	st.Assert(t, len(normal), 2)
	st.Expect(t, near(normal[1].x, 558-d.GetStringWidth("$1.00")), true)
}

//
// TestDrawTable04 - the headings are never alone at the end of a page, and come after what OnPage draws.
//
func TestDrawTable04(t *testing.T) {
	d := newTestDocument("a4")
	d.OnPage(func() {
		d.Text("B", 30, Red)
		d.CellFormat(d.Width, 40, "Above", "", 1, "L", false, 0, "")
	})

	// The headings would fit here, but not with the first row.
	d.SetY(d.Bottom - 30)
	d.DrawTable(Table{Columns: invoiceColumns, FontSize: 9, LineHeight: 12, Padding: 2}, []Row{{Cells: []string{"Work", "1"}}})
	st.Expect(t, near(d.GetY(), 54+40+16+16), true)

	pages := finish(t, d, "table-headings")
	st.Assert(t, len(pages), 2)
	st.Expect(t, len(find(pages[0], "What for")), 0)
	st.Expect(t, find(pages[1], "Above")[0].y > find(pages[1], "What for")[0].y, true)
	st.Expect(t, find(pages[1], "What for")[0].y > find(pages[1], "Work")[0].y, true)
}

//
// TestDrawTable05 - a table without rows, blank rows, cells that are missing or too many, and a row that
// only fits on a page without the text of OnPage.
//
func TestDrawTable05(t *testing.T) {
	d := newTestDocument("letter")
	d.DrawTable(Table{Columns: invoiceColumns}, nil)
	st.Expect(t, near(d.GetY(), 70), true)

	d.DrawTable(Table{Columns: invoiceColumns}, []Row{{}, {Cells: []string{"", "", "", "", "more"}}})
	st.Expect(t, near(d.GetY(), 70+16+22+22), true)

	d.OnPage(func() { d.Ln(300) })
	d.DrawTable(Table{Columns: invoiceColumns}, []Row{{Cells: []string{"Above"}}, {Cells: []string{strings.Repeat("x\n", 42) + "end"}}})

	pages := finish(t, d, "table-blank")
	st.Assert(t, len(pages), 3)
	st.Expect(t, len(find(pages[0], "more")), 0)
	st.Expect(t, len(find(pages[0], "x"))+len(find(pages[1], "x"))+len(find(pages[2], "x")), 42)
	st.Expect(t, len(find(pages[2], "end")), 1)
}

/* End File */
