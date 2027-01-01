//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
)

const personNotFoundReply = `{"code":"not_found","error":"Person not found."}`

//
// person stores somebody at a client of business 33.
//
func (s *roleTest) person(contactId uint, first string, last string, email string) models.ClientPerson {
	person := test.GetRandomClientPerson(33, contactId)
	person.FirstName, person.LastName, person.Email = first, last, email
	st.Assert(s.t, s.db.New().Create(&person).Error, nil)

	return person
}

//
// addPerson sends a new person for a client.
//
func (s *roleTest) addPerson(contactId uint, body string) *httptest.ResponseRecorder {
	return s.call(s.owner, "POST", fmt.Sprintf("/33/contacts/%d/people", contactId), body)
}

//
// changePerson sends a change to a person.
//
func (s *roleTest) changePerson(id uint, body string) *httptest.ResponseRecorder {
	return s.call(s.owner, "PUT", fmt.Sprintf("/33/client-people/%d", id), body)
}

//
// TestCreateClientPerson01 - the whole reply, the contact that becomes a client, and a repeat that gives the same
// person without reading the body.
//
func TestCreateClientPerson01(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio"})

	const uuid = "0c0b8f5e-5b0e-4a43-9d0c-6f6f0f0a7c11"
	const body = `{"id": 900, "account_id": 34, "contact_id": 77, "created_at": "2001-01-01T00:00:00Z", "first_name": " Nora ", "last_name": "Quist",
		"email": " nora@acmestudio.example ", "title": "Accounts payable", "phone": "(503) 555-0190", "invoice_to": true, "client_uuid": "` + uuid + `"}`

	w := s.addPerson(acme.Id, body)
	st.Expect(t, w.Code, 201)
	st.Expect(t, s.stored(acme.Id).IsClient, true)

	person := models.ClientPerson{}
	st.Assert(t, s.db.New().First(&person).Error, nil)
	st.Expect(t, person.AccountId, uint(33))

	reply := map[string]interface{}{}
	st.Assert(t, json.Unmarshal(w.Body.Bytes(), &reply), nil)
	st.Expect(t, reply, map[string]interface{}{
		"id":          float64(1),
		"contact_id":  float64(acme.Id),
		"first_name":  "Nora",
		"last_name":   "Quist",
		"email":       "nora@acmestudio.example",
		"title":       "Accounts payable",
		"phone":       "(503) 555-0190",
		"invoice_to":  true,
		"client_uuid": uuid,
		"created_at":  person.CreatedAt.UTC().Format("2006-01-02T15:04:05Z"),
		"updated_at":  person.UpdatedAt.UTC().Format("2006-01-02T15:04:05Z"),
	})
	st.Expect(t, time.Since(person.CreatedAt) < time.Minute, true)

	again := s.addPerson(acme.Id, strings.Replace(body, "Nora", "Somebody", 1))
	st.Expect(t, again.Code, 200)
	st.Expect(t, again.Body.String(), w.Body.String())

	count := 0
	s.db.New().Model(&models.ClientPerson{}).Count(&count)
	st.Expect(t, count, 1)
}

//
// TestCreateClientPerson02 - without invoice_to, somebody with an email gets the invoices and somebody without one
// does not. A "no" stays a no.
//
func TestCreateClientPerson02(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio"})

	for _, row := range []struct {
		body string
		want string
	}{
		{`{"email": "ana@acmestudio.example"}`, "true"},
		{`{"email": "leo@acmestudio.example", "invoice_to": null}`, "true"},
		{`{"first_name": "Nora"}`, "false"},
		{`{"first_name": "Nora", "email": "  "}`, "false"},
		{`{"email": "omar@acmestudio.example", "invoice_to": false}`, "false"},
		{`{"last_name": "Park", "invoice_to": false}`, "false"},
	} {
		w := s.addPerson(acme.Id, row.body)
		st.Expect(t, w.Code, 201)
		st.Expect(t, gjson.Get(w.Body.String(), "invoice_to").Raw, row.want)
		st.Expect(t, gjson.Get(w.Body.String(), "client_uuid").Raw, "null")
	}
}

//
// TestClientPersonErrors01 - each message, for a new person and for a changed one.
//
func TestClientPersonErrors01(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio"})
	nora := s.person(acme.Id, "Nora", "Quist", "nora@acmestudio.example")
	s.person(acme.Id, "Leo", "Park", "leo@acmestudio.example")

	// The same email at another client is fine.
	other := s.contact(models.Contact{Name: "Northwind"})
	s.person(other.Id, "Ana", "Ruiz", "ana@northwind.example")

	long := strings.Repeat("é", 101)
	full := strings.Repeat("é", 100)
	longEmail := strings.Repeat("a", 244) + "@acme.example"

	for _, row := range []struct {
		body   string
		errors string
	}{
		{`{}`, `{"first_name":"Type a name or an email."}`},
		{`{"first_name": " ", "last_name": "", "email": " ", "title": "Owner", "phone": "1"}`, `{"first_name":"Type a name or an email."}`},
		{`{"email": "nora"}`, `{"email":"This email address does not look right."}`},
		{`{"email": "a@b.example, c@d.example"}`, `{"email":"This email address does not look right."}`},
		{`{"first_name": "Ana", "invoice_to": true}`, `{"email":"Add an email to send invoices to this person."}`},
		{`{"email": "LEO@acmestudio.example"}`, `{"email":"Somebody at this client already has this email."}`},
		{`{"first_name": "` + long + `"}`, `{"first_name":"This is too long."}`},
		{`{"last_name": "` + long + `"}`, `{"last_name":"This is too long."}`},
		{`{"first_name": "Ana", "title": "` + long + `"}`, `{"title":"This is too long."}`},
		{`{"first_name": "Ana", "phone": "` + long + `"}`, `{"phone":"This is too long."}`},
		{`{"email": "` + longEmail + `"}`, `{"email":"This is too long."}`},
	} {
		for _, w := range []*httptest.ResponseRecorder{s.addPerson(acme.Id, row.body), s.changePerson(nora.Id, row.body)} {
			st.Expect(t, w.Code, 400)
			st.Expect(t, w.Body.String(), `{"code":"validation_failed","errors":`+row.errors+`}`)
		}
	}

	// A wrong type is not about one field. A client_uuid is read only for a new person.
	w := s.addPerson(acme.Id, `{"first_name": 5}`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, gjson.Get(w.Body.String(), "code").String(), "invalid_json")

	w = s.addPerson(acme.Id, `{"first_name": "Ana", "client_uuid": "abc"}`)
	st.Expect(t, w.Body.String(), `{"code":"validation_failed","errors":{"client_uuid":"The client_uuid field must be a UUID."}}`)

	// Nothing was stored, and the longest text fits.
	st.Expect(t, s.stored(acme.Id).IsClient, false)
	w = s.addPerson(acme.Id, `{"first_name": "`+full+`", "last_name": "`+full+`", "email": "ana@northwind.example"}`)
	st.Expect(t, w.Code, 201)
}

//
// TestCreateClientPerson03 - the 51st person gets a 422.
//
func TestCreateClientPerson03(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio"})

	for i := 0; i < 50; i++ {
		s.person(acme.Id, "Nora", "Quist", fmt.Sprintf("nora%d@acmestudio.example", i))
	}

	w := s.addPerson(acme.Id, `{"first_name": "Leo"}`)
	st.Expect(t, w.Code, 422)
	st.Expect(t, w.Body.String(), `{"code":"too_many_people","error":"A client can have 50 people at most."}`)
}

//
// TestUpdateClientPerson01 - a field that is left out is emptied, and the person stays at the same client with the
// same client_uuid.
//
func TestUpdateClientPerson01(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio"})
	other := s.contact(models.Contact{Name: "Northwind"})
	nora := s.person(acme.Id, "Nora", "Quist", "nora@acmestudio.example")

	w := s.changePerson(nora.Id, fmt.Sprintf(`{"id": 900, "contact_id": %d, "account_id": 34, "client_uuid": "not read", "first_name": " Nora ", "email": "Nora@AcmeStudio.example", "title": "Owner", "invoice_to": true}`, other.Id))
	st.Expect(t, w.Code, 200)

	reply := gjson.Parse(w.Body.String())
	st.Expect(t, reply.Get("id").Uint(), uint64(nora.Id))
	st.Expect(t, reply.Get("contact_id").Uint(), uint64(acme.Id))
	st.Expect(t, reply.Get("first_name").String(), "Nora")
	st.Expect(t, reply.Get("last_name").String(), "")
	st.Expect(t, reply.Get("email").String(), "Nora@AcmeStudio.example")
	st.Expect(t, reply.Get("title").String(), "Owner")
	st.Expect(t, reply.Get("phone").String(), "")
	st.Expect(t, reply.Get("invoice_to").Bool(), true)
	st.Expect(t, reply.Get("client_uuid").Raw, "null")

	// Here a missing invoice_to is a no, also for somebody with an email.
	w = s.changePerson(nora.Id, `{"email": "nora@acmestudio.example"}`)
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), "invoice_to").Raw, "false")

	stored, err := s.db.GetClientPersonByAccountAndId(33, nora.Id)
	st.Expect(t, err, nil)
	st.Expect(t, stored.InvoiceTo, false)
	st.Expect(t, stored.FirstName, "")
	st.Expect(t, stored.ContactId, acme.Id)
}

//
// TestDeleteClientPerson01 - a person is gone after the first call. The contact stays a client.
//
func TestDeleteClientPerson01(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio", IsClient: true})
	nora := s.person(acme.Id, "Nora", "Quist", "nora@acmestudio.example")
	path := fmt.Sprintf("/33/client-people/%d", nora.Id)

	w := s.call(s.owner, "DELETE", path, "")
	st.Expect(t, w.Code, 204)
	st.Expect(t, w.Body.String(), "")
	st.Expect(t, s.stored(acme.Id).IsClient, true)

	w = s.call(s.owner, "DELETE", path, "")
	st.Expect(t, w.Code, 404)
	st.Expect(t, w.Body.String(), personNotFoundReply)
}

//
// TestClientPeopleOfAnotherBusiness01 - a contact or a person of another business does not exist.
//
func TestClientPeopleOfAnotherBusiness01(t *testing.T) {
	s := newRoleTest(t)
	strange := s.contact(models.Contact{AccountId: 34, Name: "Acme Studio", IsClient: true})
	sue := test.GetRandomClientPerson(34, strange.Id)
	st.Assert(t, s.db.New().Create(&sue).Error, nil)

	for _, id := range []uint{strange.Id, 999999} {
		for _, method := range []string{"GET", "POST"} {
			w := s.call(s.owner, method, fmt.Sprintf("/33/contacts/%d/people", id), `{"first_name": "Nora"}`)
			st.Expect(t, w.Code, 404)
			st.Expect(t, w.Body.String(), clientNotFoundReply)
		}
	}

	for _, method := range []string{"PUT", "DELETE"} {
		w := s.call(s.owner, method, fmt.Sprintf("/33/client-people/%d", sue.Id), `{"first_name": "Nora"}`)
		st.Expect(t, w.Code, 404)
		st.Expect(t, w.Body.String(), personNotFoundReply)
	}

	stored, err := s.db.GetClientPersonByAccountAndId(34, sue.Id)
	st.Expect(t, err, nil)
	st.Expect(t, stored.FirstName, sue.FirstName)
}

//
// TestGetClientPeople01 - the orders, the search, the pages and updated_since, for one client only.
//
func TestGetClientPeople01(t *testing.T) {
	s := newRoleTest(t)
	acme := s.contact(models.Contact{Name: "Acme Studio"})
	other := s.contact(models.Contact{Name: "Northwind"})
	path := fmt.Sprintf("/33/contacts/%d/people?", acme.Id)

	w := s.call(s.owner, "GET", path, "")
	st.Expect(t, w.Code, 200)
	st.Expect(t, w.Body.String(), "[]")
	st.Expect(t, w.Header().Get("X-Last-Page"), "true")

	nora := s.person(acme.Id, "nora", "Quist", "zz@acmestudio.example")
	s.person(acme.Id, "Nora", "Park", "np@acmestudio.example")
	s.person(acme.Id, "Ana", "Ruiz", "ana@gmail.example")
	s.person(acme.Id, "", "", "leo@acmestudio.example")
	s.person(other.Id, "Omar", "Haddad", "omar@northwind.example")

	// Somebody of another business with the same contact id.
	strange := test.GetRandomClientPerson(34, acme.Id)
	st.Assert(t, s.db.New().Create(&strange).Error, nil)

	st.Assert(t, s.db.New().Model(&models.ClientPerson{}).UpdateColumn("updated_at", time.Now().Add(-time.Hour)).Error, nil)
	st.Assert(t, s.changePerson(nora.Id, `{"first_name": "nora", "last_name": "Quist", "email": "zz@acmestudio.example"}`).Code, 200)

	for query, want := range map[string]string{
		"":                                         "ana@gmail.example leo@acmestudio.example np@acmestudio.example zz@acmestudio.example",
		"order=name&sort=desc":                     "zz@acmestudio.example np@acmestudio.example leo@acmestudio.example ana@gmail.example",
		"order=id":                                 "zz@acmestudio.example np@acmestudio.example ana@gmail.example leo@acmestudio.example",
		"order=updated_at&sort=desc&limit=1":       "zz@acmestudio.example",
		"limit=2&page=2":                           "np@acmestudio.example zz@acmestudio.example",
		"search=NORA":                              "np@acmestudio.example zz@acmestudio.example",
		"search=" + url.QueryEscape("nora q"):      "zz@acmestudio.example",
		"search=gmail":                             "ana@gmail.example",
		"search=omar":                              "",
		"updated_since=" + url.QueryEscape(time.Now().Add(-time.Minute).Format(time.RFC3339)): "zz@acmestudio.example",
	} {
		w := s.call(s.owner, "GET", path+query, "")
		st.Expect(t, w.Code, 200)

		emails := []string{}

		for _, row := range gjson.Parse(w.Body.String()).Array() {
			emails = append(emails, row.Get("email").String())
		}

		if got := strings.Join(emails, " "); got != want {
			t.Errorf("%q gives %q and not %q", query, got, want)
		}
	}

	w = s.call(s.owner, "GET", path+"limit=3", "")
	st.Expect(t, w.Header().Get("X-No-Limit-Count"), "4")
	st.Expect(t, w.Header().Get("X-Last-Page"), "false")
	st.Expect(t, strings.HasSuffix(gjson.Get(w.Body.String(), "0.created_at").String(), "Z"), true)

	w = s.call(s.owner, "GET", path+"order=phone", "")
	st.Expect(t, w.Code, 400)
	st.Expect(t, w.Body.String(), `{"code":"invalid_parameter","error":"The order parameter must be one of: id, name, updated_at."}`)
}

/* End File */
