//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"strings"
	"time"

	"app.skyclerk.com/backend/library/apperr"
)

// maxClientPeople is how many people one client can have. One invoice email goes to all of them.
const maxClientPeople = 50

// ClientPerson is somebody who works at a client, such as the one who pays the invoices.
type ClientPerson struct {
	Id         uint      `gorm:"primary_key" json:"id"`
	CreatedAt  time.Time `sql:"not null" json:"created_at"`
	UpdatedAt  time.Time `sql:"not null" json:"updated_at"`
	AccountId  uint      `sql:"not null" gorm:"unique_index:idx_client_people_client_uuid" json:"-"`
	ContactId  uint      `sql:"not null" gorm:"index:idx_client_people_contact_id" json:"contact_id"`
	FirstName  string    `sql:"not null;default:''" json:"first_name"`
	LastName   string    `sql:"not null;default:''" json:"last_name"`
	Email      string    `sql:"not null;default:''" json:"email"`
	Title      string    `sql:"not null;default:''" json:"title"`
	Phone      string    `sql:"not null;default:''" json:"phone"`
	InvoiceTo  bool      `sql:"not null;default:0" json:"invoice_to"` // Receives the invoices of the client
	ClientUuid *string   `gorm:"type:varchar(36);unique_index:idx_client_people_client_uuid" json:"client_uuid"`
}

//
// TableName sets the name here, so that it does not depend on how GORM makes a plural.
//
func (ClientPerson) TableName() string {
	return "client_people"
}

//
// FullName returns the first and the last name. It is blank for somebody with only an email.
//
func (p ClientPerson) FullName() string {
	return strings.TrimSpace(p.FirstName + " " + p.LastName)
}

//
// GetClientPersonByAccountAndId returns one person of a client of this business.
//
func (t *DB) GetClientPersonByAccountAndId(accountId uint, id uint) (ClientPerson, error) {
	person := ClientPerson{}
	result := t.New().Where("account_id = ? AND id = ?", accountId, id).First(&person)

	if result.RecordNotFound() {
		return ClientPerson{}, apperr.NotFound("Person")
	}

	return person, result.Error
}

//
// AddClientPerson adds a person and makes the contact a client. When the client_uuid is known already, it loads
// the person who has it and returns false.
//
func (t *DB) AddClientPerson(person *ClientPerson) (bool, error) {
	added := false

	err := t.Transaction(func(tx Datastore) error {
		known := ClientPerson{}
		found, err := tx.FindByClientUuid(&known, person.AccountId, person.ClientUuid)

		if err != nil {
			return err
		}

		if found {
			*person = known
			return nil
		}

		if err := checkPersonEmail(tx, *person); err != nil {
			return err
		}

		count := 0

		if err := tx.New().Model(&ClientPerson{}).Where("account_id = ? AND contact_id = ?", person.AccountId, person.ContactId).Count(&count).Error; err != nil {
			return err
		}

		if count >= maxClientPeople {
			return apperr.Refused("too_many_people", "A client can have 50 people at most.")
		}

		if err := tx.MarkContactAsClient(person.AccountId, person.ContactId); err != nil {
			return err
		}

		added = true

		return tx.New().Create(person).Error
	})

	return added && err == nil, err
}

//
// UpdateClientPerson writes the fields that a person of the business can change, and loads the row as it is then.
//
func (t *DB) UpdateClientPerson(person *ClientPerson) error {
	return t.Transaction(func(tx Datastore) error {
		if err := checkPersonEmail(tx, *person); err != nil {
			return err
		}

		// A save would bring back a person who was deleted a moment ago.
		err := tx.New().Model(&ClientPerson{}).Where("account_id = ? AND id = ?", person.AccountId, person.Id).
			Updates(map[string]interface{}{
				"first_name": person.FirstName,
				"last_name":  person.LastName,
				"email":      person.Email,
				"title":      person.Title,
				"phone":      person.Phone,
				"invoice_to": person.InvoiceTo,
			}).Error

		if err != nil {
			return err
		}

		*person, err = tx.GetClientPersonByAccountAndId(person.AccountId, person.Id)

		return err
	})
}

//
// DeleteClientPersonByAccountAndId deletes a person. Nothing can stop it, because an invoice keeps its own copy of
// who it was sent to.
//
func (t *DB) DeleteClientPersonByAccountAndId(accountId uint, id uint) error {
	result := t.New().Where("account_id = ? AND id = ?", accountId, id).Delete(ClientPerson{})

	if result.Error == nil && result.RowsAffected == 0 {
		return apperr.NotFound("Person")
	}

	return result.Error
}

// ------------------ Helper Functions --------------------- //

//
// checkPersonEmail refuses an email that another person at the same client has, whatever its letter case.
//
func checkPersonEmail(tx Datastore, person ClientPerson) error {
	if len(person.Email) == 0 {
		return nil
	}

	count := 0
	err := tx.New().Model(&ClientPerson{}).
		Where("account_id = ? AND contact_id = ? AND id != ? AND email = ? COLLATE NOCASE", person.AccountId, person.ContactId, person.Id, person.Email).
		Count(&count).Error

	if err == nil && count > 0 {
		return apperr.Invalid(map[string]string{"email": "Somebody at this client already has this email."})
	}

	return err
}

/* End File */
