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

	"github.com/jinzhu/gorm"
	"github.com/mattn/go-sqlite3"
)

// The status of an email. It only moves from queued to sent or failed, from any of these to delivered, and from
// any other one to bounced.
const (
	EmailQueued    = "queued"    // it waits for its first or its next attempt
	EmailSent      = "sent"      // the mail provider accepted it
	EmailFailed    = "failed"    // nobody tries again
	EmailDelivered = "delivered" // the mail server of a recipient accepted it
	EmailBounced   = "bounced"   // at least one recipient did not get it, or marked it as spam
)

// EmailMessage is one email, also when it has several recipients. It holds everything that a retry needs to send
// exactly the same email hours later.
type EmailMessage struct {
	Id                uint       `gorm:"primary_key" json:"id"`
	CreatedAt         time.Time  `sql:"not null" json:"created_at"`
	UpdatedAt         time.Time  `sql:"not null" json:"updated_at"`
	AccountId         uint       `sql:"not null" gorm:"index:idx_email_messages_account_id" json:"account_id"` // The business that sends
	Kind              string     `sql:"not null" gorm:"type:varchar(30)" json:"kind"`                          // invoice, reminder, receipt, ...
	RelatedType       string     `sql:"not null" gorm:"type:varchar(30);index:idx_email_messages_related" json:"related_type"`
	RelatedId         uint       `sql:"not null" gorm:"index:idx_email_messages_related" json:"related_id"`
	FromName          string     `sql:"not null" gorm:"type:varchar(100)" json:"from_name"`
	ReplyTo           string     `sql:"not null" gorm:"type:varchar(255)" json:"reply_to"` // Blank = the Skyclerk support address
	To                string     `sql:"not null" gorm:"type:text" json:"to"`               // Joined with a comma; see SplitEmailAddresses
	Cc                string     `sql:"not null" gorm:"type:text" json:"cc"`
	Subject           string     `sql:"not null" gorm:"type:varchar(255)" json:"subject"`
	BodyHtml          string     `sql:"not null" gorm:"type:text" json:"-"`
	Attachments       string     `sql:"not null" gorm:"type:text" json:"-"` // JSON list of EmailAttachment
	NoInternalBcc     bool       `sql:"not null" json:"no_internal_bcc"`
	Status            string     `sql:"not null" gorm:"type:varchar(10);index:idx_email_messages_status" json:"status"`
	Attempts          int        `sql:"not null" json:"attempts"`
	NextAttemptAt     time.Time  `sql:"not null" json:"next_attempt_at"`
	Headers           string     `sql:"not null" gorm:"type:text" json:"-"`                                     // JSON object of extra mail headers
	DedupeKey         *string    `gorm:"type:varchar(100);unique_index:idx_email_messages_dedupe_key" json:"-"` // Never blank: only NULL may be there twice
	Error             string     `sql:"not null" gorm:"type:text" json:"error"`                                 // The last reason; it can hold an address, so it never goes to a log
	ProviderMessageId string     `sql:"not null" gorm:"type:varchar(100);index:idx_email_messages_provider_message_id" json:"provider_message_id"`
	SentAt            *time.Time `json:"sent_at"`
	DeliveredAt       *time.Time `json:"delivered_at"`
	BouncedAt         *time.Time `json:"bounced_at"`
}

// EmailAttachment is one file of an email. It lives in the object store and is not a row in Files, where it would
// show up among the documents of the business.
type EmailAttachment struct {
	Name       string `json:"name"`
	ObjectPath string `json:"object_path"`
	Size       int64  `json:"size"`
}

// FRAME:
// SplitEmailAddresses turns the text of To or Cc into a list. Blank gives an empty list.
// FRAME:
func SplitEmailAddresses(text string) []string {
	if text == "" {
		return []string{}
	}

	return strings.Split(text, ",")
}

// FRAME:
// CreateEmailMessage stores a new email. The time of the next attempt is stored in UTC, because SQLite compares
// times as text.
// FRAME:
func (t *DB) CreateEmailMessage(m *EmailMessage) error {
	m.NextAttemptAt = m.NextAttemptAt.UTC()

	return t.New().Create(m).Error
}

// FRAME:
// IsDuplicateEmailMessage says whether an insert failed because the dedupe_key is taken.
// FRAME:
func IsDuplicateEmailMessage(err error) bool {
	var failure sqlite3.Error

	return errors.As(err, &failure) &&
		failure.ExtendedCode == sqlite3.ErrConstraintUnique &&
		strings.Contains(failure.Error(), "dedupe_key")
}

// FRAME:
// GetEmailMessageById returns an email, and false when there is none with this id.
// FRAME:
func (t *DB) GetEmailMessageById(id uint) (EmailMessage, bool, error) {
	return oneEmailMessage(t.New().Where("id = ?", id))
}

// FRAME:
// GetReportedEmailMessage finds the email that a report of the mail provider is about. The id is our own, which
// travels with the email. It helps when the answer of the provider never reached us, so that its id is not stored.
// FRAME:
func (t *DB) GetReportedEmailMessage(providerMessageId string, id uint) (EmailMessage, bool, error) {
	// Blank is the value of every email that was not sent yet.
	if providerMessageId != "" {
		m, found, err := oneEmailMessage(t.New().Where("provider_message_id = ?", providerMessageId))

		if found || err != nil {
			return m, found, err
		}
	}

	return t.GetEmailMessageById(id)
}

// FRAME:
// oneEmailMessage loads the email of a query, and returns false when there is none.
// FRAME:
func oneEmailMessage(query *gorm.DB) (EmailMessage, bool, error) {
	m := EmailMessage{}
	result := query.First(&m)

	if result.RecordNotFound() {
		return EmailMessage{}, false, nil
	}

	return m, result.Error == nil, result.Error
}

// FRAME:
// GetDueEmailMessageIds returns the queued emails whose time has come, the one that waits longest first.
// FRAME:
func (t *DB) GetDueEmailMessageIds(now time.Time, limit int) ([]uint, error) {
	ids := []uint{}

	err := t.New().Model(&EmailMessage{}).
		Where("status = ? AND next_attempt_at <= ?", EmailQueued, now.UTC()).
		Order("next_attempt_at, id").
		Limit(limit).
		Pluck("id", &ids).Error

	return ids, err
}

// FRAME:
// ClaimEmailMessage counts an attempt before it is made, and returns false when somebody else was first. attempts is
// the number that the caller saw. When the server stops during the attempt, nobody tries again before next.
// FRAME:
func (t *DB) ClaimEmailMessage(id uint, attempts int, next time.Time) (bool, error) {
	result := t.New().Model(&EmailMessage{}).
		Where("id = ? AND status = ? AND attempts = ?", id, EmailQueued, attempts).
		Updates(map[string]interface{}{"attempts": attempts + 1, "next_attempt_at": next.UTC()})

	return result.RowsAffected == 1, result.Error
}

// FRAME:
// SetEmailMessageSent stores that the provider accepted an email. A report can be faster than the answer of the
// provider, and then its status and its error stay.
// FRAME:
func (t *DB) SetEmailMessageSent(id uint, providerMessageId string, at time.Time) error {
	return t.New().Model(&EmailMessage{}).Where("id = ?", id).Updates(map[string]interface{}{
		"provider_message_id": providerMessageId,
		"sent_at":             at.UTC(),
		"error":               gorm.Expr("CASE WHEN status = ? THEN '' ELSE error END", EmailQueued),
		"status":              gorm.Expr("CASE WHEN status = ? THEN ? ELSE status END", EmailQueued, EmailSent),
	}).Error
}

// FRAME:
// SetEmailMessageRetry stores why an attempt failed, and when the next one may start.
// FRAME:
func (t *DB) SetEmailMessageRetry(id uint, reason string, next time.Time) error {
	return t.New().Model(&EmailMessage{}).Where("id = ? AND status = ?", id, EmailQueued).Updates(map[string]interface{}{
		"error":           reason,
		"next_attempt_at": next.UTC(),
	}).Error
}

// FRAME:
// SetEmailMessageFailed stores that nobody tries to send an email again.
// FRAME:
func (t *DB) SetEmailMessageFailed(id uint, reason string) error {
	return t.New().Model(&EmailMessage{}).Where("id = ? AND status = ?", id, EmailQueued).Updates(map[string]interface{}{
		"error":  reason,
		"status": EmailFailed,
	}).Error
}

// FRAME:
// SetEmailMessageDelivered stores that an email arrived. An email that bounced for one recipient stays bounced when
// it arrives at another.
// FRAME:
func (t *DB) SetEmailMessageDelivered(id uint, at time.Time) error {
	return t.New().Model(&EmailMessage{}).Where("id = ? AND status <> ?", id, EmailBounced).Updates(map[string]interface{}{
		"error":        "",
		"status":       EmailDelivered,
		"delivered_at": at.UTC(),
	}).Error
}

// FRAME:
// SetEmailMessageBounced stores that a recipient did not get an email. The reason names the address.
// FRAME:
func (t *DB) SetEmailMessageBounced(id uint, at time.Time, reason string) error {
	return t.New().Model(&EmailMessage{}).Where("id = ?", id).Updates(map[string]interface{}{
		"error":      reason,
		"status":     EmailBounced,
		"bounced_at": at.UTC(),
	}).Error
}

/* End File */
