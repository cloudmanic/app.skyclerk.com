//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/nbio/st"
)

//
// picker returns the picker of the owner in business 33.
//
func (s *projectTest) picker(search string) TimerPicker {
	s.t.Helper()
	picker, err := s.db.GetTimerPicker(33, s.owner.Id, search)
	st.Assert(s.t, err, nil)

	return picker
}

//
// outline writes the clients of a picker as "Client: Project (Task, Task), Project (Task); Client: ...". A star marks
// what is billable.
//
func outline(picker TimerPicker) string {
	// star returns the mark of something billable.
	star := func(billable bool) string {
		if billable {
			return "*"
		}

		return ""
	}

	clients := []string{}

	for _, client := range picker.Clients {
		projects := []string{}

		for _, project := range client.Projects {
			tasks := []string{}

			for _, task := range project.Tasks {
				tasks = append(tasks, task.Name+star(task.Billable))
			}

			projects = append(projects, project.Name+star(project.Billable)+" ("+strings.Join(tasks, ", ")+")")
		}

		clients = append(clients, client.Name+": "+strings.Join(projects, ", "))
	}

	return strings.Join(clients, "; ")
}

//
// pairsOf returns every pair of project and task in a picker.
//
func pairsOf(picker TimerPicker) map[PickerPair]bool {
	pairs := map[PickerPair]bool{}

	for _, client := range picker.Clients {
		for _, project := range client.Projects {
			for _, task := range project.Tasks {
				pairs[PickerPair{project.Id, task.Id}] = true
			}
		}
	}

	return pairs
}

//
// with stores a project with one task for a client.
//
func (s *projectTest) with(client Contact, name string, task Task) Project {
	draft := s.draft(name)
	draft.Project.ContactId = client.Id
	draft.Tasks = []ProjectTaskInput{{TaskId: task.Id}}

	return s.create(draft)
}

//
// TestGetTimerPicker01 - a business without projects gets empty lists, and not null.
//
func TestGetTimerPicker01(t *testing.T) {
	s := newProjectTest(t)
	body, err := json.Marshal(s.picker(""))
	st.Expect(t, err, nil)
	st.Expect(t, string(body), `{"recent":[],"last_used":null,"clients":[],"truncated":false}`)

	body, _ = json.Marshal(s.picker("web"))
	st.Expect(t, string(body), `{"recent":[],"last_used":null,"clients":[],"truncated":false}`)
}

//
// TestGetTimerPicker02 - clients, projects and tasks go by name without regard to letter case, also for letters with an
// accent. A person without a company goes by their own name. Two clients with one name do not mix.
//
func TestGetTimerPicker02(t *testing.T) {
	s := newProjectTest(t)
	zoe := addContact(t, s.db, Contact{Name: "zebra"})
	bob := addContact(t, s.db, Contact{FirstName: "bob", LastName: "Stone"})
	emil := addContact(t, s.db, Contact{Name: "Émile B"})
	emma := addContact(t, s.db, Contact{Name: "émile a"})
	twin := addContact(t, s.db, Contact{Name: "Acme Studio"})

	for _, client := range []Contact{zoe, bob, emil, emma} {
		s.with(client, "One", s.design)
	}

	s.with(twin, "a", s.design)
	s.with(twin, "c", s.design)
	s.with(s.acme, "Éclair B", s.design)
	s.with(s.acme, "éclair a", s.design)
	s.with(s.acme, "d", s.design)

	draft := s.draft("B")
	first, last := addTask(t, s.db, 33, "admin"), addTask(t, s.db, 33, "Travel")
	draft.Tasks = []ProjectTaskInput{{TaskId: last.Id}, {TaskId: s.design.Id}, {TaskId: first.Id}, {TaskId: s.meetings.Id}}
	s.create(draft)

	st.Expect(t, outline(s.picker("")), "Acme Studio: B* (admin*, Design*, Meetings*, Travel*), d* (Design*), éclair a* (Design*), Éclair B* (Design*); "+
		"Acme Studio: a* (Design*), c* (Design*); bob Stone: One* (Design*); zebra: One* (Design*); émile a: One* (Design*); Émile B: One* (Design*)")
}

//
// TestGetTimerPicker03 - what nobody can track to is left out, with the clients that have nothing else. So is
// everything of another business.
//
func TestGetTimerPicker03(t *testing.T) {
	s := newProjectTest(t)
	quiet := addContact(t, s.db, Contact{Name: "Quiet"})
	project := s.create(s.draft("Website"))
	old := s.with(s.acme, "Old", s.design)
	s.with(quiet, "Only writing", s.writing)
	s.with(quiet, "Archived", s.design)
	s.project34("Theirs")

	st.Expect(t, outline(s.picker("")), "Acme Studio: Old* (Design*), Website* (Design*, Meetings*); Quiet: Archived* (Design*), Only writing* (Writing)")

	st.Assert(t, s.db.ArchiveProject(33, old.Id), nil)
	st.Assert(t, s.db.New().Model(&Project{}).Where("name = 'Archived'").UpdateColumn("archived_at", time.Now()).Error, nil)
	st.Assert(t, s.db.ArchiveTask(33, s.writing.Id), nil)

	// A task with time keeps its row when it is removed.
	s.time(project.Id, s.meetings.Id, nil)
	st.Assert(t, s.db.UpdateProjectTasks(33, project.Id, []ProjectTaskInput{{TaskId: s.design.Id}}), nil)

	st.Expect(t, outline(s.picker("")), "Acme Studio: Website* (Design*)")

	theirs, err := s.db.GetTimerPicker(34, s.owner.Id, "")
	st.Expect(t, err, nil)
	st.Expect(t, outline(theirs), "Client of Theirs: Theirs* (Task of Theirs*)")
}

//
// TestGetTimerPicker04 - time is billable when the project is paid for and the task is billable there. The switch of
// the task in the business does not count.
//
func TestGetTimerPicker04(t *testing.T) {
	s := newProjectTest(t)
	yes, no := true, false

	for _, kind := range []string{ProjectTimeMaterials, ProjectFixedFee, ProjectNonBillable} {
		draft := s.draft(kind)
		draft.Project.Type, draft.Project.BillBy = kind, BillByNone
		draft.Tasks = []ProjectTaskInput{{TaskId: s.design.Id, Billable: &no}, {TaskId: s.writing.Id, Billable: &yes}}
		s.create(draft)
	}

	st.Expect(t, outline(s.picker("")), "Acme Studio: fixed_fee* (Design, Writing*), non_billable (Design, Writing), time_materials* (Design, Writing*)")
}

//
// TestGetTimerPicker05 - for every project and every task, the pair is in the list exactly when CheckTrackable allows
// it. The mix has each project, task and row once active and once archived, in two businesses.
//
func TestGetTimerPicker05(t *testing.T) {
	s := newProjectTest(t)
	now := time.Now()
	projects, tasks := []uint{9999}, []uint{9999, s.design.Id, s.meetings.Id, s.writing.Id}

	for _, accountId := range []uint{33, 34} {
		client := addContact(t, s.db, Contact{AccountId: accountId, Name: "Client"})
		open := []uint{}

		for key := 0; key < 6; key++ {
			task := addTask(t, s.db, accountId, fmt.Sprint("Task ", key))
			open = append(open, task.Id)
		}

		for key := 0; key < 6; key++ {
			project := s.draft(fmt.Sprint("Project ", key)).Project
			project.AccountId, project.ContactId = accountId, client.Id
			st.Assert(t, s.db.New().Create(&project).Error, nil)
			projects = append(projects, project.Id)

			// Each task is active, removed or missing on a project, and differently on the next one.
			for place, taskId := range open {
				row := ProjectTask{AccountId: accountId, ProjectId: project.Id, TaskId: taskId}

				switch (place + key) % 3 {
				case 0:
					st.Assert(t, s.db.New().Create(&row).Error, nil)
				case 1:
					row.ArchivedAt = &now
					st.Assert(t, s.db.New().Create(&row).Error, nil)
				}
			}
		}

		tasks = append(tasks, open...)
	}

	// Rows that mix the two businesses must not open a door between them.
	mixed := []ProjectTask{
		{AccountId: 33, ProjectId: projects[1], TaskId: tasks[len(tasks)-1]},
		{AccountId: 33, ProjectId: projects[len(projects)-1], TaskId: s.design.Id},
		{AccountId: 34, ProjectId: projects[1], TaskId: s.design.Id},
	}

	for _, row := range mixed {
		st.Assert(t, s.db.New().Create(&row).Error, nil)
		s.time(row.ProjectId, row.TaskId, func(e *TimeEntry) { e.AccountId = row.AccountId })
	}

	st.Assert(t, s.db.New().Model(&Task{}).Where("name IN ('Task 1', 'Task 4')").UpdateColumn("archived_at", now).Error, nil)
	st.Assert(t, s.db.New().Model(&Project{}).Where("name IN ('Project 2', 'Project 3')").UpdateColumn("archived_at", now).Error, nil)

	for _, accountId := range []uint{33, 34} {
		picker, err := s.db.GetTimerPicker(accountId, s.owner.Id, "")
		st.Assert(t, err, nil)
		pairs, allowed := pairsOf(picker), 0

		for _, projectId := range projects {
			for _, taskId := range tasks {
				can := s.db.CheckTrackable(accountId, projectId, taskId) == nil

				if can {
					allowed++
				}

				if pairs[PickerPair{projectId, taskId}] != can {
					t.Errorf("In business %d, project %d with task %d: CheckTrackable says %v", accountId, projectId, taskId, can)
				}
			}
		}

		st.Expect(t, len(pairs), allowed)
		st.Expect(t, allowed > 3, true)

		// A mixed row takes none of the five places for recent pairs either.
		recent, err := recentPairs(s.db, accountId, s.owner.Id)
		st.Expect(t, err, nil)
		st.Expect(t, len(recent), 0)
	}
}

//
// TestGetTimerPicker06 - the last five pairs of the caller, by their newest entry. Time of somebody else, deleted time
// and time in another business do not count, and a pair that is closed makes room for the next one.
//
func TestGetTimerPicker06(t *testing.T) {
	s := newProjectTest(t)
	sam := s.person("sam")
	projects := []Project{}

	for key := 0; key < 4; key++ {
		projects = append(projects, s.create(s.draft(fmt.Sprint("Project ", key))))
	}

	// pair returns one of the eight pairs: 0 and 1 are on the first project, 2 and 3 on the second, and so on.
	pair := func(number int) PickerPair {
		return PickerPair{projects[number/2].Id, []uint{s.design.Id, s.meetings.Id}[number%2]}
	}

	// expect checks the recent pairs of the owner.
	expect := func(numbers ...int) {
		t.Helper()
		want := []PickerPair{}

		for _, number := range numbers {
			want = append(want, pair(number))
		}

		picker := s.picker("")
		st.Expect(t, picker.Recent, want)
		st.Expect(t, *picker.LastUsed, want[0])
	}

	for _, number := range []int{3, 0, 1, 2, 3, 4, 5, 6, 6, 6} {
		s.time(pair(number).ProjectId, pair(number).TaskId, nil)
	}

	expect(6, 5, 4, 3, 2)

	// Somebody else, and the same person in another business.
	s.time(pair(7).ProjectId, pair(7).TaskId, func(e *TimeEntry) { e.UserId = sam.Id })
	s.time(pair(7).ProjectId, pair(7).TaskId, func(e *TimeEntry) { e.AccountId = 34 })
	deleted := s.time(pair(7).ProjectId, pair(7).TaskId, nil)
	st.Assert(t, s.db.New().Delete(&deleted).Error, nil)
	expect(6, 5, 4, 3, 2)

	picker, err := s.db.GetTimerPicker(33, sam.Id, "")
	st.Expect(t, err, nil)
	st.Expect(t, picker.Recent, []PickerPair{pair(7)})

	picker, err = s.db.GetTimerPicker(34, s.owner.Id, "")
	st.Expect(t, err, nil)
	st.Expect(t, len(picker.Recent), 0)
	st.Expect(t, picker.LastUsed == nil, true)

	// Time typed now for last week is the newest, and a later change of an old entry is not.
	s.time(pair(0).ProjectId, pair(0).TaskId, func(e *TimeEntry) { e.Date = "2027-02-20" })
	st.Assert(t, s.db.New().Model(&TimeEntry{}).Where("project_id = ? AND task_id = ?", pair(2).ProjectId, pair(2).TaskId).
		UpdateColumn("updated_at", time.Now().Add(time.Hour)).Error, nil)
	expect(0, 6, 5, 4, 3)

	// The project of 4 and 5 is archived, and then the task of 3.
	st.Assert(t, s.db.ArchiveProject(33, projects[2].Id), nil)
	expect(0, 6, 3, 2, 1)
	st.Assert(t, s.db.ArchiveTask(33, s.meetings.Id), nil)
	expect(0, 6, 2)
}

//
// TestGetTimerPicker07 - only the newest 200 entries are looked at, and deleted ones are not among them.
//
func TestGetTimerPicker07(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	s.time(project.Id, s.meetings.Id, nil)

	// add stores many entries on Design at once.
	add := func(count int, deletedAt interface{}) {
		sql := `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
			INSERT INTO time_entries (created_at, updated_at, deleted_at, account_id, user_id, project_id, task_id)
			SELECT ?, ?, ?, 33, ?, ?, ? FROM n`
		st.Assert(t, s.db.New().Exec(sql, count, time.Now(), time.Now(), deletedAt, s.owner.Id, project.Id, s.design.Id).Error, nil)
	}

	add(199, nil)
	add(50, time.Now())
	st.Expect(t, s.picker("").Recent, []PickerPair{{project.Id, s.design.Id}, {project.Id, s.meetings.Id}})

	add(1, nil)
	st.Expect(t, s.picker("").Recent, []PickerPair{{project.Id, s.design.Id}})
}

//
// TestGetTimerPicker08 - the list stops at 1,000 projects and says so. A search finds the rest, and a recent project is
// there whether the limit or the search leaves it out.
//
func TestGetTimerPicker08(t *testing.T) {
	s := newProjectTest(t)
	sql := `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1000)
		INSERT INTO projects (created_at, updated_at, account_id, contact_id, name, budget_includes_non_billable, budget_alert_percent)
		SELECT ?, ?, 33, ?, printf('Project %04d', i), 1, 80 FROM n`
	st.Assert(t, s.db.New().Exec(sql, time.Now(), time.Now(), s.acme.Id).Error, nil)

	// Two tasks for each project: the limit counts projects, and not rows.
	sql = `INSERT INTO project_tasks (created_at, updated_at, account_id, project_id, task_id)
		SELECT ?, ?, 33, p.id, t.id FROM projects p, tasks t WHERE t.id IN (?)`
	st.Assert(t, s.db.New().Exec(sql, time.Now(), time.Now(), []uint{s.design.Id, s.meetings.Id}).Error, nil)

	picker := s.picker("")
	st.Expect(t, len(picker.Clients[0].Projects), 1000)
	st.Expect(t, len(pairsOf(picker)), 2000)
	st.Expect(t, picker.Truncated, false)

	last := s.with(s.acme, "Zoo", s.design)
	picker = s.picker("")
	st.Expect(t, len(picker.Clients[0].Projects), 1000)
	st.Expect(t, picker.Clients[0].Projects[999].Name, "Project 1000")
	st.Expect(t, picker.Truncated, true)

	picker = s.picker("zoo")
	st.Expect(t, outline(picker), "Acme Studio: Zoo* (Design*)")
	st.Expect(t, picker.Truncated, false)

	s.time(last.Id, s.design.Id, nil)
	picker = s.picker("")
	st.Expect(t, len(picker.Clients[0].Projects), 1001)
	st.Expect(t, picker.Clients[0].Projects[1000].Name, "Zoo")
	st.Expect(t, picker.Recent, []PickerPair{{last.Id, s.design.Id}})
	st.Expect(t, picker.Truncated, true)

	picker = s.picker("project 0007")
	st.Expect(t, outline(picker), "Acme Studio: Project 0007* (Design, Meetings), Zoo* (Design*)")
	st.Expect(t, picker.Truncated, false)
}

//
// TestGetTimerPicker09 - a search looks in the name, the code and the name of the client, in any letter case, also
// with accents. The wildcards of SQL are ordinary characters, and the person at a company is not given away.
//
func TestGetTimerPicker09(t *testing.T) {
	s := newProjectTest(t)
	cafe := addContact(t, s.db, Contact{Name: "CAFÉ Été", FirstName: "Secret", LastName: "Name"})
	jane := addContact(t, s.db, Contact{FirstName: "Jane", LastName: "Doe"})
	s.with(cafe, "Menu", s.design)
	s.with(jane, "100% cotton", s.design)
	s.with(s.acme, "1000 shirts", s.design)
	s.with(s.acme, "Big_one", s.design)
	s.with(s.acme, `Back\slash`, s.design)

	coded := s.draft("Website")
	coded.Project.Code = "WEB-Ö"
	s.create(coded)

	for search, want := range map[string]string{
		"SITE":     "Website",
		"web-ö":    "Website",
		"café été": "Menu",
		"e d":      "100% cotton",
		"jane doe": "100% cotton",
		"100%":     "100% cotton",
		"g_o":      "Big_one",
		`k\s`:      `Back\slash`,
		"ACME":     `1000 shirts, Back\slash, Big_one, Website`,
		"secret":   "",
		"design":   "",
		"nothing":  "",
	} {
		names := []string{}

		for _, client := range s.picker(search).Clients {
			for _, project := range client.Projects {
				names = append(names, project.Name)
			}
		}

		if got := strings.Join(names, ", "); got != want {
			t.Errorf("%q finds %q, want %q", search, got, want)
		}
	}
}

//
// TestGetTimerPicker10 - many projects take as many statements as one.
//
func TestGetTimerPicker10(t *testing.T) {
	s := newProjectTest(t)

	// statements returns how many it takes to read the picker.
	statements := func() int {
		counter := &queryCounter{}
		s.db.DB.SetLogger(counter)
		s.db.DB.LogMode(true)
		defer s.db.DB.LogMode(false)
		s.picker("")

		return counter.count
	}

	s.time(s.create(s.draft("First")).Id, s.design.Id, nil)
	one := statements()
	st.Expect(t, one, 3)

	for key := 1; key < 50; key++ {
		client := addContact(t, s.db, Contact{Name: fmt.Sprint("Client ", key)})
		s.time(s.with(client, "Project", s.design).Id, s.design.Id, nil)
	}

	st.Expect(t, statements(), one)
	st.Expect(t, len(s.picker("").Clients), 50)
}

//
// TestGetTimerPicker11 - a contact that is missing, or that belongs to another business, gives a client without a name.
// The project stays, because time can go to it.
//
func TestGetTimerPicker11(t *testing.T) {
	s := newProjectTest(t)
	project := s.with(s.acme, "Website", s.design)
	st.Assert(t, s.db.New().Model(&Contact{}).Where("ContactsId = ?", s.acme.Id).UpdateColumn("ContactsAccountId", 34).Error, nil)

	st.Expect(t, s.db.CheckTrackable(33, project.Id, s.design.Id), nil)
	picker := s.picker("")
	st.Expect(t, outline(picker), ": Website* (Design*)")
	st.Expect(t, picker.Clients[0].Id, s.acme.Id)
}

//
// TestGetTimerPicker12 - a fault of the database in any of the queries is an error, and not a short list.
//
func TestGetTimerPicker12(t *testing.T) {
	for _, table := range []interface{}{&TimeEntry{}, &Contact{}, &ProjectTask{}} {
		s := newProjectTest(t)
		s.create(s.draft("Website"))
		st.Assert(t, s.db.New().DropTable(table).Error, nil)

		picker, err := s.db.GetTimerPicker(33, s.owner.Id, "")
		st.Expect(t, err != nil, true)
		st.Expect(t, picker, TimerPicker{})
	}
}

/* End File */
