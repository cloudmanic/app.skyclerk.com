//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"strings"
	"time"

	"github.com/mattn/go-sqlite3"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/day"
)

const (
	// maxClockDrift is how far in the future a moment of a client may be. Clients correct their clock with the time of the
	// server, and that is never exact.
	maxClockDrift = 2 * time.Minute

	// maxTimerAge is how long ago a timer can start. An entry cannot hold more.
	maxTimerAge = MaxEntrySeconds * time.Second
)

// TimerStart is a timer that somebody wants to start. A field that is nil was left out.
type TimerStart struct {
	ProjectId  *uint          `json:"project_id"`
	TaskId     *uint          `json:"task_id"`
	Date       *string        `json:"date"` // Today, as the client sees it
	Notes      *string        `json:"notes"`
	External   ExternalChange `json:"external"`
	StartedAt  *time.Time     `json:"started_at"` // Nil = now
	ClientUuid *string        `json:"client_uuid"`
}

// TimerResume is how somebody goes on with an entry.
type TimerResume struct {
	Date       *string `json:"date"`        // Today, as the client sees it
	ClientUuid *string `json:"client_uuid"` // For the new entry, when there has to be one
}

// TimerStop says which timer stops, and when.
type TimerStop struct {
	EntryId   *uint      `json:"entry_id"`   // Stop only when this entry is the one that runs. Nil = stop whatever runs
	StoppedAt *time.Time `json:"stopped_at"` // Nil = now
	UserId    *uint      `json:"user_id"`    // Nil = the caller
}

// TimerChange is what a start or a resume did.
type TimerChange struct {
	Started TimeEntry
	Stopped *TimeEntry // The timer that had to make place. Nil = none, or this was a repeat
	Created bool       // Started is a new entry. False for a repeat
	Copied  bool       // Only for a resume: Started is another entry than the one that was resumed
}

//
// WarnAt is the moment from which an entry runs so long that somebody should look at it. It is nil when nothing runs, when
// the business wants no warning, and when the person said that this run is right.
//
func (s TimeSettings) WarnAt(entry TimeEntry) *time.Time {
	if entry.TimerStartedAt == nil || entry.LongTimerConfirmedAt != nil || !s.LongTimerEnabled {
		return nil
	}

	moment := entry.TimerStartedAt.Add(time.Duration(s.LongTimerHours) * time.Hour)

	return &moment
}

//
// GetRunningTimer returns the entry of a person that runs in a business, or nil when none does.
//
func (t *DB) GetRunningTimer(accountId uint, userId uint) (*TimeEntry, error) {
	entry := TimeEntry{}
	result := t.New().Where("account_id = ? AND user_id = ? AND timer_started_at IS NOT NULL", accountId, userId).First(&entry)

	if result.RecordNotFound() {
		return nil, nil
	}

	if result.Error != nil {
		return nil, result.Error
	}

	return &entry, nil
}

//
// GetTimerAndDay returns the entry of a person that runs, or nil, and their entries of a day, the oldest first. One query
// reads both. With two, a timer that stops in between would be in the answer as running and as stopped, and its hours would
// show twice.
//
func (t *DB) GetTimerAndDay(accountId uint, userId uint, date day.Day) (*TimeEntry, []TimeEntry, error) {
	found, entries := []TimeEntry{}, []TimeEntry{}

	// SQLite reads all time of the person for an OR, and uses the right index for each half of a UNION.
	ids := `id IN (SELECT id FROM time_entries WHERE account_id = ? AND user_id = ? AND date = ? UNION ALL
		SELECT id FROM time_entries WHERE account_id = ? AND user_id = ? AND timer_started_at IS NOT NULL AND deleted_at IS NULL)`

	if err := t.New().Where(ids, accountId, userId, date, accountId, userId).Order("id").Find(&found).Error; err != nil {
		return nil, nil, err
	}

	var running *TimeEntry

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
// StartTimer starts a timer of the caller on a new entry and stops the one that runs. When its client_uuid was used before,
// it returns that entry as it is now and does nothing else. Any refusal leaves the old timer running.
//
func (t *DB) StartTimer(accountId uint, caller TimeCaller, input TimerStart, now time.Time) (TimerChange, error) {
	now = wholeSecond(now)
	uuid, uuidErr := CleanClientUuid(input.ClientUuid)

	return changeTimer(t, func(tx Datastore) (TimerChange, error) {
		entry, found, err := findRepeatedTime(tx, accountId, caller, uuid)

		if err != nil || found {
			return TimerChange{Started: entry}, err
		}

		if err := checkAccess(tx, accountId, caller); err != nil {
			return TimerChange{}, err
		}

		nothing := int64(0)
		work := TimeEntryInput{ProjectId: input.ProjectId, TaskId: input.TaskId, Date: input.Date, Seconds: &nothing, Notes: input.Notes, External: input.External}
		entry = TimeEntry{AccountId: accountId, UserId: caller.UserId, ApprovalStatus: ApprovalUnsubmitted, ClientUuid: uuid}
		problems := work.copyTo(&entry)

		if uuidErr != nil {
			problems["client_uuid"] = uuidErr.(*apperr.Error).Fields["client_uuid"]
		}

		start := now

		if input.StartedAt != nil {
			moment, problem := readTimerStart(*input.StartedAt, now)

			if len(problem) > 0 {
				problems["started_at"] = problem
			}

			start = moment
		}

		if err := admitNewTime(tx, &entry, problems); err != nil {
			return TimerChange{}, err
		}

		running, err := tx.GetRunningTimer(accountId, caller.UserId)

		if err != nil {
			return TimerChange{}, err
		}

		// The old timer ends where the new one begins, so that the two do not overlap. One that began later has no such
		// moment. It stops now, because time is never dropped.
		end := start

		if running != nil && running.TimerStartedAt.After(start) {
			end = now
		}

		stopped, err := tx.EndTimer(accountId, caller.UserId, end)

		if err != nil {
			return TimerChange{}, err
		}

		started, err := createRunning(tx, entry, start)

		return TimerChange{Started: started, Stopped: stopped, Created: true}, err
	})
}

//
// ResumeTimeEntry goes on with an entry of the caller. The entry itself runs again when it is on the day that was sent, is
// not locked and has room. Otherwise a new entry with the same work starts on that day, because old time must not grow.
//
func (t *DB) ResumeTimeEntry(accountId uint, caller TimeCaller, id uint, input TimerResume, now time.Time) (TimerChange, error) {
	now = wholeSecond(now)
	uuid, uuidErr := CleanClientUuid(input.ClientUuid)

	return changeTimer(t, func(tx Datastore) (TimerChange, error) {
		repeated, found, err := findRepeatedTime(tx, accountId, caller, uuid)

		if err != nil || found {
			return TimerChange{Started: repeated, Copied: true}, err
		}

		old, err := tx.GetTimeEntry(accountId, caller, id)

		if err != nil {
			return TimerChange{}, err
		}

		if old.UserId != caller.UserId {
			return TimerChange{}, apperr.Forbidden("You can only start your own timer.")
		}

		if err := checkAccess(tx, accountId, caller); err != nil {
			return TimerChange{}, err
		}

		problems := map[string]string{}
		date, problem := readDate(input.Date)

		if len(problem) > 0 {
			problems["date"] = problem
		}

		if uuidErr != nil {
			problems["client_uuid"] = uuidErr.(*apperr.Error).Fields["client_uuid"]
		}

		if len(problems) > 0 {
			return TimerChange{}, apperr.Invalid(problems)
		}

		if old.TimerStartedAt != nil {
			return TimerChange{Started: old}, nil
		}

		settings, err := tx.GetTimeSettings(accountId)

		if err != nil {
			return TimerChange{}, err
		}

		lock, err := storedLock(tx, old, settings, caller)

		if err != nil {
			return TimerChange{}, err
		}

		if old.Date == date && !lock.IsLocked() && old.Seconds < MaxEntrySeconds {
			// No lock says that the task has left the project, and no new time may go there.
			if err := tx.CheckTrackable(accountId, old.ProjectId, old.TaskId); err != nil {
				return TimerChange{}, err
			}

			stopped, err := tx.EndTimer(accountId, caller.UserId, now)

			if err != nil {
				return TimerChange{}, err
			}

			started, err := runAgain(tx, old, now)

			return TimerChange{Started: started, Stopped: stopped}, err
		}

		entry := TimeEntry{
			AccountId:         accountId,
			UserId:            caller.UserId,
			ProjectId:         old.ProjectId,
			TaskId:            old.TaskId,
			Date:              date,
			Notes:             old.Notes,
			ApprovalStatus:    ApprovalUnsubmitted,
			ExternalService:   old.ExternalService,
			ExternalId:        old.ExternalId,
			ExternalGroupId:   old.ExternalGroupId,
			ExternalPermalink: old.ExternalPermalink,
			ClientUuid:        uuid,
		}

		if err := admitNewTime(tx, &entry, problems); err != nil {
			return TimerChange{}, err
		}

		stopped, err := tx.EndTimer(accountId, caller.UserId, now)

		if err != nil {
			return TimerChange{}, err
		}

		started, err := createRunning(tx, entry, now)

		return TimerChange{Started: started, Stopped: stopped, Created: true, Copied: true}, err
	})
}

//
// StopTimer stops a timer for somebody who asks for it, and returns the entry. Nothing to stop is no error, because the
// person may press twice: stopped is then nil. Running is the timer that goes on, because the request was about another one.
//
func (t *DB) StopTimer(accountId uint, caller TimeCaller, input TimerStop, now time.Time) (stopped *TimeEntry, running *TimeEntry, err error) {
	now = wholeSecond(now)
	userId := caller.UserId

	if input.UserId != nil {
		userId = *input.UserId
	}

	if !caller.MayReach(userId) {
		return nil, nil, OnlyOwnTime()
	}

	err = t.Transaction(func(tx Datastore) error {
		timer, err := tx.GetRunningTimer(accountId, userId)

		if err != nil || timer == nil {
			return err
		}

		if input.EntryId != nil && *input.EntryId != timer.Id {
			running = timer

			return nil
		}

		end := now

		if input.StoppedAt != nil {
			moment, inTime := readMoment(*input.StoppedAt, now)

			if !inTime {
				return apperr.Invalid(map[string]string{"stopped_at": "A timer cannot stop in the future."})
			}

			if moment.Before(*timer.TimerStartedAt) {
				return apperr.Invalid(map[string]string{"stopped_at": "A timer cannot stop before it started."})
			}

			end = moment
		}

		stopped, err = tx.EndTimer(accountId, userId, end)

		return err
	})

	if err != nil {
		return nil, nil, err
	}

	return stopped, running, nil
}

//
// EndTimer stops the timer of a person at a moment and returns the entry, or nil when none runs. Every way to stop a timer
// goes through here. It asks for no permission and looks at no lock: a timer that nobody can stop would be worse than a
// late change.
//
func (t *DB) EndTimer(accountId uint, userId uint, at time.Time) (*TimeEntry, error) {
	var stopped *TimeEntry

	err := t.Transaction(func(tx Datastore) error {
		timer, err := tx.GetRunningTimer(accountId, userId)

		if err != nil || timer == nil {
			return err
		}

		settings, err := tx.GetTimeSettings(accountId)

		if err != nil {
			return err
		}

		entry := *timer
		entry.stop(wholeSecond(at))
		entry.round(settings)

		entry, err = saveAndRead(tx, *timer, map[string]interface{}{
			"seconds":          entry.Seconds,
			"rounded_seconds":  entry.RoundedSeconds,
			"stopped_at_limit": entry.StoppedAtLimit,
			"ended_at":         entry.EndedAt,
			"timer_started_at": nil,
		})

		stopped = &entry

		return err
	})

	if err != nil {
		return nil, err
	}

	return stopped, nil
}

//
// ConfirmTimer notes that the long run of an entry is right, so that nobody is asked about it again. The next start asks
// again. It does nothing for an entry that does not run or was confirmed before.
//
func (t *DB) ConfirmTimer(accountId uint, caller TimeCaller, id uint, now time.Time) error {
	return t.Transaction(func(tx Datastore) error {
		entry, err := tx.GetTimeEntry(accountId, caller, id)

		if err != nil {
			return err
		}

		if entry.UserId != caller.UserId {
			return apperr.Forbidden("You can only confirm your own timer.")
		}

		if entry.TimerStartedAt == nil || entry.LongTimerConfirmedAt != nil {
			return nil
		}

		return saveTimeEntry(tx, entry, map[string]interface{}{"long_timer_confirmed_at": wholeSecond(now)})
	})
}

// ------------------ Helper Functions --------------------- //

//
// wholeSecond is a moment as the timer stores it: in UTC and without a part of a second. SQLite compares moments as text,
// so a column with two zones in it would sort wrong.
//
func wholeSecond(moment time.Time) time.Time {
	return moment.UTC().Truncate(time.Second)
}

//
// readMoment returns a moment of a client as the timer stores it. One that is a little in the future counts as now. It
// returns false for one that is further away than a clock drifts.
//
func readMoment(sent time.Time, now time.Time) (time.Time, bool) {
	moment := wholeSecond(sent)

	if moment.After(now.Add(maxClockDrift)) {
		return now, false
	}

	if moment.After(now) {
		return now, true
	}

	return moment, true
}

//
// readTimerStart returns the moment at which a client says that a timer started, or what is wrong with it.
//
func readTimerStart(sent time.Time, now time.Time) (time.Time, string) {
	moment, inTime := readMoment(sent, now)

	if !inTime {
		return now, "A timer cannot start in the future."
	}

	if moment.Before(now.Add(-maxTimerAge)) {
		return now, "A timer can start at most 24 hours ago."
	}

	return moment, ""
}

//
// changeTimer does a start or a resume in one transaction. When the index on timers refuses it, another timer got in
// between, so it looks again and tries once more.
//
func changeTimer(db Datastore, change func(tx Datastore) (TimerChange, error)) (TimerChange, error) {
	result := TimerChange{}

	try := func() error {
		return db.Transaction(func(tx Datastore) error {
			var err error
			result, err = change(tx)

			return err
		})
	}

	err := try()

	if isSecondTimer(err) {
		err = try()
	}

	if err != nil {
		return TimerChange{}, err
	}

	return result, nil
}

//
// isSecondTimer says whether a write failed because the person has a timer that runs. SQLite names the columns of the index,
// which tells this one from the index for a repeated client_uuid.
//
func isSecondTimer(err error) bool {
	var failure sqlite3.Error

	return errors.As(err, &failure) &&
		failure.ExtendedCode == sqlite3.ErrConstraintUnique &&
		strings.Contains(failure.Error(), "time_entries.account_id, time_entries.user_id")
}

//
// checkAccess refuses somebody who lost their access while the request was on its way. Archiving has stopped their timer,
// and nobody could stop a new one.
//
func checkAccess(tx Datastore, accountId uint, caller TimeCaller) error {
	role, err := tx.GetMemberRole(accountId, caller.UserId)

	if err != nil {
		return err
	}

	if len(role) == 0 {
		return apperr.Forbidden("Only somebody in this business can do this.")
	}

	return nil
}

//
// createRunning stores a new entry that runs since a moment, and reads it back.
//
func createRunning(tx Datastore, entry TimeEntry, start time.Time) (TimeEntry, error) {
	entry.TimerStartedAt, entry.StartedAt = &start, &start

	if err := tx.New().Create(&entry).Error; err != nil {
		return TimeEntry{}, err
	}

	return readTimeEntry(tx, entry)
}

//
// runAgain starts the timer of an entry that has stopped, and reads it back. Everything that was about its last run goes,
// but the moment when the work first began stays.
//
func runAgain(tx Datastore, entry TimeEntry, start time.Time) (TimeEntry, error) {
	changes := map[string]interface{}{
		"timer_started_at":        start,
		"ended_at":                nil,
		"stopped_at_limit":        false,
		"long_timer_notified_at":  nil,
		"long_timer_confirmed_at": nil,
	}

	if entry.StartedAt == nil {
		changes["started_at"] = start
	}

	return saveAndRead(tx, entry, changes)
}

//
// saveAndRead writes some columns of an entry and returns it as it is stored then.
//
func saveAndRead(tx Datastore, entry TimeEntry, changes map[string]interface{}) (TimeEntry, error) {
	if err := saveTimeEntry(tx, entry, changes); err != nil {
		return TimeEntry{}, err
	}

	return readTimeEntry(tx, entry)
}

//
// readTimeEntry reads an entry again inside the transaction, so that the caller gets what this change made and not what
// somebody did right after it.
//
func readTimeEntry(tx Datastore, entry TimeEntry) (TimeEntry, error) {
	stored := TimeEntry{}
	err := tx.New().Where("account_id = ? AND id = ?", entry.AccountId, entry.Id).First(&stored).Error

	return stored, err
}

//
// stop ends the run of an entry at a moment and adds its time. An entry holds a day at most: a longer run is cut there, and
// the entry is marked so that somebody looks at it. A moment before the start, by a clock that was set back, adds nothing.
//
func (e *TimeEntry) stop(at time.Time) {
	elapsed := e.RunningSeconds(at)
	ended := e.TimerStartedAt.Add(time.Duration(elapsed) * time.Second).UTC()

	e.StoppedAtLimit = int64(at.Sub(*e.TimerStartedAt)/time.Second) > MaxEntrySeconds-e.Seconds
	e.Seconds += elapsed
	e.EndedAt, e.TimerStartedAt = &ended, nil
}

//
// isJustAfter says whether a moment that was sent is at most as far after the start of a run as a clock drifts.
//
func (c MomentChange) isJustAfter(start *time.Time) bool {
	return c.Moment != nil && start != nil && c.Moment.After(*start) && !c.Moment.After(start.Add(maxClockDrift))
}

//
// moveTimer sets when the present run of an entry began, or says what is wrong with that. It leaves the pointers alone when
// nothing changes, because changesFrom compares those.
//
func (e *TimeEntry) moveTimer(change MomentChange, now time.Time) string {
	if !change.Sent {
		return ""
	}

	if e.TimerStartedAt == nil {
		return "This entry has no running timer."
	}

	if change.Moment == nil {
		return "Use /timer/stop to stop a timer."
	}

	// A client may send back what it got, also after more than a day.
	if wholeSecond(*change.Moment).Equal(*e.TimerStartedAt) {
		return ""
	}

	start, problem := readTimerStart(*change.Moment, wholeSecond(now))

	if len(problem) > 0 {
		return problem
	}

	// The work began with this run when no other run has any time. It never began after it.
	if e.Seconds == 0 || e.StartedAt == nil || start.Before(*e.StartedAt) {
		e.StartedAt = &start
	}

	e.TimerStartedAt = &start

	return ""
}

/* End File */
