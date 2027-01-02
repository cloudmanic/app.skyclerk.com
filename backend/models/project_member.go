//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"fmt"
	"reflect"
	"sort"
	"strings"
	"time"
)

// ProjectMember is the rate or the hours budget that a person has on one project. It says nothing about access:
// everybody in the business can track time to every active project, and most people have no row.
type ProjectMember struct {
	Id            uint      `gorm:"primary_key" json:"id"`
	CreatedAt     time.Time `sql:"not null" json:"created_at"`
	UpdatedAt     time.Time `sql:"not null" json:"updated_at"`
	AccountId     uint      `sql:"not null" gorm:"index" json:"account_id"`
	ProjectId     uint      `sql:"not null" gorm:"unique_index:idx_project_members_project_user" json:"project_id"`
	UserId        uint      `sql:"not null" gorm:"unique_index:idx_project_members_project_user;index" json:"user_id"`
	RateCents     *int64    `json:"rate_cents"`     // Used when the project bills by person. Nil = the person's default rate, 0 = free
	BudgetSeconds *int64    `json:"budget_seconds"` // Used for person_hours. Nil = not counted, 0 = over from the first second
}

// ProjectMemberInput is a row of the list of people that somebody sends.
type ProjectMemberInput struct {
	UserId        uint   `json:"user_id"`
	RateCents     *int64 `json:"rate_cents"`
	BudgetSeconds *int64 `json:"budget_seconds"`
}

// ProjectMemberDetails is a person with their own rate or budget on a project, as the API shows it.
type ProjectMemberDetails struct {
	UserId        uint   `json:"user_id"`
	Name          string `json:"name"`
	RateCents     *int64 `json:"rate_cents"`
	BudgetSeconds *int64 `json:"budget_seconds"`
}

// projectMemberPlan is what a new list of people changes on a project.
type projectMemberPlan struct {
	save   []ProjectMember // New rows, which have no id yet, and changed ones
	remove []uint          // The ids of the rows that go
}

// ------------------ Helper Functions --------------------- //

//
// planProjectMembers checks a list of people and works out what it changes. A project that is not saved yet has the
// id 0 and no rows. Every problem is added to problems, and the plan may be used only when there are none.
//
func planProjectMembers(tx Datastore, accountId uint, projectId uint, inputs []ProjectMemberInput, problems map[string]string) (projectMemberPlan, error) {
	plan := projectMemberPlan{}
	people, err := activeMemberIds(tx, accountId)

	if err != nil {
		return plan, err
	}

	list := []ProjectMember{}

	if err := tx.New().Where("account_id = ? AND project_id = ?", accountId, projectId).Find(&list).Error; err != nil {
		return plan, err
	}

	rows := map[uint]ProjectMember{}

	for _, row := range list {
		rows[row.UserId] = row
	}

	sent, kept := map[uint]bool{}, map[uint]bool{}

	for key, input := range inputs {
		path := fmt.Sprintf("members.%d.", key)
		row, hasRow := rows[input.UserId]

		// Somebody who has left keeps the row they have, but cannot get a new one.
		if !people[input.UserId] && !hasRow {
			problems[path+"user_id"] = "Person not found."
		} else if sent[input.UserId] {
			problems[path+"user_id"] = "This person is in the list twice."
		}

		sent[input.UserId] = true
		checkRate(problems, path+"rate_cents", input.RateCents)
		checkBudgetSeconds(problems, path+"budget_seconds", input.BudgetSeconds)

		// Without a rate and a budget the row says nothing.
		if input.RateCents == nil && input.BudgetSeconds == nil {
			continue
		}

		kept[input.UserId] = true
		changed := row
		changed.AccountId, changed.UserId = accountId, input.UserId
		changed.RateCents, changed.BudgetSeconds = input.RateCents, input.BudgetSeconds

		if !hasRow || !reflect.DeepEqual(changed, row) {
			plan.save = append(plan.save, changed)
		}
	}

	for _, row := range list {
		if !kept[row.UserId] {
			plan.remove = append(plan.remove, row.Id)
		}
	}

	return plan, nil
}

//
// apply writes the plan and says whether it changed anything.
//
func (p projectMemberPlan) apply(tx Datastore, accountId uint, projectId uint) (bool, error) {
	if len(p.remove) > 0 {
		if err := tx.New().Where("account_id = ? AND id IN (?)", accountId, p.remove).Delete(&ProjectMember{}).Error; err != nil {
			return false, err
		}
	}

	for _, row := range p.save {
		if row.Id == 0 {
			row.ProjectId = projectId

			if err := tx.New().Create(&row).Error; err != nil {
				return false, err
			}

			continue
		}

		changes := map[string]interface{}{"rate_cents": row.RateCents, "budget_seconds": row.BudgetSeconds}

		if err := tx.New().Model(&ProjectMember{}).Where("account_id = ? AND id = ?", accountId, row.Id).Updates(changes).Error; err != nil {
			return false, err
		}
	}

	return len(p.save) > 0 || len(p.remove) > 0, nil
}

//
// activeMemberIds says who is in the business now.
//
func activeMemberIds(tx Datastore, accountId uint) (map[uint]bool, error) {
	ids := []uint{}

	if err := tx.New().Model(&AccountMember{}).Where("account_id = ? AND archived_at IS NULL", accountId).Pluck("user_id", &ids).Error; err != nil {
		return nil, err
	}

	people := map[uint]bool{}

	for _, id := range ids {
		people[id] = true
	}

	return people, nil
}

//
// projectMemberDetails returns the people with their own rate or budget on a project, by name. Somebody who has left
// the business still has a name.
//
func projectMemberDetails(db Datastore, accountId uint, projectId uint) ([]ProjectMemberDetails, error) {
	sql := `SELECT pm.user_id, pm.rate_cents, pm.budget_seconds, u.first_name, u.last_name, u.email
		FROM project_members pm
		LEFT JOIN users u ON u.id = pm.user_id
		WHERE pm.account_id = ? AND pm.project_id = ?
		ORDER BY pm.user_id`

	rows := []struct {
		ProjectMemberDetails
		FirstName string
		LastName  string
		Email     string
	}{}

	if err := db.New().Raw(sql, accountId, projectId).Scan(&rows).Error; err != nil {
		return nil, err
	}

	members := []ProjectMemberDetails{}

	for _, row := range rows {
		row.ProjectMemberDetails.Name = PersonName(row.FirstName, row.LastName, row.Email)
		members = append(members, row.ProjectMemberDetails)
	}

	sort.SliceStable(members, func(i, j int) bool {
		return strings.ToLower(members[i].Name) < strings.ToLower(members[j].Name)
	})

	return members, nil
}

/* End File */
