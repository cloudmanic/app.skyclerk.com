//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"sort"
	"strings"
)

const (
	maxPickerProjects = 1000
	maxRecentPairs    = 5
	maxRecentEntries  = 200 // How far back to look for the recent pairs
)

// trackableTasks is the end of a query over every task on a project that CheckTrackable allows, as "pt", "p" and "t".
// Its argument is the business.
const trackableTasks = `project_tasks pt
	JOIN projects p ON p.id = pt.project_id AND p.account_id = pt.account_id AND p.archived_at IS NULL
	JOIN tasks t ON t.id = pt.task_id AND t.account_id = pt.account_id AND t.archived_at IS NULL
	WHERE pt.account_id = ? AND pt.archived_at IS NULL`

// TimerPicker is everything that a person can track time to. Members read it too, so it has its own small types: a
// Project or a Task in it would show them rates and budgets.
type TimerPicker struct {
	Recent    []PickerPair   `json:"recent"`    // The newest first. Each is in Clients too
	LastUsed  *PickerPair    `json:"last_used"` // The first of Recent
	Clients   []PickerClient `json:"clients"`
	Truncated bool           `json:"truncated"` // True when more projects match than the list can hold
}

// PickerPair is a project and a task that a timer can start with.
type PickerPair struct {
	ProjectId uint `json:"project_id"`
	TaskId    uint `json:"task_id"`
}

// PickerClient is a client with its projects.
type PickerClient struct {
	Id       uint            `json:"id"`
	Name     string          `json:"name"`
	Projects []PickerProject `json:"projects"`
}

// PickerProject is a project with its tasks.
type PickerProject struct {
	Id       uint         `json:"id"`
	Name     string       `json:"name"`
	Code     string       `json:"code"`
	Billable bool         `json:"billable"`
	Tasks    []PickerTask `json:"tasks"`
}

// PickerTask is a task on a project. Billable is what time on it would be.
type PickerTask struct {
	Id       uint   `json:"id"`
	Name     string `json:"name"`
	Billable bool   `json:"billable"`
}

// pickerRow is a project with the name of its client, before it has its tasks.
type pickerRow struct {
	PickerProject
	ClientId   uint
	ClientName string
}

//
// GetTimerPicker returns what this person can track time to, and what they used last. Search is text in the name or the
// code of the project or in the name of the client. Recent projects are there whether they match or not.
//
func (t *DB) GetTimerPicker(accountId uint, userId uint, search string) (TimerPicker, error) {
	picker := TimerPicker{Recent: []PickerPair{}, Clients: []PickerClient{}}
	recent, err := recentPairs(t, accountId, userId)

	if err != nil {
		return TimerPicker{}, err
	}

	rows, err := pickerProjects(t, accountId)

	if err != nil {
		return TimerPicker{}, err
	}

	rows, picker.Truncated = choosePickerProjects(rows, search, recent)
	tasks, err := pickerTasks(t, accountId, rows)

	if err != nil {
		return TimerPicker{}, err
	}

	pairs := map[PickerPair]bool{}

	for _, row := range rows {
		// Somebody can take the last task off a project between two of the queries.
		if len(tasks[row.Id]) == 0 {
			continue
		}

		for _, task := range tasks[row.Id] {
			task.Billable = task.Billable && row.Billable
			row.Tasks = append(row.Tasks, task)
			pairs[PickerPair{ProjectId: row.Id, TaskId: task.Id}] = true
		}

		if last := len(picker.Clients) - 1; last < 0 || picker.Clients[last].Id != row.ClientId {
			picker.Clients = append(picker.Clients, PickerClient{Id: row.ClientId, Name: row.ClientName})
		}

		client := &picker.Clients[len(picker.Clients)-1]
		client.Projects = append(client.Projects, row.PickerProject)
	}

	for _, pair := range recent {
		if pairs[pair] {
			picker.Recent = append(picker.Recent, pair)
		}
	}

	if len(picker.Recent) > 0 {
		picker.LastUsed = &picker.Recent[0]
	}

	return picker, nil
}

// ------------------ Helper Functions --------------------- //

//
// recentPairs returns the pairs that this person used last and can still track to, the newest first. The id says what
// is newest: the date can be last week for time that was typed today, and updated_at changes when a rate does.
//
func recentPairs(db Datastore, accountId uint, userId uint) ([]PickerPair, error) {
	sql := `SELECT e.project_id, e.task_id FROM (
			SELECT id, project_id, task_id FROM time_entries
			WHERE account_id = ? AND user_id = ? AND deleted_at IS NULL
			ORDER BY id DESC LIMIT ?
		) e JOIN ` + trackableTasks + ` AND pt.project_id = e.project_id AND pt.task_id = e.task_id
		GROUP BY e.project_id, e.task_id ORDER BY MAX(e.id) DESC LIMIT ?`

	pairs := []PickerPair{}
	err := db.New().Raw(sql, accountId, userId, maxRecentEntries, accountId, maxRecentPairs).Scan(&pairs).Error

	return pairs, err
}

//
// pickerProjects returns every project that somebody can track to, in the order of the list. It sorts in Go, because
// SQLite ignores letter case only for A to Z.
//
func pickerProjects(db Datastore, accountId uint) ([]pickerRow, error) {
	sql := `SELECT p.id, p.name, p.code, p.type, p.contact_id, c.ContactsName AS company,
			c.ContactsFirstName AS first_name, c.ContactsLastName AS last_name
		FROM projects p
		LEFT JOIN Contacts c ON c.ContactsId = p.contact_id AND c.ContactsAccountId = p.account_id
		WHERE p.account_id = ? AND p.id IN (SELECT pt.project_id FROM ` + trackableTasks + `)`

	found := []struct {
		Id        uint
		Name      string
		Code      string
		Type      string
		ContactId uint
		Company   string
		FirstName string
		LastName  string
	}{}

	if err := db.New().Raw(sql, accountId, accountId).Scan(&found).Error; err != nil {
		return nil, err
	}

	rows := []pickerRow{}

	for _, project := range found {
		client := Contact{Name: project.Company, FirstName: project.FirstName, LastName: project.LastName}
		rows = append(rows, pickerRow{
			PickerProject: PickerProject{Id: project.Id, Name: project.Name, Code: project.Code, Billable: project.Type != ProjectNonBillable},
			ClientId:      project.ContactId,
			ClientName:    client.DisplayName(),
		})
	}

	sort.Slice(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]

		// Two clients can have the same name, and their projects must not mix.
		if a.ClientId != b.ClientId {
			return nameBefore(a.ClientName, a.ClientId, b.ClientName, b.ClientId)
		}

		return nameBefore(a.Name, a.Id, b.Name, b.Id)
	})

	return rows, nil
}

//
// choosePickerProjects returns the projects that match the search, up to the limit, and the ones with a recent pair. It
// also says whether the limit left any out.
//
func choosePickerProjects(rows []pickerRow, search string, recent []PickerPair) ([]pickerRow, bool) {
	isRecent := map[uint]bool{}

	for _, pair := range recent {
		isRecent[pair.ProjectId] = true
	}

	search = strings.ToLower(search)
	chosen, matches := []pickerRow{}, 0

	for _, row := range rows {
		isMatch := row.matches(search)

		if isMatch {
			matches++
		}

		if (isMatch && matches <= maxPickerProjects) || isRecent[row.Id] {
			chosen = append(chosen, row)
		}
	}

	return chosen, matches > maxPickerProjects
}

//
// matches says whether the text, in small letters, is in a name that the reply shows. A contact person at a company is
// not one of them, so nobody can find out here who that is.
//
func (r pickerRow) matches(search string) bool {
	return strings.Contains(strings.ToLower(r.Name), search) ||
		strings.Contains(strings.ToLower(r.Code), search) ||
		strings.Contains(strings.ToLower(r.ClientName), search)
}

//
// pickerTasks returns the tasks of these projects that somebody can track to, by name, under the id of the project.
//
func pickerTasks(db Datastore, accountId uint, projects []pickerRow) (map[uint][]PickerTask, error) {
	ids := []uint{}

	for _, project := range projects {
		ids = append(ids, project.Id)
	}

	rows := []struct {
		PickerTask
		ProjectId uint
	}{}

	sql := "SELECT pt.project_id, t.id, t.name, pt.billable FROM " + trackableTasks + " AND pt.project_id IN (?)"

	if err := db.New().Raw(sql, accountId, ids).Scan(&rows).Error; err != nil {
		return nil, err
	}

	sort.Slice(rows, func(i, j int) bool { return nameBefore(rows[i].Name, rows[i].Id, rows[j].Name, rows[j].Id) })
	tasks := map[uint][]PickerTask{}

	for _, row := range rows {
		tasks[row.ProjectId] = append(tasks[row.ProjectId], row.PickerTask)
	}

	return tasks, nil
}

//
// nameBefore sorts by name without regard to letter case, and then by id, so that the order never changes by itself.
//
func nameBefore(a string, aId uint, b string, bId uint) bool {
	if a, b := strings.ToLower(a), strings.ToLower(b); a != b {
		return a < b
	}

	return aId < bId
}

/* End File */
