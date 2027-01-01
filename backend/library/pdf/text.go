//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package pdf

import (
	"strings"
	"unicode"

	"golang.org/x/image/font/sfnt"

	"app.skyclerk.com/backend/library/money"
)

// noBreakSpace holds together what belongs on one line, such as the groups of "1 234,50 €".
const noBreakSpace = "\u00a0"

// maxEmptyLines is how many empty lines in a row are kept, so that a text cannot push a page apart.
const maxEmptyLines = 2

// lineBreaks turns every kind of line break into one. Text from Windows and from word processors has others.
var lineBreaks = strings.NewReplacer("\r\n", "\n", "\r", "\n", "\u2028", "\n", "\u2029", "\n")

//
// CleanText drops what the font cannot draw, such as emoji, and makes one line of the text.
//
func CleanText(s string) string {
	return strings.Join(strings.Fields(drawable(s)), " ")
}

//
// CleanLines does the same but keeps line breaks, and the spaces at which a line must not break.
//
func CleanLines(s string) []string {
	lines := strings.Split(lineBreaks.Replace(s), "\n")

	for i, line := range lines {
		lines[i] = strings.Join(words(line), " ")
	}

	return lines
}

//
// Wrap breaks text into lines that fit the width in the current font. Blank text has no lines, and the
// empty lines at the end of a text are dropped, because nobody sees them while typing.
//
func (d *Document) Wrap(s string, width float64) []string {
	d.needFont()

	var lines []string
	empty := 0

	for _, text := range CleanLines(s) {
		if len(text) > 0 {
			lines = append(lines, d.wrapLine(text, width)...)
			empty = 0
			continue
		}

		if empty++; empty <= maxEmptyLines {
			lines = append(lines, "")
		}
	}

	for len(lines) > 0 && len(lines[len(lines)-1]) == 0 {
		lines = lines[:len(lines)-1]
	}

	return lines
}

//
// WrappedText draws text over as many lines and pages as it needs, from the current position. It ends
// below the last line, at the same distance from the left.
//
func (d *Document) WrappedText(s string, width float64, lineHeight float64, align string) {
	x := d.GetX()

	for _, line := range d.Wrap(s, width) {
		d.ensureSpaceInStyle(lineHeight)
		d.SetX(x)
		d.CellFormat(width, lineHeight, line, "", 2, align, false, 0, "")
	}
}

//
// NewMoney returns a formatter that uses only symbols the PDF font can draw.
//
func NewMoney(locale string, currency string) money.Formatter {
	return money.NewFormatter(locale, currency).WithSymbolCheck(func(symbol string) bool {
		return fontHas(robotoRegular, symbol) && fontHas(robotoBold, symbol)
	})
}

//
// words divides text at its spaces, but not at a no-break space.
//
func words(s string) []string {
	var list []string

	for _, word := range strings.Split(drawable(s), " ") {
		if parts := strings.Fields(word); len(parts) > 0 {
			list = append(list, strings.Join(parts, noBreakSpace))
		}
	}

	return list
}

//
// wrapLine breaks one line of clean text at its spaces.
//
func (d *Document) wrapLine(text string, width float64) []string {
	var lines []string
	line := ""

	for _, word := range strings.Split(text, " ") {
		if len(line) > 0 && d.GetStringWidth(line+" "+word) <= width {
			line += " " + word
			continue
		}

		if len(line) > 0 {
			lines = append(lines, line)
		}

		// The last piece of a broken word shares its line with the words after it.
		pieces := d.breakWord(word, width)
		lines = append(lines, pieces[:len(pieces)-1]...)
		line = pieces[len(pieces)-1]
	}

	return append(lines, line)
}

//
// breakWord divides a word that is wider than a line, such as a web address. Every piece has at least
// one letter, so that it also ends in a column that is too narrow for one.
//
func (d *Document) breakWord(word string, width float64) []string {
	var pieces []string
	start, units := 0, 0
	_, size := d.GetFontSize()

	// It adds up the letters in the whole units of the font, as GetStringWidth does, so that both agree.
	for i, r := range word {
		letter := d.GetStringSymbolWidth(string(r))

		if i > start && float64(units+letter)*size/1000 > width {
			pieces = append(pieces, word[start:i])
			start, units = i, 0
		}

		units += letter
	}

	return append(pieces, word[start:])
}

//
// ensureSpaceInStyle is EnsureSpace for a text that goes on over pages. It sets the text style again on
// a new page, because OnPage draws in its own.
//
func (d *Document) ensureSpaceInStyle(height float64) {
	style := d.style
	size, _ := d.GetFontSize()
	r, g, b := d.GetTextColor()

	if d.EnsureSpace(height) {
		d.Text(style, size, Color{r, g, b})
	}
}

//
// drawable drops the characters that break the PDF library, such as emoji, and turns every kind of space
// into a plain one or a no-break one.
//
func drawable(s string) string {
	return strings.Map(func(r rune) rune {
		switch {
		case r == '\u00a0' || r == '\u202f':
			return '\u00a0'
		case unicode.IsSpace(r):
			return ' '
		case r > 0xFFFF || !unicode.IsPrint(r):
			return -1
		}

		return r
	}, s)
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

/* End File */
