//
// Date: 2019-01-13
// Author: Spicer Matthews (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Last Modified: 2019-01-13
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/request"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
	"app.skyclerk.com/backend/services"
)

// contactKinds says which contacts each value of the kind parameter keeps.
var contactKinds = map[string][]models.Filter{
	"clients":  {{Column: "is_client", Op: "=", Value: true}, {Column: "archived_at", Op: "IS NULL"}},
	"archived": {{Column: "is_client", Op: "=", Value: true}, {Column: "archived_at", Op: "IS NOT NULL"}},
	"all":      {{Column: "archived_at", Op: "IS NULL"}},
}

// contactOrders holds the SQL for the orders that are not a column. The query helper puts COLLATE NOCASE and the
// direction at the end, so they reach only the name, and clients stay first either way.
var contactOrders = map[string]string{
	"display_name":  models.ContactDisplayNameSql,
	"clients_first": "is_client DESC, " + models.ContactDisplayNameSql,
}

//
// GetContacts - Return a list of contacts. We limit to 500 mainly so we do not overload the
// system, but enough so the front-end does not have to page. With the kind parameter the rows are clients with
// their figures.
//
func (t *Controller) GetContacts(c *gin.Context) {
	// Place to store the results.
	var results = []models.Contact{}

	// Get the account id
	accountId := c.MustGet("accountId").(int)

	// Get limits and pages
	page, _, _ := request.GetSetPagingParms(c)

	// Get limit
	limit, err := strconv.Atoi(c.DefaultQuery("limit", "500"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"errors": err})
		return
	}

	// Set the query parms
	params := models.QueryParam{
		Order:            c.DefaultQuery("order", "ContactsName"),
		Sort:             c.DefaultQuery("sort", "ASC"),
		Limit:            limit,
		Page:             page,
		AllowedOrderCols: []string{"ContactsId", "ContactsName", "ContactsUpdatedAt", contactOrders["display_name"], contactOrders["clients_first"]},
		Wheres: []models.KeyValue{
			{Key: "ContactsAccountId", Compare: "=", ValueInt: accountId},
		},
		ThenBy: "ContactsId ASC",
	}

	if order, ok := contactOrders[params.Order]; ok {
		params.Order = order
	}

	// Which contacts to keep.
	kind := c.Query("kind")

	if len(kind) > 0 {
		filters, ok := contactKinds[kind]

		if !ok {
			response.Fail(c, apperr.BadInput(apperr.CodeInvalidParameter, "The kind parameter must be one of: clients, archived, all."))
			return
		}

		params.Filters = append(params.Filters, filters...)
	}

	since, err := request.GetUpdatedSince(c)

	if err != nil {
		response.Fail(c, err)
		return
	}

	if since != nil {
		params.Filters = append(params.Filters, models.UpdatedSince("ContactsUpdatedAt", *since))
	}

	// Manage a search query - TODO(spicer): this is hacky but it will do for now.
	if len(c.DefaultQuery("search", "")) > 0 && len(kind) > 0 {
		ids, err := t.searchClientIds(uint(accountId), strings.TrimSpace(c.Query("search")))

		if err != nil {
			response.Fail(c, err)
			return
		}

		params.Filters = append(params.Filters, models.Filter{Column: "ContactsId", Op: "IN", Value: ids})
	} else if len(c.DefaultQuery("search", "")) > 0 {
		// Query term
		search := c.DefaultQuery("search", "")

		// Array of contact ids
		contactWhereIn := []int{}

		// Get contacts
		con := []models.Contact{}
		t.db.New().Where("(ContactsName LIKE ? OR ContactsFirstName LIKE ? OR ContactsLastName LIKE ?) AND ContactsAccountId = ?", "%"+search+"%", "%"+search+"%", "%"+search+"%", accountId).Find(&con)

		// Build id array.
		for _, row := range con {
			contactWhereIn = append(contactWhereIn, int(row.Id))
		}

		// Update query.
		params.Wheres = append(params.Wheres, models.KeyValue{
			Key:          "ContactsId",
			Compare:      "IN",
			ValueIntList: contactWhereIn,
		})

		// If we have no ids we have no results
		if len(contactWhereIn) == 0 {
			// Run the query
			meta, err := t.db.QueryMeta(&results, params)

			// Return json based on if this was a good result or not.
			replyContacts(c, []models.Contact{}, err, meta, since != nil)
			return
		}
	}

	// Run the query
	meta, err := t.db.QueryMeta(&results, params)

	// TODO(spicer): Move this into the model maybe.
	for key, row := range results {
		// Double check the contact has an avatar. This is just to double check.
		t.db.ConfirmContactAvatar(&row)

		// Add a signed avatar path
		results[key].AvatarUrl = t.db.GetSignedFileUrl(row.Avatar)
		results[key] = withApiMoments(results[key])
	}

	// A wrong order or sort has one reply, with and without a kind.
	if err != nil || len(kind) == 0 {
		replyContacts(c, results, err, meta, since != nil)
		return
	}

	clients, err := t.newClients(uint(accountId), results)

	if err != nil {
		response.Fail(c, err)
		return
	}

	response.List(c, clients, meta)
}

//
// GetContact - Get Contact by id. The reply is the client object, also for a contact that is not a client.
//
func (t *Controller) GetContact(c *gin.Context) {

	id, err := strconv.ParseInt(c.Param("id"), 10, 32)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"errors": err})
		return
	}

	// Get contact and make sure we have perms to it
	orgCon, err := t.db.GetContactByAccountAndId(uint(c.MustGet("accountId").(int)), uint(id))

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Contact not found."})
		return
	}

	client, err := t.newClient(orgCon)

	if err != nil {
		response.Fail(c, err)
		return
	}

	// Return happy.
	response.Results(c, client, nil)
}

//
// CreateContact - Create a contact within the account.
//
func (t *Controller) CreateContact(c *gin.Context) {

	// Setup Contact obj
	o := models.Contact{}

	// Here we parse the JSON sent in, assign it to a struct, set validation errors if any.
	if t.ValidateRequest(c, &o, "create") != nil {
		return
	}

	// Make sure the AccountId is correct.
	o.AccountId = uint(c.MustGet("accountId").(int))

	// The server sets these, whatever the body says.
	o.Id = 0
	o.ArchivedAt = nil
	o.CreatedAt, o.UpdatedAt = time.Time{}, time.Time{}

	// Clean up some vars
	o.Name = strings.Trim(o.Name, " ")
	o.FirstName = strings.Trim(o.FirstName, " ")
	o.LastName = strings.Trim(o.LastName, " ")
	o.Email = strings.Trim(o.Email, " ")
	o.Phone = strings.Trim(o.Phone, " ")
	o.Address = strings.Trim(o.Address, " ")
	o.Address2 = strings.Trim(o.Address2, " ")
	o.City = strings.Trim(o.City, " ")
	o.State = strings.Trim(o.State, " ")
	o.Zip = strings.Trim(o.Zip, " ")
	o.Country = strings.Trim(o.Country, " ")
	o.Twitter = strings.Trim(o.Twitter, " ")
	o.Facebook = strings.Trim(o.Facebook, " ")
	o.Linkedin = strings.Trim(o.Linkedin, " ")
	o.Website = strings.Trim(o.Website, " ")
	o.Fax = strings.Trim(o.Fax, " ")
	o.AccountNumber = strings.Trim(o.AccountNumber, " ")

	// Create category
	err := t.db.CreateContact(&o)

	if err != nil {
		services.Critical(err)
		c.JSON(http.StatusBadRequest, gin.H{"error": "Something went wrong creating your contact. Please contact help@skyclerk.com"})
		return
	}

	client, err := t.newClient(o)

	if err != nil {
		response.Fail(c, err)
		return
	}

	// Return happy.
	response.RespondCreated(c, client, nil)
}

//
// UpdateContact - Update a contact within the account. A field that is left out is emptied, except is_client, address2,
// fax and account_number: apps that do not send these must not turn a client back into a plain contact, or lose text.
//
func (t *Controller) UpdateContact(c *gin.Context) {

	id, err := strconv.ParseInt(c.Param("id"), 10, 32)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"errors": err})
		return
	}

	accountId := uint(c.MustGet("accountId").(int))

	// First we make sure this is an entry we have access to.
	orgCon, err := t.db.GetContactByAccountAndId(accountId, uint(id))

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Contact not found."})
		return
	}

	// Setup Contact obj
	o := models.Contact{}
	sent := sentFields(c, "is_client", "address2", "fax", "account_number")

	// Here we parse the JSON sent in, assign it to a struct, set validation errors if any.
	if t.ValidateRequest(c, &o, "update") != nil {
		return
	}

	err = t.db.Transaction(func(tx models.Datastore) error {
		// Read again inside the transaction, so that saving the whole row undoes nobody's change.
		con, err := tx.FindContact(accountId, uint(id))

		if err != nil {
			return err
		}

		// We just allow updating of a few fields
		con.Name = strings.Trim(o.Name, " ")
		con.FirstName = strings.Trim(o.FirstName, " ")
		con.LastName = strings.Trim(o.LastName, " ")
		con.Email = strings.Trim(o.Email, " ")
		con.Phone = strings.Trim(o.Phone, " ")
		con.Address = strings.Trim(o.Address, " ")
		con.City = strings.Trim(o.City, " ")
		con.State = strings.Trim(o.State, " ")
		con.Zip = strings.Trim(o.Zip, " ")
		con.Country = strings.Trim(o.Country, " ")
		con.Twitter = strings.Trim(o.Twitter, " ")
		con.Facebook = strings.Trim(o.Facebook, " ")
		con.Linkedin = strings.Trim(o.Linkedin, " ")
		con.Website = strings.Trim(o.Website, " ")

		if sent["address2"] {
			con.Address2 = strings.Trim(o.Address2, " ")
		}

		if sent["fax"] {
			con.Fax = strings.Trim(o.Fax, " ")
		}

		if sent["account_number"] {
			con.AccountNumber = strings.Trim(o.AccountNumber, " ")
		}

		if sent["is_client"] && con.IsClient && !o.IsClient {
			use, err := tx.GetContactUse(accountId, con.Id)

			if err != nil {
				return err
			}

			if err := use.CheckUnmark(); err != nil {
				return err
			}

			// Only a client can be archived.
			con.ArchivedAt = nil
		}

		if sent["is_client"] {
			con.IsClient = o.IsClient
		}

		con.AvatarUrl = orgCon.AvatarUrl
		orgCon = con

		return tx.New().Save(&orgCon).Error
	})

	if err != nil {
		response.Fail(c, err)
		return
	}

	client, err := t.newClient(orgCon)

	if err != nil {
		response.Fail(c, err)
		return
	}

	// Return happy.
	response.RespondUpdated(c, client, nil)
}

//
// DeleteContact a contact within the account.
//
func (t *Controller) DeleteContact(c *gin.Context) {

	id, err := strconv.ParseInt(c.Param("id"), 10, 32)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"errors": err})
		return
	}

	// First we make sure this is an entry we have access to.
	_, err2 := t.db.GetContactByAccountAndId(uint(c.MustGet("accountId").(int)), uint(id))

	if err2 != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Contact not found."})
		return
	}

	// Delete category
	err = t.db.DeleteContactByAccountAndId(uint(c.MustGet("accountId").(int)), uint(id))

	// The apps know the reply for a contact in the ledger, which has no code.
	if errors.Is(err, models.ErrContactInLedger) {
		response.RespondError(c, err)
		return
	}

	if err != nil {
		response.Fail(c, err)
		return
	}

	// Return happy.
	response.RespondDeleted(c, nil)
}

// -------------- Private Helper Functions ------------------ //

//
// replyContacts writes a list as the apps know it: an empty one is not its last page. With updated_since an empty list
// is the usual reply, and a client that loads until the last page would never stop, so there it is.
//
func replyContacts(c *gin.Context, contacts []models.Contact, err error, meta models.QueryMetaData, sync bool) {
	if err == nil && sync {
		response.List(c, contacts, meta)
		return
	}

	response.ResultsMeta(c, contacts, err, meta)
}

//
// searchClientIds returns the contacts that hold the text in their name or email, or in the name or email of one
// of their people.
//
func (t *Controller) searchClientIds(accountId uint, search string) ([]uint, error) {
	sql := `ContactsAccountId = ? AND (
		ContactsName LIKE ? OR ContactsFirstName || ' ' || ContactsLastName LIKE ? OR ContactsEmail LIKE ?
		OR ContactsId IN (
			SELECT contact_id FROM client_people
			WHERE account_id = ? AND (first_name || ' ' || last_name LIKE ? OR email LIKE ?)
		))`

	term := "%" + search + "%"
	ids := []uint{}
	err := t.db.New().Model(&models.Contact{}).Where(sql, accountId, term, term, term, accountId, term, term).Pluck("ContactsId", &ids).Error

	return ids, err
}

//
// sentFields says which of the fields are in the body with a value, because a struct cannot tell a missing field
// from an empty one. It puts the body back for the handler.
//
func sentFields(c *gin.Context, names ...string) map[string]bool {
	sent := map[string]bool{}

	if c.Request.Body == nil {
		return sent
	}

	// A body that cannot be read to its end is not valid JSON, and the handler refuses it for that.
	body, _ := io.ReadAll(c.Request.Body)
	c.Request.Body = io.NopCloser(bytes.NewReader(body))

	for _, name := range names {
		value := gjson.GetBytes(body, name)
		sent[name] = value.Exists() && value.Type != gjson.Null
	}

	return sent
}

/* End File */
