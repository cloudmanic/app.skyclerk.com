//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"cmp"
	"errors"
	"maps"
	"slices"
	"strings"
	"time"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/money"
	"app.skyclerk.com/backend/library/rates"
)

// maxIdsInStatement is how many ids go in one SQL statement, because SQLite limits the number of its parameters.
const maxIdsInStatement = 500

// RepriceInput says which unbilled time gets the rates of now.
type RepriceInput struct {
	From    *string `json:"from"`    // The first day, as it was sent. Blank = all unbilled time. Nil = forgotten, which is refused
	Preview bool    `json:"preview"` // Change nothing, and only say what would happen
}

// ProjectRepriceInput reprices the time on a project. The other fields are values that are not saved yet, for a preview
// only. One that is nil was left out and has its saved value. A list that is sent stands for the whole list.
type ProjectRepriceInput struct {
	RepriceInput
	Type      *string              `json:"type"`
	BillBy    *string              `json:"bill_by"`
	RateCents *int64               `json:"rate_cents"`
	Tasks     []ProjectTaskInput   `json:"tasks"`
	Members   []ProjectMemberInput `json:"members"`
}

// MemberRepriceInput reprices the time of a person that their default rate decides. The rate is one that is not saved
// yet, for a preview only. Nil = the saved one.
type MemberRepriceInput struct {
	RepriceInput
	DefaultRateCents *int64 `json:"default_rate_cents"`
}

// RepriceResult says what a reprice changed, or what it would change. Every figure but Skipped is about the entries whose
// billable mark or rate changes.
type RepriceResult struct {
	Preview           bool              `json:"preview"`
	From              day.Day           `json:"from"`
	Entries           int               `json:"entries"`
	Seconds           int64             `json:"seconds"` // Rounded, as on an invoice
	AmountBeforeCents int64             `json:"amount_before_cents"`
	AmountAfterCents  int64             `json:"amount_after_cents"`
	DifferenceCents   int64             `json:"difference_cents"`
	BecameBillable    int               `json:"became_billable"`
	BecameNonBillable int               `json:"became_non_billable"`
	Skipped           RepriceSkipped    `json:"skipped"`
	Projects          []RepricedProject `json:"-"` // By name. Only the reply for a person shows them
}

// RepriceSkipped counts the entries that would change, but may not.
type RepriceSkipped struct {
	Invoiced int `json:"invoiced"`
	Locked   int `json:"locked"`
}

// RepricedProject is a project on which time changes.
type RepricedProject struct {
	Id              uint   `json:"id"`
	Name            string `json:"name"`
	Entries         int    `json:"entries"`
	DifferenceCents int64  `json:"-"`
}

// projectRates are the settings that decide what time on one project is worth, saved or not.
type projectRates struct {
	project Project
	tasks   map[uint]ProjectTask   // By task, removed ones included
	people  map[uint]ProjectMember // By person. Most people have no row
}

// repricing is the work of one reprice: whose time on which projects, and everything that decides its rates.
type repricing struct {
	accountId uint
	userId    uint // Who asked for it
	from      day.Day
	preview   bool
	personId  uint // Only the time of this person. 0 = of everybody
	projects  map[uint]projectRates
	tasks     map[uint]Task  // Every task of the business
	defaults  map[uint]int64 // The default rate of each person, archived people included
	settings  TimeSettings
}

// priceLock says why the price of an entry may not change.
type priceLock int

const (
	priceOpen     priceLock = iota
	priceInvoiced           // It is on an invoice
	priceLocked             // Any other reason
)

//
// PriceTimeEntry sets Billable, RateCents and RateSource from the settings of the entry's project, task and person as
// they are now. It does not save. An invoiced entry is refused, so load the entry in the transaction that saves it.
//
func (t *DB) PriceTimeEntry(entry *TimeEntry) error {
	if entry.InvoiceId != 0 {
		return apperr.Conflict(apperr.CodeLocked, "This time is on an invoice.")
	}

	project, err := t.GetProjectByAccountAndId(entry.AccountId, entry.ProjectId)

	if err != nil {
		return err
	}

	projects, err := loadProjectRates(t, entry.AccountId, []Project{project})

	if err != nil {
		return err
	}

	settings := projects[project.Id]

	if _, found := settings.tasks[entry.TaskId]; !found {
		return taskNotOnProject()
	}

	member, err := findMemberRates(t, entry.AccountId, entry.UserId)

	if err != nil {
		return err
	}

	rate := settings.rate(entry.TaskId, entry.UserId, member.DefaultRateCents)
	entry.Billable, entry.RateCents, entry.RateSource = rate.Billable, rate.RateCents, rate.Source

	return nil
}

//
// SnapshotCostRate sets CostRateCents to what an hour of the person costs on the entry's own Date, and never on today's
// date. It does not save. A person has one cost rate, so every day gives the same answer.
//
func (t *DB) SnapshotCostRate(entry *TimeEntry) error {
	member, err := findMemberRates(t, entry.AccountId, entry.UserId)

	if err != nil {
		return err
	}

	entry.CostRateCents = member.CostRateCents

	return nil
}

//
// RepriceProject gives the unbilled time on a project the rates that the project has now, or for a preview says what
// that would change.
//
func (t *DB) RepriceProject(accountId uint, id uint, userId uint, input ProjectRepriceInput) (RepriceResult, error) {
	result := RepriceResult{}

	err := t.Transaction(func(tx Datastore) error {
		project, err := findOpenProject(tx, accountId, id)

		if err != nil {
			return err
		}

		work, err := newRepricing(tx, accountId, userId, []Project{project})

		if err != nil {
			return err
		}

		problems := work.read(input.RepriceInput, input.hasUnsaved())

		if input.Preview {
			settings, err := input.applyTo(tx, work.projects[id], problems)

			if err != nil {
				return err
			}

			work.projects[id] = settings
		}

		if len(problems) > 0 {
			return apperr.Invalid(problems)
		}

		// A preview of a type that the project cannot get would promise something that never happens. A timer that runs on
		// a task that is left out also stops an update, but only until somebody stops it, so a preview lets that pass.
		if err := checkInvoiced(tx, project, work.projects[id].project); err != nil {
			return err
		}

		result, err = work.run(tx)

		return err
	})

	return result, err
}

//
// RepriceMember gives the unbilled time of a person their default rate, or for a preview says what that would change.
// The id is that of their row in the business. Only time that the default rate decides is looked at: on active projects
// that bill by person, where the person has no rate of their own.
//
func (t *DB) RepriceMember(accountId uint, id uint, userId uint, input MemberRepriceInput) (RepriceResult, error) {
	result := RepriceResult{}

	err := t.Transaction(func(tx Datastore) error {
		member, err := tx.GetAccountMemberByAccountAndId(accountId, id)

		if err != nil {
			return err
		}

		projects := []Project{}
		err = tx.New().Where(`account_id = ? AND archived_at IS NULL AND bill_by = ? AND NOT EXISTS (
				SELECT 1 FROM project_members pm
				WHERE pm.account_id = projects.account_id AND pm.project_id = projects.id AND pm.user_id = ? AND pm.rate_cents IS NOT NULL
			)`, accountId, BillByPerson, member.UserId).Find(&projects).Error

		if err != nil {
			return err
		}

		work, err := newRepricing(tx, accountId, userId, projects)

		if err != nil {
			return err
		}

		work.personId = member.UserId
		problems := work.read(input.RepriceInput, input.DefaultRateCents != nil)

		if input.DefaultRateCents != nil {
			checkRate(problems, "default_rate_cents", input.DefaultRateCents)
			work.defaults[member.UserId] = *input.DefaultRateCents
		}

		if len(problems) > 0 {
			return apperr.Invalid(problems)
		}

		result, err = work.run(tx)

		return err
	})

	return result, err
}

// ------------------ Helper Functions --------------------- //

//
// hasUnsaved says whether any value was sent that a preview takes instead of the saved one.
//
func (i ProjectRepriceInput) hasUnsaved() bool {
	return i.Type != nil || i.BillBy != nil || i.RateCents != nil || i.Tasks != nil || i.Members != nil
}

//
// applyTo returns the settings with the unsaved values in place of the saved ones. They get the checks of an update of
// the project, and each problem is added to problems. Nothing is stored.
//
func (i ProjectRepriceInput) applyTo(tx Datastore, settings projectRates, problems map[string]string) (projectRates, error) {
	project := &settings.project

	if i.Type != nil {
		project.Type = *i.Type
	}

	if i.BillBy != nil {
		project.BillBy = *i.BillBy
	}

	if i.RateCents != nil {
		project.RateCents = *i.RateCents
	}

	project.addBillingProblems(problems)
	checkRate(problems, "rate_cents", &project.RateCents)

	if i.Tasks != nil {
		plan, err := planProjectTasks(tx, project.AccountId, project.Id, i.Tasks, maxProjectTasks, problems)

		if err != nil {
			return settings, err
		}

		for _, row := range plan.save {
			settings.tasks[row.TaskId] = row
		}

		now := time.Now()

		for _, taskId := range plan.remove {
			row := settings.tasks[taskId]
			row.ArchivedAt = &now
			settings.tasks[taskId] = row
		}
	}

	if i.Members != nil {
		plan, err := planProjectMembers(tx, project.AccountId, project.Id, i.Members, problems)

		if err != nil {
			return settings, err
		}

		maps.DeleteFunc(settings.people, func(_ uint, row ProjectMember) bool { return slices.Contains(plan.remove, row.Id) })

		for _, row := range plan.save {
			settings.people[row.UserId] = row
		}
	}

	return settings, nil
}

//
// rate returns what the time of a person on a task of this project is worth.
//
func (p projectRates) rate(taskId uint, userId uint, defaultRateCents int64) rates.Rate {
	return rates.Resolve(rates.Input{
		ProjectType:      p.project.Type,
		BillBy:           p.project.BillBy,
		ProjectRateCents: p.project.RateCents,
		TaskBillable:     p.tasks[taskId].Billable,
		TaskRateCents:    p.tasks[taskId].RateCents,
		PersonRateCents:  p.people[userId].RateCents,
		MemberRateCents:  defaultRateCents,
	})
}

//
// newRepricing loads the saved settings that decide the rates on some projects.
//
func newRepricing(tx Datastore, accountId uint, userId uint, projects []Project) (repricing, error) {
	work := repricing{accountId: accountId, userId: userId, defaults: map[uint]int64{}}
	var err error

	if work.projects, err = loadProjectRates(tx, accountId, projects); err != nil {
		return work, err
	}

	if work.tasks, err = businessTasks(tx, accountId); err != nil {
		return work, err
	}

	if work.settings, err = tx.GetTimeSettings(accountId); err != nil {
		return work, err
	}

	members := []AccountMember{}

	if err := tx.New().Where("account_id = ?", accountId).Find(&members).Error; err != nil {
		return work, err
	}

	for _, member := range members {
		work.defaults[member.UserId] = member.DefaultRateCents
	}

	return work, nil
}

//
// read takes the first day and the preview switch from what was sent, and returns a message for each field that is wrong.
// Only saved rates may be written, or an entry could get a rate that the project never had.
//
func (r *repricing) read(input RepriceInput, hasUnsaved bool) map[string]string {
	problems := map[string]string{}
	r.preview = input.Preview

	if input.From == nil {
		problems["from"] = "Choose the first day to update."
	} else if from, err := day.Parse(*input.From); err != nil {
		problems["from"] = err.Error()
	} else {
		r.from = from
	}

	if hasUnsaved && !input.Preview {
		problems["preview"] = "Save the new rates first."
	}

	return problems
}

//
// run works out the new price of every entry in range, and stores it unless this is a preview. It is the only way that
// stored prices change in bulk, so that a preview and the real thing cannot differ. It must run in a transaction: an
// invoice that is made at the same moment then sees either all old or all new rates.
//
func (r repricing) run(tx Datastore) (RepriceResult, error) {
	result := RepriceResult{Preview: r.preview, From: r.from, Projects: []RepricedProject{}}
	entries, err := r.entries(tx)

	if err != nil {
		return result, err
	}

	changes := map[rates.Rate][]uint{}
	touched := map[uint]RepricedProject{}

	for _, entry := range entries {
		settings := r.projects[entry.ProjectId]
		rate := settings.rate(entry.TaskId, entry.UserId, r.defaults[entry.UserId])

		if entry.Billable == rate.Billable && entry.RateCents == rate.RateCents {
			continue
		}

		switch r.lockOf(entry) {
		case priceInvoiced:
			result.Skipped.Invoiced++
			continue
		case priceLocked:
			result.Skipped.Locked++
			continue
		}

		before := amountOf(entry.Billable, entry.RateCents, entry.RoundedSeconds)
		after := amountOf(rate.Billable, rate.RateCents, entry.RoundedSeconds)

		result.Entries++
		result.Seconds += entry.RoundedSeconds
		result.AmountBeforeCents += before
		result.AmountAfterCents += after
		result.DifferenceCents += after - before

		if rate.Billable && !entry.Billable {
			result.BecameBillable++
		} else if !rate.Billable && entry.Billable {
			result.BecameNonBillable++
		}

		project := touched[entry.ProjectId]
		project.Id, project.Name = entry.ProjectId, settings.project.Name
		project.Entries++
		project.DifferenceCents += after - before
		touched[entry.ProjectId] = project

		changes[rate] = append(changes[rate], entry.Id)
	}

	result.Projects = slices.AppendSeq(result.Projects, maps.Values(touched))

	// Two clients can have a project with the same name, and the id keeps their order the same in every reply.
	slices.SortFunc(result.Projects, func(a RepricedProject, b RepricedProject) int {
		return cmp.Or(strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)), cmp.Compare(a.Id, b.Id))
	})

	if r.preview {
		return result, nil
	}

	for rate, ids := range changes {
		if err := savePrices(tx, r.accountId, ids, rate); err != nil {
			return result, err
		}
	}

	return result, r.addActivities(tx, result.Projects)
}

//
// entries loads the time that this reprice looks at, without what was deleted.
//
func (r repricing) entries(tx Datastore) ([]TimeEntry, error) {
	entries := []TimeEntry{}

	for ids := range slices.Chunk(slices.Sorted(maps.Keys(r.projects)), maxIdsInStatement) {
		query := tx.New().Select("id, project_id, task_id, user_id, date, rounded_seconds, billable, rate_cents, invoice_id, billed_manually, approval_status").
			Where("account_id = ? AND project_id IN (?) AND date >= ?", r.accountId, ids, r.from)

		if r.personId != 0 {
			query = query.Where("user_id = ?", r.personId)
		}

		part := []TimeEntry{}

		if err := query.Find(&part).Error; err != nil {
			return nil, err
		}

		entries = append(entries, part...)
	}

	return entries, nil
}

//
// lockOf says whether the price of an entry may change. Every reason in LockOf keeps it, and so does a task that is not
// on the project now, because the project has no rate for it. A task that never was counts as removed.
//
func (r repricing) lockOf(entry TimeEntry) priceLock {
	project := r.projects[entry.ProjectId]
	lock := LockOf(entry, project.project, r.tasks[entry.TaskId], r.settings, r.userId, RoleOwner)

	if lock.Code == LockInvoiced {
		return priceInvoiced
	}

	if row, onProject := project.tasks[entry.TaskId]; lock.IsLocked() || !onProject || row.ArchivedAt != nil {
		return priceLocked
	}

	return priceOpen
}

//
// addActivities writes a line in the activity feed for each project that changed.
//
func (r repricing) addActivities(tx Datastore, projects []RepricedProject) error {
	for _, project := range projects {
		err := tx.New().Create(&Activity{
			AccountId: r.accountId,
			UserId:    r.userId,
			Action:    "project",
			SubAction: "reprice",
			Name:      project.Name,
			Amount:    money.ToFloat(project.DifferenceCents),
			ProjectId: project.Id,
		}).Error

		if err != nil {
			return err
		}
	}

	return nil
}

//
// savePrices gives entries one new price. The transaction keeps others from writing in between, and the condition on the
// invoice still makes sure that no invoiced entry ever changes. When it stops one, the figures are wrong, and nothing
// may be kept.
//
func savePrices(tx Datastore, accountId uint, ids []uint, rate rates.Rate) error {
	for part := range slices.Chunk(ids, maxIdsInStatement) {
		changed := tx.New().Model(&TimeEntry{}).Where("account_id = ? AND id IN (?) AND invoice_id = 0", accountId, part).
			Updates(map[string]interface{}{"billable": rate.Billable, "rate_cents": rate.RateCents, "rate_source": rate.Source})

		if changed.Error != nil {
			return changed.Error
		}

		if changed.RowsAffected != int64(len(part)) {
			return errors.New("some time changed while it got a new rate, so no rate was saved")
		}
	}

	return nil
}

//
// amountOf returns what an entry is worth. Each entry is rounded by itself, as on an invoice.
//
func amountOf(billable bool, rateCents int64, seconds int64) int64 {
	if !billable {
		return 0
	}

	return money.ForSeconds(rateCents, seconds)
}

//
// loadProjectRates returns the saved settings of some projects, by the id of the project.
//
func loadProjectRates(db Datastore, accountId uint, projects []Project) (map[uint]projectRates, error) {
	settings := map[uint]projectRates{}

	for _, project := range projects {
		settings[project.Id] = projectRates{project: project, tasks: map[uint]ProjectTask{}, people: map[uint]ProjectMember{}}
	}

	for ids := range slices.Chunk(slices.Sorted(maps.Keys(settings)), maxIdsInStatement) {
		tasks, people := []ProjectTask{}, []ProjectMember{}

		if err := db.New().Where("account_id = ? AND project_id IN (?)", accountId, ids).Find(&tasks).Error; err != nil {
			return nil, err
		}

		if err := db.New().Where("account_id = ? AND project_id IN (?)", accountId, ids).Find(&people).Error; err != nil {
			return nil, err
		}

		for _, row := range tasks {
			settings[row.ProjectId].tasks[row.TaskId] = row
		}

		for _, row := range people {
			settings[row.ProjectId].people[row.UserId] = row
		}
	}

	return settings, nil
}

//
// findMemberRates returns the row with the two rates of a person, archived or not. Somebody without a row has rates of 0.
//
func findMemberRates(db Datastore, accountId uint, userId uint) (AccountMember, error) {
	member, err := db.GetAccountMember(accountId, userId)

	if isNotFound(err) {
		return AccountMember{}, nil
	}

	return member, err
}

/* End File */
