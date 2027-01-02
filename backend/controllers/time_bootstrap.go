//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

// timeBootstrapReply is everything that an app about time needs when it starts.
type timeBootstrapReply struct {
	ServerTime time.Time          `json:"server_time"`
	Me         bootstrapMe        `json:"me"`
	Business   bootstrapBusiness  `json:"business"`
	Settings   timeSettingsReply  `json:"settings"`
	Timer      *timeEntryReply    `json:"timer"`
	WarnAt     *time.Time         `json:"warn_at"`
	Picker     models.TimerPicker `json:"picker"`
	Entries    []timeEntryReply   `json:"entries"`
}

// bootstrapMe is the person who asks.
type bootstrapMe struct {
	UserId uint   `json:"user_id"`
	Name   string `json:"name"`
	Role   string `json:"role"`
}

// bootstrapBusiness is what a client must know about the business to show time. Members read it too.
type bootstrapBusiness struct {
	Id            uint   `json:"id"`
	Name          string `json:"name"`
	Currency      string `json:"currency"`
	Locale        string `json:"locale"`
	TimeZone      string `json:"time_zone"`
	WeekStart     string `json:"week_start"`
	ActiveMembers int    `json:"active_members"`
}

// timeSettingsReply are the time settings as the API shows them.
type timeSettingsReply struct {
	TimeFormat       string     `json:"time_format"`
	TimerMode        string     `json:"timer_mode"`
	RoundingMode     string     `json:"rounding_mode"`
	RoundingMinutes  int        `json:"rounding_minutes"`
	LongTimerEnabled bool       `json:"long_timer_enabled"`
	LongTimerHours   int        `json:"long_timer_hours"`
	LockDate         day.Day    `json:"lock_date"`
	UpdatedAt        *time.Time `json:"updated_at"` // Null = the business never changed them
}

//
// GetTimeBootstrap returns everything that an app about time needs when it starts: who asks, the business, its settings,
// the timer, the picker and the caller's own entries of a day.
//
func (t *Controller) GetTimeBootstrap(c *gin.Context) {
	caller, ok := t.timeCaller(c)

	if !ok {
		return
	}

	date, err := day.Parse(c.Query("date"))

	if err != nil {
		response.Fail(c, apperr.BadInput(apperr.CodeInvalidParameter, "The date parameter must be a date such as 2027-03-02."))
		return
	}

	if date.IsZero() {
		response.Fail(c, apperr.BadInput(apperr.CodeInvalidParameter, "The date parameter is required."))
		return
	}

	reply, err := t.newTimeBootstrapReply(uint(c.MustGet("accountId").(int)), caller, date, t.now())

	if err != nil {
		response.Fail(c, err)
		return
	}

	// An old server_time would set the clock of a client wrong.
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, reply)
}

// ------------------ Helper Functions --------------------- //

//
// newTimeBootstrapReply collects the parts. Each looks as it does from its own endpoint, so that a client can refresh one
// part later.
//
func (t *Controller) newTimeBootstrapReply(accountId uint, caller models.TimeCaller, date day.Day, now time.Time) (timeBootstrapReply, error) {
	reply := timeBootstrapReply{ServerTime: apiMoment(now)}
	user := models.User{}

	// GetUserById would hide a fault of the database, and the person would have no name.
	if err := t.db.New().First(&user, caller.UserId).Error; err != nil {
		return reply, err
	}

	business, err := t.newBootstrapBusiness(accountId)

	if err != nil {
		return reply, err
	}

	reply.Me = bootstrapMe{UserId: user.Id, Name: models.PersonName(user.FirstName, user.LastName, user.Email), Role: caller.Role}
	reply.Business = business

	settings, err := t.db.GetTimeSettings(accountId)

	if err != nil {
		return reply, err
	}

	reply.Settings = newTimeSettingsReply(settings)
	running, entries, err := t.findTimerAndDay(accountId, caller.UserId, date)

	if err != nil {
		return reply, err
	}

	timer, err := t.newTimerReply(accountId, caller, running, now)

	if err != nil {
		return reply, err
	}

	reply.Timer, reply.WarnAt = timer.Timer, timer.WarnAt

	if reply.Picker, err = t.db.GetTimerPicker(accountId, caller.UserId, ""); err != nil {
		return reply, err
	}

	reply.Entries, err = t.newTimeEntryReplies(accountId, caller, entries, now)

	return reply, err
}

//
// findTimerAndDay returns the entry of a person that runs, or nil, and their entries of a day, the oldest first. One query
// reads both. With two, a timer that stops in between would be in the reply as running and as stopped, and its hours would
// show twice.
//
func (t *Controller) findTimerAndDay(accountId uint, userId uint, date day.Day) (*models.TimeEntry, []models.TimeEntry, error) {
	found, entries := []models.TimeEntry{}, []models.TimeEntry{}
	query := t.db.New().Where("account_id = ? AND user_id = ? AND (date = ? OR timer_started_at IS NOT NULL)", accountId, userId, date)

	if err := query.Order("id").Find(&found).Error; err != nil {
		return nil, nil, err
	}

	var running *models.TimeEntry

	for number, entry := range found {
		if entry.TimerStartedAt != nil {
			running = &found[number]
		}

		if entry.Date == date {
			entries = append(entries, entry)
		}
	}

	return running, entries, nil
}

//
// newBootstrapBusiness returns the business with the number of people in it, which is the number of rows in the list of
// members.
//
func (t *Controller) newBootstrapBusiness(accountId uint) (bootstrapBusiness, error) {
	account, members := models.Account{}, 0

	if err := t.db.New().First(&account, accountId).Error; err != nil {
		return bootstrapBusiness{}, err
	}

	if err := joinMembers(t.db, accountId).Where("account_members.archived_at IS NULL").Count(&members).Error; err != nil {
		return bootstrapBusiness{}, err
	}

	return bootstrapBusiness{
		Id:            account.Id,
		Name:          account.Name,
		Currency:      account.Currency,
		Locale:        account.Locale,
		TimeZone:      account.BusinessLocation().String(),
		WeekStart:     account.WeekStart,
		ActiveMembers: members,
	}, nil
}

//
// newTimeSettingsReply returns the settings of a business, which are the defaults when it has no row.
//
func newTimeSettingsReply(settings models.TimeSettings) timeSettingsReply {
	reply := timeSettingsReply{
		TimeFormat:       settings.TimeFormat,
		TimerMode:        settings.TimerMode,
		RoundingMode:     settings.RoundingMode,
		RoundingMinutes:  settings.RoundingMinutes,
		LongTimerEnabled: settings.LongTimerEnabled,
		LongTimerHours:   settings.LongTimerHours,
		LockDate:         settings.LockDate,
	}

	if settings.Id != 0 {
		reply.UpdatedAt = exactMomentOrNil(&settings.UpdatedAt)
	}

	return reply
}

/* End File */
