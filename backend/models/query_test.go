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

//
// TestQueryFilters01 - a filter applies with every value, also with zero, false, blank and an empty
// list, and the count of all rows follows it.
//
func TestQueryFilters01(t *testing.T) {
	db, done := newQueryTestDB()
	defer done()

	closed := time.Now()
	db.Save(&queryTestRow{Name: "Web", Billable: true, InvoiceId: 7, Rate: 1.5})
	db.Save(&queryTestRow{Name: "Print", InvoiceId: 9, ClosedAt: &closed})
	db.Save(&queryTestRow{Name: "", Billable: true})

	cases := []struct {
		filter Filter
		ids    []uint
	}{
		{Filter{Column: "billable", Op: "=", Value: false}, []uint{2}},
		{Filter{Column: "billable", Op: "=", Value: true}, []uint{1, 3}},
		{Filter{Column: "invoice_id", Op: "=", Value: 0}, []uint{3}},
		{Filter{Column: "invoice_id", Op: "!=", Value: 0}, []uint{1, 2}},
		{Filter{Column: "invoice_id", Op: ">", Value: 7}, []uint{2}},
		{Filter{Column: "invoice_id", Op: ">=", Value: 7}, []uint{1, 2}},
		{Filter{Column: "invoice_id", Op: "<", Value: 7}, []uint{3}},
		{Filter{Column: "invoice_id", Op: "<=", Value: 7}, []uint{1, 3}},
		{Filter{Column: "rate", Op: "=", Value: 0.0}, []uint{2, 3}},
		{Filter{Column: "name", Op: "=", Value: ""}, []uint{3}},
		{Filter{Column: "name", Op: "LIKE", Value: "%r%"}, []uint{2}},
		{Filter{Column: "id", Op: "IN", Value: []uint{1, 3}}, []uint{1, 3}},
		{Filter{Column: "name", Op: "IN", Value: []string{"Web", ""}}, []uint{1, 3}},
		{Filter{Column: "id", Op: "IN", Value: []uint{}}, []uint{}},
		{Filter{Column: "closed_at", Op: "IS NULL"}, []uint{1, 3}},
		{Filter{Column: "closed_at", Op: "IS NOT NULL"}, []uint{2}},
	}

	for _, row := range cases {
		params := QueryParam{Order: "id", Page: 1, Limit: 10, Filters: []Filter{row.filter}}
		st.Expect(t, queryTestIds(t, db, params), row.ids)

		meta, err := db.QueryMeta(&[]queryTestRow{}, params)
		st.Expect(t, err, nil)
		st.Expect(t, meta.NoLimitCount, len(row.ids))
	}
}

//
// TestQueryFilters02 - filters, old Wheres and a search all have to match.
//
func TestQueryFilters02(t *testing.T) {
	db, done := newQueryTestDB()
	defer done()

	db.Save(&queryTestRow{Name: "Web one", InvoiceId: 7})
	db.Save(&queryTestRow{Name: "Web two", InvoiceId: 7, Billable: true})
	db.Save(&queryTestRow{Name: "Web three", InvoiceId: 8})
	db.Save(&queryTestRow{Name: "Print", InvoiceId: 7})
	db.Save(&queryTestRow{Name: "Web four", InvoiceId: 7, Rate: 2})

	params := QueryParam{
		SearchCols: []string{"name", "id"},
		SearchTerm: "Web",
		Wheres:     []KeyValue{{Key: "invoice_id", Compare: "=", ValueInt: 7}},
		Filters:    []Filter{{Column: "billable", Op: "=", Value: false}, {Column: "rate", Op: "=", Value: 0}},
	}
	st.Expect(t, queryTestIds(t, db, params), []uint{1})
}

//
// TestQueryFilters03 - a filter that cannot be written as SQL is an error, and never a list of every row.
//
func TestQueryFilters03(t *testing.T) {
	db, done := newQueryTestDB()
	defer done()

	db.Save(&queryTestRow{Name: "Web"})

	for _, filter := range []Filter{
		{Column: "name", Op: "", Value: "Web"},
		{Column: "name", Op: "GLOB", Value: "Web"},
		{Column: "name", Op: "= 'Web' OR 1 =", Value: 1},
		{Column: "id", Op: "IN", Value: 1},
		{Column: "id", Op: "IN", Value: nil},
	} {
		rows := []queryTestRow{}
		_, err := db.QueryMeta(&rows, QueryParam{Filters: []Filter{filter}})
		st.Reject(t, err, nil)
		st.Expect(t, len(rows), 0)
	}
}

//
// TestUpdatedSince01 - a moment in UTC finds the rows changed at or after it, on a server east and on
// one west of UTC. Without the change of zone, one of the two finds too much and the other too little.
//
func TestUpdatedSince01(t *testing.T) {
	zone := time.Local
	defer func() { time.Local = zone }()

	since := time.Date(2027, 3, 2, 17, 0, 0, 250000000, time.UTC)

	for _, hours := range []int{-8, 9} {
		time.Local = time.FixedZone("server", hours*60*60)

		db, done := newQueryTestDB()

		// Create keeps a time that is set already.
		for _, moment := range []time.Time{since.Add(-time.Millisecond), since, since.Add(time.Millisecond)} {
			db.Create(&queryTestRow{UpdatedAt: moment.In(time.Local)})
		}

		ids := queryTestIds(t, db, QueryParam{Order: "id", Filters: []Filter{UpdatedSince("updated_at", since)}})
		done()
		st.Expect(t, ids, []uint{2, 3})
	}
}

//
// TestUpdatedSince02 - the updated_at that GORM wrote, sent back in UTC, finds its own row again.
//
func TestUpdatedSince02(t *testing.T) {
	zone := time.Local
	defer func() { time.Local = zone }()
	time.Local = time.FixedZone("server", -8*60*60)

	db, done := newQueryTestDB()
	defer done()

	db.Save(&queryTestRow{Name: "first"})
	time.Sleep(2 * time.Millisecond)
	db.Save(&queryTestRow{Name: "second"})

	stored := queryTestRow{}
	db.New().Where("id = ?", 2).First(&stored)
	st.Expect(t, queryTestIds(t, db, QueryParam{Filters: []Filter{UpdatedSince("updated_at", stored.UpdatedAt.UTC())}}), []uint{2})
}

//
// TestQueryThenBy01 - rows that share a value keep one order over the pages, and every row is on
// exactly one page.
//
func TestQueryThenBy01(t *testing.T) {
	db, done := newQueryTestDB()
	defer done()

	for _, name := range []string{"b", "a", "a", "a", "b"} {
		db.Save(&queryTestRow{Name: name})
	}

	pages := func(thenBy string) []uint {
		params := QueryParam{Order: "name", Sort: "ASC", ThenBy: thenBy, Limit: 2}
		ids := []uint{}

		for page := 1; page <= 3; page++ {
			params.Page = page
			ids = append(ids, queryTestIds(t, db, params)...)
		}

		return ids
	}

	st.Expect(t, pages("id ASC"), []uint{2, 3, 4, 1, 5})
	st.Expect(t, pages("id DESC"), []uint{4, 3, 2, 5, 1})

	// With a direction on each column, a sort over two of them turns around as a whole.
	st.Expect(t, queryTestIds(t, db, QueryParam{Order: "name DESC, id", Sort: "DESC"}), []uint{5, 1, 4, 3, 2})

	// Without a first sort it is the only one.
	st.Expect(t, queryTestIds(t, db, QueryParam{ThenBy: "id DESC"}), []uint{5, 4, 3, 2, 1})
}

/* End File */
