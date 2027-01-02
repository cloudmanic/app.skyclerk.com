//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"fmt"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/models"
)

const clientNotFoundReply = `{"code":"not_found","error":"Client not found."}`

//
// contact stores a contact that was last changed an hour ago. Without an account id it is in business 33.
//
func (s *roleTest) contact(contact models.Contact) models.Contact {
	if contact.AccountId == 0 {
		contact.AccountId = 33
	}

	contact.Avatar = fmt.Sprintf("accounts/%d/avatars/5.png", contact.AccountId)
	contact.UpdatedAt = time.Now().Add(-time.Hour)
	st.Assert(s.t, s.db.New().Create(&contact).Error, nil)

	return contact
}

//
// stored reads a contact of any business from the database.
//
func (s *roleTest) stored(id uint) models.Contact {
	contact := models.Contact{}
	st.Assert(s.t, s.db.New().Where("ContactsId = ?", id).First(&contact).Error, nil)

	return contact
}

//
// fourContacts stores a client, an archived client, a vendor and a client of another business, in this order.
//
func (s *roleTest) fourContacts() (models.Contact, models.Contact, models.Contact, models.Contact) {
	archivedAt := time.Now().Add(-time.Hour)

	return s.contact(models.Contact{Name: "Acme Studio", IsClient: true}),
		s.contact(models.Contact{Name: "Brightside", IsClient: true, ArchivedAt: &archivedAt}),
		s.contact(models.Contact{Name: "Hilltop Air"}),
		s.contact(models.Contact{AccountId: 34, Name: "Acme Studio", IsClient: true})
}

//
// expectClient checks the parts of the client object that no contact has, and the two that say what it is.
//
func expectClient(t *testing.T, w *httptest.ResponseRecorder, status int, name string, isClient bool, archived bool) gjson.Result {
	reply := gjson.Parse(w.Body.String())
	st.Expect(t, w.Code, status)
	st.Expect(t, reply.Get("display_name").String(), name)
	st.Expect(t, reply.Get("is_client").Raw, fmt.Sprint(isClient))
	st.Expect(t, reply.Get("archived_at").Raw != "null", archived)

	for _, figure := range []string{"active_project_count", "unbilled_cents", "outstanding_cents", "late_cents"} {
		st.Expect(t, reply.Get(figure).Raw, "0")
	}

	return reply
}

//
// TestArchiveClient01 - archive, archive again, restore and restore again. Each answers with the client.
//
func TestArchiveClient01(t *testing.T) {
	s := newRoleTest(t)
	acme, _, _, _ := s.fourContacts()
	path := fmt.Sprintf("/33/contacts/%d/", acme.Id)

	reply := expectClient(t, s.call(s.owner, "POST", path+"archive", ""), 200, "Acme Studio", true, true)
	first := reply.Get("archived_at").String()
	moment, err := time.Parse("2006-01-02T15:04:05Z", first)
	st.Expect(t, err, nil)
	st.Expect(t, time.Since(moment) < time.Minute, true)
	st.Expect(t, reply.Get("updated_at").String() >= first, true)
	st.Expect(t, reply.Get("avatar_url").String() != "", true)

	// A second call keeps the date. The two calls can be in the same second, so the date is moved first.
	yesterday := time.Now().Add(-24 * time.Hour)
	st.Assert(t, s.db.New().Model(&models.Contact{}).Where("ContactsId = ?", acme.Id).UpdateColumn("archived_at", yesterday).Error, nil)
	reply = expectClient(t, s.call(s.admin, "POST", path+"archive", "{}"), 200, "Acme Studio", true, true)
	st.Expect(t, reply.Get("archived_at").String(), yesterday.UTC().Format("2006-01-02T15:04:05Z"))

	expectClient(t, s.call(s.owner, "POST", path+"restore", ""), 200, "Acme Studio", true, false)
	expectClient(t, s.call(s.owner, "POST", path+"restore", ""), 200, "Acme Studio", true, false)
}

//
// TestArchiveClient02 - a plain contact cannot be archived. A contact of another business does not exist.
//
func TestArchiveClient02(t *testing.T) {
	s := newRoleTest(t)
	_, _, air, strange := s.fourContacts()

	w := s.call(s.owner, "POST", fmt.Sprintf("/33/contacts/%d/archive", air.Id), "")
	st.Expect(t, w.Code, 422)
	st.Expect(t, w.Body.String(), `{"code":"not_a_client","error":"Only a client can be archived."}`)
	expectClient(t, s.call(s.owner, "POST", fmt.Sprintf("/33/contacts/%d/restore", air.Id), ""), 200, "Hilltop Air", false, false)

	for _, action := range []string{"archive", "restore"} {
		for _, id := range []uint{strange.Id, 999999} {
			w := s.call(s.owner, "POST", fmt.Sprintf("/33/contacts/%d/%s", id, action), "")
			st.Expect(t, w.Code, 404)
			st.Expect(t, w.Body.String(), clientNotFoundReply)
		}
	}

	st.Expect(t, s.stored(strange.Id).ArchivedAt == nil, true)
}

//
// TestArchiveClient03 - the client object counts its active projects, in the list too, and they stop an archive.
//
func TestArchiveClient03(t *testing.T) {
	s := newProjectsTest(t)
	id := s.add("Website", "")
	path := fmt.Sprintf("/contacts/%d", s.acme.Id)

	st.Expect(t, s.send(200, "GET", path, "").Get("active_project_count").Raw, "1")
	st.Expect(t, s.send(200, "GET", "/contacts?kind=clients", "").Get("0.active_project_count").Raw, "1")
	st.Expect(t, s.send(409, "POST", path+"/archive", "").Get("details").Raw, fmt.Sprintf(`{"projects":[{"id":%d,"name":"Website"}]}`, id))

	s.send(200, "POST", fmt.Sprintf("/projects/%d/archive", id), "")
	st.Expect(t, s.send(200, "POST", path+"/archive", "").Get("active_project_count").Raw, "0")
	st.Expect(t, s.send(409, "DELETE", path, "").Get("details").Raw, `{"invoices":0,"projects":1,"time_entries":0}`)
}

/* End File */
