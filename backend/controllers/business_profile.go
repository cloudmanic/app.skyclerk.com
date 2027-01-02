//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"errors"
	"image"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/pdf"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

// maxLogoSide is the longest side of a logo in pixels.
const maxLogoSide = 6000

// maxLogoName is how much of a file name is kept, in bytes. The disk takes 255, and the thumbnail needs some more.
const maxLogoName = 150

// logoLimits are for the picture that prints at the top of an invoice.
var logoLimits = uploadLimits{
	MaxSize:   "5MB",
	Types:     []string{"image/jpeg", "image/png"},
	TooLarge:  "A logo can be up to 5 MB.",
	WrongType: "Choose a PNG or JPEG.",
}

// logoExtensions are the endings that fit each kind of picture. The first one is used when a name has none of them.
var logoExtensions = map[string][]string{
	"png":  {".png"},
	"jpeg": {".jpg", ".jpeg"},
}

//
// GetBusinessProfile returns the facts that print on an invoice, the time zone and the first day of the week.
//
func (t *Controller) GetBusinessProfile(c *gin.Context) {
	profile, err := t.db.GetBusinessProfile(uint(c.MustGet("accountId").(int)))

	respondProfile(c, profile, err)
}

//
// UpdateBusinessProfile replaces every field that a person can change. The logo has its own calls.
//
func (t *Controller) UpdateBusinessProfile(c *gin.Context) {
	input := models.BusinessProfileInput{}

	if !t.bindAndValidate(c, &input, "update") {
		return
	}

	profile, err := t.db.UpdateBusinessProfile(uint(c.MustGet("accountId").(int)), input)

	respondProfile(c, profile, err)
}

//
// SetFirstTimeZone takes the time zone of the browser for a business that has none. It answers 200 also when
// there is one already, so a client may call it without asking first.
//
func (t *Controller) SetFirstTimeZone(c *gin.Context) {
	input := models.FirstTimeZoneInput{}

	if !t.bindAndValidate(c, &input, "update") {
		return
	}

	profile, err := t.db.SetFirstTimeZone(uint(c.MustGet("accountId").(int)), input.TimeZone)

	respondProfile(c, profile, err)
}

//
// UploadLogo stores a picture and makes it the logo. The old logo stays until the new file is stored.
//
func (t *Controller) UploadLogo(c *gin.Context) {
	accountId := uint(c.MustGet("accountId").(int))
	filePath, err := t.receiveLogo(c)

	// The picture has a folder of its own, so two uploads with the same name cannot mix.
	if len(filePath) > 0 {
		defer os.RemoveAll(filepath.Dir(filePath))
	}

	if err != nil {
		response.Fail(c, err)
		return
	}

	file, err := t.db.StoreFile(accountId, filePath)

	if err != nil {
		response.Fail(c, err)
		return
	}

	profile, err := t.db.SetBusinessLogo(accountId, file.Id)

	respondProfile(c, profile, err)
}

//
// DeleteLogo takes the logo off the profile. Its file stays, because sent invoices still print it.
//
func (t *Controller) DeleteLogo(c *gin.Context) {
	profile, err := t.db.SetBusinessLogo(uint(c.MustGet("accountId").(int)), 0)

	respondProfile(c, profile, err)
}

//
// respondProfile writes the reply that all the calls of the business profile share.
//
func respondProfile(c *gin.Context, profile models.BusinessProfile, err error) {
	if err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(http.StatusOK, profile)
}

//
// receiveLogo saves the picture of a request in a new folder, checks it and returns its path. With an error there
// can be a path too, and the caller removes the folder either way.
//
func (t *Controller) receiveLogo(c *gin.Context) (string, error) {
	file, err := c.FormFile("file")

	if err != nil {
		return "", logoProblem("A file is required.")
	}

	// Without any bytes it is not a picture, and the check of the size would call it too large.
	if file.Size == 0 {
		return "", logoProblem(logoLimits.WrongType)
	}

	parent := filepath.Join(os.Getenv("CACHE_DIR"), "uploads")

	if err := os.MkdirAll(parent, 0755); err != nil {
		return "", err
	}

	folder, err := os.MkdirTemp(parent, "logo-")

	if err != nil {
		return "", err
	}

	filePath := filepath.Join(folder, "logo")

	if err := c.SaveUploadedFile(file, filePath); err != nil {
		return filePath, err
	}

	if err := t.ValidateUploadedFile(filePath, logoLimits); err != nil {
		return filePath, logoProblem(err.Error())
	}

	format, err := checkLogoPicture(filePath)

	if err != nil {
		return filePath, err
	}

	// The stored file is named after the one that was sent.
	named := filepath.Join(folder, logoFileName(file.Filename, format))

	if err := os.Rename(filePath, named); err != nil {
		return filePath, err
	}

	return named, nil
}

//
// checkLogoPicture refuses a picture that would be missing from an invoice. The PDF toolkit itself decides what
// can be drawn, so an upload cannot pass here and fail there. It returns "png" or "jpeg".
//
func checkLogoPicture(filePath string) (string, error) {
	file, err := os.Open(filePath)

	if err != nil {
		return "", err
	}

	defer file.Close()

	config, format, err := image.DecodeConfig(file)

	if err != nil || logoExtensions[format] == nil {
		return "", logoProblem(logoLimits.WrongType)
	}

	if config.Width > maxLogoSide || config.Height > maxLogoSide {
		return "", logoProblem("That picture is too large. Use one up to 6000 pixels wide.")
	}

	_, err = pdf.LoadImage(filePath)

	if errors.Is(err, pdf.ErrTooManyPixels) {
		return "", logoProblem("That picture is too large. Use a smaller one.")
	}

	if err != nil {
		return "", logoProblem(logoLimits.WrongType)
	}

	return format, nil
}

//
// logoFileName returns the name to store a logo under. Its ending follows the picture itself, because the
// thumbnail is drawn in the format that the ending names. A name that the disk would refuse is cut.
//
func logoFileName(name string, format string) string {
	name = filepath.Base(name)
	ending := filepath.Ext(name)
	stem := strings.TrimSuffix(name, ending)
	known := logoExtensions[format]

	if !slices.Contains(known, strings.ToLower(ending)) {
		ending = known[0]
	}

	if len(stem) > maxLogoName {
		// The cut can be in the middle of a letter, which then goes too.
		stem = strings.ToValidUTF8(stem[:maxLogoName], "")
	}

	return stem + ending
}

//
// logoProblem is the refusal of a file, in the words for the person who chose it.
//
func logoProblem(message string) error {
	return apperr.Invalid(map[string]string{"file": message})
}

/* End File */
