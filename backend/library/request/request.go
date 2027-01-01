//
// Date: 2018-03-22
// Author: Spicer Matthews (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Last Modified: 2018-03-22
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package request

import (
	"errors"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/apperr"
)

const defaultQueryLimit = 100

// The number of rows on one page of a list that uses GetListParams.
const (
	defaultListLimit = 100
	maxListLimit     = 500
)

// ListOptions says what one endpoint allows.
type ListOptions struct {
	// Order maps a JSON field name to SQL, e.g. "name": "name COLLATE NOCASE". The direction is written
	// after the SQL. "id" and "updated_at" are always allowed, and need an entry only when the column
	// has another name or the query joins tables.
	Order        map[string]string
	DefaultOrder string // a key of Order
	DefaultSort  string // "asc" or "desc"
}

// ListParams holds the checked query parameters of a list.
type ListParams struct {
	Page         int
	Limit        int
	Order        string     // the SQL from ListOptions.Order
	Sort         string     // "ASC" or "DESC"
	Search       string     // trimmed
	UpdatedSince *time.Time // nil when not sent
}

//
// Get / Set standard query parms
//
func GetSetPagingParms(c *gin.Context) (int, int, int) {
	// Convert page to int.
	page, _ := strconv.Atoi(c.Query("page"))
	limit, _ := strconv.Atoi(c.Query("limit"))
	offset, _ := strconv.Atoi(c.Query("offset"))

	// We do not allow limits over defaultQueryLimit
	if limit > defaultQueryLimit {
		limit = defaultQueryLimit
	}

	if limit == 0 {
		limit = defaultQueryLimit
	}

	// Offset can't be less than 0
	if offset < 0 {
		offset = 0
	}

	// Page can't be less than 1
	if page < 1 {
		page = 1
	}

	// Return happy.
	return page, limit, offset
}

//
// GetListParams reads page, limit, order, sort, search and updated_since. A wrong value is an error
// that names the parameter, because a list that quietly ignores it shows the wrong rows.
//
func GetListParams(c *gin.Context, options ListOptions) (ListParams, error) {
	page, err := positiveNumber(c, "page", 1)

	if err != nil {
		return ListParams{}, err
	}

	limit, err := positiveNumber(c, "limit", defaultListLimit)

	if err != nil {
		return ListParams{}, err
	}

	order, err := listOrder(c, options)

	if err != nil {
		return ListParams{}, err
	}

	direction := strings.ToUpper(c.DefaultQuery("sort", options.DefaultSort))

	if direction != "ASC" && direction != "DESC" {
		return ListParams{}, invalidParameter("The sort parameter must be asc or desc.")
	}

	params := ListParams{
		Page:   page,
		Limit:  min(limit, maxListLimit),
		Order:  order,
		Sort:   direction,
		Search: strings.TrimSpace(c.Query("search")),
	}

	if value := c.Query("updated_since"); len(value) > 0 {
		since, err := time.Parse(time.RFC3339, value)

		if err != nil {
			return ListParams{}, invalidParameter("The updated_since parameter must be a moment with a time zone, such as 2027-03-02T17:04:05Z.")
		}

		params.UpdatedSince = &since
	}

	return params, nil
}

//
// listOrder returns the SQL for the order parameter. Only names from the list of the endpoint pass,
// so nothing that a client sends gets into the SQL.
//
func listOrder(c *gin.Context, options ListOptions) (string, error) {
	columns := map[string]string{"id": "id", "updated_at": "updated_at"}

	for name, column := range options.Order {
		columns[name] = column
	}

	if column, ok := columns[c.DefaultQuery("order", options.DefaultOrder)]; ok {
		return column, nil
	}

	names := []string{}

	for name := range columns {
		names = append(names, name)
	}

	sort.Strings(names)

	return "", invalidParameter("The order parameter must be one of: " + strings.Join(names, ", ") + ".")
}

//
// positiveNumber reads a whole number of 1 or more. A number that is too large for the database
// counts as the largest one that fits, so a page far past the end is an empty page.
//
func positiveNumber(c *gin.Context, name string, fallback int) (int, error) {
	value := c.Query(name)

	if len(value) == 0 {
		return fallback, nil
	}

	number, err := strconv.Atoi(value)

	if (err != nil && !errors.Is(err, strconv.ErrRange)) || number < 1 {
		return 0, invalidParameter("The " + name + " parameter must be a whole number, 1 or more.")
	}

	return min(number, math.MaxInt32), nil
}

//
// invalidParameter returns the error for a query parameter that is wrong.
//
func invalidParameter(message string) error {
	return apperr.BadInput(apperr.CodeInvalidParameter, message)
}

/* End File */
