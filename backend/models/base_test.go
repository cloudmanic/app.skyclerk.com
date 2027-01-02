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

	"github.com/jinzhu/gorm"
	"github.com/nbio/st"
)

//
// TestSetDefaults01 - a server without a Stripe key stays without one. Only tests get a made-up key.
//
func TestSetDefaults01(t *testing.T) {
	t.Setenv("APP_ENV", "")
	t.Setenv("STRIPE_SECRET_KEY", "")
	t.Setenv("STRIPE_CLIENT_ID", "")

	setDefaults(false)
	st.Expect(t, os.Getenv("STRIPE_SECRET_KEY"), "")
	st.Expect(t, os.Getenv("STRIPE_CLIENT_ID"), "ca_test_default")

	setDefaults(true)
	st.Expect(t, os.Getenv("STRIPE_SECRET_KEY"), "sk_test_default")
	st.Expect(t, os.Getenv("APP_ENV"), "test")
}

//
// TestSetDefaults02 - what the environment says wins, except that a test is always a test.
//
func TestSetDefaults02(t *testing.T) {
	t.Setenv("APP_ENV", "production")
	t.Setenv("STRIPE_SECRET_KEY", "sk_test_mine")

	setDefaults(false)
	st.Expect(t, os.Getenv("APP_ENV"), "production")
	st.Expect(t, os.Getenv("STRIPE_SECRET_KEY"), "sk_test_mine")

	setDefaults(true)
	st.Expect(t, os.Getenv("APP_ENV"), "test")
	st.Expect(t, os.Getenv("STRIPE_SECRET_KEY"), "sk_test_mine")
}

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

//
// TestNewDB02 - a business from before the business profile keeps its address, and gets the defaults of the rest.
//
func TestNewDB02(t *testing.T) {
	path := filepath.Join(t.TempDir(), "books.db")
	t.Setenv("DB_PATH", path)

	old, err := sql.Open("sqlite3", path)
	st.Assert(t, err, nil)
	defer old.Close()

	for _, statement := range []string{
		`CREATE TABLE "accounts" ("id" integer primary key autoincrement,"created_at" datetime NOT NULL,"updated_at" datetime NOT NULL,
			"owner_id" integer NOT NULL,"billing_id" integer NOT NULL,"name" varchar(255) NOT NULL,"address" TEXT NOT NULL,"city" varchar(255) NOT NULL,
			"state" varchar(255) NOT NULL,"zip" varchar(255) NOT NULL,"country" varchar(255) NOT NULL,"locale" varchar(255) NOT NULL DEFAULT 'en-US',
			"currency" varchar(255) NOT NULL DEFAULT 'USD',"last_activity" datetime NOT NULL,"starred" bool NOT NULL DEFAULT 0)`,
		`INSERT INTO accounts (id, created_at, updated_at, owner_id, billing_id, name, address, city, state, zip, country, last_activity)
			VALUES (33, '2020-01-01', '2020-01-01', 1, 1, 'Hilltop Studio', '120 Oak Street', 'Portland', 'OR', '97201', 'USA', '2020-01-01')`,
	} {
		_, err := old.Exec(statement)
		st.Assert(t, err, nil)
	}

	// The second start finds every column in place.
	for i := 0; i < 2; i++ {
		db, err := NewDB()
		st.Assert(t, err, nil)

		profile, err := db.GetBusinessProfile(33)
		st.Expect(t, err, nil)
		st.Expect(t, profile.BusinessProfileInput, BusinessProfileInput{Name: "Hilltop Studio", AddressLine1: "120 Oak Street", City: "Portland",
			State: "OR", Zip: "97201", Country: "USA", TimeZone: "America/Los_Angeles", WeekStart: "monday"})
		st.Expect(t, profile.TimeZoneIsSet, false)
		st.Expect(t, profile.Logo == nil, true)
		db.Close()
	}
}

//
// TestRequireTransaction01 - a save, an update and a delete that get no transaction change nothing and say
// so, also when the lock is free again a moment later.
//
func TestRequireTransaction01(t *testing.T) {
	path := filepath.Join(t.TempDir(), "books.db")
	t.Setenv("DB_PATH", path)

	db, err := NewDB()
	st.Assert(t, err, nil)
	defer db.Close()

	st.Assert(t, db.Create(&Label{AccountId: 33, Name: "Old"}).Error, nil)

	// The second insert of a ledger entry fails, after its contact is written.
	st.Assert(t, db.Exec("CREATE TRIGGER stop BEFORE INSERT ON Ledger BEGIN SELECT RAISE(ABORT, 'stop'); END").Error, nil)

	// One connection that does not wait, so that the test does not take 5 seconds.
	db.DB.DB().SetMaxOpenConns(1)
	st.Assert(t, db.Exec("PRAGMA busy_timeout=0").Error, nil)

	other, err := sql.Open("sqlite3", sqliteDSN(path))
	st.Assert(t, err, nil)
	defer other.Close()

	var holder *sql.Tx

	release := func(scope *gorm.Scope) { holder.Rollback() }
	db.Callback().Create().After("gorm:begin_transaction").Register("test:release", release)
	db.Callback().Update().After("gorm:begin_transaction").Register("test:release", release)
	db.Callback().Delete().After("gorm:begin_transaction").Register("test:release", release)

	for _, write := range []func() error{
		func() error { return db.Create(&Ledger{AccountId: 33, Contact: Contact{Name: "Home Depot"}}).Error },
		func() error { return db.Model(&Label{}).Where("LabelsName = ?", "Old").Update("LabelsName", "New").Error },
		func() error { return db.Where("LabelsName = ?", "Old").Delete(Label{}).Error },
	} {
		holder, err = other.Begin()
		st.Assert(t, err, nil)
		st.Reject(t, write(), nil)
		holder.Rollback()
	}

	contacts, labels := 0, 0
	st.Expect(t, db.Model(&Contact{}).Count(&contacts).Error, nil)
	st.Expect(t, db.Model(&Label{}).Where("LabelsName = ?", "Old").Count(&labels).Error, nil)
	st.Expect(t, contacts, 0)
	st.Expect(t, labels, 1)
}

/* End File */
