//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package pdf

// Sizes of a table in points.
const (
	columnGap     = 8.0
	headingSize   = 8.5
	headingHeight = 16.0
	headingRule   = 0.8
	rowRule       = 0.4

	// A flexible column gets at least this, and text is not printed smaller than can be read.
	leastWidth = 60.0
	leastSize  = 4.0
)

// Column describes one column. Columns with Width 0 share the space that is left. When no column has
// Width 0, all of them grow or shrink together until they fill the page. When the widths leave too little
// for the columns with Width 0, for example on a narrower paper, the others shrink together.
type Column struct {
	Title string
	Width float64
	Align string // "L" (default), "R" or "C"
	Wrap  bool   // true: more lines. false: one line; a text that is too wide shrinks, and then gets an ellipsis
}

// Row is one line of the table.
type Row struct {
	Cells []string
	Bold  bool
}

// Table draws headings and rows, and repeats the headings on every new page.
type Table struct {
	Columns    []Column
	FontSize   float64 // 10 when 0
	LineHeight float64 // 14 when 0
	Padding    float64 // above and below the text in a row; 4 when 0
}

//
// DrawTable draws the table from the current height, over the full width. It sets its own text styles.
// Afterwards the position is under the last rule at the left margin.
//
func (d *Document) DrawTable(t Table, rows []Row) {
	t = t.withDefaults()
	widths := d.columnWidths(t.Columns)

	if len(rows) == 0 {
		d.EnsureSpace(headingHeight)
		d.drawHeadings(t, widths)
		return
	}

	for i, row := range rows {
		d.Text(row.style(), t.FontSize, Ink)
		cells := d.cellLines(t, widths, row)
		needed := d.neededHeight(t, cells)

		switch {
		// The headings stay with the first row, so that a page never ends with headings alone.
		case i == 0:
			d.EnsureSpace(headingHeight + needed)
			d.drawHeadings(t, widths)
		case d.EnsureSpace(needed):
			d.drawHeadings(t, widths)
		}

		d.drawRow(t, widths, row, cells)
	}
}

//
// withDefaults fills the sizes that the caller left out.
//
func (t Table) withDefaults() Table {
	if t.FontSize == 0 {
		t.FontSize = 10
	}

	if t.LineHeight == 0 {
		t.LineHeight = 14
	}

	if t.Padding == 0 {
		t.Padding = 4
	}

	return t
}

//
// height returns how high a row with this many lines of text is.
//
func (t Table) height(lines int) float64 {
	return float64(lines)*t.LineHeight + 2*t.Padding
}

//
// style returns the font style of a row.
//
func (r Row) style() string {
	if r.Bold {
		return "B"
	}

	return ""
}

//
// columnWidths returns the width of every column. Together with the gaps they fill the page.
//
func (d *Document) columnWidths(columns []Column) []float64 {
	room := d.Width - columnGap*float64(len(columns)-1)
	fixed, flexible := 0.0, 0.0

	for _, column := range columns {
		fixed += column.Width

		if column.Width == 0 {
			flexible++
		}
	}

	share, scale := 0.0, room/fixed

	if flexible > 0 {
		least := min(leastWidth, room/float64(len(columns)))
		share = max((room-fixed)/flexible, least)
		scale = min(1, (room-share*flexible)/fixed)
	}

	widths := make([]float64, len(columns))

	for i, column := range columns {
		widths[i] = column.Width * scale

		if column.Width == 0 {
			widths[i] = share
		}
	}

	return widths
}

//
// cellLines breaks the text of every cell into lines, in the current font. A missing cell is blank.
//
func (d *Document) cellLines(t Table, widths []float64, row Row) [][]string {
	cells := make([][]string, len(t.Columns))

	for i, column := range t.Columns {
		switch {
		case i >= len(row.Cells):
		case column.Wrap:
			cells[i] = d.Wrap(row.Cells[i], widths[i])
		default:
			cells[i] = []string{CleanText(row.Cells[i])}
		}
	}

	return cells
}

//
// neededHeight returns the room a row needs to start on this page. That is the whole row, or one line
// when no page is high enough for it, because such a row is divided anyway.
//
func (d *Document) neededHeight(t Table, cells [][]string) float64 {
	height := t.height(lineCount(cells))

	if height > d.Bottom-d.Margin-headingHeight {
		return t.height(1)
	}

	return height
}

//
// drawHeadings draws the titles of the columns with a dark rule under them.
//
func (d *Document) drawHeadings(t Table, widths []float64) {
	titles := make([]string, len(t.Columns))

	for i, column := range t.Columns {
		titles[i] = CleanText(column.Title)
	}

	d.Text("", headingSize, Muted)
	d.drawLine(t.Columns, widths, titles, headingHeight)
	d.Rule(Ink, headingRule)
}

//
// drawRow draws a row with a thin rule under it. When the page is full before the row ends, it goes on
// under the headings of the next page.
//
func (d *Document) drawRow(t Table, widths []float64, row Row, cells [][]string) {
	lines := lineCount(cells)

	for first := 0; first < lines; {
		// At least one line, so that the row also ends when OnPage leaves no room. The 0.001 keeps a line
		// that fits exactly, because the height is a sum of many decimals.
		room := d.Bottom - d.GetY() - 2*t.Padding + 0.001
		last := min(lines, first+max(1, int(room/t.LineHeight)))

		d.Text(row.style(), t.FontSize, Ink)
		d.Ln(t.Padding)

		for ; first < last; first++ {
			d.drawLine(t.Columns, widths, lineOf(cells, first), t.LineHeight)
		}

		d.Ln(t.Padding)

		if first < lines {
			d.AddPage()
			d.drawHeadings(t, widths)
		}
	}

	d.Rule(RuleGrey, rowRule)
}

//
// drawLine draws one line of text in every column and moves below it. A text that is too wide shrinks;
// wrapped text always fits.
//
func (d *Document) drawLine(columns []Column, widths []float64, texts []string, height float64) {
	size, _ := d.GetFontSize()
	x := d.Margin

	for i, text := range texts {
		if len(text) > 0 {
			d.ShrinkToFit(text, widths[i])

			if small, _ := d.GetFontSize(); small < leastSize {
				d.SetFontSize(leastSize)
				text = d.Fit(text, widths[i])
			}

			d.SetX(x)
			d.CellFormat(widths[i], height, text, "", 0, columns[i].Align, false, 0, "")
			d.SetFontSize(size)
		}

		x += widths[i] + columnGap
	}

	d.Ln(height)
}

//
// lineOf returns one line of every cell. A cell with fewer lines is blank there.
//
func lineOf(cells [][]string, line int) []string {
	texts := make([]string, len(cells))

	for i, cell := range cells {
		if line < len(cell) {
			texts[i] = cell[line]
		}
	}

	return texts
}

//
// lineCount returns the number of lines of the highest cell. A blank row has one.
//
func lineCount(cells [][]string) int {
	lines := 1

	for _, cell := range cells {
		lines = max(lines, len(cell))
	}

	return lines
}

/* End File */
