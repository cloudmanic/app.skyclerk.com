//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"testing"

	"github.com/nbio/st"
)

//
// TestUpdateProjectMembers01 - a rate of 0 and no rate differ, a row that says nothing is not stored, and somebody who
// is not in the list loses their row.
//
func TestUpdateProjectMembers01(t *testing.T) {
	s := newProjectTest(t)
	sam, kim := s.person("sam"), s.person("kim")
	project := s.create(s.draft("Website"))
	st.Expect(t, len(s.details(project.Id).Members), 0)

	s.age(project.Id)
	st.Expect(t, s.db.UpdateProjectMembers(33, project.Id, []ProjectMemberInput{
		{UserId: sam.Id, RateCents: cents(0)},
		{UserId: kim.Id, RateCents: cents(9000), BudgetSeconds: cents(3600)},
		{UserId: s.owner.Id},
	}), nil)

	st.Expect(t, s.details(project.Id).Members, []ProjectMemberDetails{
		{UserId: kim.Id, Name: "kim Test", RateCents: cents(9000), BudgetSeconds: cents(3600)},
		{UserId: sam.Id, Name: "sam Test", RateCents: cents(0)},
	})
	st.Expect(t, justNow(s.details(project.Id).UpdatedAt), true)

	// The same list again writes nothing.
	s.age(project.Id)
	st.Expect(t, s.db.UpdateProjectMembers(33, project.Id, []ProjectMemberInput{
		{UserId: sam.Id, RateCents: cents(0)},
		{UserId: kim.Id, RateCents: cents(9000), BudgetSeconds: cents(3600)},
	}), nil)
	st.Expect(t, justNow(s.details(project.Id).UpdatedAt), false)

	// A row whose two values are nil goes, and so does one that is not sent. The other keeps its row.
	before := ProjectMember{}
	st.Assert(t, s.db.New().Where("user_id = ?", kim.Id).First(&before).Error, nil)
	st.Expect(t, s.db.UpdateProjectMembers(33, project.Id, []ProjectMemberInput{{UserId: sam.Id}, {UserId: kim.Id, BudgetSeconds: cents(0)}}), nil)

	rows := []ProjectMember{}
	st.Expect(t, s.db.New().Find(&rows).Error, nil)
	st.Assert(t, len(rows), 1)
	st.Expect(t, rows[0].Id, before.Id)
	st.Expect(t, rows[0].RateCents == nil, true)
	st.Expect(t, *rows[0].BudgetSeconds, int64(0))

	st.Expect(t, s.db.UpdateProjectMembers(33, project.Id, nil), nil)
	st.Expect(t, len(s.details(project.Id).Members), 0)
}

//
// TestUpdateProjectMembers02 - only somebody in the business gets a row. Somebody who left keeps theirs, and can
// still be sent back.
//
func TestUpdateProjectMembers02(t *testing.T) {
	s := newProjectTest(t)
	sam, kim, stranger := s.person("sam"), s.person("kim"), addPerson(t, s.db, "stranger")
	project := s.create(s.draft("Website"))

	rate := func(id uint) ProjectMemberInput { return ProjectMemberInput{UserId: id, RateCents: cents(9000)} }
	st.Expect(t, s.db.UpdateProjectMembers(33, project.Id, []ProjectMemberInput{rate(sam.Id)}), nil)
	st.Assert(t, s.db.ArchiveMember(33, sam.Id), nil)
	st.Assert(t, s.db.ArchiveMember(33, kim.Id), nil)
	st.Expect(t, len(s.details(project.Id).Members), 1)
	st.Expect(t, s.db.UpdateProjectMembers(33, project.Id, []ProjectMemberInput{rate(sam.Id)}), nil)

	err := s.db.UpdateProjectMembers(33, project.Id, []ProjectMemberInput{
		rate(sam.Id),
		rate(kim.Id),
		rate(stranger.Id),
		rate(sam.Id),
		{UserId: s.owner.Id, RateCents: cents(-1), BudgetSeconds: cents(360000001)},
		{UserId: 0},
	})

	expectProblem(t, err, map[string]string{
		"members.1.user_id":        "Person not found.",
		"members.2.user_id":        "Person not found.",
		"members.3.user_id":        "This person is in the list twice.",
		"members.4.rate_cents":     "The rate must be between 0 and 1,000,000.00.",
		"members.4.budget_seconds": "This budget is too large.",
		"members.5.user_id":        "Person not found.",
	})
	st.Expect(t, len(s.details(project.Id).Members), 1)
}

/* End File */
