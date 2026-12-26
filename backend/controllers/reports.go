//
// Date: 4/14/2019
// Author(s): Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2019 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"fmt"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/helpers"
	"app.skyclerk.com/backend/library/reports"
	"app.skyclerk.com/backend/services"
)

//
// ReportsPnlLabel - Return PnL by Label
//
func (t *Controller) ReportsPnlLabel(c *gin.Context) {
	// Set start / end big range default
	start := helpers.ParseDateNoError(c.DefaultQuery("start", "1800-01-01"))
	end := helpers.ParseDateNoError(c.DefaultQuery("end", "3000-01-01"))

	// Run function
	result := reports.GetLabelsPnL(t.db, uint(c.MustGet("accountId").(int)), start, end, c.DefaultQuery("sort", "desc"))

	// Return happy JSON
	c.JSON(200, result)
}

//
// ReportsPnlCategory - Return PnL by Category
//
func (t *Controller) ReportsPnlCategory(c *gin.Context) {
	// Set start / end big range default
	start := helpers.ParseDateNoError(c.DefaultQuery("start", "1800-01-01"))
	end := helpers.ParseDateNoError(c.DefaultQuery("end", "3000-01-01"))

	// Run function
	result := reports.GetCategoriesPnL(t.db, uint(c.MustGet("accountId").(int)), start, end, c.DefaultQuery("sort", "desc"))

	// Return happy JSON
	c.JSON(200, result)
}

//
// ReportsIncomeByContact - Get income by contact
//
func (t *Controller) ReportsIncomeByContact(c *gin.Context) {
	// Set start / end big range default
	start := helpers.ParseDateNoError(c.DefaultQuery("start", "1800-01-01"))
	end := helpers.ParseDateNoError(c.DefaultQuery("end", "3000-01-01"))

	// Run function
	result := reports.GetIncomeByContact(t.db, uint(c.MustGet("accountId").(int)), start, end, c.DefaultQuery("sort", "desc"))

	// Return happy JSON
	c.JSON(200, result)
}

//
// ReportsExpensesByContact - Get expenses by contact
//
func (t *Controller) ReportsExpensesByContact(c *gin.Context) {
	// Set start / end big range default
	start := helpers.ParseDateNoError(c.DefaultQuery("start", "1800-01-01"))
	end := helpers.ParseDateNoError(c.DefaultQuery("end", "3000-01-01"))

	// Run function
	result := reports.GetExpenseByContact(t.db, uint(c.MustGet("accountId").(int)), start, end, c.DefaultQuery("sort", "desc"))

	// Return happy JSON
	c.JSON(200, result)
}

//
// ReportsPnl returns income, expense, profit by date range grouping
//
func (t *Controller) ReportsPnl(c *gin.Context) {
	// Set start / end big range default
	start := helpers.ParseDateNoError(c.DefaultQuery("start", "1800-01-01"))
	end := helpers.ParseDateNoError(c.DefaultQuery("end", "3000-01-01"))

	// Run function
	pl := reports.GetPnL(t.db, uint(c.MustGet("accountId").(int)), start, end, c.DefaultQuery("group", "month"), c.DefaultQuery("sort", "desc"))

	// Return happy JSON
	c.JSON(200, pl)
}

//
// ReportsCurrentPnl returns current year and the P&L for that year.
//
func (t *Controller) ReportsCurrentPnl(c *gin.Context) {
	// Run function
	pl := reports.GetCurrentYearPnL(t.db, uint(c.MustGet("accountId").(int)), time.Now().Year())

	// Return happy JSON
	c.JSON(200, pl)
}

//
// ReportsIncomeStatement returns an income statement PDF for a date range. The start and end
// dates are required, inclusive, and formatted as YYYY-MM-DD.
//
func (t *Controller) ReportsIncomeStatement(c *gin.Context) {
	const layout = "2006-01-02"

	// A bad date must fail here, because a statement for the wrong period looks correct.
	errs := gin.H{}
	start, startErr := time.Parse(layout, c.Query("start"))
	end, endErr := time.Parse(layout, c.Query("end"))

	if startErr != nil {
		errs["start"] = "The start field must be a date formatted as YYYY-MM-DD."
	}

	if endErr != nil {
		errs["end"] = "The end field must be a date formatted as YYYY-MM-DD."
	}

	if len(errs) == 0 && end.Before(start) {
		errs["end"] = "The end date must be on or after the start date."
	}

	if len(errs) > 0 {
		c.JSON(http.StatusBadRequest, gin.H{"errors": errs})
		return
	}

	// Get the account, for its name and currency.
	account, err := t.db.GetAccountById(uint(c.MustGet("accountId").(int)))

	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"errors": gin.H{"system": "Account not found."}})
		return
	}

	// Build the statement and draw it.
	var pdf []byte
	statement, err := reports.GetIncomeStatement(t.db, account.Id, start, end)

	if err == nil {
		pdf, err = reports.RenderIncomeStatementPDF(account, statement)
	}

	if err != nil {
		services.LogInfo("Unable to create income statement: " + err.Error())
		c.JSON(http.StatusInternalServerError, gin.H{"errors": gin.H{"system": "Unable to create the income statement."}})
		return
	}

	// Return the PDF as a download.
	filename := fmt.Sprintf("income-statement-%s-to-%s.pdf", start.Format(layout), end.Format(layout))
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	c.Data(http.StatusOK, "application/pdf", pdf)
}

/* End File */
