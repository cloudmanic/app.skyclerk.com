//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package pdf

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"

	"github.com/nbio/st"
	"golang.org/x/image/draw"
)

// imageInPage finds where a picture is drawn: its width, height and place.
var imageInPage = regexp.MustCompile(`q ([0-9.]+) 0 0 ([0-9.]+) ([0-9.]+) ([0-9.]+) cm /I\w+ Do Q`)

//
// gradient makes a picture that fades from a color to white, so that a turned or cut picture is seen.
//
func gradient(width int, height int, from color.NRGBA) *image.NRGBA {
	picture := image.NewNRGBA(image.Rect(0, 0, width, height))

	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			part := (x*255/width + y*255/height) / 2
			fade := func(c uint8) uint8 { return uint8((int(c)*(255-part) + 255*part) / 255) }
			picture.SetNRGBA(x, y, color.NRGBA{fade(from.R), fade(from.G), fade(from.B), from.A})
		}
	}

	return picture
}

//
// sampleLogo makes a logo with soft edges on a transparent ground: a ring and a bar.
//
func sampleLogo(width int, height int) *image.NRGBA {
	picture := image.NewNRGBA(image.Rect(0, 0, width, height))
	middle, outer := float64(height)/2, float64(height)/2-4

	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			dx, dy := float64(x)-middle, float64(y)-middle
			far := dx*dx + dy*dy
			bar := x > height+40 && y > height/3 && y < height*2/3

			if bar || (far < outer*outer && far > outer*outer/4) {
				picture.SetNRGBA(x, y, color.NRGBA{237, 177, 1, 255})
			}
		}
	}

	return picture
}

//
// encodePNG returns the bytes of a PNG.
//
func encodePNG(t *testing.T, picture image.Image) []byte {
	t.Helper()

	var buf bytes.Buffer
	st.Assert(t, png.Encode(&buf, picture), nil)

	return buf.Bytes()
}

//
// encodeJPEG returns the bytes of a JPEG.
//
func encodeJPEG(t *testing.T, picture image.Image) []byte {
	t.Helper()

	var buf bytes.Buffer
	st.Assert(t, jpeg.Encode(&buf, picture, &jpeg.Options{Quality: 95}), nil)

	return buf.Bytes()
}

//
// pngFile builds a PNG from its header and its pixels, for kinds that Go can read but not write.
//
func pngFile(width int, height int, bits byte, interlaced byte, pixels []byte) []byte {
	var packed bytes.Buffer
	writer := zlib.NewWriter(&packed)
	writer.Write(pixels)
	writer.Close()

	header := binary.BigEndian.AppendUint32(nil, uint32(width))
	header = binary.BigEndian.AppendUint32(header, uint32(height))
	header = append(header, bits, 6, 0, 0, interlaced)
	file := []byte("\x89PNG\r\n\x1a\n")

	for _, chunk := range []struct {
		name string
		data []byte
	}{{"IHDR", header}, {"IDAT", packed.Bytes()}, {"IEND", nil}} {
		body := append([]byte(chunk.name), chunk.data...)
		file = binary.BigEndian.AppendUint32(file, uint32(len(chunk.data)))
		file = append(file, body...)
		file = binary.BigEndian.AppendUint32(file, crc32.ChecksumIEEE(body))
	}

	return file
}

//
// encodeInterlaced returns a PNG whose pixels come in the seven rounds of an interlaced file.
//
func encodeInterlaced(picture *image.NRGBA) []byte {
	var pixels []byte
	width, height := picture.Bounds().Dx(), picture.Bounds().Dy()

	for _, round := range [][4]int{{0, 0, 8, 8}, {4, 0, 8, 8}, {0, 4, 4, 8}, {2, 0, 4, 4}, {0, 2, 2, 4}, {1, 0, 2, 2}, {0, 1, 1, 2}} {
		for y := round[1]; y < height; y += round[3] {
			pixels = append(pixels, 0)

			for x := round[0]; x < width; x += round[2] {
				c := picture.NRGBAAt(x, y)
				pixels = append(pixels, c.R, c.G, c.B, c.A)
			}
		}
	}

	return pngFile(width, height, 8, 1, pixels)
}

//
// writePicture stores a file for one test and returns its path.
//
func writePicture(t *testing.T, name string, data []byte) string {
	t.Helper()

	path := filepath.Join(t.TempDir(), name)
	st.Assert(t, os.WriteFile(path, data, 0644), nil)

	return path
}

//
// TestLoadImage01 - every kind of PNG and JPEG can be drawn, and its colors stay the same.
//
func TestLoadImage01(t *testing.T) {
	plain := gradient(40, 24, color.NRGBA{47, 111, 222, 255})
	clear := gradient(40, 24, color.NRGBA{47, 111, 222, 100})
	deep, gray := image.NewNRGBA64(plain.Bounds()), image.NewGray16(plain.Bounds())
	few := image.NewPaletted(plain.Bounds(), color.Palette{color.NRGBA{}, color.White, color.Black, color.NRGBA{47, 111, 222, 255}})

	draw.Draw(deep, deep.Bounds(), clear, image.Point{}, draw.Src)
	draw.Draw(gray, gray.Bounds(), plain, image.Point{}, draw.Src)
	draw.Draw(few, few.Bounds(), plain, image.Point{}, draw.Src)

	cases := []struct {
		name    string
		data    []byte
		source  image.Image
		differs int
	}{
		{"plain.png", encodePNG(t, plain), plain, 0},
		{"transparent.png", encodePNG(t, clear), clear, 2},
		{"interlaced.png", encodeInterlaced(clear), clear, 2},
		{"16-bit.png", encodePNG(t, deep), clear, 2},
		{"16-bit-gray.png", encodePNG(t, gray), gray, 1},
		{"palette.png", encodePNG(t, few), few, 0},
		{"photo.jpg", encodeJPEG(t, plain), plain, 24},
		{"gray.jpg", encodeJPEG(t, gray), gray, 24},
	}

	for _, c := range cases {
		img, err := LoadImage(writePicture(t, c.name, c.data))
		st.Assert(t, err, nil)
		st.Expect(t, []int{img.width, img.height}, []int{40, 24})

		got, err := png.Decode(bytes.NewReader(img.data))
		st.Assert(t, err, nil)

		for y := 0; y < 24; y++ {
			for x := 0; x < 40; x++ {
				a := color.NRGBAModel.Convert(got.At(x, y)).(color.NRGBA)
				b := color.NRGBAModel.Convert(c.source.At(x, y)).(color.NRGBA)
				st.Assert(t, a.A, b.A)

				for _, pair := range [][2]uint8{{a.R, b.R}, {a.G, b.G}, {a.B, b.B}} {
					if difference := int(pair[0]) - int(pair[1]); max(difference, -difference) > c.differs {
						t.Fatalf("%s at %d, %d: %v, want %v", c.name, x, y, a, b)
					}
				}
			}
		}

		d := newTestDocument("letter")
		d.DrawImage(img, d.Margin, d.Margin, 160, 48, "L")
		d.Text("", 10, Ink)
		file := save(t, d, "image-"+c.name)
		st.Expect(t, len(imageInPage.FindAll(file, -1)), 1)
		st.Expect(t, bytes.Contains(file, []byte("/SMask")), !got.(interface{ Opaque() bool }).Opaque())
	}
}

//
// TestLoadImage02 - what cannot be used is refused, and the document can still be finished.
//
func TestLoadImage02(t *testing.T) {
	good := encodePNG(t, gradient(300, 300, color.NRGBA{200, 30, 30, 255}))
	damaged := bytes.Clone(good)
	damaged[len(damaged)/2] ^= 0xFF

	var moving bytes.Buffer
	st.Assert(t, gif.Encode(&moving, gradient(10, 10, color.NRGBA{A: 255}), nil), nil)

	cases := map[string][]byte{
		"text.png":    []byte("This is not a picture."),
		"empty.png":   nil,
		"damaged.png": damaged,
		"cut.png":     good[:len(good)/2],
		"cut.jpg":     encodeJPEG(t, gradient(300, 300, color.NRGBA{200, 30, 30, 255}))[:900],
		"huge.png":    pngFile(20_000, 1_001, 8, 0, nil),
		"larger.png":  pngFile(1<<31-1, 1<<31-1, 8, 0, nil),
		"deep.png":    pngFile(10_000, 1_001, 16, 0, nil),
		"moving.gif":  moving.Bytes(),
	}

	d := newTestDocument("letter")

	for name, data := range cases {
		img, err := LoadImage(writePicture(t, name, data))

		if err == nil {
			t.Fatalf("%s was not refused", name)
		}

		// These are refused for their size, before the pixels are read.
		if name == "huge.png" || name == "deep.png" {
			st.Expect(t, strings.Contains(err.Error(), " pixels"), true)
		}

		width, height := d.DrawImage(img, 54, 54, 160, 48, "L")
		st.Expect(t, []float64{width, height}, []float64{0, 0})
	}

	_, err := LoadImage(filepath.Join(t.TempDir(), "missing.png"))
	st.Expect(t, os.IsNotExist(unwrap(err)), true)

	d.Text("B", 16, Ink)
	d.CellFormat(d.Width, 20, "Hilltop Studio", "", 1, "L", false, 0, "")
	st.Expect(t, len(find(finish(t, d, "image-refused")[0], "Hilltop Studio")), 1)
}

//
// unwrap returns the error inside the one of this package.
//
func unwrap(err error) error {
	if inner, ok := err.(interface{ Unwrap() error }); ok {
		return inner.Unwrap()
	}

	return err
}

//
// TestLoadImage03 - a large picture becomes smaller, keeps its shape and its transparent ground.
//
func TestLoadImage03(t *testing.T) {
	cases := []struct{ width, height, newWidth, newHeight int }{
		{800, 800, 800, 800},
		{801, 400, 800, 400},
		{1400, 420, 800, 240},
		{1599, 1599, 800, 800},
		{420, 1600, 210, 800},
		{3333, 1111, 800, 267},
		{4473, 101, 800, 18},
		{5000, 2, 800, 1},
	}

	for _, c := range cases {
		img, err := LoadImage(writePicture(t, "large.png", encodePNG(t, gradient(c.width, c.height, color.NRGBA{0, 0, 0, 128}))))
		st.Assert(t, err, nil)
		st.Expect(t, []int{img.width, img.height}, []int{c.newWidth, c.newHeight})

		got, err := png.Decode(bytes.NewReader(img.data))
		st.Assert(t, err, nil)

		_, _, _, alpha := got.At(c.newWidth/2, c.newHeight/2).RGBA()
		st.Expect(t, alpha>>8, uint32(128))
	}
}

//
// TestLoadImage04 - the ground of a logo stays transparent and is white below that, also in a large one.
//
func TestLoadImage04(t *testing.T) {
	for _, width := range []int{400, 2000} {
		img, err := LoadImage(writePicture(t, "logo.png", encodePNG(t, sampleLogo(width, width/4))))
		st.Assert(t, err, nil)

		got, err := png.Decode(bytes.NewReader(img.data))
		st.Assert(t, err, nil)
		st.Expect(t, got.At(0, 0), color.Color(color.NRGBA{255, 255, 255, 0}))
		st.Expect(t, got.At(img.width-1, img.height/2), color.Color(color.NRGBA{237, 177, 1, 255}))
	}
}

//
// TestLoadImage05 - a photo that was taken with the camera on its side is turned upright.
//
func TestLoadImage05(t *testing.T) {
	photo := encodeJPEG(t, gradient(60, 20, color.NRGBA{0, 0, 0, 255}))

	// The part of a JPEG in which a camera stores how it was held: 6 is a quarter turn.
	turn := []byte("\xff\xe1\x00\x22Exif\x00\x00II*\x00\x08\x00\x00\x00\x01\x00\x12\x01\x03\x00\x01\x00\x00\x00\x06\x00\x00\x00\x00\x00\x00\x00")
	turned := append(append(bytes.Clone(photo[:2]), turn...), photo[2:]...)

	img, err := LoadImage(writePicture(t, "turned.jpg", turned))
	st.Assert(t, err, nil)
	st.Expect(t, []int{img.width, img.height}, []int{20, 60})

	// The dark corner goes from the top left to the top right.
	got, err := png.Decode(bytes.NewReader(img.data))
	st.Assert(t, err, nil)
	left, _, _, _ := got.At(0, 59).RGBA()
	right, _, _, _ := got.At(19, 0).RGBA()
	st.Expect(t, right < left, true)
}

//
// stripes makes a picture of thin black and white lines, which turns grey when its pixels are mixed.
//
func stripes(side int) *image.Gray {
	picture := image.NewGray(image.Rect(0, 0, side, side))

	for i := range picture.Pix {
		picture.Pix[i] = uint8(i % side % 2 * 255)
	}

	return picture
}

//
// TestShrink01 - a picture is mixed and not picked from, both with and without the step that halves it.
//
func TestShrink01(t *testing.T) {
	for _, side := range []int{1500, 4000} {
		small := shrink(stripes(side))
		st.Expect(t, small.Bounds(), image.Rect(0, 0, 800, 800))

		for x := 0; x < 800; x++ {
			if gray := small.NRGBAAt(x, 400).R; gray < 70 || gray > 185 {
				t.Fatalf("%d: %d at %d is not grey", side, gray, x)
			}
		}
	}
}

//
// TestShrink02 - a large picture needs little memory on the way. In one step it would take 100 MB.
//
func TestShrink02(t *testing.T) {
	picture := stripes(4000)

	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	shrink(picture)
	runtime.ReadMemStats(&after)

	st.Expect(t, after.TotalAlloc-before.TotalAlloc < 70<<20, true)
}

//
// TestDrawImage01 - the shape is kept inside the box, a small picture is not made larger, and the box
// decides the place.
//
func TestDrawImage01(t *testing.T) {
	cases := []struct {
		width, height int
		align         string
		wide, high, x float64
	}{
		{400, 100, "L", 160, 40, 54},
		{400, 100, "", 160, 40, 54},
		{100, 400, "L", 12, 48, 54},
		{100, 400, "R", 12, 48, 202},
		{100, 400, "C", 12, 48, 128},
		{40, 20, "L", 40, 20, 54},
		{40, 20, "R", 40, 20, 174},
		{1600, 480, "L", 160, 48, 54},
	}

	for _, c := range cases {
		img, err := LoadImage(writePicture(t, "a.png", encodePNG(t, gradient(c.width, c.height, color.NRGBA{200, 30, 30, 255}))))
		st.Assert(t, err, nil)

		d := newTestDocument("letter")
		d.Text("", 10, Ink)
		x, y := d.GetXY()
		width, height := d.DrawImage(img, 54, 100, 160, 48, c.align)
		afterX, afterY := d.GetXY()

		st.Expect(t, near(width, c.wide), true)
		st.Expect(t, near(height, c.high), true)
		st.Expect(t, []float64{afterX, afterY}, []float64{x, y})

		place := imageInPage.FindSubmatch(save(t, d, "draw-image"))
		st.Assert(t, len(place), 5)
		st.Expect(t, near(number(t, place[1]), c.wide), true)
		st.Expect(t, near(number(t, place[2]), c.high), true)
		st.Expect(t, near(number(t, place[3]), c.x), true)
		st.Expect(t, near(number(t, place[4]), 792-100-c.high), true)
	}
}

//
// TestDrawImage02 - a picture that is drawn on every page is in the file once, and two pictures are two.
//
func TestDrawImage02(t *testing.T) {
	path := writePicture(t, "a.png", encodePNG(t, gradient(50, 50, color.NRGBA{200, 30, 30, 255})))
	first, err := LoadImage(path)
	st.Assert(t, err, nil)
	again, err := LoadImage(path)
	st.Assert(t, err, nil)
	other, err := LoadImage(writePicture(t, "b.png", encodePNG(t, gradient(50, 50, color.NRGBA{30, 200, 30, 255}))))
	st.Assert(t, err, nil)

	d := newTestDocument("letter")
	d.DrawImage(first, 54, 54, 50, 50, "L")
	d.AddPage()
	d.DrawImage(again, 54, 54, 50, 50, "L")
	d.DrawImage(other, 154, 54, 50, 50, "L")

	file := save(t, d, "draw-image-twice")
	st.Expect(t, len(imageInPage.FindAll(file, -1)), 3)
	st.Expect(t, bytes.Count(file, []byte("/Subtype /Image")), 2)
}

/* End File */
