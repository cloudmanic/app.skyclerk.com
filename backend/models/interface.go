//
// Date: 2018-03-20
// Author: spicer (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Last Modified: 2019-01-13
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"time"

	"github.com/jinzhu/gorm"

	"app.skyclerk.com/backend/library/day"
)

// Datastore interface
type Datastore interface {
	// Gorm Functions
	New() *gorm.DB

	// Transaction runs fn with a Datastore whose writes all succeed or all fail. Returning an error, or a
	// panic, undoes everything. Inside fn, use only tx.
	Transaction(fn func(tx Datastore) error) error

	// Generic database functions
	Query(model interface{}, params QueryParam) error
	QueryMeta(model interface{}, params QueryParam) (QueryMetaData, error)
	QueryWithNoFilterCount(model interface{}, params QueryParam) (int, error)
	GetQueryMetaData(noLimitCount int, params QueryParam) QueryMetaData
	FindByClientUuid(dest interface{}, accountId uint, clientUuid *string) (bool, error)

	// Account
	ClearAccount(accountId uint)
	DeleteAccount(accountId uint)
	GetAccountById(id uint) (Account, error)
	SetAccountStarred(id uint, starred bool) (Account, error)
	ValidateOwnerId(acct Account, accountId uint, objId uint, action string) error

	// Business profile
	GetBusinessProfile(accountId uint) (BusinessProfile, error)
	UpdateBusinessProfile(accountId uint, input BusinessProfileInput) (BusinessProfile, error)
	SetFirstTimeZone(accountId uint, zone string) (BusinessProfile, error)
	SetBusinessLogo(accountId uint, fileId uint) (BusinessProfile, error)

	// Application
	ValidateClientIdGrantType(clientId string, grantType string) (Application, error)

	// Session
	GetByAccessToken(accessToken string) (Session, error)

	// Ledger
	LedgerCreate(ledger *Ledger) error
	LedgerUpdate(ledger *Ledger) error
	DeleteLedgerByAccountAndId(accountId uint, id uint) error
	GetLedgerByAccountAndId(accountId uint, id uint) (Ledger, error)
	AddFileToLedgerEntry(accountId uint, ledgerId uint, fileId uint) error
	ValidateLedgerContact(ledger Ledger, accountId uint, objId uint, action string) error
	ValidateLedgerCategory(ledger Ledger, accountId uint, objId uint, action string) error

	// Category
	LoadDefaultCategories(accountId uint)
	DeleteCategoryByAccountAndId(accountId uint, categoryId uint) error
	GetCategoryByNameAndTypeAndAccountID(accountID uint, name string, catType string) (Category, error)
	ValidateDuplicateCategoryName(cat Category, accountId uint, objId uint, action string) error
	GetCategoryByAccountAndId(accountId uint, categoryId uint) (Category, error)
	GetCategoryUsageByAccount(accountId uint) []CategoryUsage
	GetOrCreateCategory(accountID uint, name string, catType string) Category
	GetExpenseCategoriesByAccount(accountId uint) []Category

	// Contact
	GenerateAvatarsForAllMissing() error
	CreateContact(contact *Contact) error
	FindContact(accountId uint, contactId uint) (Contact, error)
	ConfirmContactAvatar(contact *Contact) error
	DeleteContactByAccountAndId(accountId uint, contactId uint) error
	GetContactByAccountAndId(accountId uint, conId uint) (Contact, error)
	SearchContactUsage(accountId uint, query string, limit int) []ContactUsage
	GetContactRecentLedgers(accountId uint, contactId uint, limit int) []Ledger
	ValidateContactNameOrFirstLast(contact Contact, accountId uint, objId uint, action string) error
	GenerateAvatarsForAllMissingWoker(jobs <-chan generateAvatarsWorkerJob, results chan<- int)

	// Client
	MarkContactAsClient(accountId uint, contactId uint) error
	GetContactUse(accountId uint, contactId uint) (ContactUse, error)
	ArchiveClient(accountId uint, contactId uint) error
	RestoreClient(accountId uint, contactId uint) error
	GetInvoiceRecipients(accountId uint, contactId uint) ([]Recipient, error)
	FillClientFigures(accountId uint, clients []Client, now time.Time) error

	// ClientPerson
	AddClientPerson(person *ClientPerson) (bool, error)
	UpdateClientPerson(person *ClientPerson) error
	DeleteClientPersonByAccountAndId(accountId uint, id uint) error
	GetClientPersonByAccountAndId(accountId uint, id uint) (ClientPerson, error)

	// Task
	LoadDefaultTasks(accountId uint) error
	GetTaskByAccountAndId(accountId uint, id uint) (Task, error)
	GetDefaultTasks(accountId uint) ([]Task, error)
	GetTaskUse(accountId uint, id uint) (TaskUse, error)
	CreateTask(task *Task) (bool, error)
	UpdateTask(task *Task) error
	ArchiveTask(accountId uint, id uint) error
	RestoreTask(accountId uint, id uint) error
	DeleteTaskByAccountAndId(accountId uint, id uint) error
	GetTaskCounts(accountId uint, ids []uint) (map[uint]TaskCounts, error)
	AddTaskToActiveProjects(accountId uint, id uint) (added int, restored int, unchanged int, err error)

	// Project
	GetProjectByAccountAndId(accountId uint, id uint) (Project, error)
	GetProjectDetails(accountId uint, id uint) (ProjectDetails, error)
	GetProjectUse(accountId uint, id uint) (ProjectUse, error)
	QueryProjects(accountId uint, q ProjectQuery) ([]ProjectRow, int, error)
	CreateProject(draft *ProjectDraft) (bool, error)
	UpdateProject(draft ProjectDraft) error
	UpdateProjectTasks(accountId uint, id uint, tasks []ProjectTaskInput) error
	UpdateProjectMembers(accountId uint, id uint, members []ProjectMemberInput) error
	ArchiveProject(accountId uint, id uint) error
	RestoreProject(accountId uint, id uint) error
	DuplicateProject(accountId uint, id uint, wanted ProjectCopy) (Project, bool, error)
	DeleteProjectByAccountAndId(accountId uint, id uint) error
	CheckTrackable(accountId uint, projectId uint, taskId uint) error

	// TimeEntry
	GetTimeEntry(accountId uint, caller TimeCaller, id uint) (TimeEntry, error)
	GetTimeEntryDetails(accountId uint, caller TimeCaller, id uint) (TimeEntryDetails, error)
	DescribeTimeEntries(accountId uint, caller TimeCaller, entries []TimeEntry) ([]TimeEntryDetails, error)
	QueryTimeEntries(accountId uint, q TimeEntryQuery) ([]TimeEntry, int, error)
	GetTimeTotals(accountId uint, filter TimeEntryFilter, groupBy string) (TimeTotals, error)
	CreateTimeEntry(accountId uint, caller TimeCaller, input TimeEntryInput) (TimeEntry, bool, error)
	UpdateTimeEntry(accountId uint, caller TimeCaller, id uint, input TimeEntryInput, now time.Time) error
	DeleteTimeEntry(accountId uint, caller TimeCaller, id uint) error

	// Timer
	GetRunningTimer(accountId uint, userId uint) (*TimeEntry, error)
	GetTimerAndDay(accountId uint, userId uint, date day.Day) (*TimeEntry, []TimeEntry, error)
	StartTimer(accountId uint, caller TimeCaller, input TimerStart, now time.Time) (TimerChange, error)
	ResumeTimeEntry(accountId uint, caller TimeCaller, id uint, input TimerResume, now time.Time) (TimerChange, error)
	StopTimer(accountId uint, caller TimeCaller, input TimerStop, now time.Time) (stopped *TimeEntry, running *TimeEntry, err error)
	EndTimer(accountId uint, userId uint, at time.Time) (*TimeEntry, error)
	ConfirmTimer(accountId uint, caller TimeCaller, id uint, now time.Time) error

	// TimeSettings
	GetTimeSettings(accountId uint) (TimeSettings, error)
	UpdateTimeSettings(accountId uint, input TimeSettingsInput) (TimeSettings, int64, error)

	// Invoice
	GetInvoiceSettings(accountId uint) (InvoiceSettings, error)
	GetInvoiceSettingsDetails(accountId uint) (InvoiceSettingsDetails, error)
	UpdateInvoiceSettings(accountId uint, input InvoiceSettingsInput) (InvoiceSettingsDetails, error)
	InvoiceDefaultsFor(accountId uint, contactId uint) (InvoiceDefaults, error)
	GetInvoiceByAccountAndId(accountId uint, id uint) (Invoice, error)
	GetInvoiceLines(accountId uint, invoiceId uint) ([]InvoiceLine, error)
	GetInvoiceDetails(accountId uint, id uint, now time.Time) (InvoiceDetails, error)
	DescribeInvoice(invoice Invoice, lines []InvoiceLine, now time.Time) (InvoiceDetails, error)
	QueryInvoices(accountId uint, q InvoiceQuery) ([]InvoiceRow, int, error)
	GetInvoiceSummary(accountId uint, q InvoiceSummaryQuery, now time.Time) (InvoiceSummary, error)
	GetDueByClient(accountId uint, now time.Time) (map[uint]ClientDue, error)
	InvoicedForProjects(accountId uint, projectIds []uint) (map[uint]ProjectInvoiced, error)
	PlanNewInvoice(accountId uint, userId uint, input InvoiceInput) (InvoicePlan, error)
	CreateInvoice(accountId uint, userId uint, input InvoiceInput) (Invoice, bool, error)
	PlanInvoiceUpdate(accountId uint, id uint, input InvoiceInput) (InvoicePlan, error)
	UpdateInvoice(accountId uint, userId uint, id uint, input InvoiceInput) error
	CheckInvoiceDelete(accountId uint, id uint) error
	DeleteInvoice(accountId uint, id uint) error
	InvoiceParties(invoice Invoice) (PrintedParties, error)

	// Invoice actions
	CheckInvoiceAction(accountId uint, id uint, action string) (bool, error)
	MarkInvoiceSentByHand(accountId uint, userId uint, id uint, now time.Time) error
	MarkInvoiceDraft(accountId uint, userId uint, id uint, now time.Time) error
	WriteOffInvoice(accountId uint, userId uint, id uint, note string, now time.Time) error
	ReopenInvoice(accountId uint, userId uint, id uint, now time.Time) error
	DuplicateInvoice(accountId uint, userId uint, id uint, input InvoiceCopyInput) (Invoice, bool, error)

	// What time is worth
	PriceTimeEntry(entry *TimeEntry) error
	SnapshotCostRate(entry *TimeEntry) error
	RepriceProject(accountId uint, id uint, userId uint, input ProjectRepriceInput) (RepriceResult, error)
	RepriceMember(accountId uint, id uint, userId uint, input MemberRepriceInput) (RepriceResult, error)

	// Timer picker
	GetTimerPicker(accountId uint, userId uint, search string) (TimerPicker, error)

	// Label
	GetLabelByAccountAndId(accountId uint, labelId uint) (Label, error)
	DeleteLabelByAccountAndId(accountId uint, labelId uint) error
	ValidateDuplicateLabelName(obj Label, accountId uint, objId uint, action string) error
	GetLabelUsageByAccount(accountId uint) []LabelUsage
	GetLabelByAccountAndName(accountId uint, name string) (Label, error)
	GetOrCreateLabel(accountID uint, name string) Label
	GetLabelsByAccount(accountId uint) []Label

	// User
	GetUserById(id uint) (User, error)
	GetUserByEmail(email string) (User, error)
	ValidatePassword(password string) error
	ValidateEmailAddress(email string) error
	ResetUserPassword(id uint, password string) error
	ValidateUserLogin(email string, password string) error
	ValidateCreateUser(first string, last string, email string, googleAuth bool) error
	LoginUserByEmailPass(email string, password string, appId uint, userAgent string, ipAddress string) (User, Session, error)
	CreateUser(first string, last string, email string, password string, appId uint, userAgent string, ipAddress string) (User, error)

	// AcctToUsers
	GetUsersByAccount(accountId uint) []User

	// AccountMember
	AddUserToAccount(accountId uint, userId uint, role string) (AccountMember, error)
	GetAccountMember(accountId uint, userId uint) (AccountMember, error)
	GetAccountMemberByAccountAndId(accountId uint, id uint) (AccountMember, error)
	GetMemberRole(accountId uint, userId uint) (string, error)
	GetOwnerRate(accountId uint) (int64, error)
	GetUsersWhoSeeBooks(accountId uint) []User
	ArchiveMember(accountId uint, userId uint) error
	TransferOwnership(accountId uint, newOwnerId uint) error

	// Forget password stuff
	GetUserFromToken(token string) (User, error)
	DeleteForgotPasswordByToken(token string) error
	DoResetPassword(user_email string, ip string) error

	// File
	GetSignedFileUrl(path string) string
	CleanFileName(fileName string) string
	StoreFile(accountId uint, filePath string) (File, error)
	GetFileByAccountAndId(accountId uint, id uint) (File, error)
	GetImageThumbNail(file *File, filePath string, width int, height int, cleanedFileName string) (string, error)
	GetPdfThumbNail(file *File, width int, height int, cleanedFileName string) (string, error)
	CreateAndStoreThumbnailImage(file *File, cleanedFileName string, filePath string, fileType string) error

	// SnapClerk
	SnapClerkCreate(sc *SnapClerk) error
	SnapClerkMonthlyUsage(accountId uint) int
	ConvertSnapclerkToLedger(sc SnapClerk) (Ledger, error)
	FileSnapClerk(sc SnapClerk, contact Contact, category Category) (Ledger, error)
	GetSnapClerksToRead(since time.Time, maxAttempts int, limit int) []SnapClerk
	AddSnapClerkReadAttempt(id uint) error
	GetSnapClerkByAccountAndId(accountId uint, id uint) (SnapClerk, error)

	// Billing
	GetBillingByAccountId(id uint) (Billing, error)

	// ConnectedAccounts
	GetConnectedAccountsByAccountIDAndConnection(accountID uint, connection string) (ConnectedAccounts, error)

	// Scheduled jobs
	StartJobRun(job string, now time.Time) (JobRun, error)
	FinishJobRun(id uint, now time.Time, ok bool, detail string) error
	GetLastJobRun(job string) (JobRun, bool)
	DeleteJobRunsBefore(moment time.Time) (int64, error)

	// EmailMessage
	CreateEmailMessage(m *EmailMessage) error
	GetEmailMessageById(id uint) (EmailMessage, bool, error)
	GetReportedEmailMessage(providerMessageId string, id uint) (EmailMessage, bool, error)
	GetDueEmailMessageIds(now time.Time, limit int) ([]uint, error)
	ClaimEmailMessage(id uint, attempts int, next time.Time) (bool, error)
	SetEmailMessageSent(id uint, providerMessageId string, at time.Time) error
	SetEmailMessageRetry(id uint, reason string, next time.Time) error
	SetEmailMessageFailed(id uint, reason string) error
	SetEmailMessageDelivered(id uint, at time.Time) error
	SetEmailMessageBounced(id uint, at time.Time, reason string) error
}

/* End File */
