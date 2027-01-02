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

// projectRepriceInput is the body of a reprice of a project.
type projectRepriceInput struct {
	models.ProjectRepriceInput
}

// memberRepriceInput is the body of a reprice of the time of a person.
type memberRepriceInput struct {
	models.MemberRepriceInput
}

// memberRepriceReply also says on which projects the time of a person changes.
type memberRepriceReply struct {
	models.RepriceResult
	Projects []models.RepricedProject `json:"projects"`
}

//
// Validate has nothing to check. The model checks the values together with the settings they stand for, which nobody can
// change at that moment.
//
func (i *projectRepriceInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	return nil
}

//
// Validate has nothing to check, as for a project.
//
func (i *memberRepriceInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	return nil
}

//
// RepriceProject gives the unbilled time on a project the rates that the project has now, or says what that would change.
//
func (t *Controller) RepriceProject(c *gin.Context) {
	input := projectRepriceInput{}
	id, ok := t.findProject(c)

	if !ok || !t.bindAndValidate(c, &input, "update") {
		return
	}

	result, err := t.db.RepriceProject(uint(c.MustGet("accountId").(int)), id, uint(c.MustGet("userId").(int)), input.ProjectRepriceInput)

	if err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(http.StatusOK, result)
}

//
// RepriceMember gives the unbilled time of a person their default rate, or says what that would change. The id in the
// address is that of their row, as in UpdateMember.
//
func (t *Controller) RepriceMember(c *gin.Context) {
	accountId := uint(c.MustGet("accountId").(int))
	input := memberRepriceInput{}
	id, ok := idInAddress(c)

	if !ok {
		return
	}

	// First we make sure this is an entry we have access to.
	if _, err := findMemberRow(t.db, accountId, id); err != nil {
		response.Fail(c, err)
		return
	}

	if !t.bindAndValidate(c, &input, "update") {
		return
	}

	result, err := t.db.RepriceMember(accountId, id, uint(c.MustGet("userId").(int)), input.MemberRepriceInput)

	if err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(http.StatusOK, memberRepriceReply{RepriceResult: result, Projects: result.Projects})
}

/* End File */
