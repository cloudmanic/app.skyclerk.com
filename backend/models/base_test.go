//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	"github.com/nbio/st"
)

//
// TestNewDB01 - the settings in the address do not end up in the file name, and a transaction holds the
// write lock from its start.
//
func TestNewDB01(t *testing.T) {
	path := filepath.Join(t.TempDir(), "books.db")
	t.Setenv("DB_PATH", path)

	db, err := NewDB()
	st.Assert(t, err, nil)
	defer db.Close()

	_, err = os.Stat(path)
	st.Expect(t, err, nil)

	wrong, err := filepath.Glob(path + "[?]*")
	st.Expect(t, err, nil)
	st.Expect(t, len(wrong), 0)

	// A program that does not wait for the lock sees at once whether somebody holds it.
	other, err := sql.Open("sqlite3", path+"?_busy_timeout=0")
	st.Assert(t, err, nil)
	defer other.Close()

	_, err = other.Exec("DELETE FROM Ledger")
	st.Expect(t, err, nil)

	err = db.Transaction(func(tx Datastore) error {
		_, err := other.Exec("DELETE FROM Ledger")
		st.Reject(t, err, nil)

		return nil
	})

	st.Expect(t, err, nil)
}

/* End File */
