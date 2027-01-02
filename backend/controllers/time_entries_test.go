//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"fmt"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/models"
)

const (
	timeUuid    = "0b0f6f0e-6f0a-4f7e-9a51-3f1d2c7b8e10"
	noSuchTime  = `{"code":"not_found","error":"Time entry not found."}`
	onlyOwnTime = `{"code":"forbidden","error":"You can only see and change your own time."}`
)

// timeTest is a business with one project, Website refresh, at 95.00 an hour.
type timeTest struct {
	*projectsTest
	project uint
}

//
// newTimeTest stores the business. Its project has the tasks Design and Admin.
//
func newTimeTest(t *testing.T) *timeTest {
	s := &timeTest{projectsTest: newProjectsTest(t)}
	s.project = s.add("Website refresh", `,"code":"WEB-01","rate_cents":9500`)

	return s
}

//
// adminTask returns the task Admin, which nobody pays for.
//
func (s *timeTest) adminTask() uint {
	return s.projectsTest.admin
}

//
// ask calls the API as somebody, checks the status, and returns the reply. The path comes after the business.
//
func (s *timeTest) ask(user models.User, status int, method string, path string, body string) gjson.Result {
	s.t.Helper()
	w := s.call(user, method, "/33"+path, body)

	if w.Code != status {
		s.t.Errorf("%s %s with %s answers %d to %s: %s", method, path, body, w.Code, user.FirstName, w.Body.String())
	}

	return gjson.Parse(w.Body.String())
}

//
// body returns an hour and a half of Design on the project. The fields come last, so they replace the ones before.
//
func (s *timeTest) body(fields string) string {
	return fmt.Sprintf(`{"project_id":%d,"task_id":%d,"date":"2027-03-02","seconds":5400,"notes":"Home page"%s}`, s.project, s.design, fields)
}

//
// record adds time through the API and returns its id.
//
func (s *timeTest) record(user models.User, fields string) uint {
	s.t.Helper()

	return uint(s.ask(user, 201, "POST", "/time-entries", s.body(fields)).Get("id").Uint())
}

//
// change writes columns of an entry as a later part of the app will, such as the one that makes invoices.
//
func (s *timeTest) change(id uint, columns map[string]interface{}) {
	st.Assert(s.t, s.db.New().Model(&models.TimeEntry{}).Where("id = ?", id).Updates(columns).Error, nil)
}

//
// row reads an entry from the database, also a deleted one.
//
func (s *timeTest) row(id uint) models.TimeEntry {
	entry := models.TimeEntry{}
	st.Assert(s.t, s.db.New().Unscoped().First(&entry, id).Error, nil)

	return entry
}

//
// close sets the last day that is closed.
//
func (s *timeTest) close(date day.Day) {
	settings, err := s.db.GetTimeSettings(33)
	st.Assert(s.t, err, nil)
	settings.LockDate = date
	st.Assert(s.t, s.db.New().Save(&settings).Error, nil)
}

//
// ids reads a list of time and returns the ids, in the order of the reply.
//
func (s *timeTest) ids(user models.User, query string) []uint {
	s.t.Helper()
	ids := []uint{}

	for _, row := range s.ask(user, 200, "GET", "/time-entries?"+query, "").Array() {
		ids = append(ids, uint(row.Get("id").Uint()))
	}

	return ids
}

//
// entryPath returns the address of an entry.
//
func entryPath(id uint) string {
	return fmt.Sprintf("/time-entries/%d", id)
}

//
// TestCreateTimeEntry01 - the whole object, as the create, the read and the list give it.
//
func TestCreateTimeEntry01(t *testing.T) {
	s := newTimeTest(t)
	reply := s.ask(s.owner, 201, "POST", "/time-entries", s.body(`,"notes":" Home page,\nsecond round ","client_uuid":"`+timeUuid+`",
		"external":{"service":"github.com","id":"482","group_id":"hilltop/site","permalink":"https://github.com/hilltop/site/issues/482"},
		"id":999,"account_id":34,"billable":false,"rate_cents":1,"cost_rate_cents":1,"invoice_id":31,"rounded_seconds":1,"timer_started_at":"2027-03-02T09:00:00Z"`))

	want := fmt.Sprintf(`{"id":%d,"client_uuid":"%s","date":"2027-03-02","user":{"id":%d,"name":"Olive Owner"},"client":{"id":%d,"name":"Acme Studio"},`+
		`"project":{"id":%d,"name":"Website refresh","code":"WEB-01"},"task":{"id":%d,"name":"Design"},"seconds":5400,"hours":1.5,"rounded_seconds":5400,`+
		`"notes":"Home page,\nsecond round","is_running":false,"timer_started_at":null,"running_seconds":0,"stopped_at_limit":false,"started_at":null,"ended_at":null,`+
		`"billable":true,"rate_cents":9500,"rate_source":"project","amount_cents":14250,"is_billed":false,"invoice":null,"approval_status":"unsubmitted",`+
		`"is_locked":false,"lock_code":null,"locked_reason":null,"edit_level":"all",`+
		`"external":{"service":"github.com","id":"482","group_id":"hilltop/site","permalink":"https://github.com/hilltop/site/issues/482"},`+
		`"created_at":"%s","updated_at":"%s","deleted_at":null}`,
		reply.Get("id").Uint(), timeUuid, s.owner.Id, s.acme.Id, s.project, s.design, reply.Get("created_at"), reply.Get("updated_at"))

	st.Expect(t, reply.Raw, want)
	st.Expect(t, s.send(200, "GET", entryPath(uint(reply.Get("id").Uint())), "").Raw, want)
	st.Expect(t, s.send(200, "GET", "/time-entries", "").Raw, "["+want+"]")

	// The moments are in UTC and keep every digit.
	entry := s.row(uint(reply.Get("id").Uint()))
	st.Expect(t, reply.Get("updated_at").String(), entry.UpdatedAt.UTC().Format(time.RFC3339Nano))
	st.Expect(t, strings.HasSuffix(reply.Get("created_at").String(), "Z"), true)
}

//
// TestCreateTimeEntry02 - the least that a body can have. Time on a task that nobody pays for has no rate.
//
func TestCreateTimeEntry02(t *testing.T) {
	s := newTimeTest(t)
	reply := s.ask(s.owner, 201, "POST", "/time-entries", fmt.Sprintf(`{"project_id":%d,"task_id":%d,"date":"2027-03-02","seconds":0}`, s.project, s.admin))

	for field, want := range map[string]string{"notes": `""`, "external": "null", "client_uuid": "null", "seconds": "0", "hours": "0", "billable": "false",
		"rate_cents": "0", "rate_source": `"non_billable"`, "amount_cents": "0"} {
		st.Expect(t, reply.Get(field).Raw, want)
	}
}

//
// TestCreateTimeEntry03 - a repeat answers 200 with the first entry, whatever else is in the body.
//
func TestCreateTimeEntry03(t *testing.T) {
	s := newTimeTest(t)
	first := s.ask(s.member, 201, "POST", "/time-entries", s.body(`,"client_uuid":"`+timeUuid+`"`))
	again := s.ask(s.member, 200, "POST", "/time-entries", s.body(`,"seconds":60,"notes":"Other","client_uuid":"`+strings.ToUpper(timeUuid)+`"`))
	st.Expect(t, again.Raw, first.Raw)

	// An owner may see everybody's time, so the repeat helps them too. A member learns nothing.
	other := s.login("Max", "Member", "max@hilltopstudio.example")
	s.join(33, other, models.RoleMember)
	st.Expect(t, s.ask(s.owner, 200, "POST", "/time-entries", s.body(`,"client_uuid":"`+timeUuid+`"`)).Get("id").Uint(), first.Get("id").Uint())
	st.Expect(t, s.ask(other, 409, "POST", "/time-entries", s.body(`,"client_uuid":"`+timeUuid+`"`)).Raw,
		`{"code":"client_uuid_in_use","error":"This client_uuid is already in use."}`)

	// It was deleted since, and the client must hear that instead of making it again.
	s.ask(s.member, 204, "DELETE", entryPath(uint(first.Get("id").Uint())), "")
	gone := s.ask(s.member, 200, "POST", "/time-entries", s.body(`,"client_uuid":"`+timeUuid+`"`))
	st.Expect(t, gone.Get("deleted_at").Type, gjson.String)
	st.Expect(t, gone.Get("edit_level").String(), "none")
	st.Expect(t, len(s.ids(s.owner, "user_id=all&include_deleted=true")), 1)
}

//
// TestCreateTimeEntry04 - twenty copies of one request at once make one row, with one 201.
//
func TestCreateTimeEntry04(t *testing.T) {
	s := newTimeTest(t)
	codes, group := [20]int{}, sync.WaitGroup{}

	for number := range codes {
		group.Go(func() {
			codes[number] = s.call(s.owner, "POST", "/33/time-entries", s.body(`,"client_uuid":"`+timeUuid+`"`)).Code
		})
	}

	group.Wait()
	counts := map[int]int{}

	for _, code := range codes {
		counts[code]++
	}

	st.Expect(t, counts, map[int]int{201: 1, 200: 19})
	st.Expect(t, len(s.ids(s.owner, "")), 1)
}

//
// TestCreateTimeEntry05 - each wrong value has its sentence, and nothing is stored.
//
func TestCreateTimeEntry05(t *testing.T) {
	s := newTimeTest(t)
	archived := s.login("Ava", "Archived", "ava@hilltopstudio.example")
	member := s.join(33, archived, models.RoleMember)
	st.Assert(t, s.db.New().Model(&member).Update("archived_at", time.Now()).Error, nil)

	for fields, want := range map[string]string{
		`,"project_id":null`:          `"project_id":"Choose a project."`,
		`,"project_id":0`:             `"project_id":"Choose a project."`,
		`,"project_id":999999`:        `"project_id":"Project not found."`,
		`,"task_id":null`:             `"task_id":"Choose a task."`,
		`,"task_id":0`:                `"task_id":"Choose a task."`,
		`,"task_id":999999`:           `"task_id":"Task not found."`,
		`,"date":null`:                `"date":"The date field is required."`,
		`,"date":""`:                  `"date":"The date field is required."`,
		`,"date":" "`:                 `"date":"The date field is required."`,
		`,"date":"2027-02-30"`:        `"date":"Use a date such as 2027-03-02."`,
		`,"date":"3/2/2027"`:          `"date":"Use a date such as 2027-03-02."`,
		`,"seconds":null`:             `"seconds":"The seconds field is required."`,
		`,"seconds":86401`:            `"seconds":"A day has 24 hours."`,
		`,"seconds":-1`:               `"seconds":"Time cannot be less than zero."`,
		`,"client_uuid":"nonsense"`:   `"client_uuid":"The client_uuid field must be a UUID."`,
		`,"user_id":999999`:           `"user_id":"That person is not in this business."`,
		`,"seconds":-1,"date":null`:   `"date":"The date field is required.","seconds":"Time cannot be less than zero."`,
		`,"project_id":0,"task_id":0`: `"project_id":"Choose a project.","task_id":"Choose a task."`,
		`,"external":{"permalink":"javascript:alert(1)"}`:       `"external":"The link must start with https:// or http://."`,
		`,"external":{"id":"` + strings.Repeat("a", 201) + `"}`: `"external":"The outside item is too long."`,
		`,"notes":"` + strings.Repeat("é", 2001) + `"`:          `"notes":"Notes can have up to 2,000 characters."`,
		fmt.Sprintf(`,"user_id":%d`, archived.Id):               `"user_id":"That person is not in this business."`,
	} {
		reply := s.ask(s.owner, 400, "POST", "/time-entries", s.body(fields))
		st.Expect(t, reply.Get("code").String(), "validation_failed")
		st.Expect(t, reply.Get("errors").Raw, "{"+want+"}")
	}

	for _, fields := range []string{`,"seconds":1.5`, `,"seconds":"1h 30m"`, `,"project_id":-1`, `,"external":"x"`} {
		st.Expect(t, s.ask(s.owner, 400, "POST", "/time-entries", s.body(fields)).Get("code").String(), "invalid_json")
	}

	st.Expect(t, s.ids(s.owner, "user_id=all&include_deleted=true"), []uint{})

	// The last values that are still fine.
	s.record(s.owner, `,"seconds":86400`)
	s.record(s.owner, `,"seconds":0,"notes":" `+strings.Repeat("é", 2000)+` "`)
	s.record(s.owner, `,"date":"1999-12-31"`)
	s.record(s.owner, `,"date":"2050-01-01"`)
}

//
// TestCreateTimeEntry06 - a project, a task and a person of another business are refused, and so is time on something
// that is archived or on a task that the project does not have.
//
func TestCreateTimeEntry06(t *testing.T) {
	s := newTimeTest(t)
	sue := s.login("Sue", "Strange", "sue@other.example")
	s.business(34, sue)
	task := models.Task{AccountId: 34, Name: "Design", BillableByDefault: true}
	_, err := s.db.CreateTask(&task)
	st.Assert(t, err, nil)
	contact := s.contact(models.Contact{AccountId: 34, Name: "Theirs"})
	theirs := models.ProjectDraft{Project: models.Project{AccountId: 34, ContactId: contact.Id, Name: "Theirs", Type: "time_materials", BillBy: "none",
		BudgetBy: "none", BudgetAlertPercent: 80, FeeSchedule: "single"}, Tasks: []models.ProjectTaskInput{{TaskId: task.Id}}}
	_, err = s.db.CreateProject(&theirs)
	st.Assert(t, err, nil)

	for fields, want := range map[string]string{
		fmt.Sprintf(`,"project_id":%d`, theirs.Project.Id): `{"project_id":"Project not found."}`,
		fmt.Sprintf(`,"task_id":%d`, task.Id):              `{"task_id":"Task not found."}`,
		fmt.Sprintf(`,"user_id":%d`, sue.Id):               `{"user_id":"That person is not in this business."}`,
	} {
		st.Expect(t, s.ask(s.owner, 400, "POST", "/time-entries", s.body(fields)).Get("errors").Raw, want)
	}

	// Writing was never on the project, and Admin is removed from it.
	entry := s.record(s.owner, "")
	s.send(200, "PUT", fmt.Sprintf("/projects/%d/tasks", s.project), fmt.Sprintf(`{"tasks":[{"task_id":%d}]}`, s.design))
	other := s.add("Brand guide", "")

	refused := func(status int, code string, fields string) {
		t.Helper()
		st.Expect(t, s.ask(s.owner, status, "POST", "/time-entries", s.body(fields)).Get("code").String(), code)
		st.Expect(t, s.ask(s.owner, status, "PUT", entryPath(entry), s.body(fields)).Get("code").String(), code)
	}

	refused(422, "task_not_on_project", fmt.Sprintf(`,"task_id":%d`, s.writing))
	refused(422, "task_not_on_project", fmt.Sprintf(`,"task_id":%d`, s.adminTask()))

	s.send(200, "POST", fmt.Sprintf("/projects/%d/archive", other), "")
	refused(409, "project_archived", fmt.Sprintf(`,"project_id":%d`, other))

	s.send(200, "PUT", fmt.Sprintf("/projects/%d/tasks", s.project), fmt.Sprintf(`{"tasks":[{"task_id":%d},{"task_id":%d}]}`, s.design, s.writing))
	s.send(200, "POST", fmt.Sprintf("/tasks/%d/archive", s.writing), "")
	refused(409, "task_archived", fmt.Sprintf(`,"task_id":%d`, s.writing))

	st.Expect(t, s.ids(s.owner, "user_id=all"), []uint{entry})
	st.Expect(t, s.row(entry).TaskId, s.design)
}

//
// TestCreateTimeEntry07 - an owner and an admin can add time for somebody else, who then gets their own rate.
//
func TestCreateTimeEntry07(t *testing.T) {
	s := newTimeTest(t)
	s.setRates(s.member, 6000, 2000)
	byPerson := s.add("By person", `,"bill_by":"person"`)

	for _, user := range []models.User{s.owner, s.roleTest.admin} {
		reply := s.ask(user, 201, "POST", "/time-entries", s.body(fmt.Sprintf(`,"project_id":%d,"user_id":%d`, byPerson, s.member.Id)))
		st.Expect(t, reply.Get("user.name").String(), "Mia Member")
		st.Expect(t, reply.Get("rate_cents").Int(), int64(6000))
		st.Expect(t, reply.Get("rate_source").String(), "member")
		st.Expect(t, s.row(uint(reply.Get("id").Uint())).CostRateCents, int64(2000))
	}
}

//
// TestUpdateTimeEntry01 - every field that can change does, and the ones that cannot are ignored.
//
func TestUpdateTimeEntry01(t *testing.T) {
	s := newTimeTest(t)
	other := s.add("Brand guide", `,"rate_cents":12000`)
	id := s.record(s.owner, `,"external":{"id":"1"}`)
	before := s.row(id)

	reply := s.ask(s.owner, 200, "PUT", entryPath(id), fmt.Sprintf(`{"project_id":%d,"task_id":%d,"date":"2027-03-05","seconds":7200,"notes":" Second round ",
		"external":{"service":"github.com","id":"2","group_id":"","permalink":""},
		"id":999,"account_id":34,"user_id":%d,"rate_cents":1,"billable":false,"invoice_id":31,"client_uuid":"%s","approval_status":"approved","billed_manually":true}`,
		other, s.design, s.member.Id, timeUuid))

	for field, want := range map[string]string{"id": fmt.Sprint(id), "project.name": `"Brand guide"`, "task.name": `"Design"`, "date": `"2027-03-05"`, "seconds": "7200",
		"rounded_seconds": "7200", "notes": `"Second round"`, "external": `{"service":"github.com","id":"2","group_id":"","permalink":""}`, "user.name": `"Olive Owner"`,
		"rate_cents": "12000", "billable": "true", "amount_cents": "24000", "client_uuid": "null", "is_locked": "false", "is_billed": "false"} {
		st.Expect(t, reply.Get(field).Raw, want)
	}

	after := s.row(id)
	st.Expect(t, after.AccountId, uint(33))
	st.Expect(t, after.UserId, s.owner.Id)
	st.Expect(t, after.InvoiceId, uint(0))
	st.Expect(t, after.CreatedAt, before.CreatedAt)
	st.Expect(t, after.UpdatedAt.After(before.UpdatedAt), true)
}

//
// TestUpdateTimeEntry02 - a field that is missing is an error and wipes nothing. Only the outside item can be left out,
// and a null takes it off.
//
func TestUpdateTimeEntry02(t *testing.T) {
	s := newTimeTest(t)
	id := s.record(s.owner, `,"external":{"id":"1"}`)
	before := s.row(id)

	for name, message := range map[string]string{"project_id": "Choose a project.", "task_id": "Choose a task.", "date": "The date field is required.",
		"seconds": "The seconds field is required.", "notes": "The notes field is required."} {
		reply := s.ask(s.owner, 400, "PUT", entryPath(id), s.body(`,"`+name+`":null`))
		st.Expect(t, reply.Get("errors").Raw, `{"`+name+`":"`+message+`"}`)
	}

	st.Expect(t, len(s.ask(s.owner, 400, "PUT", entryPath(id), "{}").Get("errors").Map()), 5)
	s.ask(s.owner, 400, "PUT", entryPath(id), s.body(`,"external":{"permalink":"ftp://x"}`))
	st.Expect(t, s.row(id), before)

	st.Expect(t, s.ask(s.owner, 200, "PUT", entryPath(id), s.body(`,"notes":""`)).Get("external.id").String(), "1")
	st.Expect(t, s.row(id).Notes, "")
	st.Expect(t, s.ask(s.owner, 200, "PUT", entryPath(id), s.body(`,"external":null`)).Get("external").Raw, "null")
	st.Expect(t, s.row(id).ExternalId, "")
}

//
// TestUpdateTimeEntry03 - a client with an old copy gets the entry as it is now and changes nothing. With the text of the
// last reply it may save.
//
func TestUpdateTimeEntry03(t *testing.T) {
	s := newTimeTest(t)
	first := s.ask(s.member, 201, "POST", "/time-entries", s.body(""))
	id := uint(first.Get("id").Uint())

	based := func(reply gjson.Result, fields string) string {
		return s.body(fields + `,"base_updated_at":` + reply.Get("updated_at").Raw)
	}

	second := s.ask(s.member, 200, "PUT", entryPath(id), based(first, `,"notes":"Phone"`))

	for user, money := range map[*models.User]string{&s.member: "null", &s.owner: "9500"} {
		stale := s.ask(*user, 409, "PUT", entryPath(id), based(first, `,"notes":"Laptop"`))
		st.Expect(t, stale.Get("code").String(), "changed_elsewhere")
		st.Expect(t, stale.Get("error").String(), "This entry was changed somewhere else.")
		st.Expect(t, stale.Get("details.entry.notes").String(), "Phone")
		st.Expect(t, stale.Get("details.entry.rate_cents").Raw, money)
		st.Expect(t, stale.Get("details.entry").Raw, s.ask(*user, 200, "GET", entryPath(id), "").Raw)
	}

	st.Expect(t, s.row(id).Notes, "Phone")
	s.ask(s.member, 200, "PUT", entryPath(id), based(second, `,"notes":"Laptop"`))

	// Another zone is the same moment, and a second less is not.
	now := s.row(id).UpdatedAt
	s.ask(s.member, 409, "PUT", entryPath(id), s.body(`,"base_updated_at":"`+now.Truncate(time.Second).UTC().Format(time.RFC3339Nano)+`"`))
	s.ask(s.member, 200, "PUT", entryPath(id), s.body(`,"base_updated_at":"`+now.In(time.FixedZone("", -9000)).Format(time.RFC3339Nano)+`"`))

	// Without it, the last one wins.
	s.ask(s.member, 200, "PUT", entryPath(id), s.body(`,"notes":"Anything"`))
	s.ask(s.member, 400, "PUT", entryPath(id), s.body(`,"base_updated_at":"yesterday"`))
}

//
// TestUpdateTimeEntry04 - a new rate of the project leaves old time alone when only its notes change. Another task
// takes the rate of now.
//
func TestUpdateTimeEntry04(t *testing.T) {
	s := newTimeTest(t)
	id := s.record(s.owner, "")
	s.send(200, "PUT", fmt.Sprintf("/projects/%d", s.project), fmt.Sprintf(`{"client_id":%d,"name":"Website refresh","type":"time_materials","bill_by":"task","budget_by":"none"}`, s.acme.Id))

	st.Expect(t, s.ask(s.owner, 200, "PUT", entryPath(id), s.body(`,"notes":"Fixed"`)).Get("rate_cents").Int(), int64(9500))
	moved := s.ask(s.owner, 200, "PUT", entryPath(id), s.body(fmt.Sprintf(`,"task_id":%d`, s.adminTask())))
	st.Expect(t, moved.Get("rate_source").String(), "non_billable")
	back := s.ask(s.owner, 200, "PUT", entryPath(id), s.body(""))
	st.Expect(t, back.Get("rate_source").String(), "task")
	st.Expect(t, back.Get("rate_cents").Int(), int64(9000))
}

//
// TestTimeEntryLock01 - each reason for a lock, as owner, as admin and as member: the three fields, and what a change,
// a move and a delete answer.
//
func TestTimeEntryLock01(t *testing.T) {
	archive := func(path string) func(s *timeTest, id uint) {
		return func(s *timeTest, id uint) {
			s.send(200, "POST", fmt.Sprintf(path, map[bool]uint{true: s.project, false: s.design}[strings.Contains(path, "projects")]), "")
		}
	}

	write := func(column string, value interface{}) func(s *timeTest, id uint) {
		return func(s *timeTest, id uint) { s.change(id, map[string]interface{}{column: value}) }
	}

	for _, row := range []struct {
		lock    func(s *timeTest, id uint)
		code    string
		reason  string
		manager string // What an owner or an admin may still do
	}{
		{write("invoice_id", 31), "invoiced", "This time has been invoiced.", "none"},
		{write("billed_manually", true), "billed_by_hand", "This time is marked as billed.", "limited"},
		{write("approval_status", "approved"), "approved", "This time has been approved.", "limited"},
		{func(s *timeTest, id uint) { s.close("2027-03-02") }, "closed_period", "Time up to Mar 2, 2027 is closed.", "limited"},
		{archive("/projects/%d/archive"), "project_archived", "Website refresh is archived.", "limited"},
		{archive("/tasks/%d/archive"), "task_archived", "Design is archived.", "limited"},
	} {
		s := newTimeTest(t)
		other := s.add("Brand guide", "")
		id := s.record(s.member, "")
		row.lock(s, id)
		locked := s.row(id)

		for _, user := range []models.User{s.member, s.roleTest.admin, s.owner} {
			level, sentence := row.manager, row.reason

			if user.Id == s.member.Id {
				level = "none"
			} else if row.code == "invoiced" {
				sentence += " Take it off the invoice to change it."
			}

			refused := fmt.Sprintf(`{"code":"locked","details":{"lock_code":"%s"},"error":"%s"}`, row.code, sentence)
			reply := s.ask(user, 200, "GET", entryPath(id), "")
			st.Expect(t, fmt.Sprint(reply.Get("is_locked"), " ", reply.Get("lock_code"), " ", reply.Get("locked_reason"), " ", reply.Get("edit_level")),
				fmt.Sprint("true ", row.code, " ", row.reason, " ", level))

			// A move is refused to everybody, and so are changes together with it.
			for _, fields := range []string{fmt.Sprintf(`,"project_id":%d`, other), fmt.Sprintf(`,"task_id":%d`, s.adminTask()), `,"date":"2027-03-09"`, `,"notes":"x","date":"2027-03-01"`} {
				st.Expect(t, s.ask(user, 409, "PUT", entryPath(id), s.body(fields)).Raw, refused)
			}

			st.Expect(t, s.row(id), locked)

			if level == "none" {
				st.Expect(t, s.ask(user, 409, "PUT", entryPath(id), s.body(`,"notes":"Changed"`)).Raw, refused)
				st.Expect(t, s.ask(user, 409, "PUT", entryPath(id), s.body("")).Raw, refused)
				st.Expect(t, s.ask(user, 409, "DELETE", entryPath(id), "").Raw, refused)
				st.Expect(t, s.row(id), locked)
				continue
			}

			changed := s.ask(user, 200, "PUT", entryPath(id), s.body(fmt.Sprintf(`,"notes":"By %s","seconds":60,"external":{"id":"7"}`, user.FirstName)))
			st.Expect(t, changed.Get("notes").String(), "By "+user.FirstName)
			st.Expect(t, changed.Get("seconds").Int(), int64(60))
			st.Expect(t, changed.Get("external.id").String(), "7")
			st.Expect(t, changed.Get("rate_cents").Int(), int64(9500))
			locked = s.row(id)
		}

		if row.manager == "limited" {
			s.ask(s.owner, 204, "DELETE", entryPath(id), "")
			st.Expect(t, s.row(id).DeletedAt != nil, true)
		}
	}
}

//
// TestTimeEntryLock02 - a lock that nobody can pass is the answer also to an old copy. With one that leaves something
// open, the old copy comes first: what looks like a move can be the day before somebody else changed it.
//
func TestTimeEntryLock02(t *testing.T) {
	s := newTimeTest(t)
	first := s.ask(s.owner, 201, "POST", "/time-entries", s.body(""))
	id, old := uint(first.Get("id").Uint()), `,"base_updated_at":`+first.Get("updated_at").Raw

	s.change(id, map[string]interface{}{"billed_manually": true, "date": "2027-03-04"})
	st.Expect(t, s.ask(s.owner, 409, "PUT", entryPath(id), s.body(old)).Get("code").String(), "changed_elsewhere")

	s.change(id, map[string]interface{}{"invoice_id": 31})
	st.Expect(t, s.ask(s.owner, 409, "PUT", entryPath(id), s.body(old)).Get("code").String(), "locked")
}

//
// TestTimeEntryLock03 - nobody can add time to a closed day or move it there. The day after is open.
//
func TestTimeEntryLock03(t *testing.T) {
	s := newTimeTest(t)
	s.close("2027-02-28")
	closed := `{"code":"locked","details":{"lock_code":"closed_period"},"error":"Time up to Feb 28, 2027 is closed. Move the lock date to add time there."}`

	for _, user := range []models.User{s.owner, s.roleTest.admin, s.member} {
		id := s.record(user, `,"date":"2027-03-01"`)

		for _, date := range []string{"2027-02-28", "2026-12-31"} {
			st.Expect(t, s.ask(user, 409, "POST", "/time-entries", s.body(`,"date":"`+date+`"`)).Raw, closed)
			st.Expect(t, s.ask(user, 409, "PUT", entryPath(id), s.body(`,"date":"`+date+`"`)).Raw, closed)
		}

		st.Expect(t, s.row(id).Date, day.Day("2027-03-01"))
	}
}

//
// TestTimeEntryLock04 - an invoice locks its own entries and nothing else, and handed-in time is not locked.
//
func TestTimeEntryLock04(t *testing.T) {
	s := newTimeTest(t)
	s.change(s.record(s.member, ""), map[string]interface{}{"invoice_id": 31})
	id := s.record(s.member, "")
	s.change(id, map[string]interface{}{"approval_status": "submitted"})

	reply := s.ask(s.member, 200, "PUT", entryPath(id), s.body(`,"notes":"Changed"`))
	st.Expect(t, reply.Get("approval_status").String(), "submitted")
	st.Expect(t, reply.Get("edit_level").String(), "all")
}

//
// TestDeleteTimeEntry01 - a deleted entry is gone from the list and the totals, and other devices hear of it.
//
func TestDeleteTimeEntry01(t *testing.T) {
	s := newTimeTest(t)
	kept, id := s.record(s.owner, ""), s.record(s.owner, "")
	start := time.Now()
	s.change(id, map[string]interface{}{"timer_started_at": start})
	before := s.row(id).UpdatedAt

	w := s.call(s.owner, "DELETE", "/33"+entryPath(id), "")
	st.Expect(t, w.Code, 204)
	st.Expect(t, w.Body.String(), "")

	st.Expect(t, s.ids(s.owner, ""), []uint{kept})
	st.Expect(t, s.send(200, "GET", "/time-totals?from=2027-03-02&to=2027-03-02", "").Get("total.entries").Int(), int64(1))
	st.Expect(t, s.ask(s.owner, 404, "GET", entryPath(id), "").Raw, noSuchTime)
	st.Expect(t, s.ask(s.owner, 404, "PUT", entryPath(id), s.body("")).Raw, noSuchTime)

	changes := s.send(200, "GET", "/time-entries?include_deleted=true&order=updated_at&sort=asc&updated_since="+url.QueryEscape(before.Add(time.Nanosecond).Format(time.RFC3339Nano)), "").Array()
	st.Assert(t, len(changes), 1)
	st.Expect(t, changes[0].Get("id").Uint(), uint64(id))
	st.Expect(t, changes[0].Get("deleted_at").Type, gjson.String)
	st.Expect(t, changes[0].Get("is_running").Bool(), false)
	st.Expect(t, changes[0].Get("timer_started_at").Raw, "null")
	st.Expect(t, changes[0].Get("running_seconds").Int(), int64(0))

	after := s.row(id)
	s.ask(s.owner, 204, "DELETE", entryPath(id), "")
	st.Expect(t, s.row(id), after)
	st.Expect(t, s.ask(s.owner, 404, "DELETE", "/time-entries/999999", "").Raw, noSuchTime)
}

//
// TestGetTimeEntries01 - each filter by itself, as owner with everybody's time.
//
func TestGetTimeEntries01(t *testing.T) {
	s := newTimeTest(t)
	other := s.add("Brand guide", "")
	lonely := s.contact(models.Contact{Name: "Lonely", IsClient: true})
	beta := s.contact(models.Contact{Name: "Beta"})
	third := uint(s.send(201, "POST", "/projects", fmt.Sprintf(`{"client_id":%d,"name":"Third"}`, beta.Id)).Get("id").Uint())

	plain := s.record(s.owner, `,"date":"2027-03-01","notes":"100% done"`)
	admin := s.record(s.roleTest.admin, fmt.Sprintf(`,"date":"2027-03-02","task_id":%d,"notes":"Call with the bank"`, s.adminTask()))
	member := s.record(s.member, fmt.Sprintf(`,"date":"2027-03-03","project_id":%d,"external":{"service":"github.com","id":"482"}`, other))
	invoiced := s.record(s.member, fmt.Sprintf(`,"date":"2027-03-04","project_id":%d,"external":{"service":"example.com","id":"482"}`, third))
	byHand := s.record(s.owner, `,"date":"2027-03-05"`)
	running := s.record(s.owner, `,"date":"2027-03-06"`)
	gone := s.record(s.owner, `,"date":"2027-03-07"`)

	s.change(invoiced, map[string]interface{}{"invoice_id": 31, "invoice_line_id": 7})
	s.change(byHand, map[string]interface{}{"billed_manually": true})
	s.change(running, map[string]interface{}{"timer_started_at": time.Now().Add(-90 * time.Second)})
	s.send(204, "DELETE", entryPath(gone), "")

	for query, want := range map[string][]uint{
		"":                                                {plain, admin, member, invoiced, byHand, running},
		"from=2027-03-05":                                 {byHand, running},
		"to=2027-03-02":                                   {plain, admin},
		"from=2027-03-02&to=2027-03-03":                   {admin, member},
		"from=2027-03-04&to=2027-03-04":                   {invoiced},
		fmt.Sprint("client_id=", s.acme.Id):               {plain, admin, member, byHand, running},
		fmt.Sprint("client_id=", lonely.Id):               {},
		fmt.Sprint("client_id=", beta.Id):                 {invoiced},
		fmt.Sprint("client_id=", beta.Id, ",", s.acme.Id): {plain, admin, member, invoiced, byHand, running},
		fmt.Sprint("project_id=", other):                  {member},
		fmt.Sprint("project_id=", other, ", ", third):     {member, invoiced},
		"project_id=999999":                               {},
		fmt.Sprint("task_id=", s.adminTask()):             {admin},
		"billable=false":                                  {admin},
		"billable=true":                                   {plain, member, invoiced, byHand, running},
		"invoiced=true":                                   {invoiced, byHand},
		"invoiced=false":                                  {plain, admin, member, running},
		"invoice_id=31":                                   {invoiced},
		"invoice_id=32":                                   {},
		"invoice_id=0":                                    {plain, admin, member, byHand, running},
		"invoice_line_id=7":                               {invoiced},
		"status=running":                                  {running},
		"status=stopped":                                  {plain, admin, member, invoiced, byHand},
		"status=all":                                      {plain, admin, member, invoiced, byHand, running},
		"external_id=482":                                 {member, invoiced},
		"external_service=github.com":                     {member},
		"external_service=github.com&external_id=1":       {},
		"include_deleted=true":                            {plain, admin, member, invoiced, byHand, running, gone},
		"include_deleted=false&from=2027-03-06":           {running},
		"search=BANK":                                     {admin},
		"search=100%25":                                   {plain},
		"search=%25":                                      {plain},
		"search=_":                                        {},
		"search=":                                         {plain, admin, member, invoiced, byHand, running},
	} {
		if found := s.ids(s.owner, "user_id=all&sort=asc&"+strings.ReplaceAll(query, " ", "%20")); fmt.Sprint(found) != fmt.Sprint(want) {
			t.Errorf("%s gives %v and not %v", query, found, want)
		}
	}

	seconds := s.send(200, "GET", entryPath(running), "")
	st.Expect(t, seconds.Get("is_running").Bool(), true)
	st.Expect(t, seconds.Get("seconds").Int(), int64(5400))
	st.Expect(t, seconds.Get("running_seconds").Int() >= 90 && seconds.Get("running_seconds").Int() < 120, true)
}

//
// TestGetTimeEntries02 - whose time the list has. Without a user_id it is the caller's own, also for an owner. Only an
// invoice has everybody's, and no invoice does not.
//
func TestGetTimeEntries02(t *testing.T) {
	s := newTimeTest(t)
	mine, theirs, admins := s.record(s.owner, ""), s.record(s.member, ""), s.record(s.roleTest.admin, "")

	for query, want := range map[string][]uint{
		"":                                  {mine},
		"user_id=all":                       {mine, theirs, admins},
		"invoice_id=0":                      {mine},
		"invoice_line_id=0":                 {mine},
		fmt.Sprint("user_id=", s.member.Id): {theirs},
		fmt.Sprint("user_id=", s.member.Id, ",", s.owner.Id): {mine, theirs},
		"user_id=999999": {},
	} {
		st.Expect(t, s.ids(s.owner, query), want)
	}

	s.change(mine, map[string]interface{}{"invoice_id": 31, "invoice_line_id": 7})
	s.change(theirs, map[string]interface{}{"invoice_id": 31, "invoice_line_id": 8})

	st.Expect(t, s.ids(s.roleTest.admin, "invoice_id=31"), []uint{mine, theirs})
	st.Expect(t, s.ids(s.roleTest.admin, "invoice_line_id=8"), []uint{theirs})
	st.Expect(t, s.ids(s.roleTest.admin, fmt.Sprint("invoice_id=31&user_id=", s.owner.Id)), []uint{mine})
	st.Expect(t, s.ids(s.roleTest.admin, ""), []uint{admins})
}

//
// TestGetTimeEntries03 - the order, the pages and their headers. Entries with the same value are in the order of their
// ids, whatever the direction.
//
func TestGetTimeEntries03(t *testing.T) {
	s := newTimeTest(t)
	a := s.record(s.owner, `,"date":"2027-03-01","seconds":100`)
	b := s.record(s.owner, `,"date":"2027-03-02","seconds":300`)
	c := s.record(s.owner, `,"date":"2027-03-02","seconds":200`)
	s.ask(s.owner, 200, "PUT", entryPath(a), s.body(`,"date":"2027-03-01","seconds":101`))

	for query, want := range map[string][]uint{
		"":                       {b, c, a},
		"sort=asc":               {a, b, c},
		"order=seconds":          {b, c, a},
		"order=seconds&sort=asc": {a, c, b},
		"order=created_at":       {c, b, a},
		"order=updated_at":       {a, c, b},
		"order=id":               {c, b, a},
		"order=id&sort=asc":      {a, b, c},
		"limit=2":                {b, c},
		"limit=2&page=2":         {a},
		"limit=2&page=3":         {},
	} {
		st.Expect(t, s.ids(s.owner, query), want)
	}

	w := s.call(s.owner, "GET", "/33/time-entries?limit=2", "")
	st.Expect(t, w.Header().Get("X-No-Limit-Count"), "3")
	st.Expect(t, w.Header().Get("X-Last-Page"), "false")
}

//
// TestGetTimeEntries04 - a wrong parameter is an error that names it, and never a list of the wrong rows.
//
func TestGetTimeEntries04(t *testing.T) {
	s := newTimeTest(t)

	for query, message := range map[string]string{
		"order=notes":                   "The order parameter must be one of: created_at, date, id, seconds, updated_at.",
		"sort=up":                       "The sort parameter must be asc or desc.",
		"from=2027-02-30":               "The from parameter must be a date such as 2027-03-02.",
		"to=tomorrow":                   "The to parameter must be a date such as 2027-03-02.",
		"from=2027-03-02&to=2027-03-01": "The to parameter must not be before the from parameter.",
		"user_id=me":                    "The user_id parameter must be one id, several separated by commas, or all.",
		"user_id=1,all":                 "The user_id parameter must be one id, several separated by commas, or all.",
		"client_id=x":                   "The client_id parameter must be one id, or several separated by commas.",
		"project_id=5,":                 "The project_id parameter must be one id, or several separated by commas.",
		"task_id=-1":                    "The task_id parameter must be one id, or several separated by commas.",
		"billable=yes":                  "The billable parameter must be one of: true, false.",
		"invoiced=1":                    "The invoiced parameter must be one of: true, false.",
		"include_deleted=x":             "The include_deleted parameter must be one of: true, false.",
		"status=active":                 "The status parameter must be one of: running, stopped, all.",
		"invoice_id=x":                  "The invoice_id parameter must be one id.",
		"invoice_line_id=1,2":           "The invoice_line_id parameter must be one id.",
		"page=0":                        "The page parameter must be a whole number, 1 or more.",
		"updated_since=yesterday":       "The updated_since parameter must be a moment with a time zone, such as 2027-03-02T17:04:05Z.",
	} {
		st.Expect(t, s.send(400, "GET", "/time-entries?"+query, "").Raw, `{"code":"invalid_parameter","error":"`+message+`"}`)
	}
}

//
// TestTimeEntryMember01 - a member reaches only their own time. What they may not ask for is a 403, and an entry of
// somebody else does not exist for them.
//
func TestTimeEntryMember01(t *testing.T) {
	s := newTimeTest(t)
	mine, theirs := s.record(s.member, ""), s.record(s.owner, `,"notes":"Secret"`)
	before := s.row(theirs)

	st.Expect(t, s.ids(s.member, ""), []uint{mine})
	st.Expect(t, s.ids(s.member, fmt.Sprint("user_id=", s.member.Id)), []uint{mine})
	st.Expect(t, s.ids(s.member, "include_deleted=true&search=Secret"), []uint{})

	for _, path := range []string{"/time-entries?", "/time-totals?from=2027-03-01&to=2027-03-07&"} {
		for _, query := range []string{"user_id=all", fmt.Sprint("user_id=", s.owner.Id), fmt.Sprint("user_id=", s.member.Id, ",", s.owner.Id), "user_id=999999"} {
			st.Expect(t, s.ask(s.member, 403, "GET", path+query, "").Raw, onlyOwnTime)
		}
	}

	for _, query := range []string{"invoice_id=31", "invoice_id=0", "invoice_line_id=7", "invoice_id=x", fmt.Sprint("invoice_id=31&user_id=", s.member.Id)} {
		st.Expect(t, s.ask(s.member, 403, "GET", "/time-entries?"+query, "").Raw, onlyOwnTime)
	}

	st.Expect(t, s.ask(s.member, 403, "POST", "/time-entries", s.body(fmt.Sprintf(`,"user_id":%d`, s.owner.Id))).Raw, onlyOwnTime)
	st.Expect(t, s.ask(s.member, 403, "POST", "/time-entries", s.body(`,"user_id":999999`)).Raw, onlyOwnTime)
	st.Expect(t, s.ask(s.member, 201, "POST", "/time-entries", s.body(fmt.Sprintf(`,"user_id":%d`, s.member.Id))).Get("user.id").Uint(), uint64(s.member.Id))

	st.Expect(t, s.ask(s.member, 404, "GET", entryPath(theirs), "").Raw, noSuchTime)
	st.Expect(t, s.ask(s.member, 404, "PUT", entryPath(theirs), s.body("")).Raw, noSuchTime)
	st.Expect(t, s.ask(s.member, 404, "PUT", entryPath(theirs), "{}").Raw, noSuchTime)
	st.Expect(t, s.ask(s.member, 404, "PUT", entryPath(theirs), s.body(`,"base_updated_at":"2027-01-01T00:00:00Z"`)).Raw, noSuchTime)
	st.Expect(t, s.ask(s.member, 404, "DELETE", entryPath(theirs), "").Raw, noSuchTime)
	st.Expect(t, s.row(theirs), before)
}

//
// TestTimeEntryMember02 - no reply of any of the endpoints has money or an invoice for a member. Their time is worth
// 142.50, at 95.00 an hour.
//
func TestTimeEntryMember02(t *testing.T) {
	s := newTimeTest(t)
	s.setRates(s.member, 12345, 6789)
	replies := []gjson.Result{s.ask(s.member, 201, "POST", "/time-entries", s.body(`,"client_uuid":"`+timeUuid+`"`))}
	id := uint(replies[0].Get("id").Uint())

	old := `,"base_updated_at":"2027-01-01T00:00:00Z"`
	replies = append(replies,
		s.ask(s.member, 200, "POST", "/time-entries", s.body(`,"client_uuid":"`+timeUuid+`"`)),
		s.ask(s.member, 200, "GET", entryPath(id), ""),
		s.ask(s.member, 200, "PUT", entryPath(id), s.body(`,"notes":"Changed"`)),
		s.ask(s.member, 409, "PUT", entryPath(id), s.body(old)).Get("details.entry"),
	)
	s.change(id, map[string]interface{}{"invoice_id": 31, "invoice_line_id": 7})
	replies = append(replies, s.ask(s.member, 200, "GET", "/time-entries", "").Get("0"), s.ask(s.member, 200, "GET", entryPath(id), ""))

	for _, reply := range replies {
		st.Expect(t, reply.Get("id").Uint(), uint64(id))

		for _, field := range []string{"rate_cents", "rate_source", "amount_cents", "invoice"} {
			st.Expect(t, reply.Get(field).Raw, "null")
		}
	}

	for _, groupBy := range []string{"day", "project", "task", "client", "person"} {
		totals := s.ask(s.member, 200, "GET", "/time-totals?from=2027-03-02&to=2027-03-02&group_by="+groupBy, "")
		st.Expect(t, totals.Get("groups.0.amount_cents").Raw, "null")
		st.Expect(t, totals.Get("total.amount_cents").Raw, "null")
		replies = append(replies, totals)
	}

	replies = append(replies, s.ask(s.member, 409, "PUT", entryPath(id), s.body("")), s.ask(s.member, 409, "DELETE", entryPath(id), ""))

	for _, reply := range replies {
		for _, secret := range []string{"cost", "9500", "14250", "12345", "6789", "31"} {
			if strings.Contains(withoutMoments(reply), secret) {
				t.Errorf("a member can read %s in %s", secret, reply.Raw)
			}
		}
	}

	// Nobody gets what an hour costs the business or the columns of the long timer.
	all := s.send(200, "GET", "/time-entries?user_id=all", "").Raw
	st.Expect(t, strings.Contains(all, "cost") || strings.Contains(all, "long_timer"), false)
}

//
// withoutMoments returns a reply without its moments and its uuid, because their digits can look like an amount.
//
func withoutMoments(reply gjson.Result) string {
	text := reply.Raw

	for _, field := range []string{"created_at", "updated_at", "client_uuid"} {
		if value := reply.Get(field).Raw; len(value) > 0 {
			text = strings.ReplaceAll(text, value, "")
		}
	}

	return text
}

//
// TestTimeEntryMember03 - somebody who lost their role of admin sees no money from then on.
//
func TestTimeEntryMember03(t *testing.T) {
	s := newTimeTest(t)
	id := s.record(s.roleTest.admin, "")
	st.Expect(t, s.ask(s.roleTest.admin, 200, "GET", entryPath(id), "").Get("rate_cents").Raw, "9500")
	st.Assert(t, s.db.New().Model(&models.AccountMember{}).Where("user_id = ?", s.roleTest.admin.Id).Update("role", "member").Error, nil)
	st.Expect(t, s.ask(s.roleTest.admin, 200, "GET", entryPath(id), "").Get("rate_cents").Raw, "null")
}

//
// TestTimeEntryOtherBusiness01 - the time of another business does not exist here, also for an owner of both.
//
func TestTimeEntryOtherBusiness01(t *testing.T) {
	s := newTimeTest(t)
	s.business(34, s.owner)
	id := s.record(s.owner, "")

	for method, body := range map[string]string{"GET": "", "PUT": s.body(""), "DELETE": ""} {
		w := s.call(s.owner, method, "/34"+entryPath(id), body)
		st.Expect(t, w.Code, 404)
		st.Expect(t, w.Body.String(), noSuchTime)
	}

	st.Expect(t, s.call(s.owner, "GET", "/34/time-entries?user_id=all&include_deleted=true", "").Body.String(), "[]")
	st.Expect(t, s.row(id).DeletedAt == nil, true)
}

//
// TestTimeEntryRounding01 - the exact time stays, and money is worked out with the rounded time.
//
func TestTimeEntryRounding01(t *testing.T) {
	for _, row := range []struct {
		mode    string
		rounded int64
		amount  int64
	}{
		{"none", 4000, 10556},
		{"nearest", 3600, 9500},
		{"up", 4500, 11875},
	} {
		s := newTimeTest(t)
		st.Assert(t, s.db.New().Create(&models.TimeSettings{AccountId: 33, RoundingMode: row.mode, RoundingMinutes: 15}).Error, nil)
		reply := s.ask(s.owner, 201, "POST", "/time-entries", s.body(`,"seconds":4000`))
		st.Expect(t, reply.Get("seconds").Int(), int64(4000))
		st.Expect(t, reply.Get("rounded_seconds").Int(), row.rounded)
		st.Expect(t, reply.Get("amount_cents").Int(), row.amount)

		totals := s.send(200, "GET", "/time-totals?from=2027-03-02&to=2027-03-02", "").Get("total")
		st.Expect(t, totals.Get("seconds").Int(), int64(4000))
		st.Expect(t, totals.Get("rounded_seconds").Int(), row.rounded)
		st.Expect(t, totals.Get("amount_cents").Int(), row.amount)
	}
}

//
// TestUpdateTimeEntry05 - a client whose reply was lost sends the same change again with its old base, and gets the
// entry and not a conflict.
//
func TestUpdateTimeEntry05(t *testing.T) {
	s := newTimeTest(t)
	first := s.ask(s.member, 201, "POST", "/time-entries", s.body(""))
	path := entryPath(uint(first.Get("id").Uint()))
	change := s.body(`,"notes":"Changed","base_updated_at":` + first.Get("updated_at").Raw)

	saved := s.ask(s.member, 200, "PUT", path, change)
	st.Expect(t, s.ask(s.member, 200, "PUT", path, change).Raw, saved.Raw)
}

//
// TestUpdateTimeEntry06 - an old copy can name a project that is gone by now. That is a change by somebody else and not
// a mistake of this person. On time that nobody may change, the lock is the answer.
//
func TestUpdateTimeEntry06(t *testing.T) {
	s := newTimeTest(t)
	first := s.ask(s.owner, 201, "POST", "/time-entries", s.body(""))
	id := uint(first.Get("id").Uint())
	gone := `,"project_id":999999`

	st.Expect(t, s.ask(s.owner, 409, "PUT", entryPath(id), s.body(gone+`,"base_updated_at":"2027-01-01T00:00:00Z"`)).Get("code").String(), "changed_elsewhere")
	st.Expect(t, s.ask(s.owner, 400, "PUT", entryPath(id), s.body(gone)).Get("errors").Raw, `{"project_id":"Project not found."}`)
	st.Expect(t, s.ask(s.owner, 400, "PUT", entryPath(id), s.body(`,"task_id":999999`)).Get("errors").Raw, `{"task_id":"Task not found."}`)

	s.change(id, map[string]interface{}{"invoice_id": 31})
	st.Expect(t, s.ask(s.owner, 409, "PUT", entryPath(id), s.body(gone)).Get("code").String(), "locked")
}

//
// TestUpdateTimeEntry07 - a change of the notes of a running entry loses no time, with the seconds that the client got.
//
func TestUpdateTimeEntry07(t *testing.T) {
	s := newTimerTest(t)
	entry := s.start(s.owner, "").Get("started")
	id := uint(entry.Get("id").Uint())
	s.now = s.now.Add(10 * time.Minute)

	reply := s.ask(s.owner, 200, "PUT", entryPath(id), s.body(`,"seconds":0,"notes":"Changed","base_updated_at":"`+entry.Get("updated_at").String()+`"`))
	st.Expect(t, reply.Get("notes").String(), "Changed")
	st.Expect(t, reply.Get("is_running").Bool(), true)
	st.Expect(t, reply.Get("timer_started_at").String(), "2027-03-02T18:10:00Z")
	st.Expect(t, reply.Get("running_seconds").Int(), int64(600))

	s.now = s.now.Add(10 * time.Minute)
	st.Expect(t, s.ask(s.owner, 200, "POST", "/timer/stop", "").Get("stopped.seconds").Int(), int64(1200))

	// Somebody stopped the timer elsewhere. The old copy would wipe the time of the run.
	late := s.ask(s.owner, 409, "PUT", entryPath(id), s.body(`,"seconds":0,"notes":"Late","base_updated_at":"`+reply.Get("updated_at").String()+`"`))
	st.Expect(t, late.Get("code").String(), "changed_elsewhere")
	st.Expect(t, late.Get("details.entry.seconds").Int(), int64(1200))
	st.Expect(t, s.row(id).Notes, "Changed")
}

//
// TestUpdateTimeEntry08 - the person sets the time so far to more and to less than what was counted, and the timer goes on.
//
func TestUpdateTimeEntry08(t *testing.T) {
	s := newTimerTest(t)
	id := uint(s.start(s.owner, "").Get("started.id").Uint())
	s.change(id, map[string]interface{}{"seconds": 1800})
	s.now = s.now.Add(time.Hour)

	more := s.ask(s.owner, 200, "PUT", entryPath(id), s.body(`,"seconds":1800`+atMoment("timer_started_at", s.now.Add(-600*time.Second))))
	st.Expect(t, more.Get("seconds").Int()+more.Get("running_seconds").Int(), int64(2400))
	st.Expect(t, more.Get("started_at").String(), "2027-03-02T18:10:00Z")
	less := s.ask(s.owner, 200, "PUT", entryPath(id), s.body(`,"seconds":900`+atMoment("timer_started_at", s.now)))
	st.Expect(t, less.Get("seconds").Int()+less.Get("running_seconds").Int(), int64(900))
	st.Expect(t, less.Get("is_running").Bool(), true)

	for fields, message := range map[string]string{
		`,"timer_started_at":null`:                             "Use /timer/stop to stop a timer.",
		atMoment("timer_started_at", s.now.Add(3*time.Minute)): "A timer cannot start in the future.",
		atMoment("timer_started_at", s.now.Add(-25*time.Hour)): "A timer can start at most 24 hours ago.",
	} {
		reply := s.ask(s.owner, 400, "PUT", entryPath(id), s.body(`,"seconds":900`+fields))
		st.Expect(t, reply.Get("errors").Raw, `{"timer_started_at":"`+message+`"}`)
	}

	st.Expect(t, s.ask(s.owner, 400, "PUT", entryPath(id), s.body(`,"timer_started_at":"noon"`)).Get("code").String(), "invalid_json")
	s.now = s.now.Add(time.Minute)
	stopped := s.ask(s.owner, 200, "POST", "/timer/stop", "").Get("stopped")
	st.Expect(t, stopped.Get("seconds").Int(), int64(960))

	for _, value := range []string{"null", `"2027-03-02T18:10:00Z"`} {
		reply := s.ask(s.owner, 400, "PUT", entryPath(id), s.body(`,"timer_started_at":`+value))
		st.Expect(t, reply.Get("errors").Raw, `{"timer_started_at":"This entry has no running timer."}`)
	}
}

//
// TestUpdateTimeEntry09 - an old copy that also moves the timer gets the entry as it is now, and not an answer about the
// timer that somebody else has stopped. A lock comes before both.
//
func TestUpdateTimeEntry09(t *testing.T) {
	s := newTimerTest(t)
	entry := s.start(s.owner, "").Get("started")
	id := uint(entry.Get("id").Uint())
	s.now = s.now.Add(time.Hour)
	old := `,"seconds":0,"base_updated_at":"` + entry.Get("updated_at").String() + `"`
	s.ask(s.roleTest.admin, 200, "POST", "/timer/stop", fmt.Sprintf(`{"user_id":%d}`, s.owner.Id))

	for _, fields := range []string{old + atMoment("timer_started_at", s.now), old + `,"timer_started_at":null`} {
		reply := s.ask(s.owner, 409, "PUT", entryPath(id), s.body(fields))
		st.Expect(t, reply.Get("code").String(), "changed_elsewhere")
		st.Expect(t, reply.Get("details.entry.seconds").Int(), int64(3600))
	}

	s.change(id, map[string]interface{}{"invoice_id": 31})
	st.Expect(t, s.ask(s.owner, 409, "PUT", entryPath(id), s.body(`,"timer_started_at":null`)).Get("code").String(), "locked")
}

//
// TestUpdateTimeEntry10 - a change that moved the timer can be sent again when its reply was lost, also when the clock of
// the client is ahead and the server stored another moment. A change by somebody else is still a conflict.
//
func TestUpdateTimeEntry10(t *testing.T) {
	s := newTimerTest(t)
	entry := s.start(s.owner, "").Get("started")
	path := entryPath(uint(entry.Get("id").Uint()))
	s.now = s.now.Add(time.Hour)
	moved := s.now

	// change sends a body made from the first copy, with the timer that much after the moment it was moved to.
	change := func(status int, after time.Duration, notes string) gjson.Result {
		t.Helper()

		return s.ask(s.owner, status, "PUT", path, s.body(`,"seconds":900,"notes":"`+notes+`","base_updated_at":"`+entry.Get("updated_at").String()+`"`+atMoment("timer_started_at", moved.Add(after))))
	}

	first := change(200, 2*time.Second, "Home page")
	st.Expect(t, first.Get("timer_started_at").String(), "2027-03-02T19:10:00Z")
	s.now = s.now.Add(5 * time.Second)
	again := change(200, 2*time.Second, "Home page")
	st.Expect(t, again.Get("updated_at").Raw, first.Get("updated_at").Raw)
	st.Expect(t, again.Get("timer_started_at").String(), "2027-03-02T19:10:00Z")

	s.now = s.now.Add(time.Hour)
	change(409, 2*time.Second, "Other notes")
	change(409, 3*time.Minute, "Home page")
	change(409, -time.Second, "Home page")

	// With a good copy a later start is a change like any other.
	reply := s.ask(s.owner, 200, "PUT", path, s.body(`,"seconds":900,"base_updated_at":"`+first.Get("updated_at").String()+`"`+atMoment("timer_started_at", moved.Add(time.Minute))))
	st.Expect(t, reply.Get("timer_started_at").String(), "2027-03-02T19:11:00Z")
}

//
// TestUpdateTimeEntry11 - on a day that was closed since, an owner can still correct when the run began. A member cannot.
//
func TestUpdateTimeEntry11(t *testing.T) {
	s := newTimerTest(t)
	s.now = s.now.Add(time.Hour)
	moved := `,"seconds":0` + atMoment("timer_started_at", s.now.Add(-10*time.Minute))
	mine := uint(s.start(s.owner, "").Get("started.id").Uint())
	theirs := uint(s.start(s.member, "").Get("started.id").Uint())
	s.close("2027-03-02")

	reply := s.ask(s.owner, 200, "PUT", entryPath(mine), s.body(moved))
	st.Expect(t, reply.Get("edit_level").String(), "limited")
	st.Expect(t, reply.Get("running_seconds").Int(), int64(600))
	st.Expect(t, s.ask(s.member, 409, "PUT", entryPath(theirs), s.body(moved)).Get("code").String(), "locked")
	st.Expect(t, s.ask(s.member, 200, "GET", "/timer", "").Get("timer.running_seconds").Int(), int64(0))
}

//
// TestTimeCaller01 - when the role cannot be read, every call is a fault that the client can try again. The answer of a
// member would tell an owner that their rates are gone.
//
func TestTimeCaller01(t *testing.T) {
	s := newTimeTest(t)
	id := s.record(s.owner, "")
	before := s.row(id)
	st.Assert(t, s.db.New().Exec("ALTER TABLE account_members RENAME TO gone").Error, nil)

	for _, call := range [][]string{
		{"GET", "/time-entries", ""}, {"GET", entryPath(id), ""}, {"POST", "/time-entries", s.body("")}, {"PUT", entryPath(id), s.body(`,"notes":"Changed"`)},
		{"DELETE", entryPath(id), ""}, {"GET", "/time-totals?from=2027-03-01&to=2027-03-07", ""},
	} {
		st.Expect(t, s.ask(s.owner, 500, call[0], call[1], call[2]).Get("code").String(), "server_error")
	}

	st.Expect(t, s.row(id), before)
}

/* End File */
