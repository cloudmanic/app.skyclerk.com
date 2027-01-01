//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
	"app.skyclerk.com/backend/services"
)

// memberRoleKey is the place in the Gin context where the role of the caller is kept for the request.
const memberRoleKey = "memberRole"

// roleRanks orders the roles. Somebody without a role has rank 0, which is below every role.
var roleRanks = map[string]int{
	models.RoleMember: 1,
	models.RoleAdmin:  2,
	models.RoleOwner:  3,
}

//
// requireRole answers 403 and returns false when the person's role is below the one given.
//
func (t *Controller) requireRole(c *gin.Context, role string) bool {
	mine, err := t.findMemberRole(c)

	// A fault of the database is not a refusal: a client may try again after a 500, not after a 403.
	if err != nil {
		response.Fail(c, err)
		return false
	}

	if hasRole(mine, role) {
		return true
	}

	message := "Only an owner or an admin can do this."

	switch role {
	case models.RoleOwner:
		message = "Only the owner can do this."
	case models.RoleMember:
		message = "Only somebody in this business can do this."
	}

	response.Fail(c, apperr.Forbidden(message))

	return false
}

//
// memberRole returns the role of the person who makes this request. It is "" when the role cannot be read, so
// a caller must treat every value it does not know as the lowest one.
//
func (t *Controller) memberRole(c *gin.Context) string {
	role, err := t.findMemberRole(c)

	if err != nil {
		services.Critical(err)
		return ""
	}

	return role
}

//
// RoleMiddleware is requireRole for a group of routes. It stops the request after the 403.
//
func (t *Controller) RoleMiddleware(role string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !t.requireRole(c, role) {
			return
		}

		c.Next()
	}
}

//
// hasRole says whether a role is the needed one or above it. A needed role that does not exist lets nobody in.
//
func hasRole(mine string, needed string) bool {
	rank, known := roleRanks[needed]

	return known && roleRanks[mine] >= rank
}

//
// findMemberRole looks the role up once per request, because a middleware and a handler can both ask for it.
//
func (t *Controller) findMemberRole(c *gin.Context) (string, error) {
	if role, ok := c.Get(memberRoleKey); ok {
		return role.(string), nil
	}

	role, err := t.db.GetMemberRole(uint(c.MustGet("accountId").(int)), uint(c.MustGet("userId").(int)))

	if err != nil {
		return "", err
	}

	c.Set(memberRoleKey, role)

	return role, nil
}

/* End File */
