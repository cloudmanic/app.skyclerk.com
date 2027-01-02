//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"database/sql"
)

//
// Transaction runs fn with a Datastore whose writes all succeed or all fail. An error or a panic in fn
// undoes everything.
//
// Inside fn:
//   - Use only tx. A write on the outer Datastore waits for the lock that this transaction holds, and fails.
//   - Read inside it what decides the write, such as the next number. Nobody else can write in between.
//   - Check the error of every write. One that is not returned does not undo the others.
//   - Make no network call and send no reply. All other writes in the app wait until fn is done.
//
func (t *DB) Transaction(fn func(tx Datastore) error) error {
	// Already inside one: join it. The outer call decides whether it is kept.
	if _, ok := t.DB.CommonDB().(*sql.Tx); ok {
		return fn(t)
	}

	tx := t.DB.Begin()

	if tx.Error != nil {
		return tx.Error
	}

	// This also runs when fn panics, or when a test stops inside it. Without it the database would stay
	// locked for everybody else.
	done := false

	defer func() {
		if !done {
			tx.Rollback()
		}
	}()

	if err := fn(&DB{tx}); err != nil {
		return err
	}

	done = true

	return tx.Commit().Error
}

/* End File */
