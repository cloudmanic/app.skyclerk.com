//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

// Package rates decides what an hour of somebody's time is worth. Nothing else in the app does: the answer is stored
// on the time entry, and invoices, budgets and reports read it there. It imports nothing from this repo, so models can
// use it.
package rates

// Where a rate comes from, as it is stored on a time entry.
const (
	SourceProject     = "project"      // The rate of the project
	SourceTask        = "task"         // The rate of the task on the project
	SourcePerson      = "person"       // The rate that the person has on the project
	SourceMember      = "member"       // The default rate of the person
	SourceNone        = "none"         // The project has no hourly rate
	SourceNonBillable = "non_billable" // Nobody pays for the time
)

// The settings of a project that Resolve looks at. Every other type of project is billable, and every other way to
// bill has no rate.
const (
	typeNonBillable = "non_billable"
	billByProject   = "project"
	billByTask      = "task"
	billByPerson    = "person"
)

// Input holds every setting that decides a rate.
type Input struct {
	ProjectType      string // time_materials, fixed_fee, non_billable
	BillBy           string // none, project, task, person
	ProjectRateCents int64  // projects.rate_cents
	TaskBillable     bool   // project_tasks.billable
	TaskRateCents    int64  // project_tasks.rate_cents
	PersonRateCents  *int64 // project_members.rate_cents; nil = no rate of their own on this project
	MemberRateCents  int64  // account_members.default_rate_cents
}

// Rate is what goes on the entry.
type Rate struct {
	Billable  bool
	RateCents int64
	Source    string
}

//
// Resolve decides whether time is billable and what an hour of it is worth. A rate of 0 stays 0 and never falls back to
// another rate, because a surprising number on an invoice is worse than a missing one.
//
func Resolve(in Input) Rate {
	if in.ProjectType == typeNonBillable || !in.TaskBillable {
		return Rate{Source: SourceNonBillable}
	}

	switch in.BillBy {
	case billByProject:
		return Rate{Billable: true, RateCents: in.ProjectRateCents, Source: SourceProject}
	case billByTask:
		return Rate{Billable: true, RateCents: in.TaskRateCents, Source: SourceTask}
	case billByPerson:
		if in.PersonRateCents != nil {
			return Rate{Billable: true, RateCents: *in.PersonRateCents, Source: SourcePerson}
		}

		return Rate{Billable: true, RateCents: in.MemberRateCents, Source: SourceMember}
	}

	return Rate{Billable: true, Source: SourceNone}
}

/* End File */
