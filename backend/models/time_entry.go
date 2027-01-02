//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"cmp"
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jinzhu/gorm"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/duration"
)

const (
	// MaxEntrySeconds is the longest time of one entry: a day.
	MaxEntrySeconds = 24 * 60 * 60

	maxEntryNotes = 2000
)

// Where a week of time is on its way to being approved.
const (
	ApprovalUnsubmitted = "unsubmitted"
	ApprovalSubmitted   = "submitted"
	ApprovalApproved    = "approved"
)

// Why an entry is locked, in the order in which LockOf looks.
const (
	LockInvoiced        = "invoiced"
	LockBilledByHand    = "billed_by_hand"
	LockApproved        = "approved"
	LockClosedPeriod    = "closed_period"
	LockProjectArchived = "project_archived"
	LockTaskArchived    = "task_archived"
)

// What a person may change on an entry.
const (
	EditAll     = "all"
	EditLimited = "limited" // The time, the notes and the outside item, and delete it
	EditNone    = "none"
)

// What GetTimeTotals can add up by.
const (
	GroupByDay     = "day"
	GroupByProject = "project"
	GroupByTask    = "task"
	GroupByClient  = "client"
	GroupByPerson  = "person"
)

// timeEntryUserIndex is for the newest entries of one person in a business. It is written as SQL because GORM puts
// the columns of an index in the order of the struct, where the id comes first.
const timeEntryUserIndex = "CREATE INDEX IF NOT EXISTS idx_time_entries_account_user ON time_entries (account_id, user_id, id)"

// oneTimerIndex lets a person have only one timer that runs in a business, whatever goes wrong in the code. It is written
// as SQL because GORM has no tag for an index with a WHERE.
const oneTimerIndex = `CREATE UNIQUE INDEX IF NOT EXISTS idx_time_entries_one_timer ON time_entries (account_id, user_id)
	WHERE timer_started_at IS NOT NULL AND deleted_at IS NULL`

// timeSums are the columns of TimeSums. The amount is AmountCents in SQL: both numbers are whole and never negative, so
// half of 3,600 more rounds half up.
const timeSums = `COUNT(*) AS entries, SUM(seconds) AS seconds, SUM(rounded_seconds) AS rounded_seconds,
	SUM(CASE WHEN billable THEN seconds ELSE 0 END) AS billable_seconds,
	SUM(CASE WHEN billable THEN (rate_cents * rounded_seconds + 1800) / 3600 ELSE 0 END) AS amount_cents,
	MAX(timer_started_at IS NOT NULL) AS is_running`

// timeGroupColumns are the columns that the totals are grouped by in SQL. An entry has no client of its own, so the
// totals of the projects of a client are added up afterwards.
var timeGroupColumns = map[string]string{
	GroupByDay:     "date AS day",
	GroupByProject: "project_id AS id",
	GroupByTask:    "task_id AS id",
	GroupByClient:  "project_id AS id",
	GroupByPerson:  "user_id AS id",
}

// TimeEntry is time that a person worked on a task of a project. It keeps the rate and the billable mark that it
// got when it was made, whatever happens to the project later.
//
// Because of DeletedAt, GORM leaves deleted entries out by itself, but not in raw SQL. Write "deleted_at IS NULL"
// there, or deleted time counts again.
//
// A write must change UpdatedAt, or a client that stays in step never sees it. Updates does that, and UpdateColumn and
// raw SQL do not.
//
// The order of the fields matters: GORM puts the columns of an index in the order of the struct.
type TimeEntry struct {
	Id                   uint       `gorm:"primary_key" json:"id"`
	AccountId            uint       `sql:"not null" gorm:"unique_index:idx_time_entries_client_uuid;index:idx_time_entries_user_date,idx_time_entries_project_date,idx_time_entries_account_date,idx_time_entries_updated" json:"account_id"`
	CreatedAt            time.Time  `sql:"not null" json:"created_at"`
	UpdatedAt            time.Time  `sql:"not null" gorm:"index:idx_time_entries_updated" json:"updated_at"`
	DeletedAt            *time.Time `json:"deleted_at"` // No index: almost no row has it, and SQLite would walk the time of every business with it
	UserId               uint       `sql:"not null" gorm:"index:idx_time_entries_user_date" json:"user_id"`
	ProjectId            uint       `sql:"not null" gorm:"index:idx_time_entries_project_date" json:"project_id"`
	TaskId               uint       `sql:"not null" gorm:"index" json:"task_id"`
	Date                 day.Day    `sql:"not null;type:TEXT;default:''" gorm:"index:idx_time_entries_user_date,idx_time_entries_project_date,idx_time_entries_account_date" json:"date"`
	Seconds              int64      `sql:"not null;default:0" json:"seconds"`         // Without the part of a timer that runs now
	RoundedSeconds       int64      `sql:"not null;default:0" json:"rounded_seconds"` // What amounts are worked out with
	Notes                string     `sql:"not null;type:TEXT;default:''" json:"notes"`
	TimerStartedAt       *time.Time `json:"timer_started_at"`                          // Set = a timer is running
	StoppedAtLimit       bool       `sql:"not null;default:0" json:"stopped_at_limit"` // The timer was cut off at 24 hours, and nobody has looked at the entry since
	LongTimerNotifiedAt  *time.Time `json:"-"`                                         // The email about this long run was queued
	LongTimerConfirmedAt *time.Time `json:"-"`                                         // The person said that this long run is right
	StartedAt            *time.Time `json:"started_at"`                                // When the work began and ended, if anybody knows
	EndedAt              *time.Time `json:"ended_at"`
	Billable             bool       `sql:"not null;default:0" json:"billable"`
	RateCents            int64      `sql:"not null;default:0" json:"rate_cents"`
	RateSource           string     `sql:"not null;default:''" gorm:"type:varchar(15)" json:"rate_source"` // Where RateCents came from, one of the sources in rates
	CostRateCents        int64      `sql:"not null;default:0" json:"-"`                                    // What an hour of this person cost the business then. No reply may show it to a member
	InvoiceId            uint       `sql:"not null;default:0" gorm:"index" json:"invoice_id"`              // 0 = on no invoice
	InvoiceLineId        uint       `sql:"not null;default:0" gorm:"index:idx_time_entries_invoice_line" json:"invoice_line_id"`
	BilledManually       bool       `sql:"not null;default:0" json:"billed_manually"`
	ApprovalStatus       string     `sql:"not null;default:'unsubmitted'" gorm:"type:varchar(12)" json:"approval_status"`
	ExternalService      string     `sql:"not null;default:''" gorm:"type:varchar(50)" json:"external_service"` // The work item outside that the time is for
	ExternalId           string     `sql:"not null;default:''" gorm:"type:varchar(200)" json:"external_id"`
	ExternalGroupId      string     `sql:"not null;default:''" gorm:"type:varchar(200)" json:"external_group_id"`
	ExternalPermalink    string     `sql:"not null;default:''" gorm:"type:varchar(500)" json:"external_permalink"`
	ClientUuid           *string    `gorm:"type:varchar(36);unique_index:idx_time_entries_client_uuid" json:"client_uuid"`
}

// TimeCaller is the person who asks for time. A role that is not owner or admin reaches only their own.
type TimeCaller struct {
	UserId uint
	Role   string
}

// ExternalItem is a work item in another service, such as an issue, that time was tracked for.
type ExternalItem struct {
	Service   string `json:"service"`
	Id        string `json:"id"`
	GroupId   string `json:"group_id"` // The project, board or repository there
	Permalink string `json:"permalink"`
}

// ExternalChange is the outside item in a body. Left out and null differ: the first keeps the item and the second
// takes it off.
type ExternalChange struct {
	Sent bool
	Item *ExternalItem
}

// MomentChange is a moment in a body. Left out and null differ: the first keeps the moment.
type MomentChange struct {
	Sent   bool
	Moment *time.Time
}

// TimeEntryInput is time as somebody sends it. A field that is nil was left out.
type TimeEntryInput struct {
	UserId        *uint          `json:"user_id"` // Only for new time. Nil = the caller
	ProjectId     *uint          `json:"project_id"`
	TaskId        *uint          `json:"task_id"`
	Date          *string        `json:"date"`
	Seconds       *int64         `json:"seconds"`
	Notes         *string        `json:"notes"`
	External      ExternalChange `json:"external"`
	ClientUuid    *string        `json:"client_uuid"`     // Only for new time
	BaseUpdatedAt *time.Time     `json:"base_updated_at"` // Only for a change: the UpdatedAt of the copy that was changed

	TimerStartedAt MomentChange `json:"timer_started_at"` // Only for a change of an entry that runs: when this run began
}

// TimeLock says whether an entry is locked, and what one person may still change on it.
type TimeLock struct {
	Code      string // Blank = not locked
	Reason    string
	EditLevel string
}

// TimeProject names a project beside time.
type TimeProject struct {
	Id   uint   `json:"id"`
	Name string `json:"name"`
	Code string `json:"code"`
}

// TimeTask names a task beside time.
type TimeTask struct {
	Id   uint   `json:"id"`
	Name string `json:"name"`
}

// TimeEntryDetails is an entry with the names around it, and its lock for the person who asked.
type TimeEntryDetails struct {
	TimeEntry
	User    UserRef
	Client  ClientRef
	Project TimeProject
	Task    TimeTask
	Lock    TimeLock
}

// TimeEntryFilter says which time somebody wants to see. A list that is nil stands for everything.
type TimeEntryFilter struct {
	From       day.Day // The first and the last day. Blank = no limit
	To         day.Day
	UserIds    []uint
	ClientIds  []uint
	ProjectIds []uint
	TaskIds    []uint
	Billable   *bool
	Invoiced   *bool // On an invoice, or marked as billed by hand
}

// TimeEntryQuery says which entries a list wants. Order and Sort go into the SQL, so they never come straight from a
// request.
type TimeEntryQuery struct {
	TimeEntryFilter
	InvoiceId       *uint // 0 = on no invoice
	InvoiceLineId   *uint
	Running         *bool
	ExternalService string
	ExternalId      string
	IncludeDeleted  bool
	Search          string // Text in the notes
	UpdatedSince    *time.Time
	Order           string
	Sort            string
	Page            int
	Limit           int
}

// TimeSums are the figures of a group of entries. A timer that runs counts only with the time stored so far.
type TimeSums struct {
	Seconds         int64
	RoundedSeconds  int64
	BillableSeconds int64
	AmountCents     int64
	Entries         int
	IsRunning       bool
}

// TimeTotalsGroup is one group of GetTimeTotals. Only the fields of what the time is grouped by are set.
type TimeTotalsGroup struct {
	TimeSums
	Day     *day.Day
	Project *TimeProject
	Client  *ClientRef
	Task    *TimeTask
	User    *UserRef
}

// TimeTotals are the sums of some time, for each group and together.
type TimeTotals struct {
	Groups []TimeTotalsGroup
	Total  TimeSums
}

// TimerRef is a running timer as a refusal shows it, so that the reader knows whom to ask to stop it.
type TimerRef struct {
	TimeEntryId uint    `json:"time_entry_id"`
	User        UserRef `json:"user"`
	Date        day.Day `json:"date"`
}

// timerRow is a running timer with the login of the person it belongs to.
type timerRow struct {
	Id        uint
	TaskId    uint
	UserId    uint
	Date      day.Day
	FirstName string
	LastName  string
	Email     string
}

// timeNames are the rows that give time its names, by their id. Tasks and projects can also lock it.
type timeNames struct {
	projects map[uint]Project
	clients  map[uint]string // By the id of the client
	tasks    map[uint]Task
	people   map[uint]string
}

//
// OnlyOwnTime is the refusal for a person who asks for the time of somebody else and may not see it.
//
func OnlyOwnTime() error {
	return apperr.Forbidden("You can only see and change your own time.")
}

//
// SeesEverybody says whether this person may see and change the time of other people, and see money.
//
func (c TimeCaller) SeesEverybody() bool {
	return c.Role == RoleOwner || c.Role == RoleAdmin
}

//
// MayReach says whether this person may see and change the time of a person.
//
func (c TimeCaller) MayReach(userId uint) bool {
	return c.SeesEverybody() || c.UserId == userId
}

//
// UnmarshalJSON notes that the field was sent, which a null alone could not tell.
//
func (c *ExternalChange) UnmarshalJSON(body []byte) error {
	c.Sent = true

	return json.Unmarshal(body, &c.Item)
}

//
// UnmarshalJSON notes that the field was sent, which a null alone could not tell.
//
func (c *MomentChange) UnmarshalJSON(body []byte) error {
	c.Sent = true

	return json.Unmarshal(body, &c.Moment)
}

//
// External returns the outside item of an entry, or nil when it has none.
//
func (e TimeEntry) External() *ExternalItem {
	item := ExternalItem{Service: e.ExternalService, Id: e.ExternalId, GroupId: e.ExternalGroupId, Permalink: e.ExternalPermalink}

	if item == (ExternalItem{}) {
		return nil
	}

	return &item
}

//
// AmountCents is what the entry is worth. It is 0 for time that is not billable.
//
func (e TimeEntry) AmountCents() int64 {
	return amountOf(e.Billable, e.RateCents, e.RoundedSeconds)
}

//
// IsBilled says whether somebody was asked to pay for the entry, with an invoice or in another way.
//
func (e TimeEntry) IsBilled() bool {
	return e.InvoiceId != 0 || e.BilledManually
}

//
// RunningSeconds is how long the timer of the entry has been running, and 0 when it does not. Together with the stored
// time it is never more than a day, which is the most that an entry can hold.
//
func (e TimeEntry) RunningSeconds(now time.Time) int64 {
	if e.TimerStartedAt == nil {
		return 0
	}

	return max(0, min(int64(now.Sub(*e.TimerStartedAt)/time.Second), MaxEntrySeconds-e.Seconds))
}

//
// IsLocked says whether anything keeps the entry from changing freely.
//
func (l TimeLock) IsLocked() bool {
	return len(l.Code) > 0
}

//
// LockOf says why an entry is locked and what this person may still change. Every rule about that is here, and every
// way to change time asks it. With two reasons, the first one in this order counts.
//
// Repricing adds one reason of its own, see lockOf: a task that was removed from the project. Here that is no lock, so
// that a typing mistake in old time can still be fixed.
//
func LockOf(entry TimeEntry, project Project, task Task, settings TimeSettings, callerId uint, role string) TimeLock {
	caller := TimeCaller{UserId: callerId, Role: role}
	lock := TimeLock{EditLevel: EditLimited}

	switch {
	case entry.InvoiceId > 0:
		lock.Code, lock.Reason = LockInvoiced, "This time has been invoiced."
	case entry.BilledManually:
		lock.Code, lock.Reason = LockBilledByHand, "This time is marked as billed."
	case entry.ApprovalStatus == ApprovalApproved:
		lock.Code, lock.Reason = LockApproved, "This time has been approved."
	case settings.IsClosed(entry.Date):
		lock.Code, lock.Reason = LockClosedPeriod, closedSentence(settings)
	case project.ArchivedAt != nil:
		lock.Code, lock.Reason = LockProjectArchived, project.Name+" is archived."
	case task.ArchivedAt != nil:
		lock.Code, lock.Reason = LockTaskArchived, task.Name+" is archived."
	default:
		lock.EditLevel = EditAll
	}

	if entry.DeletedAt != nil || !caller.MayReach(entry.UserId) || lock.Code == LockInvoiced || (lock.IsLocked() && !caller.SeesEverybody()) {
		lock.EditLevel = EditNone
	}

	return lock
}

//
// GetTimeEntry returns an entry. One that was deleted, and one that this person may not see, do not exist for them.
//
func (t *DB) GetTimeEntry(accountId uint, caller TimeCaller, id uint) (TimeEntry, error) {
	entry, err := findTimeEntry(t, accountId, caller, id)

	if err == nil && entry.DeletedAt != nil {
		return TimeEntry{}, timeEntryNotFound()
	}

	return entry, err
}

//
// GetTimeEntryDetails returns an entry with everything that a reply shows of it, also when it was deleted: a repeated
// create must still get an answer.
//
func (t *DB) GetTimeEntryDetails(accountId uint, caller TimeCaller, id uint) (TimeEntryDetails, error) {
	entry, err := findTimeEntry(t, accountId, caller, id)

	if err != nil {
		return TimeEntryDetails{}, err
	}

	details, err := t.DescribeTimeEntries(accountId, caller, []TimeEntry{entry})

	if err != nil {
		return TimeEntryDetails{}, err
	}

	return details[0], nil
}

//
// DescribeTimeEntries adds the names and the locks to entries of one business, in the same order. It runs the same few
// queries for one entry as for a page.
//
func (t *DB) DescribeTimeEntries(accountId uint, caller TimeCaller, entries []TimeEntry) ([]TimeEntryDetails, error) {
	projects, tasks, people := map[uint]bool{}, map[uint]bool{}, map[uint]bool{}

	for _, entry := range entries {
		projects[entry.ProjectId], tasks[entry.TaskId], people[entry.UserId] = true, true, true
	}

	settings, err := t.GetTimeSettings(accountId)

	if err != nil {
		return nil, err
	}

	names, err := loadTimeNames(t, accountId, projects, tasks, people)

	if err != nil {
		return nil, err
	}

	details := []TimeEntryDetails{}

	for _, entry := range entries {
		details = append(details, TimeEntryDetails{
			TimeEntry: entry,
			User:      names.person(entry.UserId),
			Client:    names.client(entry.ProjectId),
			Project:   names.project(entry.ProjectId),
			Task:      names.task(entry.TaskId),
			Lock:      LockOf(entry, names.projects[entry.ProjectId], names.tasks[entry.TaskId], settings, caller.UserId, caller.Role),
		})
	}

	return details, nil
}

//
// QueryTimeEntries returns one page of entries, and the number of entries on all pages. It does not check who asks: the
// filter must hold only people whose time the caller may see.
//
func (t *DB) QueryTimeEntries(accountId uint, q TimeEntryQuery) ([]TimeEntry, int, error) {
	inBusiness := "account_id = ?"

	// An invoice has much less time than its business. The plus keeps SQLite from the indexes that start with the business,
	// so that it uses the one of the invoice or of the line.
	if (q.InvoiceId != nil && *q.InvoiceId > 0) || (q.InvoiceLineId != nil && *q.InvoiceLineId > 0) {
		inBusiness = "+account_id = ?"
	}

	query := q.TimeEntryFilter.apply(t.New().Model(&TimeEntry{}).Where(inBusiness, accountId), accountId)

	if q.IncludeDeleted {
		query = query.Unscoped()
	}

	if q.InvoiceId != nil {
		query = query.Where("invoice_id = ?", *q.InvoiceId)
	}

	if q.InvoiceLineId != nil {
		query = query.Where("invoice_line_id = ?", *q.InvoiceLineId)
	}

	if q.Running != nil {
		query = query.Where("(timer_started_at IS NOT NULL) = ?", *q.Running)
	}

	if len(q.ExternalService) > 0 {
		query = query.Where("external_service = ?", q.ExternalService)
	}

	if len(q.ExternalId) > 0 {
		query = query.Where("external_id = ?", q.ExternalId)
	}

	if len(q.Search) > 0 {
		query = query.Where(`notes LIKE ? ESCAPE '\'`, "%"+escapeLike(q.Search)+"%")
	}

	if q.UpdatedSince != nil {
		since := UpdatedSince("updated_at", *q.UpdatedSince)
		query = query.Where(since.Column+" "+since.Op+" ?", since.Value)
	}

	count := 0

	if err := query.Count(&count).Error; err != nil {
		return nil, 0, err
	}

	entries := []TimeEntry{}
	err := query.Order(q.Order + " " + q.Sort).Order("id ASC").Limit(q.Limit).Offset((q.Page - 1) * q.Limit).Find(&entries).Error

	return entries, count, err
}

//
// GetTimeTotals adds up time for each day, project, task, client or person. By day, every day from From to To is there,
// also one without time. Otherwise only groups with entries are, the longest first. Like QueryTimeEntries it does not
// check who asks.
//
func (t *DB) GetTimeTotals(accountId uint, filter TimeEntryFilter, groupBy string) (TimeTotals, error) {
	column, known := timeGroupColumns[groupBy]

	if !known {
		return TimeTotals{}, errors.New("time cannot be grouped by " + groupBy)
	}

	if groupBy == GroupByDay && (filter.From.IsZero() || filter.To.IsZero()) {
		return TimeTotals{}, errors.New("time by day needs a first and a last day")
	}

	rows := []struct {
		TimeSums
		Day day.Day
		Id  uint
	}{}

	query := filter.apply(t.New().Model(&TimeEntry{}).Where("account_id = ?", accountId), accountId)

	if err := query.Select(column + ", " + timeSums).Group(strings.Fields(column)[0]).Scan(&rows).Error; err != nil {
		return TimeTotals{}, err
	}

	totals, ids := TimeTotals{Groups: []TimeTotalsGroup{}}, map[uint]bool{}
	days := map[day.Day]TimeSums{}

	for _, row := range rows {
		totals.Total.add(row.TimeSums)
		ids[row.Id], days[row.Day] = true, row.TimeSums
	}

	if groupBy == GroupByDay {
		for number := range filter.From.DaysUntil(filter.To) + 1 {
			date := filter.From.AddDays(number)
			totals.Groups = append(totals.Groups, TimeTotalsGroup{TimeSums: days[date], Day: &date})
		}

		return totals, nil
	}

	var projects, tasks, people map[uint]bool

	switch groupBy {
	case GroupByTask:
		tasks = ids
	case GroupByPerson:
		people = ids
	default:
		projects = ids
	}

	names, err := loadTimeNames(t, accountId, projects, tasks, people)

	if err != nil {
		return TimeTotals{}, err
	}

	byClient := map[uint]int{}

	for _, row := range rows {
		group := TimeTotalsGroup{TimeSums: row.TimeSums}

		switch groupBy {
		case GroupByTask:
			task := names.task(row.Id)
			group.Task = &task
		case GroupByPerson:
			person := names.person(row.Id)
			group.User = &person
		case GroupByProject:
			project, client := names.project(row.Id), names.client(row.Id)
			group.Project, group.Client = &project, &client
		case GroupByClient:
			client := names.client(row.Id)
			group.Client = &client

			if key, found := byClient[client.Id]; found {
				totals.Groups[key].add(row.TimeSums)
				continue
			}

			byClient[client.Id] = len(totals.Groups)
		}

		totals.Groups = append(totals.Groups, group)
	}

	slices.SortFunc(totals.Groups, func(a TimeTotalsGroup, b TimeTotalsGroup) int {
		aId, aName := a.name()
		bId, bName := b.name()

		// The id keeps two groups with the same time and the same name in the same order in every reply.
		return cmp.Or(cmp.Compare(b.Seconds, a.Seconds), strings.Compare(strings.ToLower(aName), strings.ToLower(bName)), cmp.Compare(aId, bId))
	})

	return totals, nil
}

//
// CreateTimeEntry stores finished time and returns true. When its client_uuid was used before, it returns that entry
// instead, looks at nothing else and returns false. The entry can be deleted by now.
//
func (t *DB) CreateTimeEntry(accountId uint, caller TimeCaller, input TimeEntryInput) (TimeEntry, bool, error) {
	entry, created := TimeEntry{}, false
	uuid, uuidErr := CleanClientUuid(input.ClientUuid)

	// A transaction holds the write lock from its start, so two copies of one request cannot both find nothing.
	err := t.Transaction(func(tx Datastore) error {
		var found bool
		var err error

		if entry, found, err = findRepeatedTime(tx, accountId, caller, uuid); err != nil || found {
			return err
		}

		entry = TimeEntry{AccountId: accountId, UserId: caller.UserId, ApprovalStatus: ApprovalUnsubmitted, ClientUuid: uuid}

		if input.UserId != nil {
			entry.UserId = *input.UserId
		}

		if !caller.MayReach(entry.UserId) {
			return OnlyOwnTime()
		}

		problems := input.copyTo(&entry)

		if uuidErr != nil {
			problems["client_uuid"] = uuidErr.(*apperr.Error).Fields["client_uuid"]
		}

		role, err := tx.GetMemberRole(accountId, entry.UserId)

		if err != nil {
			return err
		}

		if len(role) == 0 {
			problems["user_id"] = "That person is not in this business."
		}

		if err := admitNewTime(tx, &entry, problems); err != nil {
			return err
		}

		created = true

		return tx.New().Create(&entry).Error
	})

	if err != nil {
		return TimeEntry{}, false, err
	}

	return entry, created, nil
}

//
// UpdateTimeEntry changes an entry, within what its lock still allows this person. It gets a new price only when its
// project or its task changes, so that a fixed typing mistake never changes what old work is worth. Nothing is written
// when nothing differs. A timer that runs goes on: the seconds are then the time without this run.
//
func (t *DB) UpdateTimeEntry(accountId uint, caller TimeCaller, id uint, input TimeEntryInput, now time.Time) error {
	return t.Transaction(func(tx Datastore) error {
		before, err := tx.GetTimeEntry(accountId, caller, id)

		if err != nil {
			return err
		}

		entry := before

		if problems := input.copyTo(&entry); len(problems) > 0 {
			return apperr.Invalid(problems)
		}

		settings, err := tx.GetTimeSettings(accountId)

		if err != nil {
			return err
		}

		lock, err := storedLock(tx, before, settings, caller)

		if err != nil {
			return err
		}

		// A lock that nobody can pass comes before an old copy, because loading the entry again would not help. Everything
		// else comes after it: what looks like a move can be the old project or the old day of that copy.
		if lock.EditLevel == EditNone {
			return lock.refusal(caller)
		}

		isOldCopy := input.BaseUpdatedAt != nil && !input.BaseUpdatedAt.Equal(before.UpdatedAt)
		timerProblem := ""

		// A start that was a little ahead of the server was stored as now, so a repeat of that change sends a later one.
		if !isOldCopy || !input.TimerStartedAt.isJustAfter(before.TimerStartedAt) {
			timerProblem = entry.moveTimer(input.TimerStartedAt, now)
		}

		// A client whose reply was lost sends the same change again, and its own first try is not a conflict. A wrong start
		// of the timer is told only after a conflict: somebody can have stopped it since the copy was made.
		differs := len(timerProblem) > 0 || len(entry.changesFrom(before)) > 0

		if differs && isOldCopy {
			return apperr.Conflict(apperr.CodeChangedElsewhere, "This entry was changed somewhere else.")
		}

		if len(timerProblem) > 0 {
			return apperr.Invalid(map[string]string{"timer_started_at": timerProblem})
		}

		movesWork := entry.ProjectId != before.ProjectId || entry.TaskId != before.TaskId
		movesDay := entry.Date != before.Date

		if lock.EditLevel == EditLimited && (movesWork || movesDay) {
			return lock.refusal(caller)
		}

		if movesDay && settings.IsClosed(entry.Date) {
			return dayClosed(settings)
		}

		if movesWork {
			if err := tx.CheckTrackable(accountId, entry.ProjectId, entry.TaskId); err != nil {
				return err
			}

			if err := tx.PriceTimeEntry(&entry); err != nil {
				return err
			}
		}

		// Locked time can have an older rounding, such as the one it was billed with. New notes must not change what it is worth.
		if !lock.IsLocked() || entry.Seconds != before.Seconds {
			entry.round(settings)
		}

		entry.StoppedAtLimit = false // Somebody has looked at it now

		if changes := entry.changesFrom(before); len(changes) > 0 {
			return saveTimeEntry(tx, before, changes)
		}

		return nil
	})
}

//
// DeleteTimeEntry marks an entry as deleted, and stops its timer. The row stays, so that other devices learn that it is
// gone. An entry that is deleted already stays as it is.
//
func (t *DB) DeleteTimeEntry(accountId uint, caller TimeCaller, id uint) error {
	return t.Transaction(func(tx Datastore) error {
		entry, err := findTimeEntry(tx, accountId, caller, id)

		if err != nil || entry.DeletedAt != nil {
			return err
		}

		settings, err := tx.GetTimeSettings(accountId)

		if err != nil {
			return err
		}

		lock, err := storedLock(tx, entry, settings, caller)

		if err != nil {
			return err
		}

		if lock.EditLevel == EditNone {
			return lock.refusal(caller)
		}

		// The delete of GORM leaves updated_at as it is, and a client that stays in step would never hear of it.
		return saveTimeEntry(tx, entry, map[string]interface{}{"deleted_at": time.Now(), "timer_started_at": nil})
	})
}

// ------------------ Helper Functions --------------------- //

//
// timeEntryNotFound is the answer for an entry that does not exist, or that the caller may not know about.
//
func timeEntryNotFound() error {
	return apperr.NotFound("Time entry")
}

//
// closedSentence says up to which day time is closed.
//
func closedSentence(settings TimeSettings) string {
	return "Time up to " + settings.LockDate.Format("Jan 2, 2006") + " is closed."
}

//
// dayClosed is the refusal to put time on a closed day, whoever asks.
//
func dayClosed(settings TimeSettings) error {
	return apperr.Conflict(apperr.CodeLocked, closedSentence(settings)+" Move the lock date to add time there.").With("lock_code", LockClosedPeriod)
}

//
// refusal is the answer to a change that the lock does not allow.
//
func (l TimeLock) refusal(caller TimeCaller) error {
	message := l.Reason

	// A member cannot open invoices, so this would not help them.
	if l.Code == LockInvoiced && caller.SeesEverybody() {
		message += " Take it off the invoice to change it."
	}

	return apperr.Conflict(apperr.CodeLocked, message).With("lock_code", l.Code)
}

//
// findTimeEntry returns an entry that this person may see, also a deleted one.
//
func findTimeEntry(db Datastore, accountId uint, caller TimeCaller, id uint) (TimeEntry, error) {
	entry := TimeEntry{}
	result := db.New().Unscoped().Where("account_id = ? AND id = ?", accountId, id).First(&entry)

	if result.RecordNotFound() || (result.Error == nil && !caller.MayReach(entry.UserId)) {
		return TimeEntry{}, timeEntryNotFound()
	}

	return entry, result.Error
}

//
// storedLock is LockOf for an entry of which only the row is loaded.
//
func storedLock(tx Datastore, entry TimeEntry, settings TimeSettings, caller TimeCaller) (TimeLock, error) {
	project, err := tx.GetProjectByAccountAndId(entry.AccountId, entry.ProjectId)

	if err != nil && !isNotFound(err) {
		return TimeLock{}, err
	}

	task, err := tx.GetTaskByAccountAndId(entry.AccountId, entry.TaskId)

	if err != nil && !isNotFound(err) {
		return TimeLock{}, err
	}

	return LockOf(entry, project, task, settings, caller.UserId, caller.Role), nil
}

//
// saveTimeEntry writes some columns of an entry. Whoever calls it has checked the lock in the same transaction. The
// condition on the invoice is there all the same, so that no mistake can ever change invoiced time.
//
func saveTimeEntry(tx Datastore, entry TimeEntry, changes map[string]interface{}) error {
	saved := tx.New().Model(&TimeEntry{}).Where("account_id = ? AND id = ? AND invoice_id = 0", entry.AccountId, entry.Id).Updates(changes)

	if saved.Error == nil && saved.RowsAffected != 1 {
		return errors.New("time on an invoice, or that is gone, cannot be saved")
	}

	return saved.Error
}

//
// createOneTimerIndex makes the index that allows one running timer. Without it two requests at once could count the same
// hours twice, so the server must not start when this fails.
//
func createOneTimerIndex(db *gorm.DB) error {
	return db.Exec(oneTimerIndex).Error
}

//
// findRepeatedTime returns the entry that an earlier request with this client_uuid made, also when it was deleted since.
//
func findRepeatedTime(tx Datastore, accountId uint, caller TimeCaller, uuid *string) (TimeEntry, bool, error) {
	entry := TimeEntry{}
	found, err := tx.FindByClientUuid(&entry, accountId, uuid)

	if err != nil || !found {
		return TimeEntry{}, false, err
	}

	if !caller.MayReach(entry.UserId) {
		return TimeEntry{}, false, apperr.Conflict(apperr.CodeClientUuidInUse, "This client_uuid is already in use.")
	}

	return entry, true, nil
}

//
// admitNewTime checks that new time may go to its day, its project and its task, and gives it its price, its cost and its
// rounded time. The problems are the wrong fields that the caller found. They are reported together with the ones found
// here, and before any other refusal.
//
func admitNewTime(tx Datastore, entry *TimeEntry, problems map[string]string) error {
	refusal := checkWork(tx, *entry, problems)

	if len(problems) > 0 {
		return apperr.Invalid(problems)
	}

	settings, err := tx.GetTimeSettings(entry.AccountId)

	if err != nil {
		return err
	}

	if settings.IsClosed(entry.Date) {
		return dayClosed(settings)
	}

	if refusal != nil {
		return refusal
	}

	if err := tx.PriceTimeEntry(entry); err != nil {
		return err
	}

	if err := tx.SnapshotCostRate(entry); err != nil {
		return err
	}

	entry.round(settings)

	return nil
}

//
// checkWork asks CheckTrackable whether the entry may go to its project and its task. A wrong field is added to problems,
// unless it has one already. Any other refusal comes back, so that the caller can report the wrong fields first.
//
func checkWork(tx Datastore, entry TimeEntry, problems map[string]string) error {
	if entry.ProjectId == 0 {
		return nil
	}

	err := tx.CheckTrackable(entry.AccountId, entry.ProjectId, entry.TaskId)
	var refusal *apperr.Error

	if !errors.As(err, &refusal) || len(refusal.Fields) == 0 {
		return err
	}

	for field, message := range refusal.Fields {
		if _, found := problems[field]; !found {
			problems[field] = message
		}
	}

	return nil
}

//
// copyTo puts what was sent on an entry, and returns a message for each field that is wrong. A change must send every
// field but the outside item, because a field that was forgotten would wipe a value.
//
func (i TimeEntryInput) copyTo(entry *TimeEntry) map[string]string {
	problems := map[string]string{}

	if i.ProjectId == nil || *i.ProjectId == 0 {
		problems["project_id"] = "Choose a project."
	} else {
		entry.ProjectId = *i.ProjectId
	}

	if i.TaskId == nil || *i.TaskId == 0 {
		problems["task_id"] = "Choose a task."
	} else {
		entry.TaskId = *i.TaskId
	}

	if date, problem := readDate(i.Date); len(problem) > 0 {
		problems["date"] = problem
	} else {
		entry.Date = date
	}

	switch {
	case i.Seconds == nil:
		problems["seconds"] = "The seconds field is required."
	case *i.Seconds < 0:
		problems["seconds"] = "Time cannot be less than zero."
	case *i.Seconds > MaxEntrySeconds:
		problems["seconds"] = "A day has 24 hours."
	default:
		entry.Seconds = *i.Seconds
	}

	if i.Notes != nil {
		entry.Notes = strings.TrimSpace(*i.Notes)
	} else if entry.Id != 0 {
		problems["notes"] = "The notes field is required."
	}

	if utf8.RuneCountInString(entry.Notes) > maxEntryNotes {
		problems["notes"] = "Notes can have up to 2,000 characters."
	}

	if i.External.Sent {
		item := i.External.tidy()

		if problem := item.problem(); len(problem) > 0 {
			problems["external"] = problem
		}

		entry.ExternalService, entry.ExternalId = item.Service, item.Id
		entry.ExternalGroupId, entry.ExternalPermalink = item.GroupId, item.Permalink
	}

	return problems
}

//
// readDate reads the day of an entry from a body, or says what is wrong with it.
//
func readDate(sent *string) (day.Day, string) {
	if sent == nil || len(strings.TrimSpace(*sent)) == 0 {
		return "", "The date field is required."
	}

	date, err := day.Parse(*sent)

	if err != nil {
		return "", err.Error()
	}

	return date, ""
}

//
// tidy returns the outside item that was sent without the spaces around its texts. It is blank for a null.
//
func (c ExternalChange) tidy() ExternalItem {
	if c.Item == nil {
		return ExternalItem{}
	}

	return ExternalItem{
		Service:   strings.TrimSpace(c.Item.Service),
		Id:        strings.TrimSpace(c.Item.Id),
		GroupId:   strings.TrimSpace(c.Item.GroupId),
		Permalink: strings.TrimSpace(c.Item.Permalink),
	}
}

//
// problem says what is wrong with an outside item, or "" when nothing is. People press the link, so it may only open a
// web page and never run a script.
//
func (i ExternalItem) problem() string {
	link := strings.ToLower(i.Permalink)

	if len(link) > 0 && !strings.HasPrefix(link, "https://") && !strings.HasPrefix(link, "http://") {
		return "The link must start with https:// or http://."
	}

	for text, limit := range map[*string]int{&i.Service: 50, &i.Id: 200, &i.GroupId: 200, &i.Permalink: 500} {
		if utf8.RuneCountInString(*text) > limit {
			return "The outside item is too long."
		}
	}

	return ""
}

//
// round sets the time that counts for money. Call it whenever Seconds changes, or the two no longer belong together.
//
func (e *TimeEntry) round(settings TimeSettings) {
	e.RoundedSeconds = duration.Round(e.Seconds, settings.RoundingMode, settings.RoundingMinutes)
}

//
// changesFrom returns the columns that differ from the entry as it was. A column that is not here cannot be changed by an
// update.
//
func (e TimeEntry) changesFrom(before TimeEntry) map[string]interface{} {
	columns := func(e TimeEntry) map[string]interface{} {
		return map[string]interface{}{
			"project_id":         e.ProjectId,
			"task_id":            e.TaskId,
			"date":               e.Date,
			"seconds":            e.Seconds,
			"rounded_seconds":    e.RoundedSeconds,
			"notes":              e.Notes,
			"stopped_at_limit":   e.StoppedAtLimit,
			"billable":           e.Billable,
			"rate_cents":         e.RateCents,
			"rate_source":        e.RateSource,
			"external_service":   e.ExternalService,
			"external_id":        e.ExternalId,
			"external_group_id":  e.ExternalGroupId,
			"external_permalink": e.ExternalPermalink,

			// These two are pointers, so they count as changed when they point to another moment. See moveTimer.
			"timer_started_at": e.TimerStartedAt,
			"started_at":       e.StartedAt,
		}
	}

	changes, old := columns(e), columns(before)

	for column, value := range changes {
		if value == old[column] {
			delete(changes, column)
		}
	}

	return changes
}

//
// apply adds the conditions of the filter to a query on the time of one business.
//
func (f TimeEntryFilter) apply(query *gorm.DB, accountId uint) *gorm.DB {
	if !f.From.IsZero() {
		query = query.Where("date >= ?", f.From)
	}

	if !f.To.IsZero() {
		query = query.Where("date <= ?", f.To)
	}

	if f.UserIds != nil {
		query = query.Where("user_id IN (?)", f.UserIds)
	}

	if f.ProjectIds != nil {
		query = query.Where("project_id IN (?)", f.ProjectIds)
	}

	if f.TaskIds != nil {
		query = query.Where("task_id IN (?)", f.TaskIds)
	}

	// An entry has no client of its own. A client without projects has no time.
	if f.ClientIds != nil {
		query = query.Where("project_id IN (SELECT id FROM projects WHERE account_id = ? AND contact_id IN (?))", accountId, f.ClientIds)
	}

	if f.Billable != nil {
		query = query.Where("billable = ?", *f.Billable)
	}

	// This is IsBilled in SQL.
	if f.Invoiced != nil {
		query = query.Where("(invoice_id != 0 OR billed_manually) = ?", *f.Invoiced)
	}

	return query
}

//
// add adds the figures of other entries.
//
func (s *TimeSums) add(other TimeSums) {
	s.Seconds += other.Seconds
	s.RoundedSeconds += other.RoundedSeconds
	s.BillableSeconds += other.BillableSeconds
	s.AmountCents += other.AmountCents
	s.Entries += other.Entries
	s.IsRunning = s.IsRunning || other.IsRunning
}

//
// name returns the id and the name that a group is sorted by. A day has neither, because days have their own order.
//
func (g TimeTotalsGroup) name() (uint, string) {
	switch {
	case g.Project != nil:
		return g.Project.Id, g.Project.Name
	case g.Client != nil:
		return g.Client.Id, g.Client.Name
	case g.Task != nil:
		return g.Task.Id, g.Task.Name
	case g.User != nil:
		return g.User.Id, g.User.Name
	}

	return 0, ""
}

//
// loadTimeNames loads the rows behind some ids, with one query for each kind. A kind without ids costs nothing.
//
func loadTimeNames(db Datastore, accountId uint, projects map[uint]bool, tasks map[uint]bool, people map[uint]bool) (timeNames, error) {
	names := timeNames{projects: map[uint]Project{}, clients: map[uint]string{}, tasks: map[uint]Task{}, people: map[uint]string{}}

	for ids := range slices.Chunk(slices.Sorted(maps.Keys(projects)), maxIdsInStatement) {
		rows := []struct {
			Project
			Company   string
			FirstName string
			LastName  string
		}{}

		sql := `SELECT p.id, p.name, p.code, p.contact_id, p.archived_at, c.ContactsName AS company,
				c.ContactsFirstName AS first_name, c.ContactsLastName AS last_name
			FROM projects p
			LEFT JOIN Contacts c ON c.ContactsId = p.contact_id AND c.ContactsAccountId = p.account_id
			WHERE p.account_id = ? AND p.id IN (?)`

		if err := db.New().Raw(sql, accountId, ids).Scan(&rows).Error; err != nil {
			return names, err
		}

		for _, row := range rows {
			names.projects[row.Id] = row.Project
			names.clients[row.ContactId] = Contact{Name: row.Company, FirstName: row.FirstName, LastName: row.LastName}.DisplayName()
		}
	}

	for ids := range slices.Chunk(slices.Sorted(maps.Keys(tasks)), maxIdsInStatement) {
		rows := []Task{}

		if err := db.New().Select("id, name, archived_at").Where("account_id = ? AND id IN (?)", accountId, ids).Find(&rows).Error; err != nil {
			return names, err
		}

		for _, row := range rows {
			names.tasks[row.Id] = row
		}
	}

	for ids := range slices.Chunk(slices.Sorted(maps.Keys(people)), maxIdsInStatement) {
		rows := []struct {
			Id                         uint
			FirstName, LastName, Email string
		}{}

		if err := db.New().Raw("SELECT id, first_name, last_name, email FROM users WHERE id IN (?)", ids).Scan(&rows).Error; err != nil {
			return names, err
		}

		for _, row := range rows {
			names.people[row.Id] = PersonName(row.FirstName, row.LastName, row.Email)
		}
	}

	return names, nil
}

//
// project names a project. One that had only deleted time can be gone itself.
//
func (n timeNames) project(id uint) TimeProject {
	project, found := n.projects[id]

	if !found {
		return TimeProject{Id: id, Name: "Deleted project"}
	}

	return TimeProject{Id: id, Name: project.Name, Code: project.Code}
}

//
// client names the client of a project. Nobody knows who that was when the project is gone.
//
func (n timeNames) client(projectId uint) ClientRef {
	client := ClientRef{Id: n.projects[projectId].ContactId}
	client.Name = cmp.Or(n.clients[client.Id], "Deleted client")

	return client
}

//
// task names a task. One that had only deleted time can be gone itself.
//
func (n timeNames) task(id uint) TimeTask {
	task, found := n.tasks[id]

	if !found {
		return TimeTask{Id: id, Name: "Deleted task"}
	}

	return TimeTask{Id: id, Name: task.Name}
}

//
// person names a person. Time stays when a login is gone, and still belongs to somebody.
//
func (n timeNames) person(id uint) UserRef {
	return UserRef{Id: id, Name: cmp.Or(n.people[id], "Former member")}
}

//
// findTimers returns the running timers of a business that match a condition on time_entries as "e", the oldest
// first. A timer of somebody whose login is gone is in it too, without a name.
//
func findTimers(db Datastore, accountId uint, where string, args ...interface{}) ([]timerRow, error) {
	sql := `SELECT e.id, e.task_id, e.user_id, e.date, u.first_name, u.last_name, u.email
		FROM time_entries e
		LEFT JOIN users u ON u.id = e.user_id
		WHERE e.account_id = ? AND e.deleted_at IS NULL AND e.timer_started_at IS NOT NULL AND ` + where + `
		ORDER BY e.id`

	timers := []timerRow{}
	err := db.New().Raw(sql, append([]interface{}{accountId}, args...)...).Scan(&timers).Error

	return timers, err
}

//
// timerRefs returns the timers as a refusal shows them.
//
func timerRefs(timers []timerRow) []TimerRef {
	refs := []TimerRef{}

	for _, timer := range timers {
		refs = append(refs, TimerRef{
			TimeEntryId: timer.Id,
			User:        UserRef{Id: timer.UserId, Name: PersonName(timer.FirstName, timer.LastName, timer.Email)},
			Date:        timer.Date,
		})
	}

	return refs
}

/* End File */
