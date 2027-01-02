//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	validation "github.com/go-ozzo/ozzo-validation"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/response"
	"app.skyclerk.com/backend/models"
)

// What a resume did, as the API says it.
const (
	resumeContinued = "continued" // The entry itself runs again
	resumeCopied    = "copied"    // A new entry with the same work runs
)

// timerReply is the timer of a person. Both pointers are null when nothing runs.
type timerReply struct {
	Timer      *timeEntryReply `json:"timer"`
	WarnAt     *time.Time      `json:"warn_at"`     // From then on a client warns that the timer runs long. Null = it never does
	ServerTime time.Time       `json:"server_time"` // Clients correct their own clock with it
}

// timerChangeReply is the reply to a start and a resume.
type timerChangeReply struct {
	Mode       string          `json:"mode,omitempty"` // Only for a resume
	Started    *timeEntryReply `json:"started"`
	Stopped    *timeEntryReply `json:"stopped"`
	WarnAt     *time.Time      `json:"warn_at"`
	ServerTime time.Time       `json:"server_time"`
}

// timerStopReply is the reply to a stop.
type timerStopReply struct {
	Stopped    *timeEntryReply `json:"stopped"`
	Timer      *timeEntryReply `json:"timer"` // The timer that still runs, because the stop was meant for another entry
	ServerTime time.Time       `json:"server_time"`
}

// timerStartInput is the body of a start.
type timerStartInput struct {
	models.TimerStart
}

// timerResumeInput is the body of a resume.
type timerResumeInput struct {
	models.TimerResume
}

// timerStopInput is the body of a stop, in which everything can be left out.
type timerStopInput struct {
	models.TimerStop
}

// timerConfirmInput says which long timer is right.
type timerConfirmInput struct {
	EntryId *uint `json:"entry_id"`
}

//
// Validate has nothing to check. The model does it in the transaction of the start, as for all time.
//
func (i *timerStartInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	return nil
}

//
// Validate has nothing to check. The model does it in the transaction of the resume, as for all time.
//
func (i *timerResumeInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	return nil
}

//
// Validate has nothing to check. Whether a moment is right depends on the timer that runs, so the model does it.
//
func (i *timerStopInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	return nil
}

//
// Validate checks that an entry is named. Otherwise an old screen could confirm a timer that it does not show.
//
func (i *timerConfirmInput) Validate(db models.Datastore, action string, userId uint, accountId uint, objId uint) error {
	return validation.ValidateStruct(i, validation.Field(&i.EntryId, validation.NotNil.Error("The entry_id field is required.")))
}

//
// GetTimer returns the running timer of the caller, or of somebody else for an owner or admin. Clients ask every minute, so
// the reply is a 304 while nothing but the time has changed.
//
func (t *Controller) GetTimer(c *gin.Context) {
	caller, ok := t.timeCaller(c)

	if !ok {
		return
	}

	accountId := uint(c.MustGet("accountId").(int))
	userId, err := timerPerson(c, caller)

	if err != nil {
		response.Fail(c, err)
		return
	}

	running, err := t.db.GetRunningTimer(accountId, userId)

	if err != nil {
		response.Fail(c, err)
		return
	}

	reply, err := t.newTimerReply(accountId, caller, running, t.now())

	if err != nil {
		response.Fail(c, err)
		return
	}

	body, err := json.Marshal(reply)

	if err != nil {
		response.Fail(c, err)
		return
	}

	// Nobody may keep the body: an old server_time would set the clock of a client wrong.
	respondWithVersion(c, body, reply.version(), "no-store")
}

//
// StartTimer starts a timer of the caller and stops the one that runs.
//
func (t *Controller) StartTimer(c *gin.Context) {
	input := timerStartInput{}
	caller, ok := t.timeCaller(c)

	if !ok || !t.bindAndValidate(c, &input, "create") {
		return
	}

	now := t.now()
	change, err := t.db.StartTimer(uint(c.MustGet("accountId").(int)), caller, input.TimerStart, now)

	if err != nil {
		response.Fail(c, err)
		return
	}

	t.replyTimerChange(c, caller, change, "", now)
}

//
// ResumeTimeEntry goes on with an entry of the caller, or with a new one like it when its time may not grow.
//
func (t *Controller) ResumeTimeEntry(c *gin.Context) {
	input := timerResumeInput{}
	id, caller, ok := t.timeEntryInAddress(c)

	if !ok || !t.bindAndValidate(c, &input, "create") {
		return
	}

	now := t.now()
	change, err := t.db.ResumeTimeEntry(uint(c.MustGet("accountId").(int)), caller, id, input.TimerResume, now)

	if err != nil {
		response.Fail(c, err)
		return
	}

	mode := resumeContinued

	if change.Copied {
		mode = resumeCopied
	}

	t.replyTimerChange(c, caller, change, mode, now)
}

//
// StopTimer stops a timer. It answers 200 also when there is nothing to stop, so a client can send it again.
//
func (t *Controller) StopTimer(c *gin.Context) {
	accountId := uint(c.MustGet("accountId").(int))
	input := timerStopInput{}
	caller, ok := t.timeCaller(c)

	if !ok {
		return
	}

	allowNoBody(c)

	if !t.bindAndValidate(c, &input, "update") {
		return
	}

	now := t.now()
	stopped, running, err := t.db.StopTimer(accountId, caller, input.TimerStop, now)

	if err != nil {
		response.Fail(c, err)
		return
	}

	reply := timerStopReply{ServerTime: apiMoment(now)}

	if reply.Stopped, err = t.newOptionalReply(accountId, caller, stopped, now); err != nil {
		response.Fail(c, err)
		return
	}

	if reply.Timer, err = t.newOptionalReply(accountId, caller, running, now); err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(http.StatusOK, reply)
}

//
// ConfirmTimer notes that a long run of the caller is right, and answers with their timer.
//
func (t *Controller) ConfirmTimer(c *gin.Context) {
	accountId := uint(c.MustGet("accountId").(int))
	input := timerConfirmInput{}
	caller, ok := t.timeCaller(c)

	if !ok || !t.bindAndValidate(c, &input, "update") {
		return
	}

	now := t.now()

	if err := t.db.ConfirmTimer(accountId, caller, *input.EntryId, now); err != nil {
		response.Fail(c, err)
		return
	}

	running, err := t.db.GetRunningTimer(accountId, caller.UserId)

	if err != nil {
		response.Fail(c, err)
		return
	}

	reply, err := t.newTimerReply(accountId, caller, running, now)

	if err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(http.StatusOK, reply)
}

// ------------------ Helper Functions --------------------- //

//
// timerPerson reads whose timer somebody asks for. Without a user_id it is their own.
//
func timerPerson(c *gin.Context, caller models.TimeCaller) (uint, error) {
	value := c.Query("user_id")

	if len(value) == 0 {
		return caller.UserId, nil
	}

	id, err := strconv.ParseUint(value, 10, 32)

	if err != nil {
		return 0, apperr.BadInput(apperr.CodeInvalidParameter, "The user_id parameter must be one id.")
	}

	if !caller.MayReach(uint(id)) {
		return 0, models.OnlyOwnTime()
	}

	return uint(id), nil
}

//
// newTimerReply returns a running entry, or nil for none, as this caller may see it. It only reads, also when the timer is
// past its limit.
//
func (t *Controller) newTimerReply(accountId uint, caller models.TimeCaller, running *models.TimeEntry, now time.Time) (timerReply, error) {
	reply := timerReply{ServerTime: apiMoment(now)}

	if running == nil {
		return reply, nil
	}

	var err error

	if reply.Timer, err = t.newOptionalReply(accountId, caller, running, now); err != nil {
		return reply, err
	}

	reply.WarnAt, err = t.warnAt(accountId, *running)

	return reply, err
}

//
// version names everything in the reply that a poll is for. The running time and the time of the server change with every
// request, and the client works those out itself.
//
func (r timerReply) version() []byte {
	if r.Timer == nil {
		return []byte("none")
	}

	warnAt := "never"

	if r.WarnAt != nil {
		warnAt = r.WarnAt.Format(time.RFC3339)
	}

	return []byte(fmt.Sprintf("%d %s %s", r.Timer.Id, r.Timer.UpdatedAt.Format(time.RFC3339Nano), warnAt))
}

//
// replyTimerChange answers a start or a resume with both entries. The mode is only for a resume.
//
func (t *Controller) replyTimerChange(c *gin.Context, caller models.TimeCaller, change models.TimerChange, mode string, now time.Time) {
	accountId := uint(c.MustGet("accountId").(int))
	reply := timerChangeReply{Mode: mode, ServerTime: apiMoment(now)}
	var err error

	if reply.Started, err = t.newOptionalReply(accountId, caller, &change.Started, now); err != nil {
		response.Fail(c, err)
		return
	}

	if reply.Stopped, err = t.newOptionalReply(accountId, caller, change.Stopped, now); err != nil {
		response.Fail(c, err)
		return
	}

	if reply.WarnAt, err = t.warnAt(accountId, change.Started); err != nil {
		response.Fail(c, err)
		return
	}

	c.JSON(createdStatus(change.Created), reply)
}

//
// newOptionalReply returns an entry as this person may see it. Nil stays nil.
//
func (t *Controller) newOptionalReply(accountId uint, caller models.TimeCaller, entry *models.TimeEntry, now time.Time) (*timeEntryReply, error) {
	if entry == nil {
		return nil, nil
	}

	replies, err := t.newTimeEntryReplies(accountId, caller, []models.TimeEntry{*entry}, now)

	if err != nil {
		return nil, err
	}

	return &replies[0], nil
}

//
// warnAt returns when a client starts to warn about an entry that runs, by the settings of the business.
//
func (t *Controller) warnAt(accountId uint, entry models.TimeEntry) (*time.Time, error) {
	settings, err := t.db.GetTimeSettings(accountId)

	if err != nil {
		return nil, err
	}

	return apiMomentOrNil(settings.WarnAt(entry)), nil
}

/* End File */
