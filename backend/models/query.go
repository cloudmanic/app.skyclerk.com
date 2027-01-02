//
// Date: 2018-03-21
// Author: Spicer Matthews (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Last Modified: 2018-03-22
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"math"
	"os"
	"reflect"
	"strings"
	"time"

	"github.com/jinzhu/gorm"
)

type QueryParam struct {
	Limit            int
	Offset           int
	Page             int
	Order            string
	Sort             string
	SearchCols       []string
	SearchTerm       string
	Debug            bool
	Wheres           []KeyValue
	PreLoads         []string
	AllowedOrderCols []string

	// Filters are conditions that always apply, also when the value is zero, false or an empty list.
	Filters []Filter

	// ThenBy is a fixed second sort, such as "id ASC". It keeps pages stable when rows share a value.
	ThenBy string
}

type KeyValue struct {
	Key          string
	Value        string
	ValueInt     int
	ValueFloat   float64
	ValueIntList []int
	Compare      string
}

// Filter is one condition. Column and the operator go into the SQL, so they are always written in code
// and never come from a request.
type Filter struct {
	Column string
	Op     string      // one of = != < <= > >= IN, IS NULL, IS NOT NULL, LIKE
	Value  interface{} // ignored for IS NULL and IS NOT NULL
}

type QueryMetaData struct {
	Page         int
	Limit        int
	Offset       int
	PageCount    int
	LastPage     bool
	NoLimitCount int
}

//
// UpdatedSince returns the filter for the updated_since parameter. SQLite compares times as text, and
// the stored text is in the server's zone, so the moment must be written in that zone too.
//
func UpdatedSince(column string, since time.Time) Filter {
	return Filter{Column: column, Op: ">=", Value: since.In(time.Local)}
}

//
// escapeLike makes % and _ ordinary characters in a LIKE. The condition needs ESCAPE '\' after it.
//
func escapeLike(text string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(text)
}

//
// condition returns the SQL of the filter and its arguments.
//
func (f Filter) condition() (string, []interface{}, error) {
	switch f.Op {
	case "=", "!=", "<", "<=", ">", ">=", "LIKE":
		return f.Column + " " + f.Op + " ?", []interface{}{f.Value}, nil

	case "IS NULL", "IS NOT NULL":
		return f.Column + " " + f.Op, nil, nil

	case "IN":
		list := reflect.ValueOf(f.Value)

		if list.Kind() != reflect.Slice {
			return "", nil, errors.New("Invalid filter value, IN needs a list. - " + f.Column)
		}

		// Nothing is in an empty list. Dropping the filter here would return every row.
		if list.Len() == 0 {
			return "1 = 0", nil, nil
		}

		return f.Column + " IN (?)", []interface{}{f.Value}, nil
	}

	return "", nil, errors.New("Invalid filter operator. - " + f.Op)
}

//
// A generic way to query any model we want, and return meta data with it.
//
func (t *DB) QueryMeta(model interface{}, params QueryParam) (QueryMetaData, error) {

	// Get no filter count.
	noFilterCount, err := t.QueryWithNoFilterCount(model, params)

	if err != nil {
		return QueryMetaData{}, err
	}

	// Query
	err = t.Query(model, params)

	if err != nil {
		return QueryMetaData{}, err
	}

	// Get the meta data related to this query.
	meta := t.GetQueryMetaData(noFilterCount, params)

	// Return happy
	return meta, nil
}

//
// A generic way to query any model we want.
//
func (t *DB) Query(model interface{}, params QueryParam) error {

	// Build the query.
	query, err := t.buildGenericQuery(params)

	if err != nil {
		return err
	}

	// Run the query.
	if err := query.Find(model).Error; err != nil {
		return err
	}

	// If we made it this far no errors.
	return nil
}

//
// A generic way to query any model we want with meta data.
//
func (t *DB) QueryWithNoFilterCount(model interface{}, params QueryParam) (int, error) {

	var noFilterCount int = 0

	// Build the query.
	query, err := t.buildGenericQuery(params)

	if err != nil {
		return noFilterCount, err
	}

	// Run the query.
	if err := query.Find(model).Offset(-1).Limit(-1).Count(&noFilterCount).Error; err != nil {
		return noFilterCount, err
	}

	// If we made it this far no errors.
	return noFilterCount, nil

}

//
// Return all the meta data we need about a query.
//
func (t *DB) GetQueryMetaData(noLimitCount int, params QueryParam) QueryMetaData {

	// Start meta data object
	meta := QueryMetaData{
		LastPage:     false,
		Limit:        int(params.Limit),
		NoLimitCount: noLimitCount,
	}

	// Need a limit value.
	if meta.Limit <= 0 {
		return meta
	}

	// Add the page.
	if params.Page > 0 {
		meta.Page = params.Page
	}

	// Set offset
	if meta.Page > 0 {
		meta.Offset = (meta.Page * meta.Limit) - meta.Limit
	}

	// Get page count
	meta.PageCount = int(math.Ceil(float64(noLimitCount) / float64(params.Limit)))

	// Figure out if we are on the last page.
	if meta.Page == meta.PageCount {
		meta.LastPage = true
	}

	// Return meta data object.
	return meta
}

//
// Build generic query.
//
func (t *DB) buildGenericQuery(params QueryParam) (*gorm.DB, error) {
	query := t.New()

	// Validate order column
	if (len(params.Order) > 0) && (len(params.AllowedOrderCols) > 0) {
		var found = false

		for _, row := range params.AllowedOrderCols {
			if params.Order == row {
				found = true
			}
		}

		if !found {
			return query, errors.New("Invalid order parameter. - " + params.Order)
		}
	}

	// Do some quick filtering - Think injections
	var sortText = strings.ToUpper(params.Sort)
	if len(sortText) > 0 && ((sortText != "ASC") && (sortText != "DESC")) {
		return query, errors.New("Invalid sort parameter. - " + params.Sort)
	}

	// Set order and get query object
	if (len(params.Order) > 0) && (len(params.Sort) > 0) {
		// Check database driver for case-insensitive sorting
		driver := os.Getenv("DB_DRIVER")
		if driver == "" {
			driver = "sqlite3"
		}
		
		// For SQLite, add COLLATE NOCASE for text columns to ensure case-insensitive sorting
		if driver == "sqlite3" && strings.Contains(params.Order, "Name") {
			query = t.Order(params.Order + " COLLATE NOCASE " + params.Sort)
		} else {
			query = t.Order(params.Order + " " + params.Sort)
		}
	} else if len(params.Order) > 0 {
		// Check database driver for case-insensitive sorting
		driver := os.Getenv("DB_DRIVER")
		if driver == "" {
			driver = "sqlite3"
		}
		
		// For SQLite, add COLLATE NOCASE for text columns to ensure case-insensitive sorting
		if driver == "sqlite3" && strings.Contains(params.Order, "Name") {
			query = t.Order(params.Order + " COLLATE NOCASE ASC")
		} else {
			query = t.Order(params.Order + " ASC")
		}
	}

	// Are we debugging this?
	if params.Debug {
		query = query.Debug()
	}

	// If we passed in a page we figure out the offset from the page.
	if params.Page > 0 {
		if (params.Page > 0) && (params.Limit > 0) {
			params.Offset = (params.Page * params.Limit) - params.Limit
		}
	}

	// Offset
	if params.Offset > 0 {
		query = query.Offset(params.Offset)
	}

	// Limit
	if params.Limit > 0 {
		query = query.Limit(params.Limit)
	}

	// Add preloads
	for _, row := range params.PreLoads {
		query = query.Preload(row)
	}

	// Add in Where clauses
	for _, row := range params.Wheres {
		if len(row.Value) > 0 {
			query = query.Where(row.Key+" "+row.Compare+" ?", row.Value)
		}

		if row.ValueInt != 0 {
			query = query.Where(row.Key+" "+row.Compare+" ?", row.ValueInt)
		}

		if row.ValueFloat != 0 {
			query = query.Where(row.Key+" "+row.Compare+" ?", row.ValueFloat)
		}

		if len(row.ValueIntList) > 0 {
			query = query.Where(row.Key+" "+row.Compare+" (?)", row.ValueIntList)
		}
	}

	// Add the conditions that also apply when their value is zero.
	for _, row := range params.Filters {
		condition, args, err := row.condition()

		if err != nil {
			return query, err
		}

		query = query.Where(condition, args...)
	}

	// The second sort comes after the one that was asked for.
	if len(params.ThenBy) > 0 {
		query = query.Order(params.ThenBy)
	}

	// Search a particular column
	if (len(params.SearchTerm) > 0) && (len(params.SearchCols) > 0) {
		var likes []string
		var terms []interface{}

		for _, row := range params.SearchCols {
			str := row + " LIKE ?"
			likes = append(likes, str)
			terms = append(terms, "%"+params.SearchTerm+"%")
		}

		// Built where query.
		query = query.Where(strings.Join(likes, " OR "), terms...)
	}

	// Return query.
	return query, nil
}

/* End File */
