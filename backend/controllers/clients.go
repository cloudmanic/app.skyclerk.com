//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

//
// ArchiveClient takes a client out of the lists of clients. Everything it has stays.
//
func (t *Controller) ArchiveClient(c *gin.Context) {
	t.changeClient(c, t.db.ArchiveClient)
}

//
// RestoreClient brings an archived client back.
//
func (t *Controller) RestoreClient(c *gin.Context) {
	t.changeClient(c, t.db.RestoreClient)
}

// -------------- Private Helper Functions ------------------ //

//
// changeClient runs one change on the client in the address and answers with the client as it is then.
//
func (t *Controller) changeClient(c *gin.Context, change func(accountId uint, contactId uint) error) {
	accountId := uint(c.MustGet("accountId").(int))
	id, ok := idInAddress(c)

	if !ok {
		return
	}

	if err := change(accountId, id); err != nil {
		response.Fail(c, err)
		return
	}

	contact, err := t.db.GetContactByAccountAndId(accountId, id)

	if err != nil {
		response.Fail(c, apperr.NotFound("Client"))
		return
	}

	client, err := t.newClient(contact)

	if err != nil {
		response.Fail(c, err)
		return
	}

	// Return happy.
	response.RespondUpdated(c, client, nil)
}

//
// newClient returns the client object of one contact.
//
func (t *Controller) newClient(contact models.Contact) (models.Client, error) {
	clients, err := t.newClients(contact.AccountId, []models.Contact{withApiMoments(contact)})

	if err != nil {
		return models.Client{}, err
	}

	return clients[0], nil
}

//
// newClients returns the client objects of a page of contacts, with their figures. The contacts already have the
// moments of the API.
//
func (t *Controller) newClients(accountId uint, contacts []models.Contact) ([]models.Client, error) {
	clients := []models.Client{}

	for _, contact := range contacts {
		clients = append(clients, models.Client{Contact: contact, DisplayName: contact.DisplayName()})
	}

	return clients, t.db.FillClientFigures(accountId, clients, t.now())
}

//
// withApiMoments returns the contact with its moments as the API writes them.
//
func withApiMoments(contact models.Contact) models.Contact {
	contact.CreatedAt = apiMoment(contact.CreatedAt)
	contact.UpdatedAt = apiMoment(contact.UpdatedAt)
	contact.ArchivedAt = apiMomentOrNil(contact.ArchivedAt)

	return contact
}

//
// apiMoment writes a moment in UTC and in whole seconds. The database gives it in the zone of the server.
//
func apiMoment(moment time.Time) time.Time {
	return moment.UTC().Truncate(time.Second)
}

//
// apiMomentOrNil is apiMoment for a moment that may not be set.
//
func apiMomentOrNil(moment *time.Time) *time.Time {
	if moment == nil {
		return nil
	}

	written := apiMoment(*moment)

	return &written
}

//
// idInAddress reads the :id of the address. It writes the error reply itself and returns false when the handler
// must stop.
//
func idInAddress(c *gin.Context) (uint, bool) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)

	if err != nil {
		response.Fail(c, apperr.BadInput(apperr.CodeInvalidParameter, "The id in the address must be a whole number."))
		return 0, false
	}

	return uint(id), true
}

/* End File */
