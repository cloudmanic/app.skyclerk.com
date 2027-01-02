//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

// timeSettingsSavedReply are the settings after a save, with what the save did to the time that was there.
type timeSettingsSavedReply struct {
	timeSettingsReply
	RoundedEntries int64 `json:"rounded_entries"` // How many entries have another rounded time now
}

//
// GetTimeSettings returns how the business shows, rounds and watches its time. A member may read it, because their client
// shows time too.
//
func (t *Controller) GetTimeSettings(c *gin.Context) {
	settings, err := t.db.GetTimeSettings(uint(c.MustGet("accountId").(int)))

	if err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(http.StatusOK, newTimeSettingsReply(settings))
}

//
// UpdateTimeSettings saves every setting that a person can choose here, and rounds unbilled time again when the rounding
// changed.
//
func (t *Controller) UpdateTimeSettings(c *gin.Context) {
	input := models.TimeSettingsInput{}

	if !t.bindAndValidate(c, &input, "update") {
		return
	}

	settings, rounded, err := t.db.UpdateTimeSettings(uint(c.MustGet("accountId").(int)), input)

	if err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(http.StatusOK, timeSettingsSavedReply{timeSettingsReply: newTimeSettingsReply(settings), RoundedEntries: rounded})
}

/* End File */
