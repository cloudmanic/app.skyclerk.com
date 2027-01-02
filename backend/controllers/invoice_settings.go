//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

// incomeCategoryReply names the category that payments go to. The id is 0 for the default.
type incomeCategoryReply struct {
	Id   uint   `json:"id"`
	Name string `json:"name"`
}

// invoiceSettingsReply is the invoice settings as the API shows them.
type invoiceSettingsReply struct {
	NumberPrefix           string              `json:"number_prefix"`
	NextNumber             int64               `json:"next_number"`
	NumberPadding          int                 `json:"number_padding"`
	NextInvoiceNumber      string              `json:"next_invoice_number"`
	DefaultTerms           string              `json:"default_terms"`
	DefaultTaxName         string              `json:"default_tax_name"`
	DefaultTaxPercent      float64             `json:"default_tax_percent"`
	DefaultTax2Name        string              `json:"default_tax2_name"`
	DefaultTax2Percent     float64             `json:"default_tax2_percent"`
	Tax2Compound           bool                `json:"tax2_compound"`
	DefaultDiscountPercent float64             `json:"default_discount_percent"`
	DefaultSubject         string              `json:"default_subject"`
	DefaultNotes           string              `json:"default_notes"`
	AccentColor            string              `json:"accent_color"`
	PageSize               string              `json:"page_size"`
	IncomeCategoryId       uint                `json:"income_category_id"`
	IncomeCategory         incomeCategoryReply `json:"income_category"`
	UpdatedAt              *time.Time          `json:"updated_at"` // Null until somebody saves the settings
}

// invoiceSettingsInput is the body of a change of the settings.
type invoiceSettingsInput struct {
	models.InvoiceSettingsInput
}

//
// Validate has nothing to check. The model checks a change when it stores it, because most of the checks need the other
// settings and the numbers in use, which nobody else can change at that moment.
//
func (i *invoiceSettingsInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	return nil
}

//
// GetInvoiceSettings returns what a new invoice starts with. A business that never saved its settings gets the defaults.
//
func (t *Controller) GetInvoiceSettings(c *gin.Context) {
	settings, err := t.db.GetInvoiceSettingsDetails(uint(c.MustGet("accountId").(int)))

	respondInvoiceSettings(c, settings, err)
}

//
// UpdateInvoiceSettings changes the settings that are in the body and keeps the others.
//
func (t *Controller) UpdateInvoiceSettings(c *gin.Context) {
	input := invoiceSettingsInput{}

	if !t.bindAndValidate(c, &input, "update") {
		return
	}

	settings, err := t.db.UpdateInvoiceSettings(uint(c.MustGet("accountId").(int)), input.InvoiceSettingsInput)

	respondInvoiceSettings(c, settings, err)
}

//
// respondInvoiceSettings writes the reply that both calls share.
//
func respondInvoiceSettings(c *gin.Context, settings models.InvoiceSettingsDetails, err error) {
	if err != nil {
		response.Fail(c, err)
		return
	}

	reply := invoiceSettingsReply{
		NumberPrefix:           settings.NumberPrefix,
		NextNumber:             settings.NextNumber,
		NumberPadding:          settings.NumberPadding,
		NextInvoiceNumber:      settings.NextInvoiceNumber,
		DefaultTerms:           settings.DefaultTerms,
		DefaultTaxName:         settings.DefaultTaxName,
		DefaultTaxPercent:      settings.DefaultTaxPercent,
		DefaultTax2Name:        settings.DefaultTax2Name,
		DefaultTax2Percent:     settings.DefaultTax2Percent,
		Tax2Compound:           settings.Tax2Compound,
		DefaultDiscountPercent: settings.DefaultDiscountPercent,
		DefaultSubject:         settings.DefaultSubject,
		DefaultNotes:           settings.DefaultNotes,
		AccentColor:            settings.AccentColor,
		PageSize:               settings.PageSize,
		IncomeCategoryId:       settings.IncomeCategoryId,
		IncomeCategory:         incomeCategoryReply{Id: settings.IncomeCategoryId, Name: settings.IncomeCategoryName},
	}

	if settings.Id != 0 {
		updated := apiMoment(settings.UpdatedAt)
		reply.UpdatedAt = &updated
	}

	c.JSON(http.StatusOK, reply)
}

/* End File */
