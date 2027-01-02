//
// Date: 2018-03-21
// Author: Spicer Matthews (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Last Modified: 2018-12-29
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"

	"github.com/adelowo/filer"
	"github.com/adelowo/filer/validator"
	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
	"app.skyclerk.com/backend/services"
)

// uploadLimits says which files an upload takes, and what it tells a person about the others.
type uploadLimits struct {
	MaxSize   string   // Such as "50MB", where a MB is 1024 * 1024 bytes.
	Types     []string // The content types, found from the first bytes of the file.
	TooLarge  string
	WrongType string
}

// documentLimits are for receipts and other files of the books.
var documentLimits = uploadLimits{
	MaxSize:   "50MB",
	Types:     []string{"image/jpeg", "image/png", "image/gif", "application/pdf"},
	TooLarge:  "We have a 50MB upload limit.",
	WrongType: "We only allow image and pdf files to be uploaded.",
}

//
// CreateFile - Upload a file to the account.
//
func (t *Controller) CreateFile(c *gin.Context) {
	// Options field - ledger_id - (defaults to zero if not included)
	ledgerId, _ := strconv.ParseInt(c.PostForm("ledger_id"), 0, 64)

	// AccountId.
	accountId := uint(c.MustGet("accountId").(int))

	// Do a file upload and return a file model object. Errors
	// are written to the response within this function.
	// Because of this if we have errors we simply return.
	o, err := t.DoFileUpload(c)

	if err != nil {
		return
	}

	// Did we attach a ledger id to this upload?
	if ledgerId > 0 {
		err := t.db.AddFileToLedgerEntry(accountId, uint(ledgerId), o.Id)

		if err != nil {
			services.Info(errors.New(fmt.Sprintf("Files.CreateFile() - AccountId: %d LedgerId: %d - %s", accountId, ledgerId, err.Error())))
			c.JSON(http.StatusBadRequest, gin.H{"errors": gin.H{"file": "Your ledger_id is not found."}})
		}
	}

	// Return happy.
	response.RespondCreated(c, o, nil)
}

//
// DoFileUpload - We assume a multi-part upload where "file" is the variable
//
func (t *Controller) DoFileUpload(c *gin.Context) (models.File, error) {
	// AccountId.
	accountId := uint(c.MustGet("accountId").(int))

	// File cache dir.
	cacheDir := fmt.Sprintf("%s/uploads/%d", os.Getenv("CACHE_DIR"), accountId)

	// Make the directory we store this file to
	if _, err := os.Stat(cacheDir); os.IsNotExist(err) {
		os.MkdirAll(cacheDir, 0755)
	}

	// This is the file we are uploading.
	file, err := c.FormFile("file")
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"errors": gin.H{"file": "A file is required."}})
		return models.File{}, err
	}

	// Save the uploaded file. Store file in tmp directory
	filePath := fmt.Sprintf("%s/%s", cacheDir, filepath.Base(file.Filename))
	if err := c.SaveUploadedFile(file, filePath); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"errors": gin.H{"file": "An error happend when uploading file (#001). Please contact help@skyclerk.com."}})
		return models.File{}, err
	}

	// Validate file we are uploading.
	if err := t.ValidateUploadedFile(filePath, documentLimits); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"errors": gin.H{"file": err.Error()}})
		return models.File{}, err
	}

	// Store the file with S3 and create Files entry.
	o, err := t.db.StoreFile(accountId, filePath)
	if err != nil {
		services.Info(err)
		c.JSON(http.StatusBadRequest, gin.H{"errors": gin.H{"file": "An error happend when uploading file (#003). Please contact help@skyclerk.com."}})
		return models.File{}, err
	}

	// Add in a signed URL
	o.Url = t.db.GetSignedFileUrl(o.Path)
	o.Thumb600By600Url = t.db.GetSignedFileUrl(o.ThumbPath)

	// Return happy
	return o, nil
}

//
// ValidateUploadedFile checks a file against the limits of its kind of upload. The error is a sentence for the
// person who sent the file. Each caller writes its own reply, because older endpoints answer without a code.
//
func (t *Controller) ValidateUploadedFile(filePath string, limits uploadLimits) error {
	// Setup validators
	max, err := filer.LengthInBytes(limits.MaxSize)

	if err != nil {
		return err
	}

	// Open file so we can validate
	vf, err := os.Open(filePath)

	if err != nil {
		return err
	}

	defer vf.Close()

	// Validate max size
	if _, err := validator.NewSizeValidator(max, 1).Validate(vf); err != nil {
		return errors.New(limits.TooLarge)
	}

	// Validate file type
	if _, err := validator.NewMimeTypeValidator(limits.Types).Validate(vf); err != nil {
		return errors.New(limits.WrongType)
	}

	// Return happy
	return nil
}

/* End File */
