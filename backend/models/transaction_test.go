//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"runtime"
	"testing"
	"time"

	"github.com/nbio/st"
)

// txTestRow is a table in which every row needs the next number, as invoices do.
type txTestRow struct {
	Id     uint `gorm:"primary_key"`
	Number int  `sql:"not null" gorm:"unique_index:idx_tx_test_rows_number"`
}

//
// newTxTestDB returns a test database that has the table of txTestRow, and a function that removes it again.
//
func newTxTestDB() (*DB, func()) {
	db, dbName, _ := NewTestDB("")
	db.AutoMigrate(&txTestRow{})

	return db, func() { TestingTearDown(db, dbName) }
}

//
// countTxRows returns the number of rows of txTestRow that everybody can see.
//
func countTxRows(t *testing.T, db *DB) int {
	count := 0
	st.Expect(t, db.New().Model(&txTestRow{}).Count(&count).Error, nil)

	return count
}

//
// addTxRow writes a row, both directly and through a method of the Datastore, which writes to the
// tables of the ledger, its contact and its category.
//
func addTxRow(tx Datastore, number int) error {
	if err := tx.New().Create(&txTestRow{Number: number}).Error; err != nil {
		return err
	}

	return tx.LedgerCreate(&Ledger{
		AccountId: 33,
		Date:      time.Date(2027, 3, 2, 0, 0, 0, 0, time.UTC),
		Amount:    12.5,
		Contact:   Contact{Name: "Home Depot"},
		Category:  Category{Name: "Supplies", Type: "1"},
	})
}

//
// expectTxRows checks that every table holds this number of rows, for writes made with addTxRow.
//
func expectTxRows(t *testing.T, db *DB, rows int, shared int) {
	st.Expect(t, countTxRows(t, db), rows)

	ledgers, contacts, categories := 0, 0, 0
	st.Expect(t, db.New().Model(&Ledger{}).Count(&ledgers).Error, nil)
	st.Expect(t, db.New().Model(&Contact{}).Count(&contacts).Error, nil)
	st.Expect(t, db.New().Model(&Category{}).Count(&categories).Error, nil)
	st.Expect(t, ledgers, rows)
	st.Expect(t, contacts, shared)
	st.Expect(t, categories, shared)
}

//
// TestTransaction01 - an error comes back as it is and undoes every write. Without one they all stay.
//
func TestTransaction01(t *testing.T) {
	db, done := newTxTestDB()
	defer done()

	problem := errors.New("no")

	err := db.Transaction(func(tx Datastore) error {
		st.Expect(t, addTxRow(tx, 1), nil)

		// The transaction sees its own writes, and nobody else does.
		count := 0
		tx.New().Model(&txTestRow{}).Count(&count)
		st.Expect(t, count, 1)
		expectTxRows(t, db, 0, 0)

		return problem
	})

	st.Expect(t, err, problem)
	expectTxRows(t, db, 0, 0)

	err = db.Transaction(func(tx Datastore) error { return addTxRow(tx, 1) })

	st.Expect(t, err, nil)
	expectTxRows(t, db, 1, 1)

	// A write that the database refuses undoes the writes before it.
	err = db.Transaction(func(tx Datastore) error {
		if err := addTxRow(tx, 2); err != nil {
			return err
		}

		return addTxRow(tx, 1)
	})

	st.Reject(t, err, nil)
	expectTxRows(t, db, 1, 1)
}

//
// TestTransaction02 - a panic undoes the writes and goes on to the caller, and the database takes the
// next write.
//
func TestTransaction02(t *testing.T) {
	db, done := newTxTestDB()
	defer done()

	func() {
		defer func() { st.Expect(t, recover(), "broken") }()

		db.Transaction(func(tx Datastore) error {
			st.Expect(t, addTxRow(tx, 1), nil)
			panic("broken")
		})
	}()

	expectTxRows(t, db, 0, 0)
	st.Expect(t, addTxRow(db, 1), nil)
	expectTxRows(t, db, 1, 1)

	// A goroutine that ends inside fn, as t.Fatal does, is no panic but must not keep the lock either.
	ended := make(chan bool)

	go func() {
		defer close(ended)

		db.Transaction(func(tx Datastore) error {
			st.Expect(t, addTxRow(tx, 2), nil)
			runtime.Goexit()

			return nil
		})
	}()

	<-ended
	expectTxRows(t, db, 1, 1)
	st.Expect(t, addTxRow(db, 2), nil)
	expectTxRows(t, db, 2, 1)
}

//
// TestTransaction03 - an inner transaction is a part of the outer one, which alone decides.
//
func TestTransaction03(t *testing.T) {
	db, done := newTxTestDB()
	defer done()

	problem := errors.New("no")

	err := db.Transaction(func(tx Datastore) error {
		st.Expect(t, tx.Transaction(func(inner Datastore) error { return addTxRow(inner, 1) }), nil)
		st.Expect(t, addTxRow(tx, 2), nil)

		return problem
	})

	st.Expect(t, err, problem)
	expectTxRows(t, db, 0, 0)

	err = db.Transaction(func(tx Datastore) error {
		st.Expect(t, addTxRow(tx, 1), nil)

		return tx.Transaction(func(inner Datastore) error { return addTxRow(inner, 2) })
	})

	st.Expect(t, err, nil)
	expectTxRows(t, db, 2, 1)
}

//
// TestTransaction04 - 20 writers at the same moment each read the last number and write the next one.
// None fails, and no number is used twice.
//
func TestTransaction04(t *testing.T) {
	const writers = 20

	db, done := newTxTestDB()
	defer done()

	start := make(chan bool)
	results := make(chan error, writers)

	for i := 0; i < writers; i++ {
		go func() {
			<-start

			results <- db.Transaction(func(tx Datastore) error {
				count := 0

				if err := tx.New().Model(&txTestRow{}).Count(&count).Error; err != nil {
					return err
				}

				// Time for the others to read the same number, if they could.
				time.Sleep(time.Millisecond)

				return tx.New().Create(&txTestRow{Number: count + 1}).Error
			})
		}()
	}

	close(start)

	for i := 0; i < writers; i++ {
		st.Expect(t, <-results, nil)
	}

	last := txTestRow{}
	st.Expect(t, db.New().Order("number DESC").First(&last).Error, nil)
	st.Expect(t, last.Number, writers)
	st.Expect(t, countTxRows(t, db), writers)
}

//
// TestTransaction05 - a transaction that cannot start is an error, and fn does not run.
//
func TestTransaction05(t *testing.T) {
	db, done := newTxTestDB()
	done()

	ran := false

	err := db.Transaction(func(tx Datastore) error {
		ran = true
		return nil
	})

	st.Reject(t, err, nil)
	st.Expect(t, ran, false)
}

//
// TestTransaction06 - a commit that fails is an error, so nobody hears that something was saved when it was not.
//
func TestTransaction06(t *testing.T) {
	db, done := newTxTestDB()
	defer done()

	err := db.Transaction(func(tx Datastore) error {
		st.Expect(t, addTxRow(tx, 1), nil)

		// Ends the transaction behind its back, so that there is nothing left to commit.
		return tx.New().Exec("ROLLBACK").Error
	})

	st.Reject(t, err, nil)
	expectTxRows(t, db, 0, 0)
}

/* End File */
