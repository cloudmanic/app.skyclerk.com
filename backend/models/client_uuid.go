//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"strings"

	"github.com/asaskevich/govalidator"
	"github.com/mattn/go-sqlite3"

	"app.skyclerk.com/backend/library/apperr"
)

// A client sends a client_uuid with a create, so that it can send the same request again when the
// reply was lost. Every model that a client can create has the column and a unique index per
// business. Both fields name the same index, and the field is a pointer because SQLite lets many
// rows share NULL but only one have a blank text:
//
//	AccountId  uint    `sql:"not null" gorm:"unique_index:idx_time_entries_client_uuid" json:"account_id"`
//	ClientUuid *string `gorm:"type:varchar(36);unique_index:idx_time_entries_client_uuid" json:"client_uuid"`

//
// CleanClientUuid checks a client_uuid from a request. Blank gives nil. A valid UUID comes back in lower
// case. Anything else is an apperr validation error on the field client_uuid.
//
func CleanClientUuid(value *string) (*string, error) {
	if value == nil || len(strings.TrimSpace(*value)) == 0 {
		return nil, nil
	}

	clean := strings.ToLower(*value)

	if !govalidator.IsUUID(clean) {
		return nil, apperr.Invalid(map[string]string{"client_uuid": "The client_uuid field must be a UUID."})
	}

	return &clean, nil
}

//
// FindByClientUuid loads the row of this account that has the client_uuid into dest, also when the row is
// soft-deleted. It returns false when there is none or when clientUuid is nil. Dest must be a new,
// empty struct, because GORM also searches for an id that is already set.
//
func (t *DB) FindByClientUuid(dest interface{}, accountId uint, clientUuid *string) (bool, error) {
	if clientUuid == nil {
		return false, nil
	}

	result := t.New().Unscoped().Where("account_id = ? AND client_uuid = ?", accountId, *clientUuid).First(dest)

	if result.RecordNotFound() {
		return false, nil
	}

	if result.Error != nil {
		return false, result.Error
	}

	return true, nil
}

//
// IsDuplicateClientUuid says whether an insert failed because the client_uuid is taken. SQLite names
// the columns of the index in its message, which tells this index from the others of the table.
//
func IsDuplicateClientUuid(err error) bool {
	var failure sqlite3.Error

	return errors.As(err, &failure) &&
		failure.ExtendedCode == sqlite3.ErrConstraintUnique &&
		strings.Contains(failure.Error(), "client_uuid")
}

/* End File */
