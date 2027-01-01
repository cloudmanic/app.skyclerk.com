//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package pdf

import (
	"fmt"
	"strings"
	"testing"

	"github.com/nbio/st"
)

//
// TestCleanText01 - emoji, control characters and every kind of space.
//
func TestCleanText01(t *testing.T) {
	st.Expect(t, CleanText(""), "")
	st.Expect(t, CleanText("  Café   de\tla\r\nPlace\u00a0 "), "Café de la Place")
	st.Expect(t, CleanText("Party 🎉 time\u200b"), "Party time")
	st.Expect(t, CleanText("🎉"), "")
	st.Expect(t, CleanText("日本 – “x”"), "日本 – “x”")
}

//
// TestCleanLines01 - every kind of line break divides, and each line is clean.
//
func TestCleanLines01(t *testing.T) {
	st.Expect(t, CleanLines("one\ntwo\r\nthree\rfour\u2028five\u2029six"), []string{"one", "two", "three", "four", "five", "six"})
	st.Expect(t, CleanLines(" a  b \n\n 🎉 c"), []string{"a b", "", "c"})
	st.Expect(t, CleanLines(""), []string{""})

	// A no-break space stays when it stands between two letters.
	st.Expect(t, CleanLines("1\u202f234,50\u00a0€"), []string{"1\u00a0234,50\u00a0€"})
	st.Expect(t, CleanLines("\u00a0a\u00a0 b\u00a0\u00a0c\n\u00a0"), []string{"a b\u00a0c", ""})
}

//
// TestWrap01 - breaks at spaces, inside long words and at line breaks.
//
func TestWrap01(t *testing.T) {
	d := newTestDocument("letter")
	d.Text("", 10, Ink)

	st.Expect(t, d.Wrap("A short text", 200), []string{"A short text"})
	st.Expect(t, d.Wrap("one\ntwo\n\nthree\n\n\n\n\nfour\n", 200), []string{"one", "two", "", "three", "", "", "four"})
	st.Expect(t, d.Wrap("🎉\na", 200), []string{"", "a"})
	st.Expect(t, len(d.Wrap("", 200)), 0)
	st.Expect(t, len(d.Wrap(" \n 🎉 \n", 200)), 0)

	// A space that no longer fits is dropped with the break.
	word := d.GetStringWidth("word")
	st.Expect(t, d.Wrap("word word word", word), []string{"word", "word", "word"})
	st.Expect(t, d.Wrap("word word word", d.GetStringWidth("word word")), []string{"word word", "word"})

	// A long word starts on its own line, and the words after it go on behind its last piece.
	st.Expect(t, d.Wrap("a wordword b", d.GetStringWidth("wordw")), []string{"a", "wordw", "ord b"})

	// An amount stays on one line.
	amount := NewMoney("fr-FR", "EUR").Format(123456789)
	lines := d.Wrap("Amount due "+amount, d.GetStringWidth("Amount due €1 234"))
	st.Expect(t, lines, []string{"Amount due", CleanLines(amount)[0]})

	// It also ends when not even one letter fits.
	st.Expect(t, d.Wrap("éé", 0.1), []string{"é", "é"})
	finish(t, d, "wrap")
}

//
// TestWrap02 - no line is wider than the width, and no letter is lost.
//
func TestWrap02(t *testing.T) {
	d := newTestDocument("letter")

	texts := []string{
		strings.Repeat("The quick brown fox jumps over the lazy dog. ", 30),
		strings.Repeat("é", 400),
		strings.Repeat("Ünïcödé 🎉 façade ", 40) + strings.Repeat("W", 300) + " end",
		"https://example.com/" + strings.Repeat("path/", 60),
	}

	for _, style := range []string{"", "B"} {
		for _, size := range []float64{8.5, 9.5, 11} {
			for _, width := range []float64{20, 97.3, 504} {
				d.Text(style, size, Ink)

				for _, text := range texts {
					lines := d.Wrap(text, width)

					for _, line := range lines {
						st.Expect(t, d.GetStringWidth(line) <= width, true)
						st.Expect(t, strings.TrimSpace(line), line)
					}

					all := strings.ReplaceAll(strings.Join(lines, ""), " ", "")
					st.Expect(t, all, strings.ReplaceAll(CleanText(text), " ", ""))
				}
			}
		}
	}

	finish(t, d, "wrap-widths")
}

//
// TestWrappedText01 - a text of 200 lines goes over several pages, loses no line, stays in its column and
// above the footer, and keeps its font when OnPage uses another one.
//
func TestWrappedText01(t *testing.T) {
	d := newTestDocument("letter")
	d.OnPage(func() {
		d.Text("B", 30, Red)
		d.CellFormat(d.Width, 40, "Heading", "", 1, "L", false, 0, "")
	})

	var lines []string

	for i := 1; i <= 200; i++ {
		lines = append(lines, fmt.Sprintf("Line %d", i))
	}

	d.SetXY(200, 100)
	d.Text("B", 9.5, Muted)
	d.WrappedText(strings.Join(lines, "\n"), 300, 14, "")

	size, _ := d.GetFontSize()
	red, green, blue := d.GetTextColor()
	st.Expect(t, size, 9.5)
	st.Expect(t, d.style, "B")
	st.Expect(t, Color{red, green, blue}, Muted)
	st.Expect(t, d.GetX(), 200.0)

	// 44 lines fit on the first page and 44 under the heading of each other page.
	st.Expect(t, d.PageNo(), 5)
	st.Expect(t, near(d.GetY(), 54+40+24*14), true)

	var got []string
	pages := finish(t, d, "wrapped-text")
	bold := find(pages[1], "Heading")[0].font

	for _, page := range pages {
		for _, p := range page {
			if strings.HasPrefix(p.text, "Line ") {
				got = append(got, p.text)
				st.Expect(t, p.x, 200.0)
				st.Expect(t, p.font, bold)
				st.Expect(t, p.size, 9.5)
				st.Expect(t, p.y > 792-d.Bottom, true)
			}
		}
	}

	st.Expect(t, got, lines)
}

//
// TestWrappedText02 - the three alignments, and a blank text that takes no room.
//
func TestWrappedText02(t *testing.T) {
	d := newTestDocument("a4")
	d.Text("", 10, Ink)
	width := d.GetStringWidth("text")

	for _, align := range []string{"L", "C", "R"} {
		d.SetXY(100, 100)
		d.WrappedText("text", 200, 14, align)
	}

	d.WrappedText(" \n ", 200, 14, "L")
	st.Expect(t, d.GetY(), 114.0)

	found := find(finish(t, d, "wrapped-text-align")[0], "text")
	st.Assert(t, len(found), 3)
	st.Expect(t, near(found[0].x, 100), true)
	st.Expect(t, near(found[1].x, 200-width/2), true)
	st.Expect(t, near(found[2].x, 300-width), true)
}

//
// TestWrappedText03 - bold text stays bold on every page, also when a page break came between the style
// and the text. The footer of each page is not bold.
//
func TestWrappedText03(t *testing.T) {
	d := newTestDocument("letter")
	d.Text("B", 12, Ink)
	d.SetY(700)
	st.Expect(t, d.EnsureSpace(100), true)
	d.WrappedText(strings.Repeat("Bold\n", 100), d.Width, 14, "L")

	pages := finish(t, d, "wrapped-text-bold")
	st.Assert(t, len(pages), 4)
	first := find(pages[1], "Bold")[0]

	for _, page := range pages[1:] {
		for _, p := range page {
			st.Expect(t, p.font == first.font, p.text == "Bold")
		}
	}
}

//
// TestNewMoney01 - the code stands in for a symbol that the font lacks, and every amount can be drawn.
//
func TestNewMoney01(t *testing.T) {
	st.Expect(t, NewMoney("en-US", "USD").Format(123450), "$1,234.50")
	st.Expect(t, NewMoney("th-TH", "THB").Format(123450), "THB\u00a01,234.50")
	st.Expect(t, NewMoney("th-TH", "THB").FormatAccounting(-123450), "(THB\u00a01,234.50)")

	for _, locale := range []string{"en-US", "ar-EG", "de-CH", "fr-FR", "hi-IN", "sv-SE", "fa-IR", "he-IL"} {
		for _, currency := range []string{"USD", "EUR", "EGP", "THB", "INR", "ILS", "NGN", "KRW", "CRC"} {
			amount := NewMoney(locale, currency).Format(-123456789000)

			st.Expect(t, fontHas(robotoRegular, amount), true)
			st.Expect(t, fontHas(robotoBold, amount), true)
		}
	}

	st.Expect(t, fontHas(robotoRegular, "฿"), false)
	st.Expect(t, fontHas([]byte("no font"), "$"), false)
}

/* End File */
