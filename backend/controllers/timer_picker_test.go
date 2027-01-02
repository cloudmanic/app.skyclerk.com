//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"crypto/sha256"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/models"
)

const pickerPath = "/33/timer-picker"

//
// pick calls the picker of business 33 as this person, with the If-None-Match headers that are given.
//
func (s *projectsTest) pick(user models.User, query string, tags ...string) *httptest.ResponseRecorder {
	req, _ := http.NewRequest("GET", "/api/v3"+pickerPath+query, nil)
	req.Header.Set("Authorization", "Bearer "+s.tokens[user.Id])
	req.Header["If-None-Match"] = tags
	w := httptest.NewRecorder()
	s.router.ServeHTTP(w, req)

	return w
}

//
// keysOf returns the name of every field in a JSON value, at any depth.
//
func keysOf(value gjson.Result) []string {
	keys := []string{}

	value.ForEach(func(key gjson.Result, inner gjson.Result) bool {
		if value.IsObject() {
			keys = append(keys, key.String())
		}

		if inner.IsObject() || inner.IsArray() {
			keys = append(keys, keysOf(inner)...)
		}

		return true
	})

	return keys
}

//
// TestGetTimerPicker01 - the whole reply, which differs between people only in what they used last. Nobody else gets
// one.
//
func TestGetTimerPicker01(t *testing.T) {
	s := newProjectsTest(t)
	st.Expect(t, s.pick(s.member, "").Body.String(), `{"recent":[],"last_used":null,"clients":[],"truncated":false}`)

	web := s.add("Website refresh", `,"code":"WEB"`)
	free := s.add("Menu boards", fmt.Sprintf(`,"type":"non_billable","tasks":[{"task_id":%d,"billable":true}]`, s.design))
	s.track(web, s.design, nil)
	s.track(free, s.design, func(e *models.TimeEntry) { e.UserId = s.member.Id })
	s.track(web, s.admin, func(e *models.TimeEntry) { e.UserId = s.member.Id })

	tree := fmt.Sprintf(`"clients":[{"id":%d,"name":"Acme Studio","projects":[`+
		`{"id":%d,"name":"Menu boards","code":"","billable":false,"tasks":[{"id":%d,"name":"Design","billable":false}]},`+
		`{"id":%d,"name":"Website refresh","code":"WEB","billable":true,"tasks":[{"id":%d,"name":"Admin","billable":false},{"id":%d,"name":"Design","billable":true}]}`+
		`]}],"truncated":false}`, s.acme.Id, free, s.design, web, s.admin, s.design)

	// pair returns a pair as JSON.
	pair := func(projectId uint, taskId uint) string {
		return fmt.Sprintf(`{"project_id":%d,"task_id":%d}`, projectId, taskId)
	}

	w := s.pick(s.member, "")
	st.Expect(t, w.Code, 200)
	st.Expect(t, w.Header().Get("Content-Type"), "application/json; charset=utf-8")
	st.Expect(t, w.Header().Get("Cache-Control"), "private, no-cache")
	st.Expect(t, w.Body.String(), `{"recent":[`+pair(web, s.admin)+`,`+pair(free, s.design)+`],"last_used":`+pair(web, s.admin)+`,`+tree)
	st.Expect(t, s.pick(s.roleTest.admin, "").Body.String(), `{"recent":[`+pair(web, s.design)+`],"last_used":`+pair(web, s.design)+`,`+tree)
	st.Expect(t, s.pick(s.owner, "").Body.String(), `{"recent":[],"last_used":null,`+tree)

	stranger := s.login("Sue", "Stranger", "sue@example.com")
	st.Expect(t, s.pick(stranger, "").Code, 401)
	st.Expect(t, s.pick(models.User{}, "").Code, 401)
}

//
// TestGetTimerPicker02 - no role finds money, notes or contact details in the reply, neither as a field nor as a value.
//
func TestGetTimerPicker02(t *testing.T) {
	s := newProjectsTest(t)
	secrets := []string{"72737", "72838", "72939", "73031", "73132", "hidden note", "jane@acme.example", "Jane", "555-0100"}

	st.Assert(t, s.db.New().Model(&models.Contact{}).Where("ContactsId = ?", s.acme.Id).UpdateColumns(map[string]interface{}{
		"ContactsEmail": "jane@acme.example", "ContactsFirstName": "Jane", "ContactsPhone": "555-0100",
	}).Error, nil)

	web := s.add("Website", fmt.Sprintf(`,"notes":"hidden note","type":"fixed_fee","bill_by":"task","rate_cents":72737,"fee_cents":72838,`+
		`"budget_by":"task_fees","budget_cents":72939,"tasks":[{"task_id":%d,"rate_cents":73031,"budget_cents":73132}]`, s.design))
	allowed := map[string]bool{"recent": true, "last_used": true, "project_id": true, "task_id": true, "clients": true,
		"id": true, "name": true, "projects": true, "code": true, "billable": true, "tasks": true, "truncated": true}

	for _, user := range []models.User{s.owner, s.roleTest.admin, s.member} {
		s.track(web, s.design, func(e *models.TimeEntry) { e.UserId, e.RateCents = user.Id, 73031 })
		w := s.pick(user, "")
		st.Expect(t, w.Code, 200)

		keys := keysOf(gjson.Parse(w.Body.String()))
		st.Expect(t, len(keys) > 10, true)

		for _, key := range keys {
			if !allowed[key] {
				t.Errorf("%s finds the field %s", user.FirstName, key)
			}
		}

		for _, secret := range secrets {
			if strings.Contains(w.Body.String(), secret) {
				t.Errorf("%s finds %s", user.FirstName, secret)
			}
		}
	}

	// A search does not say who works there either.
	st.Expect(t, gjson.Get(s.pick(s.member, "?search=website").Body.String(), "clients.#").Int(), int64(1))
	st.Assert(t, s.db.New().Delete(&models.TimeEntry{}).Error, nil)
	st.Expect(t, gjson.Get(s.pick(s.member, "?search=jane").Body.String(), "clients.#").Int(), int64(0))
}

//
// TestGetTimerPicker03 - the ETag stays the same until something in the reply changes, and comes from the JSON.
//
func TestGetTimerPicker03(t *testing.T) {
	s := newProjectsTest(t)
	web := s.add("Website", "")
	s.add("Brand guide", "")
	seen := map[string]bool{}

	// changed checks that the reply has an ETag that was not seen before, and has it twice.
	changed := func(what string) {
		t.Helper()
		w := s.pick(s.roleTest.admin, "")
		tag, sum := w.Header().Get("ETag"), sha256.Sum256(w.Body.Bytes())
		st.Expect(t, tag, fmt.Sprintf(`W/"%x"`, sum[:16]))
		st.Expect(t, s.pick(s.roleTest.admin, "").Header().Get("ETag"), tag)

		if seen[tag] {
			t.Errorf("%s does not change the ETag", what)
		}

		seen[tag] = true
	}

	changed("the start")
	project := fmt.Sprintf("/projects/%d", web)
	s.send(200, "PUT", project, fmt.Sprintf(`{"client_id":%d,"name":"Web shop","type":"time_materials","bill_by":"none","budget_by":"none","budget_alert_percent":80}`, s.acme.Id))
	changed("a new name")
	s.send(200, "PUT", project+"/tasks", fmt.Sprintf(`{"tasks":[{"task_id":%d,"billable":false},{"task_id":%d}]}`, s.design, s.admin))
	changed("a billable switch")
	s.track(web, s.design, nil)
	changed("a new entry")
	s.send(200, "POST", fmt.Sprintf("/tasks/%d/archive", s.admin), "")
	changed("an archived task")
	s.send(200, "POST", project+"/archive", "")
	changed("an archived project")

	// Another person used something else last, so their copy is another one.
	s.send(200, "POST", project+"/restore", "")
	st.Expect(t, s.pick(s.member, "").Header().Get("ETag") != s.pick(s.roleTest.admin, "").Header().Get("ETag"), true)
}

//
// TestGetTimerPicker04 - a client that has this version gets a 304 without a body, however it writes the header.
//
func TestGetTimerPicker04(t *testing.T) {
	s := newProjectsTest(t)
	s.add("Website", "")
	tag := s.pick(s.member, "").Header().Get("ETag")
	bare := strings.TrimPrefix(tag, "W/")

	for _, tags := range [][]string{{tag}, {bare}, {`"old", ` + tag + `, W/"older"`}, {`"old",` + bare}, {"*"}, {" * "}, {`"old"`, tag}} {
		w := s.pick(s.member, "", tags...)
		st.Expect(t, w.Code, 304)
		st.Expect(t, w.Body.Len(), 0)
		st.Expect(t, w.Header().Get("ETag"), tag)
		st.Expect(t, w.Header().Get("Cache-Control"), "private, no-cache")
	}

	for _, tags := range [][]string{nil, {""}, {`"old"`}, {`W/"old", "older"`}, {`""`}, {strings.Trim(bare, `"`)}, {`"` + bare[1:20] + `"`}} {
		w := s.pick(s.member, "", tags...)
		st.Expect(t, w.Code, 200)
		st.Expect(t, w.Body.Len() > 0, true)
	}

	// The tag of one search is not the one of another.
	st.Expect(t, s.pick(s.member, "?search=nothing", tag).Code, 200)
}

//
// TestGetTimerPicker05 - the spaces around a search do not count, and % is an ordinary character.
//
func TestGetTimerPicker05(t *testing.T) {
	s := newProjectsTest(t)
	s.add("100% cotton", "")
	s.add("1000 shirts", "")

	for search, count := range map[string]int64{"": 2, "  ": 2, "100": 2, " 100% ": 1, "ACME": 2, "wool": 0} {
		w := s.pick(s.member, "?search="+url.QueryEscape(search))
		st.Expect(t, w.Code, 200)
		st.Expect(t, gjson.Get(w.Body.String(), "clients.0.projects.#").Int(), count)
	}
}

//
// TestGetTimerPicker06 - a fault of the database is a 500 with a code, and nothing that a client would keep.
//
func TestGetTimerPicker06(t *testing.T) {
	s := newProjectsTest(t)
	st.Assert(t, s.db.New().DropTable(&models.TimeEntry{}).Error, nil)

	w := s.pick(s.member, "", "*")
	st.Expect(t, w.Code, 500)
	st.Expect(t, gjson.Get(w.Body.String(), "code").String(), "server_error")
	st.Expect(t, w.Header().Get("ETag"), "")
	st.Expect(t, w.Header().Get("Cache-Control"), "")
}

//
// TestGetTimerPicker07 - over a real connection with the real middleware, a 304 to a client that takes gzip has nothing
// after its headers. Reading the raw bytes is the only way to see that, because HTTP libraries skip such a body.
//
func TestGetTimerPicker07(t *testing.T) {
	s := newProjectsTest(t)
	s.add("Website", "")

	c := &Controller{}
	c.SetDB(s.db)
	router := gin.New()
	c.addMiddleware(router)
	c.DoRoutes(router)
	server := httptest.NewServer(router)
	defer server.Close()

	// fetch returns the headers and the body of a reply as they came.
	fetch := func(tag string) (string, string) {
		conn, err := net.Dial("tcp", server.Listener.Addr().String())
		st.Assert(t, err, nil)
		defer conn.Close()
		conn.SetDeadline(time.Now().Add(10 * time.Second))

		fmt.Fprintf(conn, "GET /api/v3%s HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nAccept-Encoding: gzip\r\nAuthorization: Bearer %s\r\nIf-None-Match: %s\r\n\r\n",
			pickerPath, s.tokens[s.member.Id], tag)
		reply, err := io.ReadAll(conn)
		st.Assert(t, err, nil)
		parts := strings.SplitN(string(reply), "\r\n\r\n", 2)
		st.Assert(t, len(parts), 2)

		return parts[0], parts[1]
	}

	headers, body := fetch(`"old"`)
	st.Expect(t, strings.HasPrefix(headers, "HTTP/1.1 200 "), true)
	st.Expect(t, strings.Contains(headers, "Content-Encoding: gzip"), true)
	st.Expect(t, len(body) > 0, true)
	tag := regexp.MustCompile(`Etag: (.+)`).FindStringSubmatch(headers)
	st.Assert(t, len(tag), 2)

	headers, body = fetch(strings.TrimSpace(tag[1]))
	st.Expect(t, strings.HasPrefix(headers, "HTTP/1.1 304 "), true)
	st.Expect(t, strings.Contains(headers, "Etag: "+strings.TrimSpace(tag[1])), true)
	st.Expect(t, strings.Contains(headers, "Content-Encoding"), false)
	st.Expect(t, strings.Contains(headers, "Content-Length"), false)
	st.Expect(t, body, "")
}

/* End File */
