//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package rates

import (
	"fmt"
	"testing"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/money"
)

//
// cents returns a pointer to a rate.
//
func cents(amount int64) *int64 {
	return &amount
}

//
// TestResolve01 - the worked examples of the API reference, with what the time is worth. On the project, Design has a
// rate of 95.00, Development 120.00 and Admin is not billable. Jane's default rate is 125.00 and Sam's is 90.00.
//
func TestResolve01(t *testing.T) {
	const jane, sam = 12500, 9000

	// task returns the input for a task of a project by the hour with a rate of 110.00.
	task := func(billBy string, billable bool, taskRate int64, memberRate int64) Input {
		return Input{ProjectType: "time_materials", BillBy: billBy, ProjectRateCents: 11000, TaskBillable: billable, TaskRateCents: taskRate, MemberRateCents: memberRate}
	}

	// with changes one input.
	with := func(in Input, change func(in *Input)) Input {
		change(&in)
		return in
	}

	for key, row := range []struct {
		in      Input
		seconds int64
		want    Rate
		amount  int64
	}{
		{task("project", true, 9500, jane), 5400, Rate{true, 11000, "project"}, 16500},
		{task("project", true, 9500, sam), 5400, Rate{true, 11000, "project"}, 16500},
		{task("project", false, 0, jane), 3600, Rate{false, 0, "non_billable"}, 0},
		{with(task("project", true, 9500, jane), func(in *Input) { in.ProjectRateCents = 0 }), 3600, Rate{true, 0, "project"}, 0},
		{task("task", true, 9500, jane), 1200, Rate{true, 9500, "task"}, 3167},
		{task("task", true, 12000, sam), 7200, Rate{true, 12000, "task"}, 24000},
		{task("task", true, 0, jane), 3600, Rate{true, 0, "task"}, 0},
		{task("person", true, 9500, jane), 3600, Rate{true, 12500, "member"}, 12500},
		{task("person", true, 9500, sam), 3600, Rate{true, 9000, "member"}, 9000},
		{with(task("person", true, 9500, sam), func(in *Input) { in.PersonRateCents = cents(8000) }), 8100, Rate{true, 8000, "person"}, 18000},
		{with(task("person", true, 9500, sam), func(in *Input) { in.PersonRateCents = cents(0) }), 3600, Rate{true, 0, "person"}, 0},
		{with(task("person", false, 0, sam), func(in *Input) { in.PersonRateCents = cents(8000) }), 3600, Rate{false, 0, "non_billable"}, 0},
		{task("none", true, 9500, jane), 10800, Rate{true, 0, "none"}, 0},
		{with(task("none", true, 9500, jane), func(in *Input) { in.ProjectType = "fixed_fee" }), 14400, Rate{true, 0, "none"}, 0},
		{with(task("project", true, 9500, jane), func(in *Input) { in.ProjectType = "fixed_fee" }), 14400, Rate{true, 11000, "project"}, 44000},
		{with(task("none", true, 9500, jane), func(in *Input) { in.ProjectType = "non_billable" }), 3600, Rate{false, 0, "non_billable"}, 0},
	} {
		got := Resolve(row.in)

		if amount := money.ForSeconds(got.RateCents, row.seconds); got != row.want || amount != row.amount {
			t.Errorf("example %d gives %+v worth %d, and not %+v worth %d", key+1, got, amount, row.want, row.amount)
		}
	}
}

//
// TestResolve02 - every combination of project type, way to bill, task switch, and a rate that is 0, set or missing. No
// two rates are the same, so a rate from the wrong place shows.
//
func TestResolve02(t *testing.T) {
	count := 0

	for _, kind := range []string{"time_materials", "fixed_fee", "non_billable"} {
		for _, billBy := range []string{"none", "project", "task", "person", "", "hour"} {
			for _, billable := range []bool{true, false} {
				for _, projectRate := range []int64{0, 101} {
					for _, taskRate := range []int64{0, 202} {
						for _, personRate := range []*int64{nil, cents(0), cents(303)} {
							for _, memberRate := range []int64{0, 404} {
								count++
								in := Input{kind, billBy, projectRate, billable, taskRate, personRate, memberRate}
								want := Rate{Billable: true, Source: "none"}

								if kind == "non_billable" || !billable {
									want = Rate{Source: "non_billable"}
								} else if billBy == "project" {
									want = Rate{true, projectRate, "project"}
								} else if billBy == "task" {
									want = Rate{true, taskRate, "task"}
								} else if billBy == "person" && personRate == nil {
									want = Rate{true, memberRate, "member"}
								} else if billBy == "person" {
									want = Rate{true, *personRate, "person"}
								}

								if got := Resolve(in); got != want {
									t.Errorf("%s gives %+v, and not %+v", fmt.Sprintf("%+v", in), got, want)
								}
							}
						}
					}
				}
			}
		}
	}

	st.Expect(t, count, 864)
}

//
// TestResolve03 - each row of the table in the API reference, written out, with all four rates set.
//
func TestResolve03(t *testing.T) {
	for _, row := range []struct {
		kind     string
		billable bool
		billBy   string
		own      *int64
		want     Rate
	}{
		{"non_billable", true, "project", cents(303), Rate{false, 0, "non_billable"}},
		{"time_materials", false, "person", cents(303), Rate{false, 0, "non_billable"}},
		{"fixed_fee", false, "project", cents(303), Rate{false, 0, "non_billable"}},
		{"time_materials", true, "project", cents(303), Rate{true, 101, "project"}},
		{"time_materials", true, "task", cents(303), Rate{true, 202, "task"}},
		{"time_materials", true, "person", cents(303), Rate{true, 303, "person"}},
		{"time_materials", true, "person", cents(0), Rate{true, 0, "person"}},
		{"time_materials", true, "person", nil, Rate{true, 404, "member"}},
		{"time_materials", true, "none", cents(303), Rate{true, 0, "none"}},
		{"time_materials", true, "hour", cents(303), Rate{true, 0, "none"}},
	} {
		got := Resolve(Input{ProjectType: row.kind, BillBy: row.billBy, ProjectRateCents: 101, TaskBillable: row.billable,
			TaskRateCents: 202, PersonRateCents: row.own, MemberRateCents: 404})
		st.Expect(t, got, row.want)
	}
}

/* End File */
