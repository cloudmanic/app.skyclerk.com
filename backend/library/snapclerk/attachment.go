//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package snapclerk

import (
	"bytes"
	"errors"
	"fmt"
	"os"

	"github.com/disintegration/imaging"
)

// maxImageEdge is the longest side, in pixels, that the model looks at. It shrinks a larger
// picture itself, so sending more only makes the request bigger and slower.
const maxImageEdge = 2576

// maxPdfBytes keeps a PDF under the size the API takes in one request.
const maxPdfBytes = 24 * 1024 * 1024

// Attachment is a receipt file in a form the model can read.
type Attachment struct {
	MediaType string
	Data      []byte
}

//
// LoadAttachment reads a receipt file from disk and makes it ready to send. fileType is the kind
// of file that was stored at upload, such as image/png or application/pdf.
//
// A picture is turned the right way up and sent as a JPEG no larger than the model can use. The
// model never sees the note inside a phone photo that says which way is up, so a photo taken
// sideways would otherwise reach it sideways.
//
func LoadAttachment(path string, fileType string) (Attachment, error) {
	if fileType == "application/pdf" {
		data, err := os.ReadFile(path)

		if err != nil {
			return Attachment{}, err
		}

		if len(data) > maxPdfBytes {
			return Attachment{}, fmt.Errorf("the PDF is %d bytes, which is more than a reading can take", len(data))
		}

		return Attachment{MediaType: fileType, Data: data}, nil
	}

	if fileType != "image/jpeg" && fileType != "image/png" && fileType != "image/gif" {
		return Attachment{}, errors.New("a receipt of the type " + fileType + " can not be read")
	}

	img, err := imaging.Open(path, imaging.AutoOrientation(true))

	if err != nil {
		return Attachment{}, err
	}

	if img.Bounds().Dx() > maxImageEdge || img.Bounds().Dy() > maxImageEdge {
		img = imaging.Fit(img, maxImageEdge, maxImageEdge, imaging.Lanczos)
	}

	out := bytes.Buffer{}

	// A high quality keeps small print sharp.
	if err := imaging.Encode(&out, img, imaging.JPEG, imaging.JPEGQuality(92)); err != nil {
		return Attachment{}, err
	}

	return Attachment{MediaType: "image/jpeg", Data: out.Bytes()}, nil
}

/* End File */
