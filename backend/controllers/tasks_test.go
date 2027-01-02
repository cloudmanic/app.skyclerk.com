//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"fmt"
	"net/http/httptest"
	"net/url"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
)

const (
	taskUuid      = "9a7e6c1e-2d5b-4d27-8c39-0a4a6b1b5f20"
	firstTasks    = "Admin, Consulting, Design, Development, Meetings, Project Management"
	noSuchTask    = `{"code":"not_found","error":"Task not found."}`
	nameTaken     = `{"code":"validation_failed","errors":{"name":"You already have a task with this name."}}`
	nameArchived  = `{"code":"validation_failed","errors":{"name":"An archived task has this name. Restore it instead."}}`
	taskRateError = `{"code":"validation_failed","errors":{"default_rate_cents":"The rate must be between 0 and 1,000,000.00."}}`
)

//
// addTask creates a task through the API and returns its id.
//
func (s *roleTest) addTask(body string) uint {
	w := s.call(s.owner, "POST", "/33/tasks", body)
	st.Assert(s.t, w.Code, 201)

	return uint(gjson.Get(w.Body.String(), "id").Uint())
}

//
// taskList reads the list of tasks of a business and returns the names, in the order of the reply.
//
func (s *roleTest) taskList(user models.User, accountId uint, query string) string {
	w := s.call(user, "GET", fmt.Sprintf("/%d/tasks?%s", accountId, query), "")
	st.Expect(s.t, w.Code, 200)

	names := []string{}

	for _, row := range gjson.Parse(w.Body.String()).Array() {
		names = append(names, row.Get("name").String())
	}

	return strings.Join(names, ", ")
}

//
// expectFirstTasks checks that a business has the six tasks of a new one, and that only Admin is not billable.
//
func (s *roleTest) expectFirstTasks(accountId uint) {
	tasks, names := []models.Task{}, []string{}
	st.Assert(s.t, s.db.New().Where("account_id = ?", accountId).Order("name").Find(&tasks).Error, nil)

	for _, task := range tasks {
		names = append(names, task.Name)
		st.Expect(s.t, task.BillableByDefault, task.Name != "Admin")
		st.Expect(s.t, task.IsDefault, true)
	}

	st.Expect(s.t, strings.Join(names, ", "), firstTasks)
}

//
// expectReply checks the status and the whole body of a reply.
//
func expectReply(t *testing.T, w *httptest.ResponseRecorder, status int, body string) {
	t.Helper()
	st.Expect(t, w.Code, status)
	st.Expect(t, w.Body.String(), body)
}

//
// TestGetTasks01 - the fields of a row and the headers of a list, and nothing from another business.
//
func TestGetTasks01(t *testing.T) {
	s := newRoleTest(t)
	moment := time.Date(2027, 1, 4, 10, 20, 11, 900, time.FixedZone("", -8*3600))

	design := models.Task{AccountId: 33, Name: "Design", BillableByDefault: true, DefaultRateCents: 11000, IsDefault: true, CreatedAt: moment, UpdatedAt: moment}
	st.Assert(t, s.db.New().Create(&design).Error, nil)
	theirs := test.GetRandomTask(34)
	st.Assert(t, s.db.New().Create(&theirs).Error, nil)

	w := s.call(s.admin, "GET", "/33/tasks", "")
	row := fmt.Sprintf(`{"id":%d,"name":"Design","billable_by_default":true,"default_rate_cents":11000,"is_default":true,"archived_at":null,`+
		`"active_project_count":0,"missing_project_count":0,"time_entry_count":0,"client_uuid":null,`+
		`"created_at":"2027-01-04T18:20:11Z","updated_at":"2027-01-04T18:20:11Z"}`, design.Id)

	expectReply(t, w, 200, "["+row+"]")
	st.Expect(t, w.Header().Get("X-Last-Page"), "true")
	st.Expect(t, w.Header().Get("X-Limit"), "100")
	st.Expect(t, w.Header().Get("X-No-Limit-Count"), "1")

	expectReply(t, s.call(s.owner, "GET", fmt.Sprintf("/33/tasks/%d", design.Id), ""), 200, row)

	// A business without a task has an empty list.
	st.Assert(t, s.db.DeleteTaskByAccountAndId(33, design.Id), nil)
	expectReply(t, s.call(s.admin, "GET", "/33/tasks", ""), 200, "[]")
}

//
// TestGetTasks02 - filters, search, order and pages.
//
func TestGetTasks02(t *testing.T) {
	s := newRoleTest(t)
	s.addTask(`{"name":"Writing","is_default":true}`)
	s.addTask(`{"name":"design","is_default":true}`)
	s.addTask(`{"name":"Site visits"}`)
	old := s.addTask(`{"name":"Old designs","is_default":true}`)
	st.Assert(t, s.db.ArchiveTask(33, old), nil)

	for query, names := range map[string]string{
		"":                                 "design, Site visits, Writing",
		"status=&is_default=":              "design, Site visits, Writing",
		"status=active":                    "design, Site visits, Writing",
		"status=archived":                  "Old designs",
		"status=all":                       "design, Old designs, Site visits, Writing",
		"status=all&sort=desc":             "Writing, Site visits, Old designs, design",
		"is_default=true":                  "design, Writing",
		"is_default=false":                 "Site visits",
		"is_default=true&status=archived":  "Old designs",
		"is_default=false&status=archived": "",
		"search=DESIGN":                    "design",
		"search=design&status=all":         "design, Old designs",
		"order=id":                         "Writing, design, Site visits",
		"order=created_at&sort=desc":       "Site visits, design, Writing",
		"order=updated_at&status=all":      "Writing, design, Site visits, Old designs",
		"limit=2":                          "design, Site visits",
		"limit=2&page=2":                   "Writing",
		"limit=2&page=3":                   "",
	} {
		if got := s.taskList(s.admin, 33, query); got != names {
			t.Errorf("%q gives %q and not %q", query, got, names)
		}
	}

	w := s.call(s.admin, "GET", "/33/tasks?limit=2&status=all", "")
	st.Expect(t, w.Header().Get("X-No-Limit-Count"), "4")
	st.Expect(t, w.Header().Get("X-Last-Page"), "false")
}

//
// TestGetTasks03 - a wrong parameter is refused and not ignored.
//
func TestGetTasks03(t *testing.T) {
	s := newRoleTest(t)

	for query, message := range map[string]string{
		"status=deleted":  "The status parameter must be one of: active, archived, all.",
		"status=Active":   "The status parameter must be one of: active, archived, all.",
		"is_default=1":    "The is_default parameter must be true or false.",
		"is_default=TRUE": "The is_default parameter must be true or false.",
		"order=rate":      "The order parameter must be one of: created_at, id, name, updated_at.",
	} {
		expectReply(t, s.call(s.owner, "GET", "/33/tasks?"+query, ""), 400, `{"code":"invalid_parameter","error":"`+message+`"}`)
	}
}

//
// TestGetTasks04 - a client that stays in step sees a task that was just archived, but only when it asks for all.
//
func TestGetTasks04(t *testing.T) {
	s := newRoleTest(t)
	past := time.Now().Add(-time.Hour)

	for _, name := range []string{"Design", "Meetings"} {
		task := models.Task{AccountId: 33, Name: name, CreatedAt: past, UpdatedAt: past}
		st.Assert(t, s.db.New().Create(&task).Error, nil)
	}

	since := "updated_since=" + url.QueryEscape(past.Add(time.Minute).UTC().Format(time.RFC3339))
	st.Expect(t, s.taskList(s.owner, 33, since+"&status=all"), "")

	design := models.Task{}
	st.Assert(t, s.db.New().Where("name = ?", "Design").First(&design).Error, nil)
	st.Expect(t, s.call(s.owner, "POST", fmt.Sprintf("/33/tasks/%d/archive", design.Id), "").Code, 200)

	st.Expect(t, s.taskList(s.owner, 33, since+"&status=all"), "Design")
	st.Expect(t, s.taskList(s.owner, 33, since), "")
}

//
// TestCreateTask01 - what a task gets when only a name is sent, and every field when it is sent.
//
func TestCreateTask01(t *testing.T) {
	s := newRoleTest(t)

	for _, row := range []struct{ body, reply string }{
		{`{"name":" Copy  writing "}`, `["Copy writing",true,0,false,null,null]`},
		{`{"name":"Travel","billable_by_default":false}`, `["Travel",false,0,false,null,null]`},
		{`{"name":"Training","billable_by_default":true,"default_rate_cents":100000000,"is_default":true,"client_uuid":"` + strings.ToUpper(taskUuid) + `"}`, `["Training",true,100000000,true,null,"` + taskUuid + `"]`},
		{`{"id":7,"account_id":34,"name":"Support","archived_at":"2027-01-01T00:00:00Z","time_entry_count":5,"client_uuid":""}`, `["Support",true,0,false,null,null]`},
	} {
		w := s.call(s.admin, "POST", "/33/tasks", row.body)
		st.Expect(t, w.Code, 201)

		fields := "[name,billable_by_default,default_rate_cents,is_default,archived_at,client_uuid]"
		st.Expect(t, gjson.Get(w.Body.String(), fields).String(), row.reply)

		// What was stored is what was answered.
		again := s.call(s.admin, "GET", "/33/tasks/"+gjson.Get(w.Body.String(), "id").String(), "")
		expectReply(t, again, 200, w.Body.String())
	}

	st.Expect(t, s.taskList(s.owner, 33, "status=all"), "Copy writing, Support, Training, Travel")
}

//
// TestCreateTask02 - a create that is sent again gives the same task with 200, whatever else is in its body.
//
func TestCreateTask02(t *testing.T) {
	s := newRoleTest(t)
	first := s.call(s.owner, "POST", "/33/tasks", `{"name":"Design","client_uuid":"`+taskUuid+`"}`)
	st.Expect(t, first.Code, 201)

	for _, name := range []string{"Design", "Other", ""} {
		w := s.call(s.admin, "POST", "/33/tasks", `{"name":"`+name+`","client_uuid":"`+taskUuid+`"}`)
		expectReply(t, w, 200, first.Body.String())
	}

	st.Expect(t, s.taskList(s.owner, 33, "status=all"), "Design")
}

//
// TestCreateTask03 - every refusal of a new task, with its message.
//
func TestCreateTask03(t *testing.T) {
	s := newRoleTest(t)
	s.business(34, s.owner)
	s.addTask(`{"name":"Design"}`)
	s.addTask(`{"name":"Étude"}`)
	st.Assert(t, s.db.ArchiveTask(33, s.addTask(`{"name":"Old"}`)), nil)
	st.Expect(t, s.call(s.owner, "POST", "/34/tasks", `{"name":"Elsewhere"}`).Code, 201)

	const noName = `{"code":"validation_failed","errors":{"name":"Give the task a name."}}`
	const badJson = `{"code":"invalid_json","error":"The body is not valid JSON, or a value in it has the wrong type."}`

	for _, row := range []struct{ body, reply string }{
		{`{}`, noName},
		{`{"name":"  "}`, noName},
		{`{"name":null}`, noName},
		{`{"name":"` + strings.Repeat("a", 256) + `"}`, `{"code":"validation_failed","errors":{"name":"This name is too long."}}`},
		{`{"name":"Design"}`, nameTaken},
		{`{"name":" dESIGN "}`, nameTaken},
		{`{"name":"étude"}`, nameTaken},
		{`{"name":"old"}`, nameArchived},
		{`{"name":"New","default_rate_cents":-1}`, taskRateError},
		{`{"name":"New","default_rate_cents":100000001}`, taskRateError},
		{`{"name":"New","client_uuid":"abc"}`, `{"code":"validation_failed","errors":{"client_uuid":"The client_uuid field must be a UUID."}}`},
		{`{"name":"New","default_rate_cents":"12.50"}`, badJson},
		{`{"name":`, badJson},
	} {
		expectReply(t, s.call(s.admin, "POST", "/33/tasks", row.body), 400, row.reply)
	}

	st.Expect(t, s.taskList(s.owner, 33, ""), "Design, Étude")

	// A name that another business uses is free here.
	s.addTask(`{"name":"Elsewhere"}`)
}

//
// TestCreateTask04 - a full list is refused with its own code.
//
func TestCreateTask04(t *testing.T) {
	s := newRoleTest(t)

	err := s.db.Transaction(func(tx models.Datastore) error {
		for i := 1; i <= 500; i++ {
			if err := tx.New().Create(&models.Task{AccountId: 33, Name: fmt.Sprintf("Task %d", i)}).Error; err != nil {
				return err
			}
		}

		return nil
	})
	st.Assert(t, err, nil)

	expectReply(t, s.call(s.owner, "POST", "/33/tasks", `{"name":"One more"}`), 422, `{"code":"too_many_tasks","error":"You can have 500 tasks at most."}`)
}

//
// TestCreateTask05 - two creates with one name at the same moment: one task, and the other gets the message about
// the name.
//
func TestCreateTask05(t *testing.T) {
	s := newRoleTest(t)
	replies := make([]*httptest.ResponseRecorder, 2)
	wait := sync.WaitGroup{}

	for key, name := range []string{"Design", "DESIGN"} {
		wait.Add(1)

		go func() {
			defer wait.Done()
			replies[key] = s.call(s.owner, "POST", "/33/tasks", `{"name":"`+name+`"}`)
		}()
	}

	wait.Wait()
	sort.Slice(replies, func(a int, b int) bool { return replies[a].Code < replies[b].Code })

	st.Expect(t, replies[0].Code, 201)
	expectReply(t, replies[1], 400, nameTaken)
	st.Expect(t, strings.ToLower(s.taskList(s.owner, 33, "status=all")), "design")
}

//
// TestUpdateTask01 - a change replaces the four fields, also of an archived task. The name may change in letter
// case only.
//
func TestUpdateTask01(t *testing.T) {
	s := newRoleTest(t)
	id := s.addTask(`{"name":"design","default_rate_cents":9000,"is_default":true,"client_uuid":"` + taskUuid + `"}`)
	path := fmt.Sprintf("/33/tasks/%d", id)
	fields := "[name,billable_by_default,default_rate_cents,is_default,client_uuid]"

	w := s.call(s.admin, "PUT", path, `{"name":"Design","billable_by_default":false,"default_rate_cents":0,"is_default":false,"client_uuid":null,"archived_at":"2027-01-01T00:00:00Z"}`)
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), fields).String(), `["Design",false,0,false,"`+taskUuid+`"]`)
	st.Expect(t, gjson.Get(w.Body.String(), "archived_at").Type, gjson.Null)
	expectReply(t, s.call(s.admin, "GET", path, ""), 200, w.Body.String())

	st.Assert(t, s.db.ArchiveTask(33, id), nil)
	w = s.call(s.owner, "PUT", path, `{"name":"Artwork","billable_by_default":true,"default_rate_cents":9500,"is_default":true}`)
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), fields).String(), `["Artwork",true,9500,true,"`+taskUuid+`"]`)
	st.Expect(t, gjson.Get(w.Body.String(), "archived_at").Type, gjson.String)
}

//
// TestUpdateTask02 - a field that is left out is an error and does not turn a switch off. Wrong values are refused
// as for a new task.
//
func TestUpdateTask02(t *testing.T) {
	s := newRoleTest(t)
	path := fmt.Sprintf("/33/tasks/%d", s.addTask(`{"name":"Design","default_rate_cents":9000,"is_default":true}`))
	s.addTask(`{"name":"Étude"}`)
	st.Assert(t, s.db.ArchiveTask(33, s.addTask(`{"name":"Old"}`)), nil)
	before := s.call(s.owner, "GET", path, "").Body.String()

	parts := map[string]string{
		"name":                `"name":"New"`,
		"billable_by_default": `"billable_by_default":false`,
		"default_rate_cents":  `"default_rate_cents":0`,
		"is_default":          `"is_default":false`,
	}

	for missing := range parts {
		sent := []string{}

		for name, part := range parts {
			if name != missing {
				sent = append(sent, part)
			}
		}

		reply := `{"code":"validation_failed","errors":{"` + missing + `":"The ` + missing + ` field is required."}}`
		expectReply(t, s.call(s.owner, "PUT", path, "{"+strings.Join(sent, ",")+"}"), 400, reply)
		expectReply(t, s.call(s.owner, "PUT", path, "{"+strings.Join(append(sent, `"`+missing+`":null`), ",")+"}"), 400, reply)
	}

	for _, row := range []struct{ name, rate, reply string }{
		{" ", "0", `{"code":"validation_failed","errors":{"name":"Give the task a name."}}`},
		{"étude", "0", nameTaken},
		{"OLD", "0", nameArchived},
		{"New", "-1", taskRateError},
	} {
		w := s.call(s.owner, "PUT", path, `{"name":"`+row.name+`","billable_by_default":false,"default_rate_cents":`+row.rate+`,"is_default":false}`)
		expectReply(t, w, 400, row.reply)
	}

	expectReply(t, s.call(s.owner, "GET", path, ""), 200, before)
}

//
// TestArchiveTask01 - archive and restore answer with the task, and a second time gives the same reply.
//
func TestArchiveTask01(t *testing.T) {
	s := newRoleTest(t)
	path := fmt.Sprintf("/33/tasks/%d", s.addTask(`{"name":"Design","is_default":true}`))

	archived := s.call(s.admin, "POST", path+"/archive", "")
	st.Expect(t, archived.Code, 200)
	st.Expect(t, gjson.Get(archived.Body.String(), "archived_at").Type, gjson.String)
	st.Expect(t, gjson.Get(archived.Body.String(), "is_default").Bool(), true)
	expectReply(t, s.call(s.admin, "POST", path+"/archive", ""), 200, archived.Body.String())
	expectReply(t, s.call(s.admin, "GET", path, ""), 200, archived.Body.String())
	st.Expect(t, s.taskList(s.owner, 33, ""), "")

	restored := s.call(s.admin, "POST", path+"/restore", "")
	st.Expect(t, restored.Code, 200)
	st.Expect(t, gjson.Get(restored.Body.String(), "archived_at").Type, gjson.Null)
	expectReply(t, s.call(s.admin, "POST", path+"/restore", ""), 200, restored.Body.String())
	st.Expect(t, s.taskList(s.owner, 33, ""), "Design")
}

//
// TestDeleteTask01 - a deleted task is gone. The task of another business, and one that does not exist, give 404
// for every call, and nothing happens to them.
//
func TestDeleteTask01(t *testing.T) {
	s := newRoleTest(t)
	path := fmt.Sprintf("/33/tasks/%d", s.addTask(`{"name":"Design"}`))
	expectReply(t, s.call(s.admin, "DELETE", path, ""), 204, "")

	theirs := test.GetRandomTask(34)
	st.Assert(t, s.db.New().Create(&theirs).Error, nil)

	const body = `{"name":"Mine","billable_by_default":true,"default_rate_cents":0,"is_default":true}`

	for _, path := range []string{path, fmt.Sprintf("/33/tasks/%d", theirs.Id)} {
		expectReply(t, s.call(s.owner, "GET", path, ""), 404, noSuchTask)
		expectReply(t, s.call(s.owner, "PUT", path, body), 404, noSuchTask)
		expectReply(t, s.call(s.owner, "POST", path+"/archive", ""), 404, noSuchTask)
		expectReply(t, s.call(s.owner, "POST", path+"/restore", ""), 404, noSuchTask)
		expectReply(t, s.call(s.owner, "DELETE", path, ""), 404, noSuchTask)
	}

	still, err := s.db.GetTaskByAccountAndId(34, theirs.Id)
	st.Expect(t, err, nil)
	st.Expect(t, still.Name, theirs.Name)
	st.Expect(t, still.ArchivedAt == nil, true)

	expectReply(t, s.call(s.owner, "GET", "/33/tasks/-5", ""), 400, `{"code":"invalid_parameter","error":"The id in the address must be a whole number."}`)
}

//
// TestAddTaskToProjects01 - the reply counts what changed, and the counts of the task follow, in the list too.
//
func TestAddTaskToProjects01(t *testing.T) {
	s := newProjectsTest(t)
	first := s.add("First", "")
	s.add("Second", "")
	s.add("Third", fmt.Sprintf(`,"tasks":[{"task_id":%d}]`, s.writing))
	s.send(200, "POST", fmt.Sprintf("/projects/%d/archive", s.add("Old", "")), "")
	s.track(first, s.design, nil)
	path := fmt.Sprintf("/tasks/%d", s.writing)

	// counts returns the three counts of a task in an object.
	counts := func(task gjson.Result) string {
		return fmt.Sprint(task.Get("active_project_count"), task.Get("missing_project_count"), task.Get("time_entry_count"))
	}

	st.Expect(t, counts(s.send(200, "GET", path, "")), "1 2 0")
	st.Expect(t, s.send(200, "POST", path+"/add-to-projects", "").Raw, `{"added":2,"restored":0,"unchanged":1}`)
	st.Expect(t, s.send(200, "POST", path+"/add-to-projects", "").Raw, `{"added":0,"restored":0,"unchanged":3}`)
	st.Expect(t, counts(s.send(200, "GET", path, "")), "3 0 0")
	st.Expect(t, counts(s.send(200, "GET", "/tasks", "").Get("#(name==Design)")), "2 1 1")
	st.Expect(t, counts(s.send(200, "PUT", path, `{"name":"Copy","billable_by_default":true,"default_rate_cents":0,"is_default":false}`)), "3 0 0")

	archived := s.send(200, "POST", path+"/archive", "")
	st.Expect(t, counts(archived), "3 0 0")
	st.Expect(t, s.send(409, "POST", path+"/add-to-projects", "").Raw, `{"code":"task_archived","error":"This task is archived. Restore it first."}`)
	st.Expect(t, s.send(404, "POST", "/tasks/999999/add-to-projects", "").Raw, noSuchTask)
}

//
// TestDeleteTask02 - a task with time answers 409, and one without leaves its projects.
//
func TestDeleteTask02(t *testing.T) {
	s := newProjectsTest(t)
	id := s.add("Website", "")
	s.track(id, s.design, nil)

	st.Expect(t, s.send(409, "DELETE", fmt.Sprintf("/tasks/%d", s.design), "").Raw,
		`{"code":"in_use","details":{"time_entries":1},"error":"This task has tracked time, so it can only be archived."}`)
	s.send(204, "DELETE", fmt.Sprintf("/tasks/%d", s.admin), "")
	st.Expect(t, s.send(200, "GET", fmt.Sprintf("/projects/%d", id), "").Get("tasks.#.name").Raw, `["Design"]`)
}

/* End File */
