//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"errors"
	"strings"

	"github.com/gin-gonic/gin"
	validation "github.com/go-ozzo/ozzo-validation"

	"app.skyclerk.com/backend/library/request"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

// clientPersonName is the SQL for the first and last name of a person.
const clientPersonName = "TRIM(first_name || ' ' || last_name)"

// clientPeopleOptions says how the people of a client can be sorted. The email stands in for a name that is blank.
var clientPeopleOptions = request.ListOptions{
	Order: map[string]string{
		"name": "COALESCE(NULLIF(" + clientPersonName + ", ''), email) COLLATE NOCASE",
	},
	DefaultOrder: "name",
	DefaultSort:  "asc",
}

// clientPersonInput is the body of a new or a changed person. InvoiceTo is a pointer, because what it means when
// it is left out depends on the call.
type clientPersonInput struct {
	FirstName  string  `json:"first_name"`
	LastName   string  `json:"last_name"`
	Email      string  `json:"email"`
	Title      string  `json:"title"`
	Phone      string  `json:"phone"`
	InvoiceTo  *bool   `json:"invoice_to"`
	ClientUuid *string `json:"client_uuid"`
}

//
// Validate trims the text and checks every field that does not depend on the other people of the client.
//
func (p *clientPersonInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	for _, text := range []*string{&p.FirstName, &p.LastName, &p.Email, &p.Title, &p.Phone} {
		*text = strings.TrimSpace(*text)
	}

	short := validation.RuneLength(0, 100).Error("This is too long.")

	return validation.ValidateStruct(p,
		validation.Field(&p.FirstName,
			validation.By(func(value interface{}) error {
				if len(p.FirstName+p.LastName+p.Email) == 0 {
					return errors.New("Type a name or an email.")
				}

				return nil
			}),
			short,
		),
		validation.Field(&p.LastName, short),
		validation.Field(&p.Title, short),
		validation.Field(&p.Phone, short),
		validation.Field(&p.Email,
			validation.RuneLength(0, 255).Error("This is too long."),
			validation.By(func(value interface{}) error {
				if len(p.Email) > 0 && db.ValidateEmailAddress(p.Email) != nil {
					return errors.New("This email address does not look right.")
				}

				if len(p.Email) == 0 && p.InvoiceTo != nil && *p.InvoiceTo {
					return errors.New("Add an email to send invoices to this person.")
				}

				return nil
			}),
		),
		validation.Field(&p.ClientUuid,
			validation.By(func(value interface{}) error {
				// A change does not read it.
				if action != "create" {
					return nil
				}

				var err error
				p.ClientUuid, err = models.CleanClientUuid(p.ClientUuid)

				return err
			}),
		),
	)
}

//
// copyTo writes the fields of the body to a person.
//
func (p *clientPersonInput) copyTo(person *models.ClientPerson) {
	person.FirstName = p.FirstName
	person.LastName = p.LastName
	person.Email = p.Email
	person.Title = p.Title
	person.Phone = p.Phone
	person.InvoiceTo = p.InvoiceTo != nil && *p.InvoiceTo
}

//
// GetClientPeople returns the people of one contact.
//
func (t *Controller) GetClientPeople(c *gin.Context) {
	params, err := request.GetListParams(c, clientPeopleOptions)

	if err != nil {
		response.Fail(c, err)
		return
	}

	contact, ok := t.contactInAddress(c)

	if !ok {
		return
	}

	query := models.QueryParam{
		Page:       params.Page,
		Limit:      params.Limit,
		Order:      params.Order,
		Sort:       params.Sort,
		ThenBy:     "id ASC",
		SearchTerm: params.Search,
		SearchCols: []string{clientPersonName, "email"},
		Filters: []models.Filter{
			{Column: "account_id", Op: "=", Value: contact.AccountId},
			{Column: "contact_id", Op: "=", Value: contact.Id},
		},
	}

	if params.UpdatedSince != nil {
		query.Filters = append(query.Filters, models.UpdatedSince("updated_at", *params.UpdatedSince))
	}

	people := []models.ClientPerson{}
	meta, err := t.db.QueryMeta(&people, query)

	if err != nil {
		response.Fail(c, err)
		return
	}

	for key, person := range people {
		people[key] = newClientPersonReply(person)
	}

	response.List(c, people, meta)
}

//
// CreateClientPerson adds a person to a contact, which makes it a client. Somebody with an email gets the
// invoices unless the body says no, because that is the usual reason to add a person.
//
func (t *Controller) CreateClientPerson(c *gin.Context) {
	contact, ok := t.contactInAddress(c)

	if !ok {
		return
	}

	input := clientPersonInput{}

	if !t.bindAndValidate(c, &input, "create") {
		return
	}

	person := models.ClientPerson{AccountId: contact.AccountId, ContactId: contact.Id, ClientUuid: input.ClientUuid}
	input.copyTo(&person)

	if input.InvoiceTo == nil {
		person.InvoiceTo = len(person.Email) > 0
	}

	added, err := t.db.AddClientPerson(&person)

	if err != nil {
		response.Fail(c, err)
		return
	}

	// The same client_uuid again: the first reply was lost.
	if !added {
		response.Results(c, newClientPersonReply(person), nil)
		return
	}

	// Return happy.
	response.RespondCreated(c, newClientPersonReply(person), nil)
}

//
// UpdateClientPerson replaces the fields of a person. The person stays at the same client.
//
func (t *Controller) UpdateClientPerson(c *gin.Context) {
	id, ok := idInAddress(c)

	if !ok {
		return
	}

	// First we make sure this is an entry we have access to.
	person, err := t.db.GetClientPersonByAccountAndId(uint(c.MustGet("accountId").(int)), id)

	if err != nil {
		response.Fail(c, err)
		return
	}

	input := clientPersonInput{}

	if !t.bindAndValidate(c, &input, "update") {
		return
	}

	input.copyTo(&person)

	if err := t.db.UpdateClientPerson(&person); err != nil {
		response.Fail(c, err)
		return
	}

	// Return happy.
	response.RespondUpdated(c, newClientPersonReply(person), nil)
}

//
// DeleteClientPerson deletes a person.
//
func (t *Controller) DeleteClientPerson(c *gin.Context) {
	id, ok := idInAddress(c)

	if !ok {
		return
	}

	if err := t.db.DeleteClientPersonByAccountAndId(uint(c.MustGet("accountId").(int)), id); err != nil {
		response.Fail(c, err)
		return
	}

	// Return happy.
	response.RespondDeleted(c, nil)
}

// -------------- Private Helper Functions ------------------ //

//
// contactInAddress loads the contact whose people are asked for. It writes the error reply itself and returns
// false when the handler must stop.
//
func (t *Controller) contactInAddress(c *gin.Context) (models.Contact, bool) {
	id, ok := idInAddress(c)

	if !ok {
		return models.Contact{}, false
	}

	contact, err := t.db.FindContact(uint(c.MustGet("accountId").(int)), id)

	if err != nil {
		response.Fail(c, err)
		return models.Contact{}, false
	}

	return contact, true
}

//
// newClientPersonReply returns a person with the moments as the API writes them.
//
func newClientPersonReply(person models.ClientPerson) models.ClientPerson {
	person.CreatedAt = apiMoment(person.CreatedAt)
	person.UpdatedAt = apiMoment(person.UpdatedAt)

	return person
}

/* End File */
