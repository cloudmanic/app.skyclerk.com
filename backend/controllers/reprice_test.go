//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"fmt"
	"testing"

	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/models"
)

const noSuchMember = `{"code":"not_found","error":"Member not found."}`

//
// priced is a change for track: time of a person with a rate that it got before.
//
func priced(userId uint, rateCents int64) func(e *models.TimeEntry) {
	return func(e *models.TimeEntry) {
		e.UserId, e.RateCents, e.Date = userId, rateCents, "2027-03-02"
	}
}

//
// rateOf reads what an entry is worth in the database.
//
func (s *projectsTest) rateOf(id uint) string {
	entry := models.TimeEntry{}
	st.Assert(s.t, s.db.New().First(&entry, id).Error, nil)

	return fmt.Sprint(entry.Billable, " ", entry.RateCents, " ", entry.RateSource)
}

//
// feed returns the sentences of the activity feed, the newest first.
//
func (s *projectsTest) feed() []string {
	lines := []string{}

	for _, line := range s.send(200, "GET", "/activities", "").Array() {
		lines = append(lines, line.Get("message").String())
	}

	return lines
}

//
// TestRepriceProject01 - the steps of the project form: a preview of a rate that is not saved, saving it, and the call
// that changes the time. The reply has every field, and the feed says what happened.
//
func TestRepriceProject01(t *testing.T) {
	s := newProjectsTest(t)
	id := s.add("Website refresh", "")
	path := fmt.Sprintf("/projects/%d", id)
	s.send(200, "PUT", path+"/tasks", fmt.Sprintf(`{"tasks":[{"task_id":%d},{"task_id":%d},{"task_id":%d}]}`, s.design, s.admin, s.writing))

	first := s.track(id, s.design, priced(s.member.Id, 11000))
	s.track(id, s.design, func(e *models.TimeEntry) { e.Date, e.RateCents, e.RoundedSeconds = "2027-03-03", 11000, 5400 })
	s.track(id, s.design, func(e *models.TimeEntry) { e.Date, e.RateCents = "2027-03-01", 11000 })
	s.track(id, s.admin, func(e *models.TimeEntry) { e.Date, e.RateCents = "2027-03-02", 11000 })
	s.track(id, s.writing, func(e *models.TimeEntry) { e.Date, e.Billable, e.RateCents = "2027-03-02", false, 0 })
	s.track(id, s.design, func(e *models.TimeEntry) { e.Date, e.InvoiceId = "2027-03-02", 7 })
	s.track(id, s.design, func(e *models.TimeEntry) { e.Date, e.BilledManually = "2027-03-02", true })

	before := s.send(200, "GET", path, "").Raw
	want := func(preview bool) string {
		return fmt.Sprintf(`{"preview":%t,"from":"2027-03-02","entries":4,"seconds":16200,"amount_before_cents":38500,"amount_after_cents":42000,`+
			`"difference_cents":3500,"became_billable":1,"became_non_billable":1,"skipped":{"invoiced":1,"locked":1}}`, preview)
	}

	unsaved := fmt.Sprintf(`"type":"time_materials","bill_by":"project","rate_cents":12000,"tasks":[{"task_id":%d,"billable":true,"rate_cents":0},{"task_id":%d},{"task_id":%d,"billable":true}],"members":[]`,
		s.design, s.admin, s.writing)
	st.Expect(t, s.send(200, "POST", path+"/reprice", `{"from":"2027-03-02","preview":true,`+unsaved+`}`).Raw, want(true))
	st.Expect(t, s.send(200, "GET", path, "").Raw, before)
	st.Expect(t, s.rateOf(first.Id), "true 11000 ")

	s.send(200, "PUT", path, fmt.Sprintf(`{"client_id":%d,"name":"Website refresh","budget_by":"none",%s}`, s.acme.Id, unsaved))
	st.Expect(t, s.rateOf(first.Id), "true 11000 ")
	st.Expect(t, s.send(200, "POST", path+"/reprice", `{"from":"2027-03-02","preview":true}`).Raw, want(true))
	st.Expect(t, s.feed(), []string{})

	// Without a preview field it is the real thing.
	st.Expect(t, s.send(200, "POST", path+"/reprice", `{"from":"2027-03-02"}`).Raw, want(false))
	st.Expect(t, s.rateOf(first.Id), "true 12000 project")
	st.Expect(t, s.feed(), []string{"Olive updated the rate of unbilled time on Website refresh (+35.00)."})
	st.Expect(t, s.send(200, "GET", "/activities", "").Get("0.project_id").Uint(), uint64(id))

	again := s.send(200, "POST", path+"/reprice", `{"from":"2027-03-02","preview":false}`)
	st.Expect(t, again.Get("entries").Raw, "0")
	st.Expect(t, again.Get("skipped").Raw, `{"invoiced":1,"locked":1}`)
	st.Expect(t, len(s.feed()), 1)

	// Blank means all unbilled time.
	all := s.send(200, "POST", path+"/reprice", `{"from":""}`)
	st.Expect(t, all.Get("from").Raw, `""`)
	st.Expect(t, all.Get("entries").Raw, "1")
}

//
// TestRepriceProject02 - each refusal has its status, its code and its sentence, and changes nothing.
//
func TestRepriceProject02(t *testing.T) {
	s := newProjectsTest(t)
	id := s.add("Website refresh", "")
	entry := s.track(id, s.design, priced(s.member.Id, 4200))
	path := fmt.Sprintf("/projects/%d/reprice", id)

	s.business(34, s.login("Sue", "Stranger", "sue@example.com"))
	theirs := models.Project{AccountId: 34, ContactId: 1, Name: "Theirs", Type: models.ProjectTimeMaterials}
	st.Assert(t, s.db.New().Create(&theirs).Error, nil)

	for _, row := range []struct {
		path   string
		body   string
		status int
		want   string
	}{
		{path, `{}`, 400, `{"code":"validation_failed","errors":{"from":"Choose the first day to update."}}`},
		{path, `{"from":null,"preview":true}`, 400, `{"code":"validation_failed","errors":{"from":"Choose the first day to update."}}`},
		{path, `{"from":"2027-3-2"}`, 400, `{"code":"validation_failed","errors":{"from":"Use a date such as 2027-03-02."}}`},
		{path, `{"from":"","rate_cents":12000}`, 400, `{"code":"validation_failed","errors":{"preview":"Save the new rates first."}}`},
		{path, `{"from":"","preview":false,"tasks":[]}`, 400, `{"code":"validation_failed","errors":{"preview":"Save the new rates first."}}`},
		{path, `{"from":"","preview":true,"rate_cents":-1,"tasks":[{"task_id":999999}]}`, 400,
			`{"code":"validation_failed","errors":{"rate_cents":"The rate must be between 0 and 1,000,000.00.","tasks.0.task_id":"Task not found."}}`},
		{path, `{"from":5}`, 400, `{"code":"invalid_json","error":"The body is not valid JSON, or a value in it has the wrong type."}`},
		{path, ``, 400, `{"code":"invalid_json","error":"The body is not valid JSON, or a value in it has the wrong type."}`},
		{"/projects/999999/reprice", `{"from":""}`, 404, noSuchProject},
		{fmt.Sprintf("/projects/%d/reprice", theirs.Id), `{"from":""}`, 404, noSuchProject},
	} {
		st.Expect(t, s.send(row.status, "POST", row.path, row.body).Raw, row.want)
	}

	w := s.call(s.member, "POST", "/33"+path, `{"from":"","preview":true}`)
	st.Expect(t, w.Code, 403)
	st.Expect(t, w.Body.String(), forbiddenReply)

	// A value that is null was left out, so it does not count as unsaved.
	st.Assert(t, s.db.ArchiveProject(33, id), nil)
	st.Expect(t, s.send(409, "POST", path, `{"from":"","type":null,"bill_by":null,"rate_cents":null,"tasks":null,"members":null}`).Raw, projectArchived)
	st.Expect(t, s.rateOf(entry.Id), "true 4200 ")
	st.Expect(t, s.feed(), []string{})
}

//
// TestRepriceMember01 - the default rate of a person goes to their time on the projects that use it, and the reply names
// those projects. An admin may do it too, and the feed has a line for each project.
//
func TestRepriceMember01(t *testing.T) {
	s := newProjectsTest(t)
	row := s.setRates(s.member, 9000, 4500)
	path := fmt.Sprintf("/members/%d/reprice", row)
	website, guide, byProject := s.add("Website refresh", `,"bill_by":"person"`), s.add("Brand guide", `,"bill_by":"person"`), s.add("By project", "")
	first := s.track(website, s.design, priced(s.member.Id, 9000))
	s.track(website, s.design, priced(s.member.Id, 9000))
	s.track(guide, s.design, priced(s.member.Id, 9000))
	s.track(guide, s.design, func(e *models.TimeEntry) { e.UserId, e.InvoiceId = s.member.Id, 7 })
	other := s.track(website, s.design, priced(s.owner.Id, 9000))
	s.track(byProject, s.design, priced(s.member.Id, 9000))

	want := func(preview bool) string {
		return fmt.Sprintf(`{"preview":%t,"from":"","entries":3,"seconds":10800,"amount_before_cents":27000,"amount_after_cents":24000,`+
			`"difference_cents":-3000,"became_billable":0,"became_non_billable":0,"skipped":{"invoiced":1,"locked":0},`+
			`"projects":[{"id":%d,"name":"Brand guide","entries":1},{"id":%d,"name":"Website refresh","entries":2}]}`, preview, guide, website)
	}

	st.Expect(t, s.send(200, "POST", path, `{"from":"","preview":true,"default_rate_cents":8000}`).Raw, want(true))
	st.Expect(t, s.rateOf(first.Id), "true 9000 ")

	s.setRates(s.member, 8000, 4500)
	w := s.call(s.roleTest.admin, "POST", "/33"+path, `{"from":""}`)
	st.Expect(t, w.Code, 200)
	st.Expect(t, w.Body.String(), want(false))
	st.Expect(t, s.rateOf(first.Id), "true 8000 member")
	st.Expect(t, s.rateOf(other.Id), "true 9000 ")
	st.Expect(t, s.feed(), []string{
		"Adam updated the rate of unbilled time on Website refresh (\u221220.00).",
		"Adam updated the rate of unbilled time on Brand guide (\u221210.00).",
	})

	again := s.send(200, "POST", path, `{"from":""}`)
	st.Expect(t, again.Get("entries").Raw, "0")
	st.Expect(t, again.Get("projects").Raw, "[]")
}

//
// TestRepriceMember02 - the refusals for a person. The id is that of their row, and not that of their login.
//
func TestRepriceMember02(t *testing.T) {
	s := newProjectsTest(t)
	path := fmt.Sprintf("/members/%d/reprice", s.setRates(s.member, 9000, 0))
	stranger := s.login("Sue", "Stranger", "sue@example.com")
	s.business(34, stranger)
	theirs, err := s.db.GetAccountMember(34, stranger.Id)
	st.Assert(t, err, nil)

	for _, row := range []struct {
		path   string
		body   string
		status int
		want   string
	}{
		{path, `{}`, 400, `{"code":"validation_failed","errors":{"from":"Choose the first day to update."}}`},
		{path, `{"from":"soon"}`, 400, `{"code":"validation_failed","errors":{"from":"Use a date such as 2027-03-02."}}`},
		{path, `{"from":"","default_rate_cents":1}`, 400, `{"code":"validation_failed","errors":{"preview":"Save the new rates first."}}`},
		{path, `{"from":"","preview":true,"default_rate_cents":100000001}`, 400,
			`{"code":"validation_failed","errors":{"default_rate_cents":"The rate must be between 0 and 1,000,000.00."}}`},
		{"/members/999999/reprice", `{"from":""}`, 404, noSuchMember},
		{fmt.Sprintf("/members/%d/reprice", theirs.Id), `{"from":""}`, 404, noSuchMember},
	} {
		st.Expect(t, s.send(row.status, "POST", row.path, row.body).Raw, row.want)
	}

	// Nobody can look at their own time this way either.
	w := s.call(s.member, "POST", "/33"+path, `{"from":"","preview":true}`)
	st.Expect(t, w.Code, 403)
	st.Expect(t, gjson.Get(w.Body.String(), "code").String(), "forbidden")
}

/* End File */
