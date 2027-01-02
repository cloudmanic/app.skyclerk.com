//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"fmt"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/models"
)

//
// TestGetTimeTotals01 - a week by day has all seven days in order. A timer that runs counts with its stored time only.
//
func TestGetTimeTotals01(t *testing.T) {
	s := newTimeTest(t)
	s.record(s.owner, `,"date":"2027-03-01","seconds":18000`)
	s.record(s.owner, fmt.Sprintf(`,"date":"2027-03-01","seconds":2700,"task_id":%d`, s.adminTask()))
	running := s.record(s.owner, `,"date":"2027-03-07","seconds":600`)
	s.change(running, map[string]interface{}{"timer_started_at": time.Now().Add(-time.Hour)})
	s.record(s.member, `,"date":"2027-03-02"`)
	s.record(s.owner, `,"date":"2027-03-08"`)
	s.record(s.owner, `,"date":"2027-02-28"`)

	empty := func(date string) string {
		return `{"day":"` + date + `","seconds":0,"hours":0,"rounded_seconds":0,"billable_seconds":0,"amount_cents":0,"entries":0,"is_running":false},`
	}

	week := `{"from":"2027-03-01","to":"2027-03-07","group_by":"day","groups":[` +
		`{"day":"2027-03-01","seconds":20700,"hours":5.75,"rounded_seconds":20700,"billable_seconds":18000,"amount_cents":47500,"entries":2,"is_running":false},` +
		empty("2027-03-02") + empty("2027-03-03") + empty("2027-03-04") + empty("2027-03-05") + empty("2027-03-06") +
		`{"day":"2027-03-07","seconds":600,"hours":0.17,"rounded_seconds":600,"billable_seconds":600,"amount_cents":1583,"entries":1,"is_running":true}],` +
		`"total":{"seconds":21300,"hours":5.92,"rounded_seconds":21300,"billable_seconds":18600,"amount_cents":49083,"entries":3,"is_running":true}}`

	st.Expect(t, s.send(200, "GET", "/time-totals?from=2027-03-01&to=2027-03-07", "").Raw, week)
	st.Expect(t, s.send(200, "GET", "/time-totals?from=2027-03-01&to=2027-03-07&group_by=day&user_id="+fmt.Sprint(s.owner.Id), "").Raw, week)
}

//
// TestGetTimeTotals02 - each other group names what it is about, and only groups with time are there.
//
func TestGetTimeTotals02(t *testing.T) {
	s := newTimeTest(t)
	beta := s.contact(models.Contact{FirstName: "Nora", LastName: "Lind"})
	other := uint(s.send(201, "POST", "/projects", fmt.Sprintf(`{"client_id":%d,"name":"Portrait"}`, beta.Id)).Get("id").Uint())
	s.add("Without time", "")
	s.record(s.owner, `,"seconds":3600`)
	s.record(s.member, fmt.Sprintf(`,"seconds":7200,"project_id":%d`, other))

	sums := func(hours int, amount int) string {
		return fmt.Sprintf(`"seconds":%d,"hours":%d,"rounded_seconds":%d,"billable_seconds":%d,"amount_cents":%d,"entries":1,"is_running":false}`,
			hours*3600, hours, hours*3600, hours*3600, amount)
	}

	for groupBy, want := range map[string]string{
		"project": fmt.Sprintf(`[{"project":{"id":%d,"name":"Portrait","code":""},"client":{"id":%d,"name":"Nora Lind"},%s,`+
			`{"project":{"id":%d,"name":"Website refresh","code":"WEB-01"},"client":{"id":%d,"name":"Acme Studio"},%s]`,
			other, beta.Id, sums(2, 22000), s.project, s.acme.Id, sums(1, 9500)),
		"client": fmt.Sprintf(`[{"client":{"id":%d,"name":"Nora Lind"},%s,{"client":{"id":%d,"name":"Acme Studio"},%s]`, beta.Id, sums(2, 22000), s.acme.Id, sums(1, 9500)),
		"person": fmt.Sprintf(`[{"user":{"id":%d,"name":"Mia Member"},%s,{"user":{"id":%d,"name":"Olive Owner"},%s]`, s.member.Id, sums(2, 22000), s.owner.Id, sums(1, 9500)),
		"task": fmt.Sprintf(`[{"task":{"id":%d,"name":"Design"},"seconds":10800,"hours":3,"rounded_seconds":10800,"billable_seconds":10800,"amount_cents":31500,"entries":2,"is_running":false}]`,
			s.design),
	} {
		reply := s.send(200, "GET", "/time-totals?from=2027-03-01&to=2027-03-07&user_id=all&group_by="+groupBy, "")
		st.Expect(t, reply.Get("group_by").String(), groupBy)
		st.Expect(t, reply.Get("groups").Raw, want)
		st.Expect(t, reply.Get("total").Raw,
			`{"seconds":10800,"hours":3,"rounded_seconds":10800,"billable_seconds":10800,"amount_cents":31500,"entries":2,"is_running":false}`)
	}

	st.Expect(t, s.send(200, "GET", "/time-totals?from=2028-03-01&to=2028-03-07&group_by=task", "").Get("groups").Raw, "[]")
}

//
// TestGetTimeTotals03 - the filters are those of the list, and the amount is the sum over the same list.
//
func TestGetTimeTotals03(t *testing.T) {
	s := newTimeTest(t)
	other := s.add("Brand guide", `,"rate_cents":3333`)

	for number := range 12 {
		id := s.record([]models.User{s.owner, s.member}[number%2], fmt.Sprintf(`,"seconds":%d,"project_id":%d,"task_id":%d,"date":"2027-03-0%d"`,
			1000+77*number, []uint{s.project, other}[number%3/2], []uint{s.design, s.adminTask()}[number%4/3], 1+number%7))
		s.change(id, map[string]interface{}{"billed_manually": number%5 == 0, "invoice_id": number % 6 / 5 * 31})
	}

	for _, query := range []string{"", "&user_id=all", fmt.Sprint("&user_id=", s.member.Id), fmt.Sprint("&user_id=all&client_id=", s.acme.Id), "&user_id=all&client_id=999999",
		fmt.Sprint("&user_id=all&project_id=", other), fmt.Sprint("&user_id=all&task_id=", s.adminTask()), "&user_id=all&billable=true", "&user_id=all&billable=false",
		"&user_id=all&invoiced=true", "&user_id=all&invoiced=false"} {
		amount, seconds, entries := int64(0), int64(0), int64(0)

		for _, row := range s.send(200, "GET", "/time-entries?from=2027-03-02&to=2027-03-06"+query, "").Array() {
			amount += row.Get("amount_cents").Int()
			seconds += row.Get("seconds").Int()
			entries++
		}

		for _, groupBy := range []string{"day", "project", "task", "client", "person"} {
			total := s.send(200, "GET", "/time-totals?from=2027-03-02&to=2027-03-06&group_by="+groupBy+query, "").Get("total")
			st.Expect(t, total.Get("amount_cents").Int(), amount)
			st.Expect(t, total.Get("seconds").Int(), seconds)
			st.Expect(t, total.Get("entries").Int(), entries)
		}
	}
}

//
// TestGetTimeTotals04 - a missing range, one of more than 366 days and every other wrong value are refused.
//
func TestGetTimeTotals04(t *testing.T) {
	s := newTimeTest(t)

	for query, message := range map[string]string{
		"":                              "The from and to parameters are required.",
		"from=2027-03-01":               "The from and to parameters are required.",
		"to=2027-03-01":                 "The from and to parameters are required.",
		"from=2027-01-01&to=2028-01-02": "The from and to parameters can span 366 days at most.",
		"from=0001-01-01&to=9999-12-31": "The from and to parameters can span 366 days at most.",
		"from=2027-03-02&to=2027-03-01": "The to parameter must not be before the from parameter.",
		"from=x&to=2027-03-01":          "The from parameter must be a date such as 2027-03-02.",
		"from=2027-03-01&to=2027-03-01&group_by=week": "The group_by parameter must be one of: day, project, task, client, person.",
		"from=2027-03-01&to=2027-03-01&billable=x":    "The billable parameter must be one of: true, false.",
	} {
		st.Expect(t, s.send(400, "GET", "/time-totals?"+query, "").Raw, `{"code":"invalid_parameter","error":"`+message+`"}`)
	}

	st.Expect(t, len(s.send(200, "GET", "/time-totals?from=2027-01-01&to=2028-01-01", "").Get("groups").Array()), 366)
	st.Expect(t, len(s.send(200, "GET", "/time-totals?from=2027-03-02&to=2027-03-02", "").Get("groups").Array()), 1)
}

/* End File */
