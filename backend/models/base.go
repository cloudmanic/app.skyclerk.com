//
// Date: 2018-03-20
// Author: spicer (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Last Modified: 2018-12-28
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"database/sql"
	"errors"
	"flag"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/jinzhu/gorm"
	env "github.com/jpfuentes2/go-env"
	_ "github.com/mattn/go-sqlite3"
)

// Start up the model.
func init() {
	// Only load .env file if we're not in a test environment. The flags of "go test" do not exist yet
	// when this runs, so they cannot tell.
	if !testing.Testing() {
		// Get the path to the .env file relative to this source file
		_, b, _, _ := runtime.Caller(0)
		basepath := filepath.Dir(b)
		envPath := filepath.Join(basepath, "..", ".env")
		env.ReadEnv(envPath)
	}

	setDefaults(testing.Testing())
}

// setDefaults fills in the settings that are missing from the environment.
func setDefaults(isTest bool) {
	// Force APP_ENV to test during tests to ensure consistent behavior
	if isTest {
		os.Setenv("APP_ENV", "test")

		// Only tests get a key. A server without one must know that Stripe is not set up.
		setDefaultIfEmpty("STRIPE_SECRET_KEY", "sk_test_default")
	} else {
		setDefaultIfEmpty("APP_ENV", "test")
	}
	setDefaultIfEmpty("STRIPE_CLIENT_ID", "ca_test_default")
	setDefaultIfEmpty("APP_URL", "http://localhost:8080")
	setDefaultIfEmpty("SITE_URL", "http://localhost:4200")
	setDefaultIfEmpty("ENCRYPTION_KEY", "test-encryption-key-32-characters")
	setDefaultIfEmpty("POSTMARK_SERVER_KEY", "test-postmark-server-key")
	setDefaultIfEmpty("POSTMARK_ACCOUNT_KEY", "test-postmark-account-key")
	setDefaultIfEmpty("MAILGUN_DOMAIN", "test.example.com")
	setDefaultIfEmpty("MAILGUN_API_KEY", "test-mailgun-key")
	setDefaultIfEmpty("SENDY_API_KEY", "test-sendy-key")
	setDefaultIfEmpty("SLACK_URL", "")
	setDefaultIfEmpty("OBJECT_BASE_URL", "http://127.0.0.1:9000")
	setDefaultIfEmpty("OBJECT_ACCESS_KEY_ID", "test_access_key")
	setDefaultIfEmpty("OBJECT_SECRET_ACCESS_KEY", "test_secret_key")
	setDefaultIfEmpty("OBJECT_ENDPOINT", "127.0.0.1:9000")
	setDefaultIfEmpty("OBJECT_BUCKET", "test-bucket")
	setDefaultIfEmpty("CACHE_DIR", "/tmp/skyclerk-cache")
	// Set font path relative to this source file
	_, b, _, _ := runtime.Caller(0)
	basepath := filepath.Dir(b)
	fontPath := filepath.Join(basepath, "..", "..", "fonts")
	setDefaultIfEmpty("FONT_PATH", fontPath)
}

// setDefaultIfEmpty sets an environment variable to a default value if it's not already set
func setDefaultIfEmpty(key, defaultValue string) {
	if os.Getenv(key) == "" {
		os.Setenv(key, defaultValue)
	}
}

// NewDB Setup the db connection.
func NewDB() (*DB, error) {
	var db *gorm.DB
	var err error

	// Set up SQLite database path
	dbPath := os.Getenv("DB_PATH")
	if dbPath == "" {
		// Create default path in cache/sqlite directory
		_, b, _, _ := runtime.Caller(0)
		basepath := filepath.Dir(b)
		cacheDir := filepath.Join(basepath, "..", "cache", "sqlite")

		// Create directory if it doesn't exist
		os.MkdirAll(cacheDir, 0755)

		dbPath = filepath.Join(cacheDir, "skyclerk.db")

		// Is this a testing run?
		if flag.Lookup("test.v") != nil {
			dbPath = filepath.Join(cacheDir, "skyclerk_testing.db")
		}
	}

	// Connect to SQLite
	db, err = gorm.Open("sqlite3", sqliteDSN(dbPath))

	if err != nil {
		return nil, err
	}

	// Set GORM log mode to silent to suppress AutoMigrate warnings
	db.LogMode(false)

	// Ping make sure the server is up.
	if err = db.DB().Ping(); err != nil {
		return nil, err
	}

	// Set max connections
	db.DB().SetMaxIdleConns(10)
	db.DB().SetMaxOpenConns(100)

	// Enable WAL mode for better performance and concurrency
	if err := db.Exec("PRAGMA journal_mode=WAL").Error; err != nil {
		return nil, err
	}

	// Set synchronous to NORMAL for better performance while maintaining durability
	if err := db.Exec("PRAGMA synchronous=NORMAL").Error; err != nil {
		return nil, err
	}

	// Set busy timeout to 5 seconds to handle concurrent access better
	if err := db.Exec("PRAGMA busy_timeout=5000").Error; err != nil {
		return nil, err
	}

	requireTransaction(db)

	// Run migrations
	doMigrations(db)

	// The rule of one timer for each person depends on it.
	if err := createOneTimerIndex(db); err != nil {
		return nil, err
	}

	// Somebody without a row is missing from the list of members, so the server must not start without them.
	if err := backfillAccountMembers(db); err != nil {
		return nil, err
	}

	// A business without a task cannot track time.
	if err := backfillTasks(db); err != nil {
		return nil, err
	}

	// Return db connection.
	return &DB{db}, nil
}

//
// sqliteDSN adds the settings that every connection needs. They are part of the address because a PRAGMA
// reaches only one connection of the pool. A transaction takes the write lock at its start: one that
// reads first and asks for the lock later fails at once when another one has written in between.
//
func sqliteDSN(path string) string {
	return path + "?_txlock=immediate&_busy_timeout=5000"
}

//
// requireTransaction makes GORM stop a create, a save or a delete for which it got no transaction, because
// another writer held the lock for too long. GORM itself goes on without one, and a row could then be saved
// while the rows that belong to it are not.
//
func requireTransaction(db *gorm.DB) {
	check := func(scope *gorm.Scope) {
		if _, ok := scope.SQLDB().(*sql.DB); ok {
			scope.Err(errors.New("the database is busy, so nothing was saved"))
			scope.SkipLeft()
		}
	}

	db.Callback().Create().After("gorm:begin_transaction").Register("skyclerk:require_transaction", check)
	db.Callback().Update().After("gorm:begin_transaction").Register("skyclerk:require_transaction", check)
	db.Callback().Delete().After("gorm:begin_transaction").Register("skyclerk:require_transaction", check)
}

// doMigrations - Run our migrations
func doMigrations(db *gorm.DB) {
	db.AutoMigrate(&LabelsToLedger{}) // Must be first.
	db.AutoMigrate(&FilesToLedger{})  // Must be first.
	db.AutoMigrate(&Activity{})
	db.AutoMigrate(&Account{})
	db.AutoMigrate(&User{})
	db.AutoMigrate(&File{})
	db.AutoMigrate(&Session{})
	db.AutoMigrate(&Application{})
	db.AutoMigrate(&Label{})
	db.AutoMigrate(&Ledger{})
	db.AutoMigrate(&Contact{})
	db.AutoMigrate(&ClientPerson{})
	db.AutoMigrate(&Category{})
	db.AutoMigrate(&Task{})
	db.Exec(taskNameIndex)
	db.AutoMigrate(&Project{})
	db.AutoMigrate(&ProjectTask{})
	db.AutoMigrate(&ProjectMember{})
	db.AutoMigrate(&TimeEntry{})
	db.Exec(timeEntryUserIndex)
	db.AutoMigrate(&TimeSettings{})
	db.AutoMigrate(&Invoice{})
	db.AutoMigrate(&InvoiceLine{})
	db.AutoMigrate(&InvoiceSettings{})
	db.AutoMigrate(&SnapClerk{})
	db.AutoMigrate(&Invite{})
	db.AutoMigrate(&AccountMember{})
	db.AutoMigrate(&Billing{})
	db.AutoMigrate(&ForgotPassword{})
	db.AutoMigrate(&ConnectedAccounts{})
	db.AutoMigrate(&Cache{})
	db.AutoMigrate(&JobRun{})
	db.AutoMigrate(&EmailMessage{})
}

/* End File */
