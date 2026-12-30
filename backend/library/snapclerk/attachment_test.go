//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package snapclerk

import (
	"bytes"
	"image"
	_ "image/jpeg"
	"os"
	"path/filepath"
	"testing"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/test"
)

//
// TestLoadAttachment01 - a picture larger than the model can use is made smaller and keeps its shape.
//
func TestLoadAttachment01(t *testing.T) {
	file, err := LoadAttachment(test.GetTestFilePath("Smiling-cowboy-standing-and-holding-lasso-519719714_7360x4912.jpeg"), "image/jpeg")
	st.Expect(t, err, nil)
	st.Expect(t, file.MediaType, "image/jpeg")

	config, format, err := image.DecodeConfig(bytes.NewReader(file.Data))
	st.Expect(t, err, nil)
	st.Expect(t, format, "jpeg")
	st.Expect(t, config.Width, 2576)
	st.Expect(t, config.Height, 1719)
}

//
// TestLoadAttachment02 - a small picture keeps its size, and a PNG is sent as a JPEG.
//
func TestLoadAttachment02(t *testing.T) {
	file, err := LoadAttachment(test.GetTestFilePath("Smiling-cowboy-standing-and-holding-lasso-519719714_726x484.jpeg"), "image/jpeg")
	st.Expect(t, err, nil)

	config, _, err := image.DecodeConfig(bytes.NewReader(file.Data))
	st.Expect(t, err, nil)
	st.Expect(t, config.Width, 724)
	st.Expect(t, config.Height, 483)

	file, err = LoadAttachment(test.GetTestFilePath("Image 2019-04-19 at 10.10.22 AM.png"), "image/png")
	st.Expect(t, err, nil)
	st.Expect(t, file.MediaType, "image/jpeg")

	_, format, err := image.DecodeConfig(bytes.NewReader(file.Data))
	st.Expect(t, err, nil)
	st.Expect(t, format, "jpeg")
}

//
// TestLoadAttachment03 - a PDF goes as it is.
//
func TestLoadAttachment03(t *testing.T) {
	path := test.GetTestFilePath("Invoice 0000002.pdf")
	want, err := os.ReadFile(path)
	st.Expect(t, err, nil)

	file, err := LoadAttachment(path, "application/pdf")
	st.Expect(t, err, nil)
	st.Expect(t, file.MediaType, "application/pdf")
	st.Expect(t, bytes.Equal(file.Data, want), true)
}

//
// TestLoadAttachment04 - a file that can not be read gives an error and no attachment.
//
func TestLoadAttachment04(t *testing.T) {
	// A kind of file the model does not take.
	_, err := LoadAttachment(test.GetTestFilePath("test01.txt"), "text/plain")
	st.Expect(t, err.Error(), "a receipt of the type text/plain can not be read")

	// A file that says it is a picture and is not.
	_, err = LoadAttachment(test.GetTestFilePath("test01.txt"), "image/jpeg")
	st.Expect(t, err != nil, true)

	// Files that are not there.
	_, err = LoadAttachment(filepath.Join(t.TempDir(), "gone.jpg"), "image/jpeg")
	st.Expect(t, err != nil, true)

	_, err = LoadAttachment(filepath.Join(t.TempDir(), "gone.pdf"), "application/pdf")
	st.Expect(t, err != nil, true)

	// A PDF too large for one request.
	big := filepath.Join(t.TempDir(), "big.pdf")
	st.Expect(t, os.WriteFile(big, make([]byte, maxPdfBytes+1), 0644), nil)

	_, err = LoadAttachment(big, "application/pdf")
	st.Expect(t, err != nil, true)
}

/* End File */
