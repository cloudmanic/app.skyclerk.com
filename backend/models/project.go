//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/money"
)

// How the client pays for a project.
const (
	ProjectTimeMaterials = "time_materials" // By the hour: hours times a rate
	ProjectFixedFee      = "fixed_fee"      // One agreed price, whatever time it takes
	ProjectNonBillable   = "non_billable"   // Nobody pays
)

// Where the rate for an hour comes from.
const (
	BillByNone    = "none"    // The rate is 0
	BillByProject = "project" // Project.RateCents
	BillByTask    = "task"    // ProjectTask.RateCents
	BillByPerson  = "person"  // ProjectMember.RateCents, or else the person's default rate
)

// What the work on a project is measured against.
const (
	BudgetByNone         = "none"
	BudgetByProjectHours = "project_hours" // Project.BudgetSeconds
	BudgetByProjectFees  = "project_fees"  // Project.BudgetCents
	BudgetByTaskHours    = "task_hours"    // ProjectTask.BudgetSeconds
	BudgetByTaskFees     = "task_fees"     // ProjectTask.BudgetCents
	BudgetByPersonHours  = "person_hours"  // ProjectMember.BudgetSeconds
)

// What a project starts with. They are not in the struct tags, because GORM would then store them for a new project
// that says false or 0.
const (
	FeeScheduleSingle         = "single"
	DefaultBudgetAlertPercent = 80
)

const (
	maxProjectName   = 100
	maxProjectCode   = 20
	maxProjectNotes  = 5000
	maxBudgetSeconds = 360000000 // 100,000 hours
	projectNameTaken = "This client already has an active project with this name."
)

// Project is a piece of work for one client, with its own tasks, rates and budget.
//
// An amount that does not apply is kept and has no effect, so that somebody who changes BillBy and changes it back
// loses nothing. Look at Type, BillBy or BudgetBy before you use an amount.
type Project struct {
	Id                        uint       `gorm:"primary_key" json:"id"`
	CreatedAt                 time.Time  `sql:"not null" json:"created_at"`
	UpdatedAt                 time.Time  `sql:"not null" json:"updated_at"`
	AccountId                 uint       `sql:"not null" gorm:"unique_index:idx_projects_client_uuid;index:idx_projects_account_contact" json:"account_id"`
	ContactId                 uint       `sql:"not null" gorm:"index:idx_projects_account_contact" json:"client_id"` // The client
	Name                      string     `sql:"not null" gorm:"type:varchar(100)" json:"name"`
	Code                      string     `sql:"not null;default:''" gorm:"type:varchar(20)" json:"code"`
	Notes                     string     `sql:"not null;type:TEXT;default:''" json:"notes"`     // For the business only
	StartsOn                  day.Day    `sql:"not null;type:TEXT;default:''" json:"starts_on"` // The two days never stop anybody from tracking
	EndsOn                    day.Day    `sql:"not null;type:TEXT;default:''" json:"ends_on"`
	Type                      string     `sql:"not null;default:'time_materials'" gorm:"type:varchar(20)" json:"type"`
	BillBy                    string     `sql:"not null;default:'none'" gorm:"type:varchar(10)" json:"bill_by"`
	RateCents                 int64      `sql:"not null;default:0" json:"rate_cents"` // Used when BillBy is project. 0 = no rate
	BudgetBy                  string     `sql:"not null;default:'none'" gorm:"type:varchar(20)" json:"budget_by"`
	BudgetSeconds             int64      `sql:"not null;default:0" json:"budget_seconds"`     // Used for project_hours
	BudgetCents               int64      `sql:"not null;default:0" json:"budget_cents"`       // Used for project_fees. 0 on a fixed fee = the fee
	BudgetIsMonthly           bool       `sql:"not null;default:0" json:"budget_is_monthly"`  // It starts again on the 1st of each month
	BudgetIncludesNonBillable bool       `sql:"not null" json:"budget_includes_non_billable"` // For budgets in hours
	BudgetIncludesExpenses    bool       `sql:"not null;default:0" json:"budget_includes_expenses"`
	BudgetAlertEnabled        bool       `sql:"not null;default:0" json:"budget_alert_enabled"`
	BudgetAlertPercent        int        `sql:"not null" json:"budget_alert_percent"`
	FeeCents                  int64      `sql:"not null;default:0" json:"fee_cents"` // Used when Type is fixed_fee. 0 = not decided yet
	FeeSchedule               string     `sql:"not null;default:'single'" gorm:"type:varchar(10)" json:"fee_schedule"`
	InvoicePoNumber           string     `sql:"not null;default:''" gorm:"type:varchar(50)" json:"-"` // No reply shows it
	ArchivedAt                *time.Time `json:"archived_at"`                                         // Set = archived
	CreatedById               uint       `sql:"not null;default:0" json:"created_by_id"`
	ClientUuid                *string    `gorm:"type:varchar(36);unique_index:idx_projects_client_uuid" json:"client_uuid"`
}

// ProjectDraft is a project to save, together with its two lists. A list that is nil was not sent: a new project then
// gets the default tasks and no people, and a saved one keeps what it has.
type ProjectDraft struct {
	Project Project
	Tasks   []ProjectTaskInput
	Members []ProjectMemberInput
}

// ProjectCopy is what somebody asks for in a copy of a project. Every field can be left out.
type ProjectCopy struct {
	Name       string // Blank = the old name with "(copy)"
	ContactId  *uint  // Nil = the same client
	ClientUuid *string
	UserId     uint // Who makes the copy
}

// ProjectUse says what refers to a project. Entries that were deleted do not count.
type ProjectUse struct {
	TimeEntries     int `json:"time_entries"`
	InvoicedEntries int `json:"invoiced_entries"` // The part of TimeEntries that is on an invoice
	Invoices        int `json:"invoices"`         // Invoices with a line for the project
}

// ProjectDetails is a project with everything that one page shows of it.
type ProjectDetails struct {
	Project
	Client       ClientRef
	Tasks        []ProjectTaskDetails
	RemovedTasks []TaskRef // Tasks that were removed from the project and have time
	Members      []ProjectMemberDetails
	Use          ProjectUse
	CreatedBy    *UserRef // Nil when nobody is known to have made it
}

// ProjectQuery says which projects a list wants. Order and Sort go into the SQL, so they never come straight from a
// request.
type ProjectQuery struct {
	Status       string  // active, archived or all
	ClientIds    []uint  // Nil = every client
	Type         string  // Blank = every type
	Search       string  // Text in the name, the code or the name of the client
	Today        day.Day // Its month is the one of MonthSeconds
	UpdatedSince *time.Time
	Order        string
	Sort         string
	Page         int
	Limit        int
}

// ProjectRow is a project in a list, with the figures that its row shows.
type ProjectRow struct {
	Project
	Client          ClientRef
	ActiveTaskCount int
	MonthSeconds    int64 // All rounded time of everybody in the month, billable or not

	// The size of the budget. A budget for each task or person is the sum of its parts.
	BudgetSize ProjectBudgetSize
}

// ProjectBudgetSize is how large a budget is. The one that the kind of budget does not use is 0.
type ProjectBudgetSize struct {
	Seconds int64
	Cents   int64
}

// ClientRef names the client inside another object, by the display name of the contact.
type ClientRef struct {
	Id   uint   `json:"id"`
	Name string `json:"name"`
}

//
// GetProjectByAccountAndId returns a project, archived or not.
//
func (t *DB) GetProjectByAccountAndId(accountId uint, id uint) (Project, error) {
	project := Project{}
	result := t.New().Where("account_id = ? AND id = ?", accountId, id).First(&project)

	if result.RecordNotFound() {
		return Project{}, apperr.NotFound("Project")
	}

	return project, result.Error
}

//
// GetProjectUse counts what refers to a project. Every rule about what is still allowed asks only here.
//
func (t *DB) GetProjectUse(accountId uint, id uint) (ProjectUse, error) {
	sql := `SELECT COUNT(*) AS time_entries, COALESCE(SUM(CASE WHEN invoice_id != 0 THEN 1 ELSE 0 END), 0) AS invoiced_entries
		FROM time_entries WHERE account_id = ? AND project_id = ? AND deleted_at IS NULL`

	use := ProjectUse{}

	if err := t.New().Raw(sql, accountId, id).Scan(&use).Error; err != nil {
		return ProjectUse{}, err
	}

	// The plus keeps SQLite from walking the lines of the whole business.
	err := t.New().Raw("SELECT COUNT(DISTINCT invoice_id) FROM invoice_lines WHERE +account_id = ? AND project_id = ?", accountId, id).Row().Scan(&use.Invoices)

	return use, err
}

//
// GetProjectDetails returns a project with its client, tasks, people and use.
//
func (t *DB) GetProjectDetails(accountId uint, id uint) (ProjectDetails, error) {
	project, err := t.GetProjectByAccountAndId(accountId, id)

	if err != nil {
		return ProjectDetails{}, err
	}

	details := ProjectDetails{Project: project}
	contact, err := t.FindContact(accountId, project.ContactId)

	if err != nil {
		return ProjectDetails{}, err
	}

	details.Client = ClientRef{Id: project.ContactId, Name: contact.DisplayName()}

	if details.Tasks, details.RemovedTasks, err = projectTaskDetails(t, accountId, id); err != nil {
		return ProjectDetails{}, err
	}

	if details.Members, err = projectMemberDetails(t, accountId, id); err != nil {
		return ProjectDetails{}, err
	}

	if details.Use, err = t.GetProjectUse(accountId, id); err != nil {
		return ProjectDetails{}, err
	}

	if project.CreatedById > 0 {
		details.CreatedBy = &UserRef{Id: project.CreatedById}
		people := []struct{ FirstName, LastName, Email string }{}

		if err := t.New().Raw("SELECT first_name, last_name, email FROM users WHERE id = ?", project.CreatedById).Scan(&people).Error; err != nil {
			return ProjectDetails{}, err
		}

		// A login that no longer exists has no name.
		for _, person := range people {
			details.CreatedBy.Name = PersonName(person.FirstName, person.LastName, person.Email)
		}
	}

	return details, nil
}

//
// ActiveTaskCount is the number of tasks that somebody can track time to.
//
func (p ProjectDetails) ActiveTaskCount() int {
	count := 0

	for _, task := range p.Tasks {
		if task.IsActive {
			count++
		}
	}

	return count
}

//
// QueryProjects returns one page of projects with their figures, and the number of projects on all pages. Each
// figure is one query for the whole page.
//
func (t *DB) QueryProjects(accountId uint, q ProjectQuery) ([]ProjectRow, int, error) {
	query := t.New().Table("projects").
		Joins("LEFT JOIN Contacts ON Contacts.ContactsId = projects.contact_id AND Contacts.ContactsAccountId = projects.account_id").
		Where("projects.account_id = ?", accountId)

	switch q.Status {
	case "active":
		query = query.Where("projects.archived_at IS NULL")
	case "archived":
		query = query.Where("projects.archived_at IS NOT NULL")
	}

	if q.ClientIds != nil {
		query = query.Where("projects.contact_id IN (?)", q.ClientIds)
	}

	if len(q.Type) > 0 {
		query = query.Where("projects.type = ?", q.Type)
	}

	if len(q.Search) > 0 {
		term := "%" + escapeLike(q.Search) + "%"
		query = query.Where(`projects.name LIKE ? ESCAPE '\' OR projects.code LIKE ? ESCAPE '\' OR Contacts.ContactsName LIKE ? ESCAPE '\'
			OR Contacts.ContactsFirstName || ' ' || Contacts.ContactsLastName LIKE ? ESCAPE '\'`, term, term, term, term)
	}

	if q.UpdatedSince != nil {
		since := UpdatedSince("projects.updated_at", *q.UpdatedSince)
		query = query.Where(since.Column+" "+since.Op+" ?", since.Value)
	}

	count := 0

	if err := query.Count(&count).Error; err != nil {
		return nil, 0, err
	}

	found := []struct {
		Project
		Company   string
		FirstName string
		LastName  string
	}{}

	err := query.Select("projects.*, Contacts.ContactsName AS company, Contacts.ContactsFirstName AS first_name, Contacts.ContactsLastName AS last_name").
		Order(q.Order + " " + q.Sort).Order("projects.id ASC").
		Limit(q.Limit).Offset((q.Page - 1) * q.Limit).Scan(&found).Error

	if err != nil {
		return nil, 0, err
	}

	rows := []ProjectRow{}

	for _, row := range found {
		client := Contact{Name: row.Company, FirstName: row.FirstName, LastName: row.LastName}
		rows = append(rows, ProjectRow{Project: row.Project, Client: ClientRef{Id: row.ContactId, Name: client.DisplayName()}})
	}

	return rows, count, fillProjectFigures(t, accountId, rows, q.Today)
}

//
// CreateProject stores a new project with its tasks and people, and returns true. Its contact becomes a client. When
// the client_uuid was used before, it loads that project instead, looks at nothing else and returns false.
//
func (t *DB) CreateProject(draft *ProjectDraft) (bool, error) {
	created := false

	err := t.Transaction(func(tx Datastore) error {
		found, err := findProjectByUuid(tx, &draft.Project)

		if err != nil || found {
			return err
		}

		created = true

		return createProject(tx, draft, maxProjectTasks)
	})

	return created && err == nil, err
}

//
// UpdateProject stores the settings of a project, and the lists that are in the draft. Id and AccountId say which
// project it is, and the other fields that are not a setting are ignored. Time that is tracked already does not
// change. Nothing is written when nothing differs.
//
func (t *DB) UpdateProject(draft ProjectDraft) error {
	return t.Transaction(func(tx Datastore) error {
		before, err := findOpenProject(tx, draft.Project.AccountId, draft.Project.Id)

		if err != nil {
			return err
		}

		return updateProject(tx, before, draft)
	})
}

//
// UpdateProjectTasks replaces the task list of a project, and only that.
//
func (t *DB) UpdateProjectTasks(accountId uint, id uint, tasks []ProjectTaskInput) error {
	return t.Transaction(func(tx Datastore) error {
		project, err := findOpenProject(tx, accountId, id)

		if err != nil {
			return err
		}

		// A list that is nil would count as not sent.
		return updateProject(tx, project, ProjectDraft{Project: project, Tasks: append([]ProjectTaskInput{}, tasks...)})
	})
}

//
// UpdateProjectMembers replaces the list of people with their own rate or budget, and only that.
//
func (t *DB) UpdateProjectMembers(accountId uint, id uint, members []ProjectMemberInput) error {
	return t.Transaction(func(tx Datastore) error {
		project, err := findOpenProject(tx, accountId, id)

		if err != nil {
			return err
		}

		// A list that is nil would count as not sent.
		return updateProject(tx, project, ProjectDraft{Project: project, Members: append([]ProjectMemberInput{}, members...)})
	})
}

//
// ArchiveProject takes a project out of the pickers. It is refused while anybody's timer runs on it, because a timer
// is never stopped without telling. An archived project keeps its first archive date.
//
func (t *DB) ArchiveProject(accountId uint, id uint) error {
	return t.Transaction(func(tx Datastore) error {
		project, err := tx.GetProjectByAccountAndId(accountId, id)

		if err != nil || project.ArchivedAt != nil {
			return err
		}

		timers, err := findTimers(tx, accountId, "e.project_id = ?", id)

		if err != nil {
			return err
		}

		if len(timers) > 0 {
			return apperr.Conflict(apperr.CodeTimerRunning, "A timer is running on this project. Stop it first.").With("timers", timerRefs(timers))
		}

		return tx.New().Model(&Project{}).Where("account_id = ? AND id = ?", accountId, id).Update("archived_at", time.Now()).Error
	})
}

//
// RestoreProject brings an archived project back as it was. It is refused when its client is archived, or when
// another active project has its name now.
//
func (t *DB) RestoreProject(accountId uint, id uint) error {
	return t.Transaction(func(tx Datastore) error {
		project, err := tx.GetProjectByAccountAndId(accountId, id)

		if err != nil || project.ArchivedAt == nil {
			return err
		}

		client, err := tx.FindContact(accountId, project.ContactId)

		if err != nil {
			return err
		}

		if client.ArchivedAt != nil {
			return clientArchived(client)
		}

		names, err := otherProjectNames(tx, project)

		if err != nil {
			return err
		}

		if names[strings.ToLower(project.Name)] {
			return apperr.Conflict(apperr.CodeDuplicate, projectNameTaken+" Rename it first.")
		}

		return tx.New().Model(&Project{}).Where("account_id = ? AND id = ?", accountId, id).Update("archived_at", nil).Error
	})
}

//
// DuplicateProject makes a new project with the setup of another one, which may be archived, and returns true. It
// takes over no time, no dates and no PO number, because those belong to the old work. A repeated client_uuid
// gives the first copy and false.
//
func (t *DB) DuplicateProject(accountId uint, id uint, wanted ProjectCopy) (Project, bool, error) {
	project, created := Project{}, false

	err := t.Transaction(func(tx Datastore) error {
		repeat := Project{AccountId: accountId, ClientUuid: wanted.ClientUuid}
		found, err := findProjectByUuid(tx, &repeat)

		if err != nil || found {
			project = repeat
			return err
		}

		draft, err := copyProject(tx, accountId, id, wanted)

		if err != nil {
			return err
		}

		if err := createProject(tx, &draft, len(draft.Tasks)); err != nil {
			return err
		}

		project, created = draft.Project, true

		return nil
	})

	if err != nil {
		return Project{}, false, err
	}

	return project, created, nil
}

//
// DeleteProjectByAccountAndId removes a project for good, with its rows for tasks and people. It is refused when the
// project has time or invoices. Entries that were deleted before do not stop it, and stay as they are.
//
func (t *DB) DeleteProjectByAccountAndId(accountId uint, id uint) error {
	return t.Transaction(func(tx Datastore) error {
		if _, err := tx.GetProjectByAccountAndId(accountId, id); err != nil {
			return err
		}

		use, err := tx.GetProjectUse(accountId, id)

		if err != nil {
			return err
		}

		if use.TimeEntries > 0 || use.Invoices > 0 {
			return apperr.Conflict(apperr.CodeInUse, "This project has tracked time or invoices, so it can only be archived.").
				With("time_entries", use.TimeEntries).
				With("invoices", use.Invoices)
		}

		if err := tx.New().Where("account_id = ? AND project_id = ?", accountId, id).Delete(&ProjectTask{}).Error; err != nil {
			return err
		}

		if err := tx.New().Where("account_id = ? AND project_id = ?", accountId, id).Delete(&ProjectMember{}).Error; err != nil {
			return err
		}

		return tx.New().Where("account_id = ? AND id = ?", accountId, id).Delete(&Project{}).Error
	})
}

//
// CheckTrackable returns nil when new time may go to this task on this project, and otherwise an apperr error that
// says why not. The timer, the entry form and the picker all go by it, so they never disagree.
//
func (t *DB) CheckTrackable(accountId uint, projectId uint, taskId uint) error {
	project, err := t.GetProjectByAccountAndId(accountId, projectId)

	if isNotFound(err) {
		return apperr.Invalid(map[string]string{"project_id": "Project not found."})
	}

	if err != nil {
		return err
	}

	if project.ArchivedAt != nil {
		return projectArchived()
	}

	task, err := t.GetTaskByAccountAndId(accountId, taskId)

	if isNotFound(err) {
		return apperr.Invalid(map[string]string{"task_id": "Task not found."})
	}

	if err != nil {
		return err
	}

	if task.ArchivedAt != nil {
		return taskArchived()
	}

	count := 0
	err = t.New().Model(&ProjectTask{}).Where("account_id = ? AND project_id = ? AND task_id = ? AND archived_at IS NULL", accountId, projectId, taskId).Count(&count).Error

	if err != nil {
		return err
	}

	if count == 0 {
		return taskNotOnProject()
	}

	return nil
}

// ------------------ Helper Functions --------------------- //

//
// projectArchived is the refusal of a change to an archived project.
//
func projectArchived() error {
	return apperr.Conflict(apperr.CodeProjectArchived, "This project is archived. Restore it first.")
}

//
// taskNotOnProject is the refusal of time for a task that the project does not have.
//
func taskNotOnProject() error {
	return apperr.Refused(apperr.CodeTaskNotOnProject, "This task is not on this project.")
}

//
// clientArchived is the refusal to make a project active for an archived client.
//
func clientArchived(client Contact) error {
	return apperr.Conflict(apperr.CodeClientArchived, "Restore the client "+client.DisplayName()+" first.")
}

//
// isNotFound says whether an error means that there is no such row, and not that the database failed.
//
func isNotFound(err error) bool {
	var refusal *apperr.Error

	return errors.As(err, &refusal) && refusal.Code == apperr.CodeNotFound
}

//
// hasInvoices says whether any work on the project was invoiced.
//
func (u ProjectUse) hasInvoices() bool {
	return u.InvoicedEntries > 0 || u.Invoices > 0
}

//
// findOpenProject returns a project that may change, which an archived one may not.
//
func findOpenProject(tx Datastore, accountId uint, id uint) (Project, error) {
	project, err := tx.GetProjectByAccountAndId(accountId, id)

	if err == nil && project.ArchivedAt != nil {
		err = projectArchived()
	}

	return project, err
}

//
// findProjectByUuid replaces the project with the one that was made before with the same client_uuid, and says
// whether there is one. A client_uuid that is not a UUID finds nothing. The checks of a new project report it.
//
func findProjectByUuid(tx Datastore, project *Project) (bool, error) {
	clean, err := CleanClientUuid(project.ClientUuid)

	if err != nil {
		return false, nil
	}

	existing := Project{}
	found, err := tx.FindByClientUuid(&existing, project.AccountId, clean)

	if found {
		*project = existing
	}

	return found, err
}

//
// createProject does the work of CreateProject inside its transaction. The limit is for the task list of the draft.
//
func createProject(tx Datastore, draft *ProjectDraft, taskLimit int) error {
	project := &draft.Project
	project.tidy()
	problems := project.problems()
	clean, err := CleanClientUuid(project.ClientUuid)

	if err != nil {
		problems["client_uuid"] = err.(*apperr.Error).Fields["client_uuid"]
	}

	project.ClientUuid = clean

	if err := checkProjectLinks(tx, *project, 0, problems); err != nil {
		return err
	}

	inputs := draft.Tasks

	if inputs == nil {
		if inputs, err = defaultProjectTasks(tx, project.AccountId); err != nil {
			return err
		}

		taskLimit = len(inputs)
	}

	tasks, err := planProjectTasks(tx, project.AccountId, 0, inputs, taskLimit, problems)

	if err != nil {
		return err
	}

	members, err := planProjectMembers(tx, project.AccountId, 0, draft.Members, problems)

	if err != nil {
		return err
	}

	if len(problems) > 0 {
		return apperr.Invalid(problems)
	}

	if err := tx.New().Create(project).Error; err != nil {
		return err
	}

	if _, err := tasks.apply(tx, project.AccountId, project.Id); err != nil {
		return err
	}

	if _, err := members.apply(tx, project.AccountId, project.Id); err != nil {
		return err
	}

	return tx.MarkContactAsClient(project.AccountId, project.ContactId)
}

//
// updateProject does the work of the three updates inside their transaction. All problems come in one error, and
// before the refusals that depend on what was tracked or invoiced.
//
func updateProject(tx Datastore, before Project, draft ProjectDraft) error {
	project := draft.Project
	project.Id, project.AccountId = before.Id, before.AccountId
	project.tidy()

	changes := project.changesFrom(before)
	problems := map[string]string{}

	// What is stored has passed these checks already.
	if len(changes) > 0 {
		problems = project.problems()

		if err := checkProjectLinks(tx, project, before.ContactId, problems); err != nil {
			return err
		}
	}

	tasks, members := projectTaskPlan{}, projectMemberPlan{}
	var err error

	if draft.Tasks != nil {
		if tasks, err = planProjectTasks(tx, project.AccountId, project.Id, draft.Tasks, maxProjectTasks, problems); err != nil {
			return err
		}
	}

	if draft.Members != nil {
		if members, err = planProjectMembers(tx, project.AccountId, project.Id, draft.Members, problems); err != nil {
			return err
		}
	}

	if len(problems) > 0 {
		return apperr.Invalid(problems)
	}

	if err := checkInvoiced(tx, before, project); err != nil {
		return err
	}

	tasksChanged, err := tasks.apply(tx, project.AccountId, project.Id)

	if err != nil {
		return err
	}

	membersChanged, err := members.apply(tx, project.AccountId, project.Id)

	if err != nil {
		return err
	}

	if project.ContactId != before.ContactId {
		if err := tx.MarkContactAsClient(project.AccountId, project.ContactId); err != nil {
			return err
		}
	}

	// The lists are in other tables, and a client that stays in step must still see that the project changed.
	if tasksChanged || membersChanged {
		changes["updated_at"] = time.Now()
	}

	if len(changes) == 0 {
		return nil
	}

	return tx.New().Model(&Project{}).Where("account_id = ? AND id = ?", project.AccountId, project.Id).Updates(changes).Error
}

//
// tidy removes the spaces around the texts that are names.
//
func (p *Project) tidy() {
	p.Name = strings.TrimSpace(p.Name)
	p.Code = strings.TrimSpace(p.Code)
}

//
// changesFrom returns the columns of the settings that differ from the project as it was. A column that is not here
// cannot be changed by an update.
//
func (p Project) changesFrom(before Project) map[string]interface{} {
	settings := func(p Project) map[string]interface{} {
		return map[string]interface{}{
			"contact_id":                   p.ContactId,
			"name":                         p.Name,
			"code":                         p.Code,
			"notes":                        p.Notes,
			"starts_on":                    p.StartsOn,
			"ends_on":                      p.EndsOn,
			"type":                         p.Type,
			"bill_by":                      p.BillBy,
			"rate_cents":                   p.RateCents,
			"budget_by":                    p.BudgetBy,
			"budget_seconds":               p.BudgetSeconds,
			"budget_cents":                 p.BudgetCents,
			"budget_is_monthly":            p.BudgetIsMonthly,
			"budget_includes_non_billable": p.BudgetIncludesNonBillable,
			"budget_includes_expenses":     p.BudgetIncludesExpenses,
			"budget_alert_enabled":         p.BudgetAlertEnabled,
			"budget_alert_percent":         p.BudgetAlertPercent,
			"fee_cents":                    p.FeeCents,
			"fee_schedule":                 p.FeeSchedule,
		}
	}

	changes, old := settings(p), settings(before)

	for column, value := range changes {
		if value == old[column] {
			delete(changes, column)
		}
	}

	return changes
}

//
// problems checks the settings that need no look in the database, and returns a message for each field that is wrong.
// The days are checked here too, so their text may come straight from a request.
//
func (p Project) problems() map[string]string {
	problems := map[string]string{}

	if len(p.Name) == 0 {
		problems["name"] = "Give the project a name."
	} else if utf8.RuneCountInString(p.Name) > maxProjectName {
		problems["name"] = "This name is too long."
	}

	if utf8.RuneCountInString(p.Code) > maxProjectCode {
		problems["code"] = "Use at most 20 characters."
	}

	if utf8.RuneCountInString(p.Notes) > maxProjectNotes {
		problems["notes"] = "These notes are too long."
	}

	for field, date := range map[string]day.Day{"starts_on": p.StartsOn, "ends_on": p.EndsOn} {
		if _, err := day.Parse(string(date)); err != nil {
			problems[field] = "Use a date such as 2027-03-02."
		}
	}

	if len(problems["starts_on"]+problems["ends_on"]) == 0 && !p.StartsOn.IsZero() && !p.EndsOn.IsZero() && p.EndsOn.Before(p.StartsOn) {
		problems["ends_on"] = "The end date is before the start date."
	}

	checkRate(problems, "rate_cents", &p.RateCents)

	if p.FeeCents < 0 || p.FeeCents > money.MaxCents {
		problems["fee_cents"] = "The fee is not a valid amount."
	}

	if p.FeeSchedule != FeeScheduleSingle {
		problems["fee_schedule"] = "Only a single fee is possible."
	}

	p.addBillingProblems(problems)
	p.addBudgetProblems(problems)

	return problems
}

//
// addBillingProblems checks how the project is paid.
//
func (p Project) addBillingProblems(problems map[string]string) {
	switch p.Type {
	case ProjectTimeMaterials, ProjectFixedFee, ProjectNonBillable:
	default:
		problems["type"] = "Choose how this project is paid."
	}

	switch p.BillBy {
	case BillByNone:
	case BillByProject, BillByTask, BillByPerson:
		if p.Type == ProjectNonBillable {
			problems["bill_by"] = "A non-billable project has no rates."
		}
	default:
		problems["bill_by"] = "Choose where the rate comes from."
	}
}

//
// addBudgetProblems checks the budget. An amount that the kind of budget does not use only has to be in its limits.
//
func (p Project) addBudgetProblems(problems map[string]string) {
	checkBudgetSeconds(problems, "budget_seconds", &p.BudgetSeconds)
	checkBudgetCents(problems, "budget_cents", &p.BudgetCents)

	switch p.BudgetBy {
	case BudgetByNone, BudgetByTaskHours, BudgetByPersonHours:
	case BudgetByProjectHours:
		if p.BudgetSeconds <= 0 {
			problems["budget_seconds"] = "Type how many hours the budget is."
		}
	case BudgetByProjectFees, BudgetByTaskFees:
		if p.Type == ProjectNonBillable {
			problems["budget_by"] = "A non-billable project can only have a budget in hours."
		} else if p.BillBy == BillByNone {
			problems["budget_by"] = "A budget in money needs a rate. Choose where the rate comes from."
		}

		// Without an amount of its own, the budget of a fixed fee is the fee.
		followsFee := p.Type == ProjectFixedFee && p.FeeCents > 0 && p.BudgetCents == 0

		if p.BudgetBy == BudgetByProjectFees && p.BudgetCents <= 0 && !followsFee {
			problems["budget_cents"] = "Type how much the budget is."
		}
	default:
		problems["budget_by"] = "Choose a kind of budget."
	}

	if p.BudgetIncludesExpenses && p.BudgetBy != BudgetByProjectFees {
		problems["budget_includes_expenses"] = "Only a budget in money for the whole project can include expenses."
	}

	if p.BudgetAlertPercent < 1 || p.BudgetAlertPercent > 100 {
		problems["budget_alert_percent"] = "Use a percentage from 1 to 100."
	}
}

//
// checkRate adds a problem when a rate is out of its limits. Nil is a rate that was left out.
//
func checkRate(problems map[string]string, field string, cents *int64) {
	if cents != nil && (*cents < 0 || *cents > MaxRateCents) {
		problems[field] = RateLimitMessage
	}
}

//
// checkBudgetSeconds adds a problem when a budget in hours is out of its limits. Nil is no budget.
//
func checkBudgetSeconds(problems map[string]string, field string, seconds *int64) {
	if seconds != nil && (*seconds < 0 || *seconds > maxBudgetSeconds) {
		problems[field] = "This budget is too large."
	}
}

//
// checkBudgetCents adds a problem when a budget in money is out of its limits. Nil is no budget.
//
func checkBudgetCents(problems map[string]string, field string, cents *int64) {
	if cents != nil && (*cents < 0 || *cents > money.MaxCents) {
		problems[field] = "This budget is too large."
	}
}

//
// checkProjectLinks checks the client, and that its other active projects do not have the name. An update gives the
// client that the project has now, and a new project gives 0.
//
func checkProjectLinks(tx Datastore, project Project, oldContactId uint, problems map[string]string) error {
	if project.ContactId == 0 {
		problems["client_id"] = "Choose a client."
		return nil
	}

	if project.ContactId != oldContactId {
		client, err := tx.FindContact(project.AccountId, project.ContactId)

		if isNotFound(err) {
			problems["client_id"] = "Client not found."
			return nil
		}

		if err != nil {
			return err
		}

		if client.ArchivedAt != nil {
			problems["client_id"] = "This client is archived. Restore it first."
		}
	}

	names, err := otherProjectNames(tx, project)

	if err == nil && names[strings.ToLower(project.Name)] {
		problems["name"] = projectNameTaken
	}

	return err
}

//
// otherProjectNames returns the names, in small letters, of the other active projects of this client. They are
// compared in Go, because SQLite ignores letter case only for A to Z.
//
func otherProjectNames(tx Datastore, project Project) (map[string]bool, error) {
	list := []string{}
	err := tx.New().Model(&Project{}).
		Where("account_id = ? AND contact_id = ? AND archived_at IS NULL AND id != ?", project.AccountId, project.ContactId, project.Id).
		Pluck("name", &list).Error

	names := map[string]bool{}

	for _, name := range list {
		names[strings.ToLower(name)] = true
	}

	return names, err
}

//
// checkInvoiced refuses the two changes that would make an invoice wrong that was already made.
//
func checkInvoiced(tx Datastore, before Project, project Project) error {
	message := ""

	if project.Type == ProjectNonBillable && before.Type != ProjectNonBillable {
		message = "This project has invoices, so it cannot become non-billable."
	}

	if project.ContactId != before.ContactId {
		message = "This project has invoices, so its client cannot change."
	}

	if len(message) == 0 {
		return nil
	}

	use, err := tx.GetProjectUse(before.AccountId, before.Id)

	if err != nil || !use.hasInvoices() {
		return err
	}

	return apperr.Conflict(apperr.CodeHasInvoices, message).
		With("time_entries", use.TimeEntries).
		With("invoiced_entries", use.InvoicedEntries).
		With("invoices", use.Invoices)
}

//
// defaultProjectTasks returns the tasks of a new project for which nobody chose any, with their own switch and rate.
// The list is never nil.
//
func defaultProjectTasks(tx Datastore, accountId uint) ([]ProjectTaskInput, error) {
	tasks, err := tx.GetDefaultTasks(accountId)
	inputs := []ProjectTaskInput{}

	for _, task := range tasks {
		inputs = append(inputs, ProjectTaskInput{TaskId: task.Id})
	}

	return inputs, err
}

//
// copyProject returns the draft of a copy: the settings, the active tasks, and the people who are still in the
// business.
//
func copyProject(tx Datastore, accountId uint, id uint, wanted ProjectCopy) (ProjectDraft, error) {
	project, err := tx.GetProjectByAccountAndId(accountId, id)

	if err != nil {
		return ProjectDraft{}, err
	}

	tasks, err := copyProjectTasks(tx, accountId, id)

	if err != nil {
		return ProjectDraft{}, err
	}

	members, err := copyProjectMembers(tx, accountId, id)

	if err != nil {
		return ProjectDraft{}, err
	}

	project.Id, project.CreatedAt, project.UpdatedAt = 0, time.Time{}, time.Time{}
	project.StartsOn, project.EndsOn, project.InvoicePoNumber = "", "", ""
	project.ArchivedAt, project.CreatedById, project.ClientUuid = nil, wanted.UserId, wanted.ClientUuid

	if wanted.ContactId != nil {
		project.ContactId = *wanted.ContactId
	}

	// The checks of a new project would call an archived client a wrong field, but here nobody may have chosen it.
	client, err := tx.FindContact(accountId, project.ContactId)

	if err != nil && !isNotFound(err) {
		return ProjectDraft{}, err
	}

	if client.ArchivedAt != nil {
		return ProjectDraft{}, clientArchived(client)
	}

	if name := strings.TrimSpace(wanted.Name); len(name) > 0 {
		project.Name = name
	} else {
		names, err := otherProjectNames(tx, project)

		if err != nil {
			return ProjectDraft{}, err
		}

		project.Name = copyName(project.Name, names)
	}

	return ProjectDraft{Project: project, Tasks: tasks, Members: members}, nil
}

//
// copyName returns the first free name for a copy. A long name is cut so that the end still fits.
//
func copyName(name string, taken map[string]bool) string {
	for number := 1; ; number++ {
		end := " (copy)"

		if number > 1 {
			end = fmt.Sprintf(" (copy %d)", number)
		}

		letters := []rune(name)
		start := string(letters[:min(len(letters), maxProjectName-len(end))])
		candidate := strings.TrimSpace(start) + end

		if !taken[strings.ToLower(candidate)] {
			return candidate
		}
	}
}

//
// copyProjectTasks returns the active tasks of a project with all their settings. It is nil when there are none, and
// the copy then gets the default tasks.
//
func copyProjectTasks(tx Datastore, accountId uint, id uint) ([]ProjectTaskInput, error) {
	tasks, _, err := projectTaskDetails(tx, accountId, id)

	if err != nil {
		return nil, err
	}

	var inputs []ProjectTaskInput

	for _, task := range tasks {
		if task.IsActive {
			inputs = append(inputs, ProjectTaskInput{
				TaskId:        task.TaskId,
				Billable:      &task.Billable,
				RateCents:     &task.RateCents,
				BudgetSeconds: task.BudgetSeconds,
				BudgetCents:   task.BudgetCents,
			})
		}
	}

	return inputs, nil
}

//
// copyProjectMembers returns the people with their own rate or budget who are still in the business.
//
func copyProjectMembers(tx Datastore, accountId uint, id uint) ([]ProjectMemberInput, error) {
	members, err := projectMemberDetails(tx, accountId, id)

	if err != nil {
		return nil, err
	}

	people, err := activeMemberIds(tx, accountId)

	if err != nil {
		return nil, err
	}

	inputs := []ProjectMemberInput{}

	for _, member := range members {
		if people[member.UserId] {
			inputs = append(inputs, ProjectMemberInput{UserId: member.UserId, RateCents: member.RateCents, BudgetSeconds: member.BudgetSeconds})
		}
	}

	return inputs, nil
}

//
// fillProjectFigures fills the figures of a page of projects, with one grouped query for each table.
//
func fillProjectFigures(db Datastore, accountId uint, rows []ProjectRow, today day.Day) error {
	if len(rows) == 0 {
		return nil
	}

	ids := []uint{}

	for _, row := range rows {
		ids = append(ids, row.Id)
	}

	type figures struct {
		ProjectId uint
		Tasks     int
		Seconds   int64
		Cents     int64
	}

	// load runs a query that gives one row of figures for each project.
	load := func(sql string, args ...interface{}) (map[uint]figures, error) {
		list := []figures{}
		found := map[uint]figures{}

		if err := db.New().Raw(sql, args...).Scan(&list).Error; err != nil {
			return nil, err
		}

		for _, row := range list {
			found[row.ProjectId] = row
		}

		return found, nil
	}

	// Time on a task that is not billable is worth nothing, so an amount kept for it is no part of the budget.
	tasks, err := load(`SELECT pt.project_id, COUNT(*) AS tasks, COALESCE(SUM(pt.budget_seconds), 0) AS seconds, COALESCE(SUM(CASE WHEN pt.billable THEN pt.budget_cents END), 0) AS cents
		FROM project_tasks pt
		JOIN tasks t ON t.id = pt.task_id
		WHERE pt.account_id = ? AND pt.project_id IN (?) AND pt.archived_at IS NULL AND t.archived_at IS NULL
		GROUP BY pt.project_id`, accountId, ids)

	if err != nil {
		return err
	}

	members, err := load(`SELECT project_id, COALESCE(SUM(budget_seconds), 0) AS seconds
		FROM project_members WHERE account_id = ? AND project_id IN (?)
		GROUP BY project_id`, accountId, ids)

	if err != nil {
		return err
	}

	first, last := today.MonthBounds()
	month, err := load(`SELECT project_id, SUM(rounded_seconds) AS seconds
		FROM time_entries WHERE account_id = ? AND project_id IN (?) AND date BETWEEN ? AND ? AND deleted_at IS NULL
		GROUP BY project_id`, accountId, ids, first, last)

	if err != nil {
		return err
	}

	for key, row := range rows {
		rows[key].ActiveTaskCount = tasks[row.Id].Tasks
		rows[key].MonthSeconds = month[row.Id].Seconds

		switch row.BudgetBy {
		case BudgetByProjectHours:
			rows[key].BudgetSize.Seconds = row.Project.BudgetSeconds
		case BudgetByTaskHours:
			rows[key].BudgetSize.Seconds = tasks[row.Id].Seconds
		case BudgetByPersonHours:
			rows[key].BudgetSize.Seconds = members[row.Id].Seconds
		case BudgetByTaskFees:
			rows[key].BudgetSize.Cents = tasks[row.Id].Cents
		case BudgetByProjectFees:
			rows[key].BudgetSize.Cents = row.Project.BudgetCents

			// Without an amount of its own, the budget of a fixed fee is the fee.
			if row.Type == ProjectFixedFee && row.Project.BudgetCents == 0 {
				rows[key].BudgetSize.Cents = row.FeeCents
			}
		}
	}

	return nil
}

/* End File */
