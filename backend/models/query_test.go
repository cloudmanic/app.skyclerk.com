//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"testing"
	"time"

	"github.com/nbio/st"
)

// queryTestRow is a small table with the kinds of columns that a list filters on.
type queryTestRow struct {
	Id        uint `gorm:"primary_key"`
	UpdatedAt time.Time
	Name      string
	Billable  bool
	InvoiceId uint
	Rate      float64
	ClosedAt  *time.Time
}

//
// newQueryTestDB returns a test database that has the table of queryTestRow, and a function that
// removes it again.
//
func newQueryTestDB() (*DB, func()) {
	db, dbName, _ := NewTestDB("")
	db.AutoMigrate(&queryTestRow{})

	return db, func() { TestingTearDown(db, dbName) }
}

//
// queryTestIds runs the query and returns the ids of the rows it found, in order.
//
func queryTestIds(t *testing.T, db *DB, params QueryParam) []uint {
	rows := []queryTestRow{}

	if err := db.Query(&rows, params); err != nil {
		t.Fatal(err)
	}

	ids := []uint{}

	for _, row := range rows {
		ids = append(ids, row.Id)
	}

	return ids
}

//
// TestQueryWheres01 - a Where with a value filters, and one whose value is zero, blank or an empty
// list is dropped. The old endpoints count on that for filters that were not sent.
//
func TestQueryWheres01(t *testing.T) {
	db, done := newQueryTestDB()
	defer done()

	db.Save(&queryTestRow{Name: "one", InvoiceId: 7, Rate: 1.5})
	db.Save(&queryTestRow{Name: "two"})
	db.Save(&queryTestRow{Name: ""})

	cases := []struct {
		where KeyValue
		ids   []uint
	}{
		{KeyValue{Key: "name", Compare: "=", Value: "one"}, []uint{1}},
		{KeyValue{Key: "name", Compare: "=", Value: ""}, []uint{1, 2, 3}},
		{KeyValue{Key: "invoice_id", Compare: "=", ValueInt: 7}, []uint{1}},
		{KeyValue{Key: "invoice_id", Compare: "=", ValueInt: 0}, []uint{1, 2, 3}},
		{KeyValue{Key: "rate", Compare: "=", ValueFloat: 1.5}, []uint{1}},
		{KeyValue{Key: "rate", Compare: "=", ValueFloat: 0}, []uint{1, 2, 3}},
		{KeyValue{Key: "id", Compare: "IN", ValueIntList: []int{1, 3}}, []uint{1, 3}},
		{KeyValue{Key: "id", Compare: "IN", ValueIntList: []int{}}, []uint{1, 2, 3}},
	}

	for _, row := range cases {
		st.Expect(t, queryTestIds(t, db, QueryParam{Order: "id", Wheres: []KeyValue{row.where}}), row.ids)
	}
}

/* End File */
