//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"html"
	"strings"
	"time"

	"github.com/jinzhu/gorm"

	"app.skyclerk.com/backend/library/apperr"
)

// The roles of a person in a business. Owner is above admin, and admin is above member.
const (
	RoleOwner  = "owner"
	RoleAdmin  = "admin"
	RoleMember = "member"
)

// MaxRateCents is the highest rate for an hour: 1,000,000.00.
const MaxRateCents = 100000000

// RateLimitMessage is the message for a rate that is not between 0 and MaxRateCents.
const RateLimitMessage = "The rate must be between 0 and 1,000,000.00."

// AccountMember is the role and the rates of a person in a business. Who may open the business is decided by
// acct_to_users. An archived person has a row here and none there, so that past work still has a name.
type AccountMember struct {
	Id               uint       `gorm:"primary_key" json:"id"`
	CreatedAt        time.Time  `sql:"not null" json:"created_at"`
	UpdatedAt        time.Time  `sql:"not null" json:"updated_at"`
	AccountId        uint       `sql:"not null" gorm:"unique_index:idx_account_members_account_user" json:"account_id"`
	UserId           uint       `sql:"not null" gorm:"unique_index:idx_account_members_account_user;index:idx_account_members_user_id" json:"user_id"`
	Role             string     `sql:"not null;default:'admin'" gorm:"type:varchar(10)" json:"role"`
	DefaultRateCents int64      `sql:"not null;default:0" json:"default_rate_cents"` // What a client pays for an hour. 0 = not set
	CostRateCents    int64      `sql:"not null;default:0" json:"cost_rate_cents"`    // What an hour costs the business. 0 = not set
	ArchivedAt       *time.Time `json:"archived_at"`                                 // Set = no longer in the business
}

//
// OwnerRequired is the refusal of a change that would leave a business without an owner.
//
func OwnerRequired() error {
	return apperr.Conflict(apperr.CodeOwnerRequired, "A business needs an owner. Hand it over to somebody else first.")
}

//
// PersonName returns the name to show for a person: first and last name, or the email when both are blank.
// Sign-up stores names with HTML entities, which a client of the API must not see.
//
func PersonName(first string, last string, email string) string {
	name := strings.TrimSpace(strings.TrimSpace(html.UnescapeString(first)) + " " + strings.TrimSpace(html.UnescapeString(last)))

	if len(name) == 0 {
		return email
	}

	return name
}

//
// AddUserToAccount gives a person access to a business with a role. Somebody who was archived comes back
// with the new role and keeps their rates.
//
// The role owner belongs to the person in accounts.owner_id, whatever role is asked for, and to nobody else.
//
func (t *DB) AddUserToAccount(accountId uint, userId uint, role string) (AccountMember, error) {
	member := AccountMember{}

	err := t.Transaction(func(tx Datastore) error {
		ownerId, err := accountOwnerId(tx, accountId)

		if err != nil {
			return err
		}

		if ownerId == userId {
			role = RoleOwner
		} else if role != RoleAdmin && role != RoleMember {
			return apperr.Invalid(map[string]string{"role": "The role must be admin or member."})
		}

		if err := addAccess(tx, accountId, userId); err != nil {
			return err
		}

		if err := saveMember(tx, accountId, userId, role, nil); err != nil {
			return err
		}

		member, err = tx.GetAccountMember(accountId, userId)

		return err
	})

	if err != nil {
		return AccountMember{}, err
	}

	return member, nil
}

//
// GetAccountMember returns a person's row in a business, archived or not.
//
func (t *DB) GetAccountMember(accountId uint, userId uint) (AccountMember, error) {
	return findMember(t, "account_id = ? AND user_id = ?", accountId, userId)
}

//
// GetAccountMemberByAccountAndId returns a row by its own id.
//
func (t *DB) GetAccountMemberByAccountAndId(accountId uint, id uint) (AccountMember, error) {
	return findMember(t, "account_id = ? AND id = ?", accountId, id)
}

//
// GetMemberRole returns the role of a person who has access, or "" for anybody else. Somebody who has access
// but no row yet gets the role that the backfill would give.
//
func (t *DB) GetMemberRole(accountId uint, userId uint) (string, error) {
	sql := `SELECT CASE
			WHEN m.id IS NULL AND a.owner_id = a2u.user_id THEN 'owner'
			WHEN m.id IS NULL THEN 'admin'
			WHEN m.archived_at IS NULL THEN m.role
			ELSE ''
		END AS role
		FROM acct_to_users a2u
		LEFT JOIN accounts a ON a.id = a2u.account_id
		LEFT JOIN account_members m ON m.account_id = a2u.account_id AND m.user_id = a2u.user_id
		WHERE a2u.account_id = ? AND a2u.user_id = ?
		LIMIT 1`

	rows := []struct{ Role string }{}

	if err := t.New().Raw(sql, accountId, userId).Scan(&rows).Error; err != nil {
		return "", err
	}

	if len(rows) == 0 {
		return "", nil
	}

	return rows[0].Role, nil
}

//
// GetOwnerRate returns the default rate of the owner, which is what a new project starts with. It is 0 when the owner
// has not set one.
//
func (t *DB) GetOwnerRate(accountId uint) (int64, error) {
	rates := []int64{}
	err := t.New().Model(&AccountMember{}).Where("account_id = ? AND role = ?", accountId, RoleOwner).Limit(1).Pluck("default_rate_cents", &rates).Error

	if err != nil || len(rates) == 0 {
		return 0, err
	}

	return rates[0], nil
}

//
// GetUsersWhoSeeBooks returns the people who can open a business, without those who only track time. Emails
// about receipts go to them, because a receipt shows what the business spends.
//
func (t *DB) GetUsersWhoSeeBooks(accountId uint) []User {
	sql := `SELECT users.* FROM acct_to_users a2u
		JOIN users ON users.id = a2u.user_id
		LEFT JOIN account_members m ON m.account_id = a2u.account_id AND m.user_id = a2u.user_id
		WHERE a2u.account_id = ? AND COALESCE(m.role, 'admin') != 'member'
		ORDER BY users.id`

	users := []User{}
	t.New().Raw(sql, accountId).Scan(&users)

	return users
}

//
// ArchiveMember ends a person's access and keeps their row. It refuses the owner. Somebody who has no access
// stays as they are, so it is safe to call twice. A timer of the person stops and keeps its time, because nobody could
// stop it later from their screen.
//
func (t *DB) ArchiveMember(accountId uint, userId uint) error {
	return t.Transaction(func(tx Datastore) error {
		role, err := tx.GetMemberRole(accountId, userId)

		if err != nil {
			return err
		}

		if role == RoleOwner {
			return OwnerRequired()
		}

		if err := tx.New().Exec("DELETE FROM acct_to_users WHERE account_id = ? AND user_id = ?", accountId, userId).Error; err != nil {
			return err
		}

		now := time.Now()

		if _, err := tx.EndTimer(accountId, userId, now); err != nil {
			return err
		}

		// Without access there may still be a row. Its first archive date stays.
		if len(role) == 0 {
			return tx.New().Model(&AccountMember{}).Where("account_id = ? AND user_id = ? AND archived_at IS NULL", accountId, userId).Update("archived_at", now).Error
		}

		return saveMember(tx, accountId, userId, role, &now)
	})
}

//
// TransferOwnership makes a person the owner and the present owner an admin. It refuses somebody who has no
// access to the business.
//
func (t *DB) TransferOwnership(accountId uint, newOwnerId uint) error {
	return t.Transaction(func(tx Datastore) error {
		if _, err := accountOwnerId(tx, accountId); err != nil {
			return err
		}

		role, err := tx.GetMemberRole(accountId, newOwnerId)

		if err != nil {
			return err
		}

		if len(role) == 0 {
			return apperr.NotFound("Member")
		}

		if err := tx.New().Model(&Account{}).Where("id = ?", accountId).Update("owner_id", newOwnerId).Error; err != nil {
			return err
		}

		// The old owner is found by role, so that no second owner can stay behind.
		if err := tx.New().Model(&AccountMember{}).Where("account_id = ? AND role = ? AND user_id != ?", accountId, RoleOwner, newOwnerId).Update("role", RoleAdmin).Error; err != nil {
			return err
		}

		return saveMember(tx, accountId, newOwnerId, RoleOwner, nil)
	})
}

// ------------------ Helper Functions --------------------- //

//
// findMember returns the one row that matches, or a "not found" that the API can show.
//
func findMember(t *DB, where string, args ...interface{}) (AccountMember, error) {
	member := AccountMember{}
	result := t.New().Where(where, args...).First(&member)

	if result.RecordNotFound() {
		return AccountMember{}, apperr.NotFound("Member")
	}

	return member, result.Error
}

//
// accountOwnerId returns the person in accounts.owner_id, which decides who the owner is.
//
func accountOwnerId(tx Datastore, accountId uint) (uint, error) {
	account := Account{}
	result := tx.New().Where("id = ?", accountId).First(&account)

	if result.RecordNotFound() {
		return 0, apperr.NotFound("Business")
	}

	return account.OwnerId, result.Error
}

//
// addAccess lets a person open a business. It adds no second row for somebody who already can.
//
func addAccess(tx Datastore, accountId uint, userId uint) error {
	sql := `INSERT INTO acct_to_users (account_id, user_id) SELECT ?, ?
		WHERE NOT EXISTS (SELECT 1 FROM acct_to_users WHERE account_id = ? AND user_id = ?)`

	return tx.New().Exec(sql, accountId, userId, accountId, userId).Error
}

//
// saveMember writes the role and the archive date of a person, and adds the row when it is missing. It
// leaves the rates alone.
//
func saveMember(tx Datastore, accountId uint, userId uint, role string, archivedAt *time.Time) error {
	result := tx.New().Model(&AccountMember{}).Where("account_id = ? AND user_id = ?", accountId, userId).
		Updates(map[string]interface{}{"role": role, "archived_at": archivedAt})

	if result.Error != nil || result.RowsAffected > 0 {
		return result.Error
	}

	return tx.New().Create(&AccountMember{AccountId: accountId, UserId: userId, Role: role, ArchivedAt: archivedAt}).Error
}

//
// backfillAccountMembers gives everybody who can open a business a row: the owner as owner, and everybody else
// as admin, because that is what they may do without a role. It only adds missing rows, so it can run at every
// start.
//
func backfillAccountMembers(db *gorm.DB) error {
	sql := `INSERT INTO account_members
			(created_at, updated_at, account_id, user_id, role, default_rate_cents, cost_rate_cents)
		SELECT DISTINCT ?, ?, a2u.account_id, a2u.user_id,
			CASE WHEN a.owner_id = a2u.user_id THEN 'owner' ELSE 'admin' END, 0, 0
		FROM acct_to_users a2u
		JOIN accounts a ON a.id = a2u.account_id
		WHERE NOT EXISTS (
			SELECT 1 FROM account_members m
			WHERE m.account_id = a2u.account_id AND m.user_id = a2u.user_id
		)`

	// The time comes from Go, so that it is stored in the same format as every other time.
	now := time.Now()

	return db.Exec(sql, now, now).Error
}

/* End File */
