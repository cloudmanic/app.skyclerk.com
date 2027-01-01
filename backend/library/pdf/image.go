//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package pdf

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"image"
	_ "image/jpeg"
	"image/png"
	"io"
	"os"

	"github.com/go-pdf/fpdf"
	"golang.org/x/image/draw"
)

// maxPixels keeps a small file that holds a huge picture from filling the server's memory.
const maxPixels = 20_000_000

// maxSide is the longest side of a picture in a document, in pixels. It is sharp at the size of a logo.
const maxSide = 800

// Image is a picture that is ready to be drawn.
type Image struct {
	name   string
	data   []byte
	width  int
	height int
}

//
// LoadImage reads a PNG or JPEG file and prepares it. It refuses what cannot be drawn. The picture is
// written again as a plain PNG, because the PDF library cannot read every valid file, and one bad picture
// would stop the whole document.
//
func LoadImage(path string) (Image, error) {
	picture, err := readPicture(path)

	if err != nil {
		return Image{}, fmt.Errorf("pdf: cannot use the picture: %w", err)
	}

	small := shrink(picture)
	whitenTransparent(small)

	var buf bytes.Buffer

	if err := png.Encode(&buf, small); err != nil {
		return Image{}, fmt.Errorf("pdf: cannot prepare the picture: %w", err)
	}

	// The name comes from the content, so that a picture that is drawn twice is in the file once.
	return Image{
		name:   fmt.Sprintf("%x", sha256.Sum256(buf.Bytes())),
		data:   buf.Bytes(),
		width:  small.Bounds().Dx(),
		height: small.Bounds().Dy(),
	}, nil
}

//
// DrawImage draws the picture at the top of a box, keeping its shape, and returns the size it took. Align
// is "L" (default), "R" or "C". A small picture is not drawn larger than one pixel per point, because it
// would look coarse. A picture that failed to load draws nothing.
//
func (d *Document) DrawImage(img Image, x, y, maxWidth, maxHeight float64, align string) (width, height float64) {
	if len(img.data) == 0 || maxWidth <= 0 || maxHeight <= 0 {
		return 0, 0
	}

	scale := min(1, maxWidth/float64(img.width), maxHeight/float64(img.height))
	width, height = float64(img.width)*scale, float64(img.height)*scale

	switch align {
	case "R":
		x += maxWidth - width
	case "C":
		x += (maxWidth - width) / 2
	}

	options := fpdf.ImageOptions{ImageType: "PNG"}
	d.RegisterImageOptionsReader(img.name, options, bytes.NewReader(img.data))
	d.ImageOptions(img.name, x, y, width, height, false, options, 0, "")

	return width, height
}

//
// readPicture decodes a file after it has checked the size. It names the two formats, because what Go can
// decode depends on the other packages in the program.
//
func readPicture(path string) (image.Image, error) {
	file, err := os.Open(path)

	if err != nil {
		return nil, err
	}

	defer file.Close()

	config, format, err := image.DecodeConfig(file)

	if err != nil {
		return nil, err
	}

	if format != "png" && format != "jpeg" {
		return nil, fmt.Errorf("it is a %s and not a PNG or JPEG", format)
	}

	if pixels := int64(config.Width) * int64(config.Height); pixels < 1 || pixels > maxPixels {
		return nil, fmt.Errorf("it has %d × %d pixels", config.Width, config.Height)
	}

	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}

	picture, _, err := image.Decode(file)

	return picture, err
}

//
// shrink returns the picture with 8 bits per color and no side above the limit. It halves a large picture
// first, which needs little memory: the sharper method of the last step takes 32 bytes for each pixel of
// its height, in every column of the result.
//
func shrink(picture image.Image) *image.NRGBA {
	width, height := picture.Bounds().Dx(), picture.Bounds().Dy()
	longest := max(width, height)

	if longest <= maxSide {
		return resize(picture, width, height, draw.NearestNeighbor)
	}

	for w, h := width/2, height/2; max(w, h) >= maxSide; w, h = w/2, h/2 {
		picture = resize(picture, max(1, w), max(1, h), draw.ApproxBiLinear)
	}

	// The size comes from the original, because halving loses a part of an odd side each time.
	width = max(1, (width*maxSide+longest/2)/longest)
	height = max(1, (height*maxSide+longest/2)/longest)

	return resize(picture, width, height, draw.CatmullRom)
}

//
// whitenTransparent gives the pixels that cannot be seen the color of paper. A viewer that scales the
// picture mixes their color into the edges, and black would leave a dark line around a logo.
//
func whitenTransparent(picture *image.NRGBA) {
	for i := 0; i < len(picture.Pix); i += 4 {
		if picture.Pix[i+3] == 0 {
			copy(picture.Pix[i:], []uint8{255, 255, 255})
		}
	}
}

//
// resize draws the picture in a new size and keeps its transparency.
//
func resize(picture image.Image, width int, height int, method draw.Scaler) *image.NRGBA {
	result := image.NewNRGBA(image.Rect(0, 0, width, height))
	method.Scale(result, result.Bounds(), picture, picture.Bounds(), draw.Src, nil)

	return result
}

/* End File */
