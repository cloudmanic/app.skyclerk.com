//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"errors"
	"html"
	"html/template"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	validation "github.com/go-ozzo/ozzo-validation"
	"github.com/jinzhu/gorm"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/request"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

// memberFullName is the SQL for a person's first and last name.
const memberFullName = "TRIM(users.first_name || ' ' || users.last_name)"

// memberListOptions says how the list of members can be sorted.
var memberListOptions = request.ListOptions{
	Order: map[string]string{
		"id":         "account_members.id",
		"name":       "COALESCE(NULLIF(" + memberFullName + ", ''), users.email) COLLATE NOCASE",
		"role":       "CASE account_members.role WHEN 'owner' THEN 1 WHEN 'admin' THEN 2 ELSE 3 END",
		"created_at": "account_members.created_at",
		"updated_at": "account_members.updated_at",
	},
	DefaultOrder: "name",
	DefaultSort:  "asc",
}

// memberRow is a member together with the login it belongs to.
type memberRow struct {
	models.AccountMember
	FirstName string
	LastName  string
	Email     string
}

// memberReply is a member as the API shows it. A rate is null when the caller may not see it.
type memberReply struct {
	Id               uint       `json:"id"`
	UserId           uint       `json:"user_id"`
	Name             string     `json:"name"`
	FirstName        string     `json:"first_name"`
	LastName         string     `json:"last_name"`
	Email            string     `json:"email"`
	Role             string     `json:"role"`
	DefaultRateCents *int64     `json:"default_rate_cents"`
	CostRateCents    *int64     `json:"cost_rate_cents"`
	ArchivedAt       *time.Time `json:"archived_at"`
	IsMe             bool       `json:"is_me"`
	CreatedAt        time.Time  `json:"created_at"`
	UpdatedAt        time.Time  `json:"updated_at"`
}

// memberInput is the body of a change to a member. The pointers tell a missing field from a zero, which would
// wipe a rate.
type memberInput struct {
	Role             *string `json:"role"`
	DefaultRateCents *int64  `json:"default_rate_cents"`
	CostRateCents    *int64  `json:"cost_rate_cents"`
	Archived         *bool   `json:"archived"`
}

//
// Validate checks the fields that do not depend on who the member is.
//
func (m *memberInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	return validation.ValidateStruct(m,
		validation.Field(&m.Role,
			validation.NotNil.Error("The role field is required."),
			validation.By(func(value interface{}) error {
				if m.Role == nil || *m.Role == models.RoleAdmin || *m.Role == models.RoleMember {
					return nil
				}

				// The form of the owner sends their own role back.
				if row, err := db.GetAccountMemberByAccountAndId(accountId, objId); err == nil && *m.Role == models.RoleOwner && row.Role == models.RoleOwner {
					return nil
				}

				return errors.New("The role must be admin or member.")
			}),
		),
		validation.Field(&m.DefaultRateCents,
			validation.NotNil.Error("The default_rate_cents field is required."),
			validation.By(func(value interface{}) error { return validateRate(m.DefaultRateCents) }),
		),
		validation.Field(&m.CostRateCents,
			validation.NotNil.Error("The cost_rate_cents field is required."),
			validation.By(func(value interface{}) error { return validateRate(m.CostRateCents) }),
		),
		validation.Field(&m.Archived, validation.NotNil.Error("The archived field is required.")),
	)
}

//
// validateRate checks the limits of a rate. A missing rate has its own message.
//
func validateRate(cents *int64) error {
	if cents != nil && (*cents < 0 || *cents > models.MaxRateCents) {
		return errors.New("The rate must be between 0 and 1,000,000.00.")
	}

	return nil
}

//
// GetMembers returns the people of the business with their role and rates. A member sees no rates.
//
func (t *Controller) GetMembers(c *gin.Context) {
	params, err := request.GetListParams(c, memberListOptions)

	if err != nil {
		response.Fail(c, err)
		return
	}

	query := joinMembers(t.db, uint(c.MustGet("accountId").(int)))

	switch c.DefaultQuery("status", "active") {
	case "active", "":
		query = query.Where("account_members.archived_at IS NULL")
	case "archived":
		query = query.Where("account_members.archived_at IS NOT NULL")
	case "all":
	default:
		response.Fail(c, apperr.BadInput(apperr.CodeInvalidParameter, "The status parameter must be one of: active, archived, all."))
		return
	}

	// Sign-up stores a name with HTML entities and the profile screen without, so both spellings are searched.
	if len(params.Search) > 0 {
		term := "%" + params.Search + "%"
		escaped := "%" + template.HTMLEscapeString(params.Search) + "%"
		query = query.Where(memberFullName+" LIKE ? OR "+memberFullName+" LIKE ? OR users.email LIKE ?", term, escaped, term)
	}

	if params.UpdatedSince != nil {
		since := models.UpdatedSince("account_members.updated_at", *params.UpdatedSince)
		query = query.Where(since.Column+" "+since.Op+" ?", since.Value)
	}

	count := 0

	if err := query.Count(&count).Error; err != nil {
		response.Fail(c, err)
		return
	}

	meta := t.db.GetQueryMetaData(count, models.QueryParam{Page: params.Page, Limit: params.Limit})
	rows := []memberRow{}

	err = selectMembers(query).Order(params.Order + " " + params.Sort).Order("account_members.id ASC").
		Limit(params.Limit).Offset(meta.Offset).Scan(&rows).Error

	if err != nil {
		response.Fail(c, err)
		return
	}

	members := []memberReply{}

	for _, row := range rows {
		members = append(members, t.newMemberReply(c, row))
	}

	response.List(c, members, meta)
}

//
// UpdateMember changes the role and the rates of a person, and archives or restores them.
//
func (t *Controller) UpdateMember(c *gin.Context) {
	if !t.requireRole(c, models.RoleAdmin) {
		return
	}

	accountId := uint(c.MustGet("accountId").(int))
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)

	if err != nil {
		response.Fail(c, apperr.BadInput(apperr.CodeInvalidParameter, "The id in the address must be a whole number."))
		return
	}

	// First we make sure this is an entry we have access to.
	if _, err := findMemberRow(t.db, accountId, uint(id)); err != nil {
		response.Fail(c, err)
		return
	}

	input := memberInput{}

	if !t.bindAndValidate(c, &input, "update") {
		return
	}

	row := memberRow{}

	err = t.db.Transaction(func(tx models.Datastore) error {
		// Read again inside the transaction, because the business may just have been handed over.
		member, err := tx.GetAccountMemberByAccountAndId(accountId, uint(id))

		if err != nil {
			return err
		}

		if (member.Role == models.RoleOwner) != (*input.Role == models.RoleOwner) {
			return models.OwnerRequired()
		}

		// This comes first, because archiving keeps the role that the row has.
		changes := map[string]interface{}{"role": *input.Role, "default_rate_cents": *input.DefaultRateCents, "cost_rate_cents": *input.CostRateCents}

		if err := tx.New().Model(&models.AccountMember{}).Where("id = ? AND account_id = ?", member.Id, accountId).Updates(changes).Error; err != nil {
			return err
		}

		if *input.Archived {
			err = tx.ArchiveMember(accountId, member.UserId)
		} else {
			_, err = tx.AddUserToAccount(accountId, member.UserId, *input.Role)
		}

		if err != nil {
			return err
		}

		row, err = findMemberRow(tx, accountId, member.Id)

		return err
	})

	if err != nil {
		response.Fail(c, err)
		return
	}

	// Return happy.
	response.RespondUpdated(c, t.newMemberReply(c, row), nil)
}

//
// joinMembers starts a query for the people of a business together with their logins. Somebody whose login no
// longer exists is not in it. The users table has no account id, so the join is what keeps others out.
//
func joinMembers(db models.Datastore, accountId uint) *gorm.DB {
	return db.New().Table("account_members").
		Joins("JOIN users ON users.id = account_members.user_id").
		Where("account_members.account_id = ?", accountId)
}

//
// selectMembers names the columns of a memberRow. The rest of a login, such as the password, stays out.
//
func selectMembers(query *gorm.DB) *gorm.DB {
	return query.Select("account_members.*, users.first_name, users.last_name, users.email")
}

//
// findMemberRow returns one member with their login, or a "not found".
//
func findMemberRow(db models.Datastore, accountId uint, id uint) (memberRow, error) {
	rows := []memberRow{}

	if err := selectMembers(joinMembers(db, accountId)).Where("account_members.id = ?", id).Scan(&rows).Error; err != nil {
		return memberRow{}, err
	}

	if len(rows) == 0 {
		return memberRow{}, apperr.NotFound("Member")
	}

	return rows[0], nil
}

//
// newMemberReply returns a member as this caller may see them. Moments are in UTC and whole seconds.
//
func (t *Controller) newMemberReply(c *gin.Context, row memberRow) memberReply {
	reply := memberReply{
		Id:        row.Id,
		UserId:    row.UserId,
		Name:      models.PersonName(row.FirstName, row.LastName, row.Email),
		FirstName: html.UnescapeString(row.FirstName),
		LastName:  html.UnescapeString(row.LastName),
		Email:     row.Email,
		Role:      row.Role,
		IsMe:      row.UserId == uint(c.MustGet("userId").(int)),
		CreatedAt: row.CreatedAt.UTC().Truncate(time.Second),
		UpdatedAt: row.UpdatedAt.UTC().Truncate(time.Second),
	}

	if row.ArchivedAt != nil {
		archivedAt := row.ArchivedAt.UTC().Truncate(time.Second)
		reply.ArchivedAt = &archivedAt
	}

	if hasRole(t.memberRole(c), models.RoleAdmin) {
		reply.DefaultRateCents = &row.DefaultRateCents
		reply.CostRateCents = &row.CostRateCents
	}

	return reply
}

/* End File */
