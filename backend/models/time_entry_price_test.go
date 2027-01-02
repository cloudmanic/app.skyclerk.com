//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/money"
	"app.skyclerk.com/backend/library/rates"
)

//
// text returns a pointer to a text.
//
func text(value string) *string {
	return &value
}

//
// since asks for a reprice from a day on.
//
func since(from string, preview bool) ProjectRepriceInput {
	return ProjectRepriceInput{RepriceInput: RepriceInput{From: &from, Preview: preview}}
}

//
// oldTime stores an entry as the time helper does, but makes it look unchanged for an hour, so that a test can see
// whether it is written.
//
func (s *projectTest) oldTime(projectId uint, taskId uint, change func(e *TimeEntry)) TimeEntry {
	entry := s.time(projectId, taskId, change)
	st.Assert(s.t, s.db.New().Model(&entry).UpdateColumn("updated_at", time.Now().Add(-time.Hour)).Error, nil)

	return s.entry(entry.Id)
}

//
// entry reads an entry back, also a deleted one.
//
func (s *projectTest) entry(id uint) TimeEntry {
	entry := TimeEntry{}
	st.Assert(s.t, s.db.New().Unscoped().First(&entry, id).Error, nil)

	return entry
}

//
// price shows what is stored about the worth of an entry.
//
func (s *projectTest) price(id uint) string {
	entry := s.entry(id)

	return fmt.Sprint(entry.Billable, " ", entry.RateCents, " ", entry.RateSource)
}

//
// update changes the settings of a project through UpdateProject.
//
func (s *projectTest) update(id uint, change func(d *ProjectDraft)) {
	project, err := s.db.GetProjectByAccountAndId(33, id)
	st.Assert(s.t, err, nil)
	draft := ProjectDraft{Project: project}
	change(&draft)
	st.Assert(s.t, s.db.UpdateProject(draft), nil)
}

//
// reprice runs a reprice of a project for the owner, which must work.
//
func (s *projectTest) reprice(id uint, input ProjectRepriceInput) RepriceResult {
	s.t.Helper()
	result, err := s.db.RepriceProject(33, id, s.owner.Id, input)
	st.Assert(s.t, err, nil)

	return result
}

//
// activities returns what the feed says, the oldest line first.
//
func (s *projectTest) activities() []string {
	rows, lines := []Activity{}, []string{}
	st.Assert(s.t, s.db.New().Preload("User").Order("id").Find(&rows).Error, nil)

	for _, row := range rows {
		row.SetMessage()
		lines = append(lines, row.Message)
	}

	return lines
}

// statementSize is a logger for GORM that keeps the largest number of parameters that one statement had.
type statementSize struct {
	largest int
}

//
// Print is called by GORM for each statement, with its parameters in the fifth place.
//
func (l *statementSize) Print(values ...interface{}) {
	if len(values) > 4 {
		if args, ok := values[4].([]interface{}); ok {
			l.largest = max(l.largest, len(args))
		}
	}
}

//
// watchStatements returns the size of the largest statement from now on.
//
func (s *projectTest) watchStatements() *statementSize {
	size := &statementSize{}
	s.db.DB.SetLogger(size)
	s.db.DB.LogMode(true)
	s.t.Cleanup(func() { s.db.DB.LogMode(false) })

	return size
}

//
// TestPriceTimeEntry01 - the rate comes from the rows of this project, this task and this person. Somebody who has left
// keeps their default rate, and somebody without a row in the business has none.
//
func TestPriceTimeEntry01(t *testing.T) {
	s := newProjectTest(t)
	sam, kim := s.person("sam"), s.person("kim")
	setRate(t, s.db, 33, sam.Id, 9000)
	setRate(t, s.db, 33, kim.Id, 7500)
	st.Assert(t, s.db.ArchiveMember(33, kim.Id), nil)

	// The same person has another rate in another business.
	_, err := s.db.AddUserToAccount(34, sam.Id, RoleAdmin)
	st.Assert(t, err, nil)
	setRate(t, s.db, 34, sam.Id, 111)

	make := func(name string, billBy string, designRate int64, samRate *int64) uint {
		draft := s.draft(name)
		draft.Project.BillBy = billBy
		draft.Tasks = []ProjectTaskInput{{TaskId: s.design.Id, RateCents: &designRate}, {TaskId: s.writing.Id}}
		draft.Members = []ProjectMemberInput{{UserId: sam.Id, RateCents: samRate, BudgetSeconds: cents(3600)}}

		return s.create(draft).Id
	}

	byProject, byTask, byTaskToo := make("A", BillByProject, 9500, nil), make("B", BillByTask, 9500, nil), make("C", BillByTask, 0, nil)
	byPerson, ownRate, free := make("D", BillByPerson, 9500, nil), make("E", BillByPerson, 9500, cents(8000)), make("F", BillByPerson, 9500, cents(0))

	for _, row := range []struct {
		project uint
		task    uint
		person  uint
		want    rates.Rate
	}{
		{byProject, s.design.Id, sam.Id, rates.Rate{Billable: true, RateCents: 11000, Source: "project"}},
		{byProject, s.writing.Id, sam.Id, rates.Rate{Source: "non_billable"}},
		{byTask, s.design.Id, sam.Id, rates.Rate{Billable: true, RateCents: 9500, Source: "task"}},
		{byTaskToo, s.design.Id, sam.Id, rates.Rate{Billable: true, Source: "task"}},
		{byPerson, s.design.Id, sam.Id, rates.Rate{Billable: true, RateCents: 9000, Source: "member"}},
		{byPerson, s.design.Id, kim.Id, rates.Rate{Billable: true, RateCents: 7500, Source: "member"}},
		{byPerson, s.design.Id, 9999, rates.Rate{Billable: true, Source: "member"}},
		{ownRate, s.design.Id, sam.Id, rates.Rate{Billable: true, RateCents: 8000, Source: "person"}},
		{ownRate, s.design.Id, kim.Id, rates.Rate{Billable: true, RateCents: 7500, Source: "member"}},
		{free, s.design.Id, sam.Id, rates.Rate{Billable: true, Source: "person"}},
	} {
		entry := TimeEntry{AccountId: 33, UserId: row.person, ProjectId: row.project, TaskId: row.task, Billable: !row.want.Billable, RateCents: 1, CostRateCents: 2}
		st.Expect(t, s.db.PriceTimeEntry(&entry), nil)
		st.Expect(t, entry, TimeEntry{AccountId: 33, UserId: row.person, ProjectId: row.project, TaskId: row.task,
			Billable: row.want.Billable, RateCents: row.want.RateCents, RateSource: row.want.Source, CostRateCents: 2})
	}

	count := 0
	st.Expect(t, s.db.New().Model(&TimeEntry{}).Count(&count).Error, nil)
	st.Expect(t, count, 0)
}

//
// TestPriceTimeEntry02 - time on an invoice and time for a task that is not on the project are refused, and stay as they
// are. Time for a task that was removed, or that is archived, can be priced, also on an archived project.
//
func TestPriceTimeEntry02(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))

	entry := s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.InvoiceId = 7 })
	before := entry
	err := s.db.PriceTimeEntry(&entry)
	expectRefusal(t, err, 409, "locked")
	st.Expect(t, err.Error(), "This time is on an invoice.")
	st.Expect(t, entry, before)

	entry = s.time(project.Id, s.writing.Id, nil)
	before = entry
	err = s.db.PriceTimeEntry(&entry)
	expectRefusal(t, err, 422, "task_not_on_project")
	st.Expect(t, err.Error(), "This task is not on this project.")
	st.Expect(t, entry, before)

	// A project of another business does not exist here.
	entry = TimeEntry{AccountId: 34, UserId: s.owner.Id, ProjectId: project.Id, TaskId: s.design.Id}
	expectRefusal(t, s.db.PriceTimeEntry(&entry), 404, "not_found")

	entry = s.time(project.Id, s.design.Id, nil)
	st.Assert(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.meetings.Id}}), nil)
	st.Assert(t, s.db.ArchiveTask(33, s.design.Id), nil)
	st.Assert(t, s.db.ArchiveProject(33, project.Id), nil)
	st.Expect(t, s.db.PriceTimeEntry(&entry), nil)
	st.Expect(t, entry.RateCents, int64(11000))
}

//
// TestPriceTimeEntry03 - inside a transaction it sees what that transaction has written, and nobody else does.
//
func TestPriceTimeEntry03(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	entry := TimeEntry{AccountId: 33, UserId: s.owner.Id, ProjectId: project.Id, TaskId: s.design.Id, Date: "2027-03-02"}
	stop := errors.New("stop")

	err := s.db.Transaction(func(tx Datastore) error {
		st.Assert(t, tx.New().Model(&Project{}).Where("id = ?", project.Id).Update("rate_cents", 12000).Error, nil)
		st.Assert(t, tx.New().Model(&AccountMember{}).Where("account_id = 33").Update("cost_rate_cents", 4500).Error, nil)
		st.Expect(t, tx.PriceTimeEntry(&entry), nil)
		st.Expect(t, tx.SnapshotCostRate(&entry), nil)
		st.Expect(t, entry.RateCents, int64(12000))
		st.Expect(t, entry.CostRateCents, int64(4500))

		return stop
	})

	st.Expect(t, err, stop)
	st.Expect(t, s.db.PriceTimeEntry(&entry), nil)
	st.Expect(t, s.db.SnapshotCostRate(&entry), nil)
	st.Expect(t, entry.RateCents, int64(11000))
	st.Expect(t, entry.CostRateCents, int64(0))
}

//
// TestSnapshotCostRate01 - the cost of the person in this business, for an entry of any day and also for one on an
// invoice, because it is no price. Nothing else on the entry changes.
//
func TestSnapshotCostRate01(t *testing.T) {
	s := newProjectTest(t)
	sam := s.person("sam")
	setRate(t, s.db, 33, sam.Id, 9000)
	st.Assert(t, s.db.New().Model(&AccountMember{}).Where("account_id = 33 AND user_id = ?", sam.Id).Update("cost_rate_cents", 4500).Error, nil)
	st.Assert(t, s.db.ArchiveMember(33, sam.Id), nil)

	today := day.Of(time.Now(), time.UTC)

	for _, date := range []day.Day{today, today.AddMonths(-1)} {
		entry := TimeEntry{AccountId: 33, UserId: sam.Id, Date: date, RateCents: 1, InvoiceId: 7}
		st.Expect(t, s.db.SnapshotCostRate(&entry), nil)
		st.Expect(t, entry, TimeEntry{AccountId: 33, UserId: sam.Id, Date: date, RateCents: 1, InvoiceId: 7, CostRateCents: 4500})
	}

	// Somebody without a row costs nothing, also when the entry had another person before.
	for _, accountId := range []uint{33, 34} {
		entry := TimeEntry{AccountId: accountId, UserId: 9999, CostRateCents: 4500}

		if accountId == 34 {
			entry.UserId = sam.Id
		}

		st.Expect(t, s.db.SnapshotCostRate(&entry), nil)
		st.Expect(t, entry.CostRateCents, int64(0))
	}
}

//
// TestRepriceProject01 - a new rate alone changes no entry. A preview gives the numbers and changes nothing, the call
// after it gives the same numbers and changes only the price, and a second one finds nothing to do.
//
func TestRepriceProject01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website refresh"))
	first := s.oldTime(project.Id, s.design.Id, func(e *TimeEntry) { e.RateCents, e.RateSource, e.CostRateCents = 11000, "project", 4500 })
	second := s.oldTime(project.Id, s.meetings.Id, func(e *TimeEntry) { e.RateCents, e.Seconds, e.RoundedSeconds = 11000, 5000, 5400 })

	s.update(project.Id, func(d *ProjectDraft) { d.Project.RateCents = 12000 })
	st.Expect(t, s.entry(first.Id), first)
	st.Expect(t, s.entry(second.Id), second)

	want := RepriceResult{
		Preview:           true,
		From:              "2027-03-01",
		Entries:           2,
		Seconds:           9000,
		AmountBeforeCents: 27500,
		AmountAfterCents:  30000,
		DifferenceCents:   2500,
		Projects:          []RepricedProject{{Id: project.Id, Name: "Website refresh", Entries: 2, DifferenceCents: 2500}},
	}
	st.Expect(t, s.reprice(project.Id, since("2027-03-01", true)), want)
	st.Expect(t, s.entry(first.Id), first)
	st.Expect(t, s.entry(second.Id), second)
	st.Expect(t, s.activities(), []string{})

	want.Preview = false
	st.Expect(t, s.reprice(project.Id, since("2027-03-01", false)), want)

	changed := s.entry(first.Id)
	st.Expect(t, justNow(changed.UpdatedAt), true)
	st.Expect(t, s.price(second.Id), "true 12000 project")
	first.RateCents, first.UpdatedAt = 12000, changed.UpdatedAt
	st.Expect(t, changed, first)

	// The entries look old again, so a write would show.
	st.Assert(t, s.db.New().Model(&TimeEntry{}).UpdateColumn("updated_at", time.Now().Add(-time.Hour)).Error, nil)
	st.Expect(t, s.reprice(project.Id, since("2027-03-01", false)), RepriceResult{From: "2027-03-01", Projects: []RepricedProject{}})
	st.Expect(t, justNow(s.entry(first.Id).UpdatedAt), false)
	st.Expect(t, s.activities(), []string{"owner updated the rate of unbilled time on Website refresh (+25.00)."})

	line := Activity{}
	st.Assert(t, s.db.New().First(&line).Error, nil)
	st.Expect(t, line.AccountId, uint(33))
	st.Expect(t, line.UserId, s.owner.Id)
	st.Expect(t, line.ProjectId, project.Id)
	st.Expect(t, line.Action, "project")
	st.Expect(t, line.SubAction, "reprice")
	st.Expect(t, line.Amount, 25.0)
}

//
// TestRepriceProject02 - the first day counts, and a blank one means all time, also time without a day.
//
func TestRepriceProject02(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))

	for _, date := range []day.Day{"", "2026-12-31", "2027-01-01", "2027-01-02"} {
		s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.Date = date })
	}

	for from, count := range map[string]int{"": 4, "2026-12-31": 3, "2027-01-01": 2, "2027-01-02": 1, "2027-01-03": 0} {
		result := s.reprice(project.Id, since(from, true))
		st.Expect(t, result.Entries, count)
		st.Expect(t, result.From, day.Day(from))
	}

	s.reprice(project.Id, since("2027-01-01", false))
	left := []string{}
	st.Expect(t, s.db.New().Model(&TimeEntry{}).Where("rate_cents = 4200").Order("date").Pluck("date", &left).Error, nil)
	st.Expect(t, left, []string{"", "2026-12-31"})
}

//
// TestRepriceProject03 - time that may not change is counted, each entry in one place, and stays as it is. It is only
// counted when it would change.
//
func TestRepriceProject03(t *testing.T) {
	s := newProjectTest(t)
	draft := s.draft("Website")
	draft.Tasks = []ProjectTaskInput{{TaskId: s.design.Id}, {TaskId: s.meetings.Id}, {TaskId: s.writing.Id, Billable: new(bool)}}
	project := s.create(draft)
	development := addTask(t, s.db, 33, "Development")

	same := func(e *TimeEntry) { e.RateCents = 11000 }
	skipped := []TimeEntry{
		s.oldTime(project.Id, s.design.Id, func(e *TimeEntry) { e.InvoiceId = 7 }),
		s.oldTime(project.Id, s.design.Id, func(e *TimeEntry) { e.InvoiceId, e.BilledManually = 7, true }),
		s.oldTime(project.Id, s.meetings.Id, func(e *TimeEntry) { e.InvoiceId = 7 }),
		s.oldTime(project.Id, s.design.Id, func(e *TimeEntry) { e.BilledManually = true }),
		s.oldTime(project.Id, s.meetings.Id, nil),
		s.oldTime(project.Id, s.writing.Id, nil),
		s.oldTime(project.Id, development.Id, nil), // Never on the project
		s.oldTime(project.Id, s.design.Id, func(e *TimeEntry) { e.ApprovalStatus = ApprovalApproved }),
		s.oldTime(project.Id, s.design.Id, func(e *TimeEntry) { e.Date = "2026-12-31" }),
		s.oldTime(project.Id, s.design.Id, func(e *TimeEntry) { e.InvoiceId, e.RateCents = 7, 11000 }),
		s.oldTime(project.Id, s.design.Id, func(e *TimeEntry) { e.BilledManually, e.RateCents = true, 11000 }),
		s.oldTime(project.Id, s.meetings.Id, same),
		s.oldTime(project.Id, s.writing.Id, func(e *TimeEntry) { e.Billable, e.RateCents = false, 0 }),
		s.oldTime(project.Id, s.design.Id, same),
	}
	open := s.oldTime(project.Id, s.design.Id, nil)

	st.Assert(t, s.db.New().Create(&TimeSettings{AccountId: 33, LockDate: "2026-12-31"}).Error, nil)

	// Meetings is removed from the project, and Writing is archived in the business.
	st.Assert(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.design.Id}, {TaskId: s.writing.Id}}), nil)
	st.Assert(t, s.db.ArchiveTask(33, s.writing.Id), nil)

	for _, preview := range []bool{true, false} {
		result := s.reprice(project.Id, since("", preview))
		st.Expect(t, result.Entries, 1)
		st.Expect(t, result.DifferenceCents, int64(6800))
		st.Expect(t, result.Skipped, RepriceSkipped{Invoiced: 3, Locked: 6})
	}

	for _, entry := range skipped {
		st.Expect(t, s.entry(entry.Id), entry)
	}

	st.Expect(t, s.price(open.Id), "true 11000 project")

	// Once it is off the invoice, an entry can change. So can one on a task that came back.
	st.Assert(t, s.db.New().Model(&TimeEntry{}).Where("id = ?", skipped[0].Id).Update("invoice_id", 0).Error, nil)
	st.Assert(t, s.db.RestoreTask(33, s.writing.Id), nil)
	result := s.reprice(project.Id, since("", false))
	st.Expect(t, result.Entries, 2)
	st.Expect(t, result.BecameNonBillable, 1)
	st.Expect(t, result.Skipped, RepriceSkipped{Invoiced: 2, Locked: 5})
}

//
// TestRepriceProject04 - each entry is rounded by itself and then added. Three times 20 minutes at 110.00 is 110.01.
//
func TestRepriceProject04(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))

	for i := 0; i < 3; i++ {
		s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.Seconds, e.RoundedSeconds, e.RateCents = 1111, 1200, 11000 })
	}

	s.update(project.Id, func(d *ProjectDraft) { d.Project.RateCents = 12000 })
	result := s.reprice(project.Id, since("", false))
	st.Expect(t, result.Seconds, int64(3600))
	st.Expect(t, result.AmountBeforeCents, int64(11001))
	st.Expect(t, result.AmountAfterCents, int64(12000))
	st.Expect(t, result.DifferenceCents, int64(999))
}

//
// TestRepriceProject05 - a project that becomes non-billable and back switches its time. Time that is not billable is
// worth nothing, whatever rate it has.
//
func TestRepriceProject05(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	entry := s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.RateCents = 11000 })
	odd := s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.Billable, e.RateCents = false, 5000 })

	s.update(project.Id, func(d *ProjectDraft) { d.Project.Type, d.Project.BillBy = ProjectNonBillable, BillByNone })
	result := s.reprice(project.Id, since("", false))
	st.Expect(t, result.Entries, 2)
	st.Expect(t, result.BecameNonBillable, 1)
	st.Expect(t, result.BecameBillable, 0)
	st.Expect(t, result.AmountBeforeCents, int64(11000))
	st.Expect(t, result.AmountAfterCents, int64(0))
	st.Expect(t, result.DifferenceCents, int64(-11000))
	st.Expect(t, s.price(entry.Id), "false 0 non_billable")
	st.Expect(t, s.price(odd.Id), "false 0 non_billable")

	s.update(project.Id, func(d *ProjectDraft) { d.Project.Type, d.Project.BillBy = ProjectFixedFee, BillByProject })
	result = s.reprice(project.Id, since("", false))
	st.Expect(t, result.Entries, 2)
	st.Expect(t, result.BecameBillable, 2)
	st.Expect(t, result.BecameNonBillable, 0)
	st.Expect(t, result.DifferenceCents, int64(22000))
	st.Expect(t, s.price(entry.Id), "true 11000 project")

	// A switch to a rate of 0 changes an entry that is worth nothing either way, and the line has no amount.
	s.update(project.Id, func(d *ProjectDraft) { d.Project.BillBy = BillByNone })
	st.Assert(t, s.db.New().Model(&TimeEntry{}).Updates(map[string]interface{}{"billable": false, "rate_cents": 0}).Error, nil)
	result = s.reprice(project.Id, since("", false))
	st.Expect(t, result.BecameBillable, 2)
	st.Expect(t, result.DifferenceCents, int64(0))
	st.Expect(t, s.price(entry.Id), "true 0 none")

	st.Expect(t, s.activities(), []string{
		"owner updated the rate of unbilled time on Website (\u2212110.00).",
		"owner updated the rate of unbilled time on Website (+220.00).",
		"owner updated the rate of unbilled time on Website.",
	})
}

//
// TestRepriceProject06 - when a project starts to bill by person, each person gets their own rate. An entry whose rate
// stays the same is left alone, also when it now comes from somewhere else.
//
func TestRepriceProject06(t *testing.T) {
	s := newProjectTest(t)
	sam, kim := s.person("sam"), s.person("kim")
	setRate(t, s.db, 33, s.owner.Id, 11000)
	setRate(t, s.db, 33, sam.Id, 9000)
	setRate(t, s.db, 33, kim.Id, 7500)
	st.Assert(t, s.db.ArchiveMember(33, sam.Id), nil)

	project := s.create(s.draft("Website"))
	entries := []TimeEntry{}

	for _, person := range []uint{s.owner.Id, sam.Id, kim.Id, 9999} {
		entries = append(entries, s.oldTime(project.Id, s.design.Id, func(e *TimeEntry) { e.UserId, e.RateCents, e.RateSource = person, 11000, "project" }))
	}

	s.update(project.Id, func(d *ProjectDraft) {
		d.Project.BillBy = BillByPerson
		d.Members = []ProjectMemberInput{{UserId: kim.Id, RateCents: cents(8000)}}
	})

	st.Expect(t, s.reprice(project.Id, since("", false)).Entries, 3)
	st.Expect(t, s.entry(entries[0].Id), entries[0])
	st.Expect(t, s.price(entries[1].Id), "true 9000 member")
	st.Expect(t, s.price(entries[2].Id), "true 8000 person")
	st.Expect(t, s.price(entries[3].Id), "true 0 member")
}

//
// TestRepriceProject07 - a timer that runs is included with the seconds stored so far, and goes on. Deleted time, time on
// another project and time of another business are left alone, and are not counted.
//
func TestRepriceProject07(t *testing.T) {
	s := newProjectTest(t)
	project, other := s.create(s.draft("Website")), s.create(s.draft("Other"))
	timer := s.timer(project.Id, s.design.Id, s.owner.Id)
	deleted := s.oldTime(project.Id, s.design.Id, nil)
	st.Assert(t, s.db.New().Delete(&deleted).Error, nil)
	invoiced := s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.InvoiceId = 7 })
	st.Assert(t, s.db.New().Delete(&invoiced).Error, nil)

	left := []TimeEntry{
		s.entry(deleted.Id),
		s.entry(invoiced.Id),
		s.oldTime(other.Id, s.design.Id, nil),
		s.oldTime(project.Id, s.design.Id, func(e *TimeEntry) { e.AccountId = 34 }),
	}

	result := s.reprice(project.Id, since("", false))
	st.Expect(t, result.Entries, 1)
	st.Expect(t, result.Seconds, int64(3600))
	st.Expect(t, result.AmountAfterCents, int64(11000))
	st.Expect(t, result.Skipped, RepriceSkipped{})

	after := s.entry(timer.Id)
	st.Expect(t, after.TimerStartedAt.Equal(*timer.TimerStartedAt), true)
	st.Expect(t, after.RateCents, int64(11000))

	for _, entry := range left {
		st.Expect(t, s.entry(entry.Id), entry)
	}
}

//
// TestRepriceProject08 - more entries than fit in one statement, all with the same new price. A statement gets 500 ids at
// most, next to a few other values.
//
func TestRepriceProject08(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))

	st.Assert(t, s.db.New().Exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1200)
		INSERT INTO time_entries (created_at, updated_at, account_id, user_id, project_id, task_id, date, seconds, rounded_seconds, billable, rate_cents)
		SELECT ?, ?, 33, ?, ?, ?, '2027-03-02', 3600, 3600, 1, 10000 FROM n`, time.Now(), time.Now(), s.owner.Id, project.Id, s.design.Id).Error, nil)

	size := s.watchStatements()
	result := s.reprice(project.Id, since("", false))
	st.Expect(t, size.largest > 500 && size.largest < 510, true)
	st.Expect(t, result.Entries, 1200)
	st.Expect(t, result.DifferenceCents, int64(1200*1000))

	count := 0
	st.Expect(t, s.db.New().Model(&TimeEntry{}).Where("rate_cents = 11000 AND rate_source = 'project'").Count(&count).Error, nil)
	st.Expect(t, count, 1200)
}

//
// TestRepriceProject09 - an error halfway leaves every entry as it was, and nothing in the feed: a write that fails for
// one entry of many, and a line in the feed that fails after all entries are written.
//
func TestRepriceProject09(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	draft := s.draft("By task")
	draft.Project.BillBy = BillByTask
	byTask := s.create(draft)

	entries := []TimeEntry{
		s.oldTime(project.Id, s.design.Id, nil), s.oldTime(project.Id, s.meetings.Id, nil),
		s.oldTime(byTask.Id, s.design.Id, nil), s.oldTime(byTask.Id, s.meetings.Id, nil),
	}

	// The two tasks of the second project have another rate each, so each is a statement of its own.
	failWrites(t, s.db, fmt.Sprintf("UPDATE ON time_entries WHEN NEW.id = %d", entries[3].Id))
	_, err := s.db.RepriceProject(33, byTask.Id, s.owner.Id, since("", false))
	st.Reject(t, err, nil)
	st.Assert(t, s.db.New().Exec("DROP TRIGGER stop").Error, nil)

	failWrites(t, s.db, "INSERT ON activities")
	_, err = s.db.RepriceProject(33, project.Id, s.owner.Id, since("", false))
	st.Reject(t, err, nil)

	for _, entry := range entries {
		st.Expect(t, s.entry(entry.Id), entry)
	}

	st.Expect(t, s.activities(), []string{})
}

//
// TestRepriceProject10 - what is refused: an archived project, one of another business, a first day that is missing or
// wrong, and unsaved values that are to be written. All problems come together.
//
func TestRepriceProject10(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	entry := s.oldTime(project.Id, s.design.Id, nil)

	try := func(accountId uint, input ProjectRepriceInput) error {
		_, err := s.db.RepriceProject(accountId, project.Id, s.owner.Id, input)

		return err
	}

	expectRefusal(t, try(34, since("", false)), 404, "not_found")
	expectProblem(t, try(33, ProjectRepriceInput{}), map[string]string{"from": "Choose the first day to update."})
	expectProblem(t, try(33, since("2027-02-30", true)), map[string]string{"from": "Use a date such as 2027-03-02."})

	for _, input := range []ProjectRepriceInput{
		{Type: text(ProjectTimeMaterials)},
		{BillBy: text(BillByProject)},
		{RateCents: cents(0)},
		{Tasks: []ProjectTaskInput{}},
		{Members: []ProjectMemberInput{}},
	} {
		input.From = text("")
		expectProblem(t, try(33, input), map[string]string{"preview": "Save the new rates first."})
	}

	expectProblem(t, try(33, ProjectRepriceInput{RateCents: cents(-1)}), map[string]string{
		"from":    "Choose the first day to update.",
		"preview": "Save the new rates first.",
	})

	st.Assert(t, s.db.ArchiveProject(33, project.Id), nil)
	err := try(33, since("", true))
	expectRefusal(t, err, 409, "project_archived")
	st.Expect(t, err.Error(), "This project is archived. Restore it first.")
	st.Expect(t, s.entry(entry.Id), entry)
}

//
// TestRepriceProject11 - a preview of values that are not saved gives the same numbers as saving them and asking again,
// and it saves nothing. This goes for every value, and for lists that add, change and leave out rows.
//
func TestRepriceProject11(t *testing.T) {
	flag := func(value bool) *bool { return &value }

	for name, change := range map[string]func(s *projectTest, sam uint, kim uint) ProjectRepriceInput{
		"rate": func(s *projectTest, sam uint, kim uint) ProjectRepriceInput {
			return ProjectRepriceInput{RateCents: cents(12000)}
		},
		"type": func(s *projectTest, sam uint, kim uint) ProjectRepriceInput {
			return ProjectRepriceInput{Type: text(ProjectNonBillable), BillBy: text(BillByNone)}
		},
		"by task": func(s *projectTest, sam uint, kim uint) ProjectRepriceInput {
			return ProjectRepriceInput{BillBy: text(BillByTask)}
		},
		"by person": func(s *projectTest, sam uint, kim uint) ProjectRepriceInput {
			return ProjectRepriceInput{BillBy: text(BillByPerson)}
		},
		"task switch": func(s *projectTest, sam uint, kim uint) ProjectRepriceInput {
			return ProjectRepriceInput{Tasks: []ProjectTaskInput{{TaskId: s.design.Id, Billable: flag(false)}, {TaskId: s.meetings.Id}, {TaskId: s.writing.Id}}}
		},
		"task rate": func(s *projectTest, sam uint, kim uint) ProjectRepriceInput {
			return ProjectRepriceInput{BillBy: text(BillByTask), Tasks: []ProjectTaskInput{{TaskId: s.design.Id, RateCents: cents(8100)}, {TaskId: s.meetings.Id}}}
		},
		"task left out": func(s *projectTest, sam uint, kim uint) ProjectRepriceInput {
			return ProjectRepriceInput{RateCents: cents(12000), Tasks: []ProjectTaskInput{{TaskId: s.meetings.Id}}}
		},
		"person's rate": func(s *projectTest, sam uint, kim uint) ProjectRepriceInput {
			return ProjectRepriceInput{BillBy: text(BillByPerson), Members: []ProjectMemberInput{{UserId: sam, RateCents: cents(8300)}, {UserId: kim, RateCents: cents(0)}}}
		},
		"nobody's rate": func(s *projectTest, sam uint, kim uint) ProjectRepriceInput {
			return ProjectRepriceInput{BillBy: text(BillByPerson), Members: []ProjectMemberInput{}}
		},
	} {
		s := newProjectTest(t)
		sam, kim := s.person("sam"), s.person("kim")
		setRate(t, s.db, 33, s.owner.Id, 12500)
		setRate(t, s.db, 33, sam.Id, 9000)
		setRate(t, s.db, 33, kim.Id, 7500)

		draft := s.draft("Website")
		draft.Tasks = []ProjectTaskInput{{TaskId: s.design.Id}, {TaskId: s.meetings.Id, RateCents: cents(6000)}, {TaskId: s.writing.Id}}
		draft.Members = []ProjectMemberInput{{UserId: kim.Id, RateCents: cents(7000)}}
		project := s.create(draft)

		for _, person := range []uint{s.owner.Id, sam.Id, kim.Id} {
			for _, task := range []uint{s.design.Id, s.meetings.Id, s.writing.Id} {
				s.time(project.Id, task, func(e *TimeEntry) {
					e.UserId, e.RoundedSeconds = person, 1200
					st.Assert(t, s.db.PriceTimeEntry(e), nil)
				})
			}
		}

		// Writing was removed, and comes back when it is in the list again.
		st.Assert(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.design.Id}, {TaskId: s.meetings.Id}}), nil)

		input := change(s, sam.Id, kim.Id)
		input.From, input.Preview = text(""), true
		before, prices := s.details(project.Id), []TimeEntry{}
		st.Assert(t, s.db.New().Find(&prices).Error, nil)
		guess := s.reprice(project.Id, input)

		after := []TimeEntry{}
		st.Assert(t, s.db.New().Find(&after).Error, nil)
		st.Expect(t, s.details(project.Id), before)
		st.Expect(t, after, prices)

		s.update(project.Id, func(d *ProjectDraft) {
			if input.Type != nil {
				d.Project.Type = *input.Type
			}

			if input.BillBy != nil {
				d.Project.BillBy = *input.BillBy
			}

			if input.RateCents != nil {
				d.Project.RateCents = *input.RateCents
			}

			d.Tasks, d.Members = input.Tasks, input.Members
		})

		if guess.Entries == 0 {
			t.Errorf("the preview of %s changes nothing, so it proves nothing", name)
		}

		saved := s.reprice(project.Id, since("", true))
		real := s.reprice(project.Id, since("", false))
		real.Preview = true

		if fmt.Sprintf("%+v", guess) != fmt.Sprintf("%+v", saved) || fmt.Sprintf("%+v", guess) != fmt.Sprintf("%+v", real) {
			t.Errorf("the preview of %s gives %+v, after saving it gives %+v, and the real run %+v", name, guess, saved, real)
		}
	}
}

//
// TestRepriceProject12 - unsaved values get the checks of an update, with the same messages, and only those. A change
// that the project cannot get because of its invoices is refused, as the update would be.
//
func TestRepriceProject12(t *testing.T) {
	s := newProjectTest(t)
	draft := s.draft("Website")
	draft.Project.BudgetBy, draft.Project.BudgetCents = BudgetByProjectFees, 100
	project := s.create(draft)
	stranger := addPerson(t, s.db, "stranger")

	try := func(input ProjectRepriceInput) error {
		input.From, input.Preview = text(""), true
		_, err := s.db.RepriceProject(33, project.Id, s.owner.Id, input)

		return err
	}

	expectProblem(t, try(ProjectRepriceInput{Type: text("free"), BillBy: text("hour"), RateCents: cents(-1),
		Tasks:   []ProjectTaskInput{{TaskId: 9999}, {TaskId: s.design.Id, RateCents: cents(MaxRateCents + 1)}},
		Members: []ProjectMemberInput{{UserId: stranger.Id, RateCents: cents(-1)}},
	}), map[string]string{
		"type":                 "Choose how this project is paid.",
		"bill_by":              "Choose where the rate comes from.",
		"rate_cents":           RateLimitMessage,
		"tasks.0.task_id":      "Task not found.",
		"tasks.1.rate_cents":   RateLimitMessage,
		"members.0.user_id":    "Person not found.",
		"members.0.rate_cents": RateLimitMessage,
	})
	expectProblem(t, try(ProjectRepriceInput{Type: text(ProjectNonBillable)}), map[string]string{"bill_by": "A non-billable project has no rates."})
	expectProblem(t, try(ProjectRepriceInput{Tasks: []ProjectTaskInput{}}), map[string]string{"tasks": "Pick at least one task."})

	// The budget in money would stop the update, but it is no part of a preview.
	st.Expect(t, try(ProjectRepriceInput{BillBy: text(BillByNone)}), nil)
	st.Expect(t, try(ProjectRepriceInput{Type: text(ProjectNonBillable), BillBy: text(BillByNone)}), nil)

	// A timer stops the update of the task list for now, and not the preview.
	s.timer(project.Id, s.design.Id, s.owner.Id)
	st.Expect(t, try(ProjectRepriceInput{Tasks: []ProjectTaskInput{{TaskId: s.meetings.Id}}}), nil)
	expectRefusal(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.meetings.Id}}), 409, "timer_running")

	s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.InvoiceId = 7 })
	expectRefusal(t, try(ProjectRepriceInput{Type: text(ProjectNonBillable), BillBy: text(BillByNone)}), 409, "has_invoices")
	st.Expect(t, try(ProjectRepriceInput{Type: text(ProjectFixedFee)}), nil)
}

//
// TestRepriceProject13 - an invoice that is made at the same moment gets either all old or all new rates, and its time
// does not change after that. In every second round the invoice has read the rates when the reprice begins.
//
func TestRepriceProject13(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))

	for round := uint(1); round <= 10; round++ {
		for i := 0; i < 5; i++ {
			s.time(project.Id, s.design.Id, nil)
		}

		total, done, hasRead := int64(0), make(chan error), make(chan bool)
		invoiceFirst := round%2 == 0

		go func() {
			done <- s.db.Transaction(func(tx Datastore) error {
				entries := []TimeEntry{}

				if err := tx.New().Where("invoice_id = 0").Find(&entries).Error; err != nil {
					return err
				}

				for _, entry := range entries {
					total += amountOf(entry.Billable, entry.RateCents, entry.RoundedSeconds)
				}

				close(hasRead)

				// A reprice that did not wait for the lock would write now.
				if invoiceFirst {
					time.Sleep(20 * time.Millisecond)
				}

				return tx.New().Model(&TimeEntry{}).Where("invoice_id = 0").Update("invoice_id", round).Error
			})
		}()

		if invoiceFirst {
			<-hasRead
		}

		result, err := s.db.RepriceProject(33, project.Id, s.owner.Id, since("", false))
		st.Assert(t, err, nil)
		st.Assert(t, <-done, nil)

		// The invoice came first, and all of its time was skipped, or it came second and has the new rate everywhere.
		first := result.Entries == 0 && result.Skipped.Invoiced >= 5 && total == 5*4200
		second := result.Entries == 5 && total == 5*11000
		st.Expect(t, first || second, true)
		st.Expect(t, first || !invoiceFirst, true)

		stored := []TimeEntry{}
		st.Assert(t, s.db.New().Where("invoice_id = ?", round).Find(&stored).Error, nil)
		st.Expect(t, len(stored), 5)

		for _, entry := range stored {
			total -= amountOf(entry.Billable, entry.RateCents, entry.RoundedSeconds)
		}

		st.Expect(t, total, int64(0))
	}
}

//
// TestRepriceMember01 - only time of this person, on active projects that bill by person and give them no rate of their
// own, also for a fixed fee. A row with only an hours budget is no rate. The projects come by name, whatever the letter
// case, and two with the same name by id.
//
func TestRepriceMember01(t *testing.T) {
	s := newProjectTest(t)
	sam, kim := s.person("sam"), s.person("kim")
	setRate(t, s.db, 33, sam.Id, 9000)
	member, err := s.db.GetAccountMember(33, sam.Id)
	st.Assert(t, err, nil)

	make := func(name string, billBy string, rows ...ProjectMemberInput) Project {
		draft := s.draft(name)
		draft.Project.BillBy, draft.Members = billBy, rows

		return s.create(draft)
	}

	website := make("Website refresh", BillByPerson, ProjectMemberInput{UserId: sam.Id, BudgetSeconds: cents(3600)}, ProjectMemberInput{UserId: kim.Id, RateCents: cents(1)})
	guide := make("brand guide", BillByPerson)
	s.update(guide.Id, func(d *ProjectDraft) { d.Project.Type = ProjectFixedFee })

	// Another client has a project with the same name.
	draft := s.draft("brand guide")
	draft.Project.ContactId, draft.Project.BillBy = addContact(t, s.db, Contact{Name: "Northwind"}).Id, BillByPerson
	twin := s.create(draft)
	quiet := make("Quiet", BillByPerson)
	own := make("Own rate", BillByPerson, ProjectMemberInput{UserId: sam.Id, RateCents: cents(0)})
	byProject, old := make("By project", BillByProject), make("Old", BillByPerson)

	by := func(person uint) func(e *TimeEntry) {
		return func(e *TimeEntry) { e.UserId, e.RateCents = person, 8000 }
	}

	changed := []TimeEntry{s.time(website.Id, s.design.Id, by(sam.Id)), s.time(website.Id, s.meetings.Id, by(sam.Id)), s.time(guide.Id, s.design.Id, by(sam.Id)), s.time(twin.Id, s.design.Id, by(sam.Id))}
	left := []TimeEntry{
		s.oldTime(website.Id, s.design.Id, by(kim.Id)),
		s.oldTime(quiet.Id, s.design.Id, by(kim.Id)),
		s.oldTime(quiet.Id, s.design.Id, func(e *TimeEntry) { e.UserId, e.RateCents = sam.Id, 9000 }),
		s.oldTime(own.Id, s.design.Id, by(sam.Id)),
		s.oldTime(byProject.Id, s.design.Id, by(sam.Id)),
		s.oldTime(old.Id, s.design.Id, by(sam.Id)),
		s.oldTime(guide.Id, s.design.Id, func(e *TimeEntry) { e.UserId, e.InvoiceId = sam.Id, 7 }),
		s.oldTime(website.Id, s.design.Id, func(e *TimeEntry) { e.UserId, e.BilledManually = sam.Id, true }),
		s.oldTime(guide.Id, s.design.Id, func(e *TimeEntry) { e.UserId, e.Date = sam.Id, "2026-12-31" }),
	}
	st.Assert(t, s.db.ArchiveProject(33, old.Id), nil)

	input := MemberRepriceInput{RepriceInput: RepriceInput{From: text("2027-01-01"), Preview: true}}
	want := RepriceResult{
		Preview:           true,
		From:              "2027-01-01",
		Entries:           4,
		Seconds:           14400,
		AmountBeforeCents: 32000,
		AmountAfterCents:  36000,
		DifferenceCents:   4000,
		Skipped:           RepriceSkipped{Invoiced: 1, Locked: 1},
		Projects: []RepricedProject{
			{Id: guide.Id, Name: "brand guide", Entries: 1, DifferenceCents: 1000},
			{Id: twin.Id, Name: "brand guide", Entries: 1, DifferenceCents: 1000},
			{Id: website.Id, Name: "Website refresh", Entries: 2, DifferenceCents: 2000},
		},
	}

	result, err := s.db.RepriceMember(33, member.Id, s.owner.Id, input)
	st.Expect(t, err, nil)
	st.Expect(t, result, want)
	st.Expect(t, s.activities(), []string{})
	st.Expect(t, s.entry(changed[0].Id), changed[0])

	input.Preview, want.Preview = false, false
	result, err = s.db.RepriceMember(33, member.Id, s.owner.Id, input)
	st.Expect(t, err, nil)
	st.Expect(t, result, want)

	for _, entry := range changed {
		st.Expect(t, s.price(entry.Id), "true 9000 member")
	}

	for _, entry := range left {
		st.Expect(t, s.entry(entry.Id), entry)
	}

	st.Expect(t, s.activities(), []string{
		"owner updated the rate of unbilled time on brand guide (+10.00).",
		"owner updated the rate of unbilled time on brand guide (+10.00).",
		"owner updated the rate of unbilled time on Website refresh (+20.00).",
	})
}

//
// TestRepriceMember02 - a preview of a default rate that is not saved gives the numbers of after saving it, and saves
// nothing. It can only be previewed, and has the limits of every rate. Somebody who has left can be repriced too.
//
func TestRepriceMember02(t *testing.T) {
	s := newProjectTest(t)
	sam := s.person("sam")
	setRate(t, s.db, 33, sam.Id, 9000)
	st.Assert(t, s.db.ArchiveMember(33, sam.Id), nil)
	member, err := s.db.GetAccountMember(33, sam.Id)
	st.Assert(t, err, nil)

	draft := s.draft("Website")
	draft.Project.BillBy = BillByPerson
	project := s.create(draft)
	s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.UserId, e.RateCents = sam.Id, 9000 })

	try := func(accountId uint, from *string, preview bool, rate *int64) (RepriceResult, error) {
		return s.db.RepriceMember(accountId, member.Id, s.owner.Id, MemberRepriceInput{RepriceInput: RepriceInput{From: from, Preview: preview}, DefaultRateCents: rate})
	}

	guess, err := try(33, text(""), true, cents(9500))
	st.Expect(t, err, nil)
	st.Expect(t, guess.Entries, 1)
	st.Expect(t, guess.DifferenceCents, int64(500))
	expectMember(t, s.db, 33, sam.Id, RoleMember, 9000, true)

	setRate(t, s.db, 33, sam.Id, 9500)
	saved, err := try(33, text(""), true, nil)
	st.Expect(t, err, nil)
	st.Expect(t, saved, guess)

	_, err = try(33, nil, false, cents(-1))
	expectProblem(t, err, map[string]string{
		"from":               "Choose the first day to update.",
		"preview":            "Save the new rates first.",
		"default_rate_cents": RateLimitMessage,
	})
	_, err = try(33, text("soon"), true, cents(MaxRateCents+1))
	expectProblem(t, err, map[string]string{"from": "Use a date such as 2027-03-02.", "default_rate_cents": RateLimitMessage})
	_, err = try(34, text(""), true, nil)
	expectRefusal(t, err, 404, "not_found")
	st.Expect(t, err.Error(), "Member not found.")

	// Without any project that uses the rate there is nothing to do, and the list is a list and not nil.
	s.update(project.Id, func(d *ProjectDraft) { d.Project.BillBy = BillByProject })
	result, err := try(33, text(""), false, nil)
	st.Expect(t, err, nil)
	st.Expect(t, result, RepriceResult{Projects: []RepricedProject{}})
}

//
// TestRepriceMember03 - a person can have more projects than fit in one statement.
//
func TestRepriceMember03(t *testing.T) {
	s := newProjectTest(t)
	setRate(t, s.db, 33, s.owner.Id, 9000)
	member, err := s.db.GetAccountMember(33, s.owner.Id)
	st.Assert(t, err, nil)

	for _, sql := range []string{
		`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1100)
			INSERT INTO projects (id, created_at, updated_at, account_id, contact_id, name, bill_by, budget_includes_non_billable, budget_alert_percent)
			SELECT i, '2027-01-01', '2027-01-01', 33, 1, 'Project ' || i, 'person', 1, 80 FROM n`,
		fmt.Sprintf(`INSERT INTO project_tasks (created_at, updated_at, account_id, project_id, task_id, billable) SELECT created_at, updated_at, 33, id, %d, 1 FROM projects`, s.design.Id),
		fmt.Sprintf(`INSERT INTO time_entries (created_at, updated_at, account_id, user_id, project_id, task_id, seconds, rounded_seconds, billable)
			SELECT created_at, updated_at, 33, %d, id, %d, 3600, 3600, 1 FROM projects`, s.owner.Id, s.design.Id),
	} {
		st.Assert(t, s.db.New().Exec(sql).Error, nil)
	}

	size := s.watchStatements()
	result, err := s.db.RepriceMember(33, member.Id, s.owner.Id, MemberRepriceInput{RepriceInput: RepriceInput{From: text("")}})
	st.Expect(t, err, nil)
	st.Expect(t, size.largest > 500 && size.largest < 510, true)
	st.Expect(t, result.Entries, 1100)
	st.Expect(t, len(result.Projects), 1100)
	st.Expect(t, result.DifferenceCents, int64(1100*9000))
	st.Expect(t, len(s.activities()), 1100)
}

//
// TestRepriceMember04 - an error at the last of several projects leaves the time on all of them as it was, and nothing in
// the feed.
//
func TestRepriceMember04(t *testing.T) {
	s := newProjectTest(t)
	setRate(t, s.db, 33, s.owner.Id, 9000)
	member, err := s.db.GetAccountMember(33, s.owner.Id)
	st.Assert(t, err, nil)
	entries := []TimeEntry{}

	for _, name := range []string{"First", "Second"} {
		draft := s.draft(name)
		draft.Project.BillBy = BillByPerson
		entries = append(entries, s.oldTime(s.create(draft).Id, s.design.Id, nil))
	}

	failWrites(t, s.db, "INSERT ON activities WHEN NEW.name = 'Second'")
	_, err = s.db.RepriceMember(33, member.Id, s.owner.Id, MemberRepriceInput{RepriceInput: RepriceInput{From: text("")}})
	st.Reject(t, err, nil)

	for _, entry := range entries {
		st.Expect(t, s.entry(entry.Id), entry)
	}

	st.Expect(t, s.activities(), []string{})
}

//
// TestSavePrices01 - an entry that is on an invoice is not written, whoever asks for it. The call then fails, so that
// the others get no new price either.
//
func TestSavePrices01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	open := s.oldTime(project.Id, s.design.Id, nil)
	invoiced := s.oldTime(project.Id, s.design.Id, func(e *TimeEntry) { e.InvoiceId = 7 })
	rate := rates.Rate{Billable: true, RateCents: 11000, Source: "project"}

	err := s.db.Transaction(func(tx Datastore) error { return savePrices(tx, 33, []uint{open.Id, invoiced.Id}, rate) })
	st.Reject(t, err, nil)
	st.Expect(t, s.entry(open.Id), open)
	st.Expect(t, s.entry(invoiced.Id), invoiced)

	st.Reject(t, savePrices(s.db, 34, []uint{open.Id}, rate), nil)
	st.Reject(t, savePrices(s.db, 33, []uint{invoiced.Id}, rate), nil)
	st.Expect(t, s.entry(open.Id), open)
	st.Expect(t, s.entry(invoiced.Id), invoiced)

	st.Expect(t, savePrices(s.db, 33, []uint{open.Id}, rate), nil)
	st.Expect(t, s.price(open.Id), "true 11000 project")
}

//
// TestRepricePrecision01 - the amounts come from the money package, to the cent, also for the highest rate.
//
func TestRepricePrecision01(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	s.update(project.Id, func(d *ProjectDraft) { d.Project.RateCents = MaxRateCents - 1 })

	for i := 0; i < 2; i++ {
		s.time(project.Id, s.design.Id, func(e *TimeEntry) { e.RoundedSeconds = 86399 })
	}

	result := s.reprice(project.Id, since("", true))
	st.Expect(t, result.AmountAfterCents, 2*money.ForSeconds(99999999, 86399))
	st.Expect(t, result.AmountAfterCents, int64(2*2399972198))
}

/* End File */
