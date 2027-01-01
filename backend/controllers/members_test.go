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

	"app.skyclerk.com/backend/models"
)

//
// setRates gives a person rates and returns the id of their row.
//
func (s *roleTest) setRates(user models.User, bill int64, cost int64) uint {
	member, err := s.db.GetAccountMember(33, user.Id)
	st.Assert(s.t, err, nil)
	member.DefaultRateCents, member.CostRateCents = bill, cost
	st.Assert(s.t, s.db.New().Save(&member).Error, nil)

	return member.Id
}

//
// names reads the list of members and returns only the first names, in the order of the reply.
//
func (s *roleTest) names(user models.User, query string) string {
	w := s.call(user, "GET", "/33/members?"+query, "")
	st.Expect(s.t, w.Code, 200)

	list := []string{}

	for _, row := range gjson.Parse(w.Body.String()).Array() {
		list = append(list, row.Get("first_name").String())
	}

	return strings.Join(list, " ")
}

//
// update sends a change to a member.
//
func (s *roleTest) update(user models.User, id uint, body string) *httptest.ResponseRecorder {
	return s.call(user, "PUT", fmt.Sprintf("/33/members/%d", id), body)
}

//
// TestGetMembers01 - the fields of a row, the headers of a list, and nobody from another business.
//
func TestGetMembers01(t *testing.T) {
	s := newRoleTest(t)
	s.setRates(s.owner, 12500, 0)
	s.setRates(s.admin, 9000, 4500)
	s.business(34, s.login("Sue", "Stranger", "sue@example.com"))

	w := s.call(s.owner, "GET", "/33/members", "")
	st.Expect(t, w.Code, 200)
	st.Expect(t, w.Header().Get("X-No-Limit-Count"), "3")
	st.Expect(t, w.Header().Get("X-Last-Page"), "true")

	rows := []map[string]interface{}{}
	st.Assert(t, json.Unmarshal(w.Body.Bytes(), &rows), nil)
	st.Assert(t, len(rows), 3)

	// Adam comes first by name.
	member, err := s.db.GetAccountMember(33, s.admin.Id)
	st.Assert(t, err, nil)

	moment := member.CreatedAt.UTC().Format("2006-01-02T15:04:05Z")
	changed := member.UpdatedAt.UTC().Format("2006-01-02T15:04:05Z")

	st.Expect(t, rows[0], map[string]interface{}{
		"id":                 float64(member.Id),
		"user_id":            float64(s.admin.Id),
		"name":               "Adam Admin",
		"first_name":         "Adam",
		"last_name":          "Admin",
		"email":              "adam@hilltopstudio.example",
		"role":               "admin",
		"default_rate_cents": float64(9000),
		"cost_rate_cents":    float64(4500),
		"archived_at":        nil,
		"is_me":              false,
		"created_at":         moment,
		"updated_at":         changed,
	})

	// A rate that is not set is 0 and not null, and a client finds itself.
	owner := gjson.Get(w.Body.String(), `#(is_me==true)`)
	st.Expect(t, owner.Get("name").String(), "Olive Owner")
	st.Expect(t, owner.Get("role").String(), "owner")
	st.Expect(t, owner.Get("cost_rate_cents").Raw, "0")
	st.Expect(t, strings.Count(w.Body.String(), `"is_me":true`), 1)
}

//
// TestGetMembers02 - a blank name becomes the email, and a name from sign-up loses its HTML entities.
//
func TestGetMembers02(t *testing.T) {
	s := newRoleTest(t)
	s.join(33, s.login(" ", "", "blank@hilltopstudio.example"), models.RoleAdmin)
	s.join(33, s.login("Conan", "O&#39;Brien", "conan@hilltopstudio.example"), models.RoleAdmin)

	rows := gjson.Parse(s.call(s.owner, "GET", "/33/members", "").Body.String())
	st.Expect(t, rows.Get(`#(email=="blank@hilltopstudio.example").name`).String(), "blank@hilltopstudio.example")
	st.Expect(t, rows.Get(`#(email=="conan@hilltopstudio.example").name`).String(), "Conan O'Brien")
	st.Expect(t, rows.Get(`#(email=="conan@hilltopstudio.example").last_name`).String(), "O'Brien")

	// The email also takes the place of the name in the order.
	st.Expect(t, rows.Get("1.email").String(), "blank@hilltopstudio.example")
	st.Expect(t, s.names(s.owner, "search="+url.QueryEscape("o'brien")), "Conan")
}

//
// TestGetMembers03 - the three values of status, the orders, the search and the pages.
//
func TestGetMembers03(t *testing.T) {
	s := newRoleTest(t)
	leaver := s.login("Bea", "Leaver", "bea@gone.example")
	s.join(33, leaver, models.RoleAdmin)
	st.Assert(t, s.db.ArchiveMember(33, leaver.Id), nil)

	for query, want := range map[string]string{
		"":                                 "Adam Mia Olive",
		"status=":                          "Adam Mia Olive",
		"status=active":                    "Adam Mia Olive",
		"status=archived":                  "Bea",
		"status=all":                       "Adam Bea Mia Olive",
		"sort=desc":                        "Olive Mia Adam",
		"order=role":                       "Olive Adam Mia",
		"order=role&sort=desc":             "Mia Adam Olive",
		"order=id":                         "Olive Adam Mia",
		"order=created_at&sort=desc":       "Mia Adam Olive",
		"order=updated_at":                 "Olive Adam Mia",
		"search=OLIVE":                     "Olive",
		"search=mia+member":                "Mia",
		"search=gone.example":              "",
		"search=gone.example&status=all":   "Bea",
		"limit=1&page=2":                   "Mia",
		"status=all&updated_since=" + past:  "Adam Bea Mia Olive",
		"status=all&updated_since=" + later: "",
	} {
		if got := s.names(s.owner, query); got != want {
			t.Errorf("%q gives %q and not %q", query, got, want)
		}
	}

	for _, query := range []string{"status=gone", "order=email", "sort=up"} {
		w := s.call(s.owner, "GET", "/33/members?"+query, "")
		st.Expect(t, w.Code, 400)
		st.Expect(t, gjson.Get(w.Body.String(), "code").String(), "invalid_parameter")
	}
}

// Moments before and after everything that a test writes.
var (
	past  = time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)
	later = time.Now().Add(time.Hour).UTC().Format(time.RFC3339)
)

//
// TestGetMembers04 - a member sees everybody, also who has left, and no rate at all.
//
func TestGetMembers04(t *testing.T) {
	s := newRoleTest(t)

	for _, user := range []models.User{s.owner, s.admin, s.member} {
		s.setRates(user, 12500, 4500)
	}

	st.Assert(t, s.db.ArchiveMember(33, s.admin.Id), nil)

	w := s.call(s.member, "GET", "/33/members?status=all", "")
	st.Expect(t, w.Code, 200)

	rows := gjson.Parse(w.Body.String()).Array()
	st.Assert(t, len(rows), 3)

	for _, row := range rows {
		st.Expect(t, row.Get("default_rate_cents").Raw, "null")
		st.Expect(t, row.Get("cost_rate_cents").Raw, "null")
	}

	st.Expect(t, s.names(s.member, "status=archived"), "Adam")
	st.Expect(t, gjson.Get(w.Body.String(), `#(is_me==true).role`).String(), "member")
	st.Expect(t, strings.Contains(w.Body.String(), "12500"), false)
}

//
// TestUpdateMember01 - a change of role and rates comes back as the row of the list, and is stored.
//
func TestUpdateMember01(t *testing.T) {
	s := newRoleTest(t)
	id := s.setRates(s.member, 1, 2)

	w := s.update(s.admin, id, `{"role":"admin","default_rate_cents":9500,"cost_rate_cents":0,"archived":false}`)
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), "name").String(), "Mia Member")
	st.Expect(t, gjson.Get(w.Body.String(), "role").String(), "admin")
	st.Expect(t, gjson.Get(w.Body.String(), "default_rate_cents").Raw, "9500")
	st.Expect(t, gjson.Get(w.Body.String(), "cost_rate_cents").Raw, "0")
	st.Expect(t, gjson.Get(w.Body.String(), "archived_at").Raw, "null")

	list := s.call(s.admin, "GET", "/33/members?search=mia", "")
	st.Expect(t, gjson.Get(list.Body.String(), "0").Raw, w.Body.String())

	// The owner's form sends their own role back. An admin may change the owner's rate.
	ownerRow := s.setRates(s.owner, 0, 0)
	w = s.update(s.admin, ownerRow, `{"role":"owner","default_rate_cents":100000000,"cost_rate_cents":1,"archived":false}`)
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), "role").String(), "owner")
	st.Expect(t, gjson.Get(w.Body.String(), "default_rate_cents").Raw, "100000000")
}

//
// TestUpdateMember02 - every refusal, and none of them changes anything.
//
func TestUpdateMember02(t *testing.T) {
	s := newRoleTest(t)
	memberRow := s.setRates(s.member, 9000, 4500)
	ownerRow := s.setRates(s.owner, 12500, 0)
	s.business(34, s.login("Sue", "Stranger", "sue@example.com"))
	strangerRow := s.join(34, s.login("Sid", "Stranger", "sid@example.com"), models.RoleAdmin).Id

	const good = `{"role":"admin","default_rate_cents":1,"cost_rate_cents":1,"archived":false}`
	const roleWrong = `{"code":"validation_failed","errors":{"role":"The role must be admin or member."}}`
	const ownerRequired = `{"code":"owner_required","error":"A business needs an owner. Hand it over to somebody else first."}`

	for _, row := range []struct {
		caller models.User
		id     uint
		body   string
		status int
		reply  string
	}{
		{s.admin, memberRow, `{}`, 400, `{"code":"validation_failed","errors":{"archived":"The archived field is required.","cost_rate_cents":"The cost_rate_cents field is required.","default_rate_cents":"The default_rate_cents field is required.","role":"The role field is required."}}`},
		{s.admin, memberRow, `{"role":"admin","default_rate_cents":1,"archived":false}`, 400, `{"code":"validation_failed","errors":{"cost_rate_cents":"The cost_rate_cents field is required."}}`},
		{s.admin, memberRow, `{"role":"admin","default_rate_cents":-1,"cost_rate_cents":100000001,"archived":false}`, 400, `{"code":"validation_failed","errors":{"cost_rate_cents":"The rate must be between 0 and 1,000,000.00.","default_rate_cents":"The rate must be between 0 and 1,000,000.00."}}`},
		{s.admin, memberRow, strings.Replace(good, "admin", "owner", 1), 400, roleWrong},
		{s.admin, memberRow, strings.Replace(good, "admin", "boss", 1), 400, roleWrong},
		{s.admin, memberRow, strings.Replace(good, "admin", "", 1), 400, roleWrong},
		{s.admin, ownerRow, strings.Replace(good, "admin", "boss", 1), 400, roleWrong},
		{s.admin, memberRow, `{"role":`, 400, `{"code":"invalid_json","error":"The body is not valid JSON, or a value in it has the wrong type."}`},
		{s.admin, ownerRow, good, 409, ownerRequired},
		{s.owner, ownerRow, good, 409, ownerRequired},
		{s.owner, ownerRow, `{"role":"owner","default_rate_cents":1,"cost_rate_cents":1,"archived":true}`, 409, ownerRequired},
		{s.admin, strangerRow, good, 404, `{"code":"not_found","error":"Member not found."}`},
		{s.admin, 999999, good, 404, `{"code":"not_found","error":"Member not found."}`},
		{s.member, memberRow, good, 403, forbiddenReply},
	} {
		w := s.update(row.caller, row.id, row.body)
		st.Expect(t, w.Code, row.status)
		st.Expect(t, w.Body.String(), row.reply)
	}

	for _, want := range []struct {
		accountId uint
		id        uint
		role      string
		rate      int64
	}{{33, memberRow, "member", 9000}, {33, ownerRow, "owner", 12500}, {34, strangerRow, "admin", 0}} {
		member, err := s.db.GetAccountMemberByAccountAndId(want.accountId, want.id)
		st.Expect(t, err, nil)
		st.Expect(t, member.Role, want.role)
		st.Expect(t, member.DefaultRateCents, want.rate)
		st.Expect(t, member.ArchivedAt == nil, true)
	}
}

//
// TestUpdateMember03 - archiving ends access at once, and restoring gives it back, through the real sign-in.
//
func TestUpdateMember03(t *testing.T) {
	s := newRoleTest(t)
	id := s.setRates(s.admin, 9000, 4500)
	body := `{"role":"admin","default_rate_cents":9000,"cost_rate_cents":4500,"archived":%t}`

	st.Expect(t, s.call(s.admin, "GET", "/33/ledger", "").Code, 200)

	// An admin may archive themselves.
	w := s.update(s.admin, id, fmt.Sprintf(body, true))
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), "archived_at").Type, gjson.String)
	st.Expect(t, gjson.Get(w.Body.String(), "default_rate_cents").Raw, "9000")

	for _, path := range []string{"/33/ping", "/33/ledger", "/33/members"} {
		st.Expect(t, s.call(s.admin, "GET", path, "").Code, 401)
	}

	w = s.update(s.owner, id, fmt.Sprintf(body, false))
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), "archived_at").Raw, "null")
	st.Expect(t, gjson.Get(w.Body.String(), "cost_rate_cents").Raw, "4500")
	st.Expect(t, s.call(s.admin, "GET", "/33/ledger", "").Code, 200)

	// A new role counts from the next request on.
	w = s.update(s.owner, id, `{"role":"member","default_rate_cents":0,"cost_rate_cents":0,"archived":false}`)
	st.Expect(t, w.Code, 200)
	st.Expect(t, s.call(s.admin, "GET", "/33/ledger", "").Code, 403)
}

//
// TestUpdateMember04 - a person whose login no longer exists cannot be restored.
//
func TestUpdateMember04(t *testing.T) {
	s := newRoleTest(t)
	id := s.setRates(s.admin, 9000, 4500)
	st.Assert(t, s.db.ArchiveMember(33, s.admin.Id), nil)
	st.Assert(t, s.db.New().Exec("DELETE FROM users WHERE id = ?", s.admin.Id).Error, nil)

	w := s.update(s.owner, id, `{"role":"admin","default_rate_cents":1,"cost_rate_cents":1,"archived":false}`)
	st.Expect(t, w.Code, 404)
	st.Expect(t, w.Body.String(), `{"code":"not_found","error":"Member not found."}`)
}

/* End File */
