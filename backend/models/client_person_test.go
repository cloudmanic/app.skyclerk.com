//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"fmt"
	"testing"

	"github.com/nbio/st"
)

const personUuid = "0c0b8f5e-5b0e-4a43-9d0c-6f6f0f0a7c11"

//
// countPeople returns how many people all clients of all businesses have.
//
func countPeople(t *testing.T, db *DB) int {
	count := 0
	st.Assert(t, db.New().Model(&ClientPerson{}).Count(&count).Error, nil)

	return count
}

//
// TestAddClientPerson01 - a new person makes the contact a client. The same client_uuid gives the first person
// back, whatever else is sent, and a person without one can be added as often as you like.
//
func TestAddClientPerson01(t *testing.T) {
	db := newClientTestDB(t)
	acme := addContact(t, db, Contact{Name: "Acme Studio"})
	uuid := personUuid

	nora := ClientPerson{AccountId: 33, ContactId: acme.Id, FirstName: "Nora", Email: "nora@acme.example", InvoiceTo: true, ClientUuid: &uuid}
	added, err := db.AddClientPerson(&nora)
	st.Expect(t, err, nil)
	st.Expect(t, added, true)
	st.Expect(t, loadContact(t, db, acme.Id).IsClient, true)

	again := ClientPerson{AccountId: 33, ContactId: acme.Id, FirstName: "Somebody", Email: "nora@acme.example", ClientUuid: &uuid}
	added, err = db.AddClientPerson(&again)
	st.Expect(t, err, nil)
	st.Expect(t, added, false)
	st.Expect(t, again.Id, nora.Id)
	st.Expect(t, again.FirstName, "Nora")
	st.Expect(t, countPeople(t, db), 1)

	// Another business can use the same one, and NULL is not a duplicate of NULL.
	strange := addContact(t, db, Contact{AccountId: 34, Name: "Acme Studio"})

	for _, person := range []ClientPerson{
		{AccountId: 34, ContactId: strange.Id, FirstName: "Sue", ClientUuid: &uuid},
		{AccountId: 33, ContactId: acme.Id, FirstName: "Leo"},
		{AccountId: 33, ContactId: acme.Id, FirstName: "Ana"},
	} {
		added, err = db.AddClientPerson(&person)
		st.Expect(t, err, nil)
		st.Expect(t, added, true)
	}

	st.Expect(t, countPeople(t, db), 4)
}

//
// TestAddClientPerson02 - when the person is refused or cannot be saved, the contact does not become a client. An
// archived client can get a person and stays archived.
//
func TestAddClientPerson02(t *testing.T) {
	db := newClientTestDB(t)
	acme := addContact(t, db, Contact{Name: "Acme Studio"})
	strange := addContact(t, db, Contact{AccountId: 34, Name: "Hilltop Air"})

	// A contact that is not in this business.
	_, err := db.AddClientPerson(&ClientPerson{AccountId: 33, ContactId: strange.Id, FirstName: "Nora"})
	expectRefusal(t, err, 404, "not_found")
	st.Expect(t, loadContact(t, db, strange.Id), strange)
	st.Expect(t, countPeople(t, db), 0)

	archived := addContact(t, db, Contact{Name: "Northwind", IsClient: true})
	st.Assert(t, db.ArchiveClient(33, archived.Id), nil)
	_, err = db.AddClientPerson(&ClientPerson{AccountId: 33, ContactId: archived.Id, FirstName: "Nora"})
	st.Expect(t, err, nil)
	st.Expect(t, loadContact(t, db, archived.Id).ArchivedAt != nil, true)

	failWrites(t, db, "INSERT ON client_people")
	added, err := db.AddClientPerson(&ClientPerson{AccountId: 33, ContactId: acme.Id, FirstName: "Nora"})
	st.Reject(t, err, nil)
	st.Expect(t, added, false)
	st.Expect(t, loadContact(t, db, acme.Id), acme)
}

//
// TestAddClientPerson03 - the 51st person of one client is refused, and another client still has room.
//
func TestAddClientPerson03(t *testing.T) {
	db := newClientTestDB(t)
	acme := addContact(t, db, Contact{Name: "Acme Studio", IsClient: true})
	other := addContact(t, db, Contact{Name: "Northwind", IsClient: true})
	uuid := personUuid

	for i := 1; i <= 50; i++ {
		person := ClientPerson{AccountId: 33, ContactId: acme.Id, Email: fmt.Sprintf("p%d@acme.example", i)}

		if i == 1 {
			person.ClientUuid = &uuid
		}

		_, err := db.AddClientPerson(&person)
		st.Assert(t, err, nil)
	}

	_, err := db.AddClientPerson(&ClientPerson{AccountId: 33, ContactId: acme.Id, FirstName: "Nora"})
	expectRefusal(t, err, 422, "too_many_people")
	st.Expect(t, err.Error(), "A client can have 50 people at most.")
	st.Expect(t, countPeople(t, db), 50)

	// A repeat is not a new person.
	_, err = db.AddClientPerson(&ClientPerson{AccountId: 33, ContactId: acme.Id, ClientUuid: &uuid})
	st.Expect(t, err, nil)

	_, err = db.AddClientPerson(&ClientPerson{AccountId: 33, ContactId: other.Id, FirstName: "Nora"})
	st.Expect(t, err, nil)
}

//
// TestUpdateClientPerson01 - every field is written, blank and off too. The email of somebody else at the client is
// refused, and the own one is not.
//
func TestUpdateClientPerson01(t *testing.T) {
	db := newClientTestDB(t)
	acme := addContact(t, db, Contact{Name: "Acme Studio", IsClient: true})
	nora := addClientPerson(t, db, 33, acme.Id, "Nora", "nora@acme.example", true)
	addClientPerson(t, db, 33, acme.Id, "Leo", "leo@acme.example", true)

	nora.Email = "NORA@acme.example"
	nora.Title, nora.Phone, nora.LastName = "Owner", "555-0190", "Quist"
	st.Expect(t, db.UpdateClientPerson(&nora), nil)
	st.Expect(t, nora.Email, "NORA@acme.example")
	st.Expect(t, nora.Title, "Owner")
	st.Expect(t, nora.FullName(), "Nora Quist")

	taken := nora
	taken.Email = "Leo@Acme.example"
	err := db.UpdateClientPerson(&taken)
	expectRefusal(t, err, 400, "validation_failed")
	st.Expect(t, err.Error(), "email: Somebody at this client already has this email.")

	nora.FirstName, nora.LastName, nora.Title, nora.Phone, nora.InvoiceTo = "", "", "", "", false
	st.Expect(t, db.UpdateClientPerson(&nora), nil)

	stored, err := db.GetClientPersonByAccountAndId(33, nora.Id)
	st.Expect(t, err, nil)
	st.Expect(t, stored, nora)
	st.Expect(t, stored.InvoiceTo, false)
	st.Expect(t, stored.FullName(), "")

	// Somebody who was deleted in the meantime does not come back.
	st.Assert(t, db.DeleteClientPersonByAccountAndId(33, nora.Id), nil)
	expectRefusal(t, db.UpdateClientPerson(&nora), 404, "not_found")
	st.Expect(t, countPeople(t, db), 1)
}

//
// TestClientPersonOfAnotherBusiness01 - nobody can read, change or delete a person by an id of another business.
//
func TestClientPersonOfAnotherBusiness01(t *testing.T) {
	db := newClientTestDB(t)
	strange := addContact(t, db, Contact{AccountId: 34, Name: "Acme Studio", IsClient: true})
	sue := addClientPerson(t, db, 34, strange.Id, "Sue", "sue@acme.example", true)

	_, err := db.GetClientPersonByAccountAndId(33, sue.Id)
	expectRefusal(t, err, 404, "not_found")
	expectRefusal(t, db.DeleteClientPersonByAccountAndId(33, sue.Id), 404, "not_found")

	changed := sue
	changed.AccountId, changed.FirstName = 33, "Mallory"
	expectRefusal(t, db.UpdateClientPerson(&changed), 404, "not_found")

	stored, err := db.GetClientPersonByAccountAndId(34, sue.Id)
	st.Expect(t, err, nil)
	st.Expect(t, stored.FirstName, "Sue")
}

/* End File */
