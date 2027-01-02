//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
)

const (
	projectUuid     = "4e0f8a52-8b0c-4f0e-9a55-0d6d3a1f7b10"
	noSuchProject   = `{"code":"not_found","error":"Project not found."}`
	projectArchived = `{"code":"project_archived","error":"This project is archived. Restore it first."}`
)

// projectsTest is a business with a client and three tasks. Design and Admin go on every new project.
type projectsTest struct {
	*roleTest
	acme    models.Contact
	design  uint
	admin   uint // Not billable
	writing uint // Not on a new project
}

//
// newProjectsTest stores the business. The owner has a rate of 110.00.
//
func newProjectsTest(t *testing.T) *projectsTest {
	s := &projectsTest{roleTest: newRoleTest(t)}
	s.setOwnerRate(11000)
	s.acme = s.contact(models.Contact{Name: "Acme Studio"})
	s.design = s.addTask(`{"name":"Design","is_default":true,"default_rate_cents":9000}`)
	s.admin = s.addTask(`{"name":"Admin","is_default":true,"billable_by_default":false}`)
	s.writing = s.addTask(`{"name":"Writing","default_rate_cents":7000}`)

	return s
}

//
// setOwnerRate stores the default rate of the owner.
//
func (s *projectsTest) setOwnerRate(cents int64) {
	st.Assert(s.t, s.db.New().Model(&models.AccountMember{}).Where("account_id = 33 AND user_id = ?", s.owner.Id).UpdateColumn("default_rate_cents", cents).Error, nil)
}

//
// send calls the API as the owner, checks the status, and returns the reply. The path comes after the business.
//
func (s *projectsTest) send(status int, method string, path string, body string) gjson.Result {
	s.t.Helper()
	w := s.call(s.owner, method, "/33"+path, body)

	if w.Code != status {
		s.t.Errorf("%s %s with %s answers %d: %s", method, path, body, w.Code, w.Body.String())
	}

	return gjson.Parse(w.Body.String())
}

//
// add creates a project for Acme through the API and returns its id. The fields come after the client and the name.
//
func (s *projectsTest) add(name string, fields string) uint {
	s.t.Helper()
	body := fmt.Sprintf(`{"client_id":%d,"name":"%s"%s}`, s.acme.Id, name, fields)

	return uint(s.send(201, "POST", "/projects", body).Get("id").Uint())
}

//
// track stores an hour of the admin. The change, which can be nil, is made before it is stored.
//
func (s *projectsTest) track(projectId uint, taskId uint, change func(e *models.TimeEntry)) models.TimeEntry {
	entry := test.GetRandomTimeEntry(33, s.roleTest.admin.Id, projectId, taskId)
	entry.Seconds, entry.RoundedSeconds = 3600, 3600

	if change != nil {
		change(&entry)
	}

	st.Assert(s.t, s.db.New().Create(&entry).Error, nil)

	return entry
}

//
// names reads a list of projects and returns the names, in the order of the reply.
//
func (s *projectsTest) names(query string) string {
	s.t.Helper()
	names := []string{}

	for _, row := range s.send(200, "GET", "/projects?"+query, "").Array() {
		names = append(names, row.Get("name").String())
	}

	return strings.Join(names, ", ")
}

//
// moments returns the two moments at the end of a project object, which no test can know before.
//
func moments(reply gjson.Result) string {
	return `"created_at":` + reply.Get("created_at").Raw + `,"updated_at":` + reply.Get("updated_at").Raw + "}"
}

//
// TestCreateProject01 - a client and a name are enough. The reply is the whole object, and GET gives the same.
//
func TestCreateProject01(t *testing.T) {
	s := newProjectsTest(t)
	reply := s.send(201, "POST", "/projects", fmt.Sprintf(`{"client_id":%d,"name":" Website refresh "}`, s.acme.Id))

	want := fmt.Sprintf(`{"id":%d,"client":{"id":%d,"name":"Acme Studio"},"name":"Website refresh","code":"","notes":"","starts_on":"","ends_on":"",`+
		`"type":"time_materials","bill_by":"project","rate_cents":11000,"fee_cents":0,"fee_schedule":"single",`+
		`"budget_by":"none","budget_seconds":0,"budget_cents":0,"budget_is_monthly":false,"budget_includes_non_billable":true,`+
		`"budget_includes_expenses":false,"budget_alert_enabled":false,"budget_alert_percent":80,`+
		`"tasks":[{"task_id":%d,"name":"Admin","billable":false,"rate_cents":0,"budget_seconds":null,"budget_cents":null,"is_active":true,"has_time":false},`+
		`{"task_id":%d,"name":"Design","billable":true,"rate_cents":9000,"budget_seconds":null,"budget_cents":null,"is_active":true,"has_time":false}],`+
		`"removed_tasks":[],"members":[],"active_task_count":2,"usage":{"time_entries":0,"invoiced_entries":0,"invoices":0},"budget":null,`+
		`"archived_at":null,"created_by":{"id":%d,"name":"Olive Owner"},"client_uuid":null,`,
		reply.Get("id").Uint(), s.acme.Id, s.admin, s.design, s.owner.Id) + moments(reply)

	st.Expect(t, reply.Raw, want)
	st.Expect(t, strings.HasSuffix(reply.Get("created_at").String(), "Z") && len(reply.Get("created_at").String()) == 20, true)
	st.Expect(t, s.send(200, "GET", fmt.Sprintf("/projects/%d", reply.Get("id").Uint()), "").Raw, want)
	st.Expect(t, s.stored(s.acme.Id).IsClient, true)
}

//
// TestCreateProject02 - what a project gets for the choices that were left out.
//
func TestCreateProject02(t *testing.T) {
	s := newProjectsTest(t)
	count := 0

	for fields, want := range map[string]string{
		`"rate_cents":0`:                          "time_materials project 0",
		`"rate_cents":500`:                        "time_materials project 500",
		`"bill_by":"task"`:                        "time_materials task 0",
		`"bill_by":"person","rate_cents":500`:     "time_materials person 500",
		`"type":"fixed_fee"`:                      "fixed_fee none 0",
		`"type":"fixed_fee","bill_by":"project"`:  "fixed_fee project 11000",
		`"type":"non_billable"`:                   "non_billable none 0",
		`"type":null,"bill_by":null,"tasks":null`: "time_materials project 11000",
	} {
		count++
		reply := s.send(200, "GET", fmt.Sprintf("/projects/%d", s.add(fmt.Sprint("Project ", count), ","+fields)), "")
		st.Expect(t, fmt.Sprint(reply.Get("type"), " ", reply.Get("bill_by"), " ", reply.Get("rate_cents")), want)
	}

	s.setOwnerRate(0)
	reply := s.send(200, "GET", fmt.Sprintf("/projects/%d", s.add("Without a rate", "")), "")
	st.Expect(t, reply.Get("bill_by").String(), "project")
	st.Expect(t, reply.Get("rate_cents").Raw, "0")
}

//
// TestCreateProject03 - a full body. The fields that only the server sets are ignored, a false is stored, and a repeat
// with the same client_uuid gives the same project.
//
func TestCreateProject03(t *testing.T) {
	s := newProjectsTest(t)
	body := fmt.Sprintf(`{"id":999,"account_id":34,"archived_at":"2027-01-04T18:20:11Z","created_by_id":1,
		"client_id":%d,"name":"Website refresh","code":" WEB ","notes":"Launch before the spring fair.","starts_on":"2027-01-11","ends_on":"2027-02-11",
		"type":"time_materials","bill_by":"project","rate_cents":11000,"fee_cents":700,"fee_schedule":"single",
		"budget_by":"project_fees","budget_seconds":144000,"budget_cents":900,"budget_is_monthly":true,"budget_includes_non_billable":false,
		"budget_includes_expenses":true,"budget_alert_enabled":true,"budget_alert_percent":100,
		"tasks":[{"task_id":%d,"billable":false,"rate_cents":1,"budget_seconds":0,"budget_cents":null},{"task_id":%d,"billable":null}],
		"members":[{"user_id":%d,"rate_cents":0,"budget_seconds":null},{"user_id":%d,"rate_cents":null,"budget_seconds":null}],
		"client_uuid":"%s"}`, s.acme.Id, s.writing, s.design, s.member.Id, s.owner.Id, projectUuid)

	reply := s.send(201, "POST", "/projects", body)
	st.Expect(t, reply.Raw, fmt.Sprintf(`{"id":%d,"client":{"id":%d,"name":"Acme Studio"},"name":"Website refresh","code":"WEB",`+
		`"notes":"Launch before the spring fair.","starts_on":"2027-01-11","ends_on":"2027-02-11",`+
		`"type":"time_materials","bill_by":"project","rate_cents":11000,"fee_cents":700,"fee_schedule":"single",`+
		`"budget_by":"project_fees","budget_seconds":144000,"budget_cents":900,"budget_is_monthly":true,"budget_includes_non_billable":false,`+
		`"budget_includes_expenses":true,"budget_alert_enabled":true,"budget_alert_percent":100,`+
		`"tasks":[{"task_id":%d,"name":"Design","billable":true,"rate_cents":9000,"budget_seconds":null,"budget_cents":null,"is_active":true,"has_time":false},`+
		`{"task_id":%d,"name":"Writing","billable":false,"rate_cents":1,"budget_seconds":0,"budget_cents":null,"is_active":true,"has_time":false}],`+
		`"removed_tasks":[],"members":[{"user_id":%d,"name":"Mia Member","rate_cents":0,"budget_seconds":null}],"active_task_count":2,`+
		`"usage":{"time_entries":0,"invoiced_entries":0,"invoices":0},"budget":null,"archived_at":null,`+
		`"created_by":{"id":%d,"name":"Olive Owner"},"client_uuid":"%s",`,
		reply.Get("id").Uint(), s.acme.Id, s.design, s.writing, s.member.Id, s.owner.Id, projectUuid)+moments(reply))
	st.Reject(t, reply.Get("id").Uint(), uint64(999))

	st.Expect(t, s.send(200, "POST", "/projects", body).Raw, reply.Raw)
	st.Expect(t, s.send(200, "POST", "/projects", `{"client_uuid":"`+projectUuid+`"}`).Raw, reply.Raw)
	st.Expect(t, s.names("status=all"), "Website refresh")
}

//
// TestCreateProject04 - each rule gives its message on its field, for a new project and for a changed one. Nothing is
// saved, and the contact stays a plain contact.
//
func TestCreateProject04(t *testing.T) {
	s := newProjectsTest(t)
	archivedAt := time.Now()
	gone := s.contact(models.Contact{Name: "Brightside", IsClient: true, ArchivedAt: &archivedAt})
	theirs := s.contact(models.Contact{AccountId: 34, Name: "Northwind"})
	old := s.addTask(`{"name":"Old"}`)
	st.Assert(t, s.db.ArchiveTask(33, old), nil)
	northwind := s.contact(models.Contact{Name: "Northwind"})
	id := uint(s.send(201, "POST", "/projects", fmt.Sprintf(`{"client_id":%d,"name":"Brand guide"}`, northwind.Id)).Get("id").Uint())
	before := s.send(200, "GET", fmt.Sprintf("/projects/%d", id), "").Raw

	rate, large := "The rate must be between 0 and 1,000,000.00.", "This budget is too large."
	date, needsRate := "Use a date such as 2027-03-02.", "A budget in money needs a rate. Choose where the rate comes from."
	onlyHours, expenses := "A non-billable project can only have a budget in hours.", "Only a budget in money for the whole project can include expenses."
	percent, list := "Use a percentage from 1 to 100.", "Pick at least one task."
	task := func(fields string) string { return fmt.Sprintf(`"tasks":[{"task_id":%d%s}]`, s.design, fields) }
	person := func(fields string) string {
		return fmt.Sprintf(`"members":[{"user_id":%d%s}]`, s.member.Id, fields)
	}

	// Each text replaces or adds fields of a body that is right. The problems are pairs of a field and its message.
	for _, row := range []struct {
		fields   string
		problems []string
	}{
		{`"client_id":null`, []string{"client_id", "Choose a client."}},
		{`"client_id":999999`, []string{"client_id", "Client not found."}},
		{fmt.Sprintf(`"client_id":%d`, theirs.Id), []string{"client_id", "Client not found."}},
		{fmt.Sprintf(`"client_id":%d`, gone.Id), []string{"client_id", "This client is archived. Restore it first."}},
		{`"name":"  "`, []string{"name", "Give the project a name."}},
		{`"name":"` + strings.Repeat("é", 101) + `"`, []string{"name", "This name is too long."}},
		{`"code":"` + strings.Repeat("é", 21) + `"`, []string{"code", "Use at most 20 characters."}},
		{`"notes":"` + strings.Repeat("é", 5001) + `"`, []string{"notes", "These notes are too long."}},
		{`"starts_on":"2027-02-30","ends_on":"soon"`, []string{"starts_on", date, "ends_on", date}},
		{`"starts_on":"2027-03-02","ends_on":"2027-03-01"`, []string{"ends_on", "The end date is before the start date."}},
		{`"type":"free"`, []string{"type", "Choose how this project is paid."}},
		{`"bill_by":"hour"`, []string{"bill_by", "Choose where the rate comes from."}},
		{`"budget_by":"project"`, []string{"budget_by", "Choose a kind of budget."}},
		{`"type":"non_billable","bill_by":"project"`, []string{"bill_by", "A non-billable project has no rates."}},
		{`"rate_cents":-1`, []string{"rate_cents", rate}},
		{`"rate_cents":100000001`, []string{"rate_cents", rate}},
		{`"fee_cents":-1`, []string{"fee_cents", "The fee is not a valid amount."}},
		{`"fee_cents":9000000000000000000`, []string{"fee_cents", "The fee is not a valid amount."}},
		{`"fee_schedule":"monthly"`, []string{"fee_schedule", "Only a single fee is possible."}},
		{`"type":"non_billable","bill_by":"none","budget_by":"project_fees","budget_cents":1`, []string{"budget_by", onlyHours}},
		{`"type":"non_billable","bill_by":"none","budget_by":"task_fees"`, []string{"budget_by", onlyHours}},
		{`"bill_by":"none","budget_by":"project_fees","budget_cents":1`, []string{"budget_by", needsRate}},
		{`"bill_by":"none","budget_by":"task_fees"`, []string{"budget_by", needsRate}},
		{`"budget_by":"project_hours"`, []string{"budget_seconds", "Type how many hours the budget is."}},
		{`"budget_by":"project_fees"`, []string{"budget_cents", "Type how much the budget is."}},
		{`"budget_by":"project_fees","type":"fixed_fee"`, []string{"budget_cents", "Type how much the budget is."}},
		{`"budget_by":"project_fees","fee_cents":100`, []string{"budget_cents", "Type how much the budget is."}},
		{`"budget_seconds":360000001`, []string{"budget_seconds", large}},
		{`"budget_seconds":-1`, []string{"budget_seconds", large}},
		{`"budget_cents":9000000000000000000`, []string{"budget_cents", large}},
		{`"budget_includes_expenses":true`, []string{"budget_includes_expenses", expenses}},
		{`"budget_includes_expenses":true,"budget_by":"task_fees"`, []string{"budget_includes_expenses", expenses}},
		{`"budget_alert_percent":0`, []string{"budget_alert_percent", percent}},
		{`"budget_alert_percent":101`, []string{"budget_alert_percent", percent}},
		{`"tasks":[]`, []string{"tasks", list}},
		{`"tasks":[` + strings.Repeat(`{"task_id":1},`, 200) + `{"task_id":1}]`, []string{"tasks", "A project can have 200 tasks at most."}},
		{`"tasks":[{"task_id":999999},{}]`, []string{"tasks.0.task_id", "Task not found.", "tasks.1.task_id", "Task not found."}},
		{fmt.Sprintf(`"tasks":[{"task_id":%d}]`, old), []string{"tasks.0.task_id", "This task is archived. Restore it first."}},
		{fmt.Sprintf(`"tasks":[{"task_id":%d},{"task_id":%d}]`, s.design, s.design), []string{"tasks.1.task_id", "This task is in the list twice."}},
		{task(`,"rate_cents":100000001`), []string{"tasks.0.rate_cents", rate}},
		{task(`,"budget_seconds":360000001,"budget_cents":-1`), []string{"tasks.0.budget_seconds", large, "tasks.0.budget_cents", large}},
		{`"members":[{"user_id":999999,"rate_cents":1}]`, []string{"members.0.user_id", "Person not found."}},
		{person(`,"rate_cents":-1,"budget_seconds":-1`), []string{"members.0.rate_cents", rate, "members.0.budget_seconds", large}},
		{fmt.Sprintf(`"members":[{"user_id":%d},{"user_id":%d}]`, s.owner.Id, s.owner.Id), []string{"members.1.user_id", "This person is in the list twice."}},
		{`"name":"","type":"free","tasks":[]`, []string{"name", "Give the project a name.", "type", "Choose how this project is paid.", "tasks", list}},
	} {
		fields := map[string]interface{}{"client_id": s.acme.Id, "name": "Website", "type": "time_materials", "bill_by": "project", "budget_by": "none"}
		st.Assert(t, json.Unmarshal([]byte("{"+row.fields+"}"), &fields), nil)

		// Large numbers would become decimals on their way through the map.
		for name, value := range gjson.Parse("{" + row.fields + "}").Map() {
			fields[name] = json.RawMessage(value.Raw)
		}

		body, err := json.Marshal(fields)
		st.Assert(t, err, nil)
		problems := map[string]string{}

		for key := 0; key < len(row.problems); key += 2 {
			problems[row.problems[key]] = row.problems[key+1]
		}

		want, _ := json.Marshal(map[string]interface{}{"code": "validation_failed", "errors": problems})

		for _, route := range []string{"POST /projects", fmt.Sprintf("PUT /projects/%d", id)} {
			parts := strings.Split(route, " ")

			if reply := s.send(400, parts[0], parts[1], string(body)); reply.Raw != string(want) {
				t.Errorf("%s with %.200s\n got %s\nwant %s", route, row.fields, reply.Raw, want)
			}
		}
	}

	st.Expect(t, s.names("status=all"), "Brand guide")
	st.Expect(t, s.send(200, "GET", fmt.Sprintf("/projects/%d", id), "").Raw, before)
	st.Expect(t, s.stored(s.acme.Id).IsClient, false)
}

//
// TestCreateProject05 - what is just allowed: the limits, a date alone, no budget amount for a fixed fee, and a name
// that another client uses. The same name for the same client is refused.
//
func TestCreateProject05(t *testing.T) {
	s := newProjectsTest(t)
	s.add(strings.Repeat("é", 100), `,"code":"`+strings.Repeat("é", 20)+`","notes":"`+strings.Repeat("é", 5000)+`"`)
	s.add("Limits", `,"rate_cents":100000000,"budget_seconds":360000000,"budget_alert_percent":1,"starts_on":"2027-03-02","ends_on":"2027-03-02"`)
	s.add("Fee", `,"type":"fixed_fee","bill_by":"task","fee_cents":1,"budget_by":"project_fees"`)
	s.add("Ends", `,"ends_on":"2027-03-02"`)
	s.add("Hours", `,"type":"non_billable","budget_by":"project_hours","budget_seconds":1`)
	s.add("Website", "")

	taken := `{"code":"validation_failed","errors":{"name":"This client already has an active project with this name."}}`
	st.Expect(t, s.send(400, "POST", "/projects", fmt.Sprintf(`{"client_id":%d,"name":"WEBSITE"}`, s.acme.Id)).Raw, taken)
	other := s.contact(models.Contact{Name: "Northwind"})
	s.send(201, "POST", "/projects", fmt.Sprintf(`{"client_id":%d,"name":"WEBSITE"}`, other.Id))

	st.Expect(t, s.send(400, "POST", "/projects", `{"client_id":"x"}`).Get("code").String(), "invalid_json")
	st.Expect(t, s.send(400, "POST", "/projects", ``).Get("code").String(), "invalid_json")
}

//
// TestUpdateProject01 - a project that is read and sent back stays the same, with its removed task, its archived task
// and the person who left.
//
func TestUpdateProject01(t *testing.T) {
	s := newProjectsTest(t)
	id := s.add("Website", fmt.Sprintf(`,"code":"WEB","budget_includes_non_billable":false,"client_uuid":"%s",
		"tasks":[{"task_id":%d,"budget_seconds":0},{"task_id":%d},{"task_id":%d}],"members":[{"user_id":%d,"rate_cents":0}]`,
		projectUuid, s.design, s.writing, s.admin, s.member.Id))
	path := fmt.Sprintf("/projects/%d", id)
	s.track(id, s.writing, nil)
	s.send(200, "PUT", path+"/tasks", fmt.Sprintf(`{"tasks":[{"task_id":%d,"budget_seconds":0},{"task_id":%d}]}`, s.design, s.admin))
	st.Assert(t, s.db.ArchiveTask(33, s.admin), nil)
	st.Assert(t, s.db.ArchiveMember(33, s.member.Id), nil)
	st.Assert(t, s.db.New().Model(&models.Project{}).Where("id = ?", id).UpdateColumn("updated_at", time.Now().Add(-time.Hour)).Error, nil)

	before := s.send(200, "GET", path, "")
	st.Expect(t, before.Get("removed_tasks").Raw, fmt.Sprintf(`[{"task_id":%d,"name":"Writing"}]`, s.writing))
	st.Expect(t, before.Get("tasks.#(name==Admin).is_active").Raw, "false")
	st.Expect(t, before.Get("tasks.#(name==Design).budget_seconds").Raw, "0")
	st.Expect(t, before.Get("active_task_count").Raw, "1")
	st.Expect(t, before.Get("usage").Raw, `{"time_entries":1,"invoiced_entries":0,"invoices":0}`)
	st.Expect(t, before.Get("members.0.name").String(), "Mia Member")

	body := strings.Replace(before.Raw, "{", fmt.Sprintf(`{"client_id":%d,`, s.acme.Id), 1)
	st.Expect(t, s.send(200, "PUT", path, body).Raw, before.Raw)
}

//
// TestUpdateProject02 - five fields must be there, and what else is left out is emptied. The two lists stay when they
// are left out, and are replaced when they are sent.
//
func TestUpdateProject02(t *testing.T) {
	s := newProjectsTest(t)
	id := s.add("Website", fmt.Sprintf(`,"code":"WEB","notes":"N","starts_on":"2027-01-11","fee_cents":5,"budget_seconds":6,"budget_is_monthly":true,
		"budget_includes_non_billable":false,"budget_alert_enabled":true,"budget_alert_percent":50,"members":[{"user_id":%d,"rate_cents":0}]`, s.member.Id))
	path := fmt.Sprintf("/projects/%d", id)
	before := s.send(200, "GET", path, "")

	st.Expect(t, s.send(400, "PUT", path, `{}`).Raw, `{"code":"validation_failed","errors":{"bill_by":"Choose where the rate comes from.",`+
		`"budget_by":"Choose a kind of budget.","client_id":"Choose a client.","name":"Give the project a name.","type":"Choose how this project is paid."}}`)

	least := fmt.Sprintf(`"client_id":%d,"name":"Website","type":"time_materials","bill_by":"project","budget_by":"none"`, s.acme.Id)
	after := s.send(200, "PUT", path, "{"+least+"}")
	st.Expect(t, after.Get("tasks").Raw, before.Get("tasks").Raw)
	st.Expect(t, after.Get("members").Raw, before.Get("members").Raw)

	for field, value := range map[string]string{
		"code": `""`, "notes": `""`, "starts_on": `""`, "rate_cents": "0", "fee_cents": "0", "fee_schedule": `"single"`, "budget_seconds": "0",
		"budget_is_monthly": "false", "budget_includes_non_billable": "true", "budget_alert_enabled": "false", "budget_alert_percent": "80",
	} {
		st.Expect(t, after.Get(field).Raw, value)
	}

	st.Expect(t, s.send(400, "PUT", path, "{"+least+`,"tasks":[]}`).Get("errors.tasks").String(), "Pick at least one task.")
	st.Expect(t, s.send(200, "PUT", path, "{"+least+`,"members":[]}`).Get("members").Raw, "[]")

	after = s.send(200, "PUT", path, fmt.Sprintf(`{%s,"tasks":[{"task_id":%d}],"members":[{"user_id":%d,"budget_seconds":5}]}`, least, s.writing, s.owner.Id))
	st.Expect(t, after.Get("tasks.#.name").Raw, `["Writing"]`)
	st.Expect(t, after.Get("members").Raw, fmt.Sprintf(`[{"user_id":%d,"name":"Olive Owner","rate_cents":null,"budget_seconds":5}]`, s.owner.Id))
}

//
// TestUpdateProject03 - what is invoiced keeps its client and stays billable. The details say what there is.
//
func TestUpdateProject03(t *testing.T) {
	s := newProjectsTest(t)
	id := s.add("Website", "")
	path := fmt.Sprintf("/projects/%d", id)
	s.track(id, s.design, nil)
	s.track(id, s.design, func(e *models.TimeEntry) { e.InvoiceId = 8 })
	other := s.contact(models.Contact{Name: "Northwind"})

	body := func(clientId uint, kind string) string {
		return fmt.Sprintf(`{"client_id":%d,"name":"Website","type":"%s","bill_by":"none","budget_by":"none"}`, clientId, kind)
	}
	details := `"details":{"invoiced_entries":1,"invoices":0,"time_entries":2}`

	st.Expect(t, s.send(409, "PUT", path, body(other.Id, "time_materials")).Raw,
		`{"code":"has_invoices",`+details+`,"error":"This project has invoices, so its client cannot change."}`)
	st.Expect(t, s.send(409, "PUT", path, body(s.acme.Id, "non_billable")).Raw,
		`{"code":"has_invoices",`+details+`,"error":"This project has invoices, so it cannot become non-billable."}`)
	st.Expect(t, s.send(200, "PUT", path, body(s.acme.Id, "fixed_fee")).Get("type").String(), "fixed_fee")
	st.Expect(t, s.stored(other.Id).IsClient, false)
}

//
// TestUpdateProjectTasks01 - the two lists have an address of their own, and must be in the body there.
//
func TestUpdateProjectTasks01(t *testing.T) {
	s := newProjectsTest(t)
	path := fmt.Sprintf("/projects/%d", s.add("Website", ""))

	reply := s.send(200, "PUT", path+"/tasks", fmt.Sprintf(`{"tasks":[{"task_id":%d}]}`, s.writing))
	st.Expect(t, reply.Get("tasks.#.name").Raw, `["Writing"]`)
	st.Expect(t, reply.Get("name").String(), "Website")
	reply = s.send(200, "PUT", path+"/members", fmt.Sprintf(`{"members":[{"user_id":%d,"rate_cents":9000}]}`, s.member.Id))
	st.Expect(t, reply.Get("members").Raw, fmt.Sprintf(`[{"user_id":%d,"name":"Mia Member","rate_cents":9000,"budget_seconds":null}]`, s.member.Id))
	st.Expect(t, reply.Get("tasks.#.name").Raw, `["Writing"]`)
	st.Expect(t, s.send(200, "PUT", path+"/members", `{"members":[]}`).Get("members").Raw, "[]")

	for body, want := range map[string]string{
		"PUT /tasks {}":                                 `{"code":"validation_failed","errors":{"tasks":"The tasks field is required."}}`,
		`PUT /tasks {"tasks":null}`:                     `{"code":"validation_failed","errors":{"tasks":"The tasks field is required."}}`,
		`PUT /tasks {"tasks":[]}`:                       `{"code":"validation_failed","errors":{"tasks":"Pick at least one task."}}`,
		"PUT /members {}":                               `{"code":"validation_failed","errors":{"members":"The members field is required."}}`,
		`PUT /members {"members":[{"user_id":999999}]}`: `{"code":"validation_failed","errors":{"members.0.user_id":"Person not found."}}`,
	} {
		parts := strings.SplitN(body, " ", 3)
		st.Expect(t, s.send(400, parts[0], path+parts[1], parts[2]).Raw, want)
	}
}

//
// TestArchiveProject01 - archive and restore answer with the project, also the second time. In between every change is
// refused, before the body is checked.
//
func TestArchiveProject01(t *testing.T) {
	s := newProjectsTest(t)
	id := s.add("Website", "")
	path := fmt.Sprintf("/projects/%d", id)

	timer := s.track(id, s.design, func(e *models.TimeEntry) {
		now := time.Now()
		e.Date, e.TimerStartedAt = "2027-03-02", &now
	})
	timers := fmt.Sprintf(`"details":{"timers":[{"time_entry_id":%d,"user":{"id":%d,"name":"Adam Admin"},"date":"2027-03-02"}]}`, timer.Id, s.roleTest.admin.Id)
	st.Expect(t, s.send(409, "POST", path+"/archive", "").Raw, `{"code":"timer_running",`+timers+`,"error":"A timer is running on this project. Stop it first."}`)
	st.Expect(t, s.send(409, "PUT", path+"/tasks", fmt.Sprintf(`{"tasks":[{"task_id":%d}]}`, s.admin)).Raw,
		`{"code":"timer_running",`+timers+`,"error":"A timer is running on Design. Stop it first."}`)
	st.Assert(t, s.db.New().Model(&timer).UpdateColumn("timer_started_at", nil).Error, nil)

	archived := s.send(200, "POST", path+"/archive", "")
	moment, err := time.Parse("2006-01-02T15:04:05Z", archived.Get("archived_at").String())
	st.Expect(t, err, nil)
	st.Expect(t, time.Since(moment) < time.Minute, true)
	st.Expect(t, s.send(200, "POST", path+"/archive", "{}").Raw, archived.Raw)
	st.Expect(t, s.send(200, "GET", path, "").Raw, archived.Raw)

	for address, body := range map[string]string{"": "{}", "/tasks": `{"tasks":[]}`, "/members": `{"members":[]}`} {
		st.Expect(t, s.send(409, "PUT", path+address, body).Raw, projectArchived)
	}

	// The client can go now, and then the project cannot come back.
	s.send(200, "POST", fmt.Sprintf("/contacts/%d/archive", s.acme.Id), "")
	refused := `{"code":"client_archived","error":"Restore the client Acme Studio first."}`
	st.Expect(t, s.send(409, "POST", path+"/restore", "").Raw, refused)
	st.Expect(t, s.send(409, "POST", path+"/duplicate", "").Raw, refused)
	s.send(200, "POST", fmt.Sprintf("/contacts/%d/restore", s.acme.Id), "")

	second := s.add("website", "")
	st.Expect(t, s.send(409, "POST", path+"/restore", "").Raw,
		`{"code":"duplicate","error":"This client already has an active project with this name. Rename it first."}`)
	s.send(204, "DELETE", fmt.Sprintf("/projects/%d", second), "")

	restored := s.send(200, "POST", path+"/restore", "")
	st.Expect(t, restored.Get("archived_at").Raw, "null")
	st.Expect(t, s.send(200, "POST", path+"/restore", "").Raw, restored.Raw)
}

//
// TestDuplicateProject01 - the body and each of its fields can be left out. A repeat with the same client_uuid answers
// 200.
//
func TestDuplicateProject01(t *testing.T) {
	s := newProjectsTest(t)
	id := s.add("Website", `,"code":"WEB","starts_on":"2027-01-11"`)
	path := fmt.Sprintf("/projects/%d/duplicate", id)
	s.track(id, s.design, nil)

	w := s.call(s.roleTest.admin, "POST", "/33"+path, "")
	copied := gjson.Parse(w.Body.String())
	st.Expect(t, w.Code, 201)
	st.Expect(t, copied.Get("name").String(), "Website (copy)")
	st.Expect(t, copied.Get("code").String(), "WEB")
	st.Expect(t, copied.Get("starts_on").Raw, `""`)
	st.Expect(t, copied.Get("usage.time_entries").Raw, "0")
	st.Expect(t, copied.Get("created_by.name").String(), "Adam Admin")
	st.Expect(t, copied.Get("tasks.#.name").Raw, `["Admin","Design"]`)

	st.Expect(t, s.send(201, "POST", path, " {} ").Get("name").String(), "Website (copy 2)")
	st.Expect(t, s.send(201, "POST", path, `{"name":" "}`).Get("name").String(), "Website (copy 3)")

	other := s.contact(models.Contact{Name: "Northwind"})
	body := fmt.Sprintf(`{"name":"Website 2028","client_id":%d,"client_uuid":"%s"}`, other.Id, projectUuid)
	copied = s.send(201, "POST", path, body)
	st.Expect(t, copied.Get("name").String(), "Website 2028")
	st.Expect(t, copied.Get("client.name").String(), "Northwind")
	st.Expect(t, s.send(200, "POST", path, body).Raw, copied.Raw)

	st.Expect(t, s.send(400, "POST", path, `{"name":`).Get("code").String(), "invalid_json")
	st.Expect(t, s.send(400, "POST", path, `{"client_id":999999,"client_uuid":"x"}`).Raw,
		`{"code":"validation_failed","errors":{"client_id":"Client not found.","client_uuid":"The client_uuid field must be a UUID."}}`)
}

//
// TestDeleteProject01 - a project with time stays, and one without is gone.
//
func TestDeleteProject01(t *testing.T) {
	s := newProjectsTest(t)
	id := s.add("Website", "")
	path := fmt.Sprintf("/projects/%d", id)
	entry := s.track(id, s.design, nil)

	st.Expect(t, s.send(409, "DELETE", path, "").Raw, `{"code":"in_use","details":{"invoices":0,"time_entries":1},`+
		`"error":"This project has tracked time or invoices, so it can only be archived."}`)
	st.Assert(t, s.db.New().Delete(&entry).Error, nil)
	st.Expect(t, s.send(204, "DELETE", path, "").Raw, "")
	st.Expect(t, s.send(404, "DELETE", path, "").Raw, noSuchProject)
	st.Expect(t, s.send(200, "GET", "/projects?status=all", "").Raw, "[]")
}

//
// TestGetProjects01 - the fields of a row, the headers, and the month of the business when the client sends no day.
//
func TestGetProjects01(t *testing.T) {
	s := newProjectsTest(t)
	id := s.add("Website refresh", `,"code":"WEB","starts_on":"2027-01-11","budget_by":"project_hours","budget_seconds":144000`)
	s.track(id, s.design, func(e *models.TimeEntry) { e.Date = "2020-02-29" })
	account, err := s.db.GetAccountById(33)
	st.Assert(t, err, nil)
	s.track(id, s.design, func(e *models.TimeEntry) {
		e.Date, e.RoundedSeconds = day.Of(time.Now(), account.BusinessLocation()), 900
	})

	w := s.call(s.roleTest.admin, "GET", "/33/projects?today=2020-02-01", "")
	rows := gjson.Parse(w.Body.String())
	st.Expect(t, w.Code, 200)
	st.Expect(t, rows.Raw, fmt.Sprintf(`[{"id":%d,"client":{"id":%d,"name":"Acme Studio"},"name":"Website refresh","code":"WEB","starts_on":"2027-01-11","ends_on":"",`+
		`"type":"time_materials","bill_by":"project","rate_cents":11000,"fee_cents":0,"budget_by":"project_hours","budget_seconds":144000,"budget_cents":0,`+
		`"budget_is_monthly":false,"active_task_count":2,"month_seconds":3600,"unbilled_cents":0,"budget":null,"archived_at":null,`, id, s.acme.Id)+moments(rows.Get("0"))+"]")
	st.Expect(t, w.Header().Get("X-Last-Page"), "true")
	st.Expect(t, w.Header().Get("X-Limit"), "100")
	st.Expect(t, w.Header().Get("X-No-Limit-Count"), "1")

	st.Expect(t, s.send(200, "GET", "/projects", "").Get("0.month_seconds").Raw, "900")
}

//
// TestGetProjects02 - filters, search, order and pages. Two clients have the same name, and the projects of each stay
// together.
//
func TestGetProjects02(t *testing.T) {
	s := newProjectsTest(t)
	kim := s.contact(models.Contact{FirstName: "kim", LastName: "Reed"})
	second := s.contact(models.Contact{Name: "Acme Studio"})

	add := func(clientId uint, name string, fields string) uint {
		return uint(s.send(201, "POST", "/projects", fmt.Sprintf(`{"client_id":%d,"name":"%s"%s}`, clientId, name, fields)).Get("id").Uint())
	}

	add(s.acme.Id, "website", `,"code":"WEB_1"`)
	add(kim.Id, "Brand guide", `,"type":"fixed_fee"`)
	add(second.Id, "Audit", `,"code":"100%"`)
	add(s.acme.Id, "Blog", `,"type":"non_billable"`)
	old := add(kim.Id, "Archive", "")
	s.send(200, "POST", fmt.Sprintf("/projects/%d/archive", old), "")

	st.Assert(t, s.db.New().Exec("UPDATE projects SET created_at = datetime('2027-01-01', '-' || id || ' days'), updated_at = datetime('2027-01-01', '-' || id || ' days')").Error, nil)

	for query, names := range map[string]string{
		"":                               "Blog, website, Audit, Brand guide",
		"sort=desc":                      "Brand guide, website, Blog, Audit",
		"status=active&order=name":       "Audit, Blog, Brand guide, website",
		"order=name&sort=desc":           "website, Brand guide, Blog, Audit",
		"order=id":                       "website, Brand guide, Audit, Blog",
		"order=created_at":               "Blog, Audit, Brand guide, website",
		"order=updated_at&sort=desc":     "website, Brand guide, Audit, Blog",
		"status=archived":                "Archive",
		"status=all&order=name":          "Archive, Audit, Blog, Brand guide, website",
		"type=fixed_fee":                 "Brand guide",
		"type=non_billable":              "Blog",
		"type=time_materials&status=all": "website, Audit, Archive",
		"search=WEB":                     "website",
		"search=b_1":                     "website",
		"search=0%25":                    "Audit",
		"search=%25":                     "Audit",
		"search=acme":                    "Blog, website, Audit",
		"search=reed":                    "Brand guide",
		"search=kim+reed&status=all":     "Archive, Brand guide",
		"search=nothing":                 "",
		"search=acme&type=non_billable":  "Blog",
		"limit=2":                        "Blog, website",
		"limit=2&page=2":                 "Audit, Brand guide",
		"client_id=999999":               "",
		fmt.Sprint("client_id=", kim.Id): "Brand guide",
		fmt.Sprint("client_id=", kim.Id, ",", second.Id): "Audit, Brand guide",
	} {
		if found := s.names(query); found != names {
			t.Errorf("%s gives %q and not %q", query, found, names)
		}
	}

	w := s.call(s.owner, "GET", "/33/projects?limit=1&page=2&search=acme", "")
	st.Expect(t, w.Header().Get("X-No-Limit-Count"), "3")
	st.Expect(t, w.Header().Get("X-Last-Page"), "false")
	st.Expect(t, w.Header().Get("X-Offset"), "1")
}

//
// TestGetProjects03 - a wrong parameter is an error and is not ignored.
//
func TestGetProjects03(t *testing.T) {
	s := newProjectsTest(t)
	clientIds := "The client_id parameter must be one id, or several separated by commas."

	for query, message := range map[string]string{
		"status=open":      "The status parameter must be one of: active, archived, all.",
		"type=free":        "The type parameter must be one of: time_materials, fixed_fee, non_billable.",
		"client_id=acme":   clientIds,
		"client_id=1,":     clientIds,
		"client_id=-1":     clientIds,
		"today=2027-02-30": "The today parameter must be a date such as 2027-03-02.",
		"order=code":       "The order parameter must be one of: client, created_at, id, name, updated_at.",
		"sort=up":          "The sort parameter must be asc or desc.",
	} {
		reply := s.send(400, "GET", "/projects?"+query, "")
		st.Expect(t, reply.Raw, fmt.Sprintf(`{"code":"invalid_parameter","error":"%s"}`, message))
	}
}

//
// TestGetProjects04 - updated_since finds a project whose task list changed, and one that was archived.
//
func TestGetProjects04(t *testing.T) {
	s := newProjectsTest(t)
	first, second := s.add("First", ""), s.add("Second", "")
	s.add("Third", "")
	st.Assert(t, s.db.New().Exec("UPDATE projects SET updated_at = ?", time.Now().Add(-time.Hour)).Error, nil)
	query := "order=name&status=all&updated_since=" + time.Now().Add(-time.Minute).UTC().Format(time.RFC3339)
	st.Expect(t, s.names(query), "")

	s.send(200, "PUT", fmt.Sprintf("/projects/%d/tasks", first), fmt.Sprintf(`{"tasks":[{"task_id":%d}]}`, s.writing))
	s.send(200, "POST", fmt.Sprintf("/projects/%d/archive", second), "")
	st.Expect(t, s.names(query), "First, Second")
}

//
// TestGetProjects05 - projects with the same name for different clients keep their order over the pages.
//
func TestGetProjects05(t *testing.T) {
	s := newProjectsTest(t)
	ids, found := []string{}, []string{}

	for range 6 {
		client := s.contact(models.Contact{Name: "Northwind"})
		reply := s.send(201, "POST", "/projects", fmt.Sprintf(`{"client_id":%d,"name":"Website"}`, client.Id))
		ids = append(ids, reply.Get("id").Raw)
	}

	for page := 1; page <= 3; page++ {
		for _, row := range s.send(200, "GET", fmt.Sprintf("/projects?order=name&sort=desc&limit=2&page=%d", page), "").Array() {
			found = append(found, row.Get("id").Raw)
		}
	}

	st.Expect(t, found, ids)
}

//
// TestProjectAccess01 - a project of another business does not exist here, whatever the body is, and it does not
// change. Its client, its tasks and its people cannot be used either.
//
func TestProjectAccess01(t *testing.T) {
	s := newProjectsTest(t)
	stranger := s.login("Sue", "Stranger", "sue@northwind.example")
	s.business(34, stranger)
	theirClient := s.contact(models.Contact{AccountId: 34, Name: "Northwind"})
	theirTask := test.GetRandomTask(34)
	st.Assert(t, s.db.New().Create(&theirTask).Error, nil)
	body := fmt.Sprintf(`{"client_id":%d,"name":"Theirs","tasks":[{"task_id":%d}]}`, theirClient.Id, theirTask.Id)
	w := s.call(stranger, "POST", "/34/projects", body)
	st.Assert(t, w.Code, 201)
	theirs := gjson.Parse(w.Body.String())
	path := fmt.Sprintf("/projects/%d", theirs.Get("id").Uint())

	for _, route := range []string{"GET ", "PUT ", "DELETE ", "PUT /tasks", "PUT /members", "POST /archive", "POST /restore", "POST /duplicate"} {
		parts := strings.Split(route, " ")
		st.Expect(t, s.send(404, parts[0], path+parts[1], "{").Raw, noSuchProject)
	}

	st.Expect(t, s.names("status=all"), "")
	st.Expect(t, s.names(fmt.Sprint("client_id=", theirClient.Id)), "")
	st.Expect(t, s.call(stranger, "GET", "/34"+path, "").Body.String(), theirs.Raw)

	reply := s.send(400, "POST", "/projects", fmt.Sprintf(`{"client_id":%d,"name":"Mine","tasks":[{"task_id":%d}],"members":[{"user_id":%d,"rate_cents":1}]}`,
		theirClient.Id, theirTask.Id, stranger.Id))
	st.Expect(t, reply.Raw, `{"code":"validation_failed","errors":{"client_id":"Client not found.","members.0.user_id":"Person not found.","tasks.0.task_id":"Task not found."}}`)
}

/* End File */
