//
// Date: 2026-12-26
// Author(s): Spicer Matthews
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package reports

import (
	"math"
	"sort"
	"time"

	"app.skyclerk.com/backend/models"
)

// uncategorizedName labels ledger entries whose category no longer exists.
const uncategorizedName = "Uncategorized"

// IncomeStatement holds everything needed to present an income statement. Expenses are
// stored as positive numbers, so a negative expense line is a net refund.
type IncomeStatement struct {
	Start         time.Time
	End           time.Time
	Income        []NameValue
	Expenses      []NameValue
	TotalIncome   float64
	TotalExpenses float64
	NetIncome     float64
}

//
// GetIncomeStatement returns income and expenses by category for a date range. Both dates are inclusive.
//
func GetIncomeStatement(db models.Datastore, accountId uint, start time.Time, end time.Time) (IncomeStatement, error) {
	rt := IncomeStatement{Start: start, End: end, Income: []NameValue{}, Expenses: []NameValue{}}

	// The category decides the section, so a refund lowers its own category instead of
	// inflating the other section. Entries without a usable category fall back to the sign.
	// The left join keeps those entries, otherwise net income would not match the ledger.
	sql := `SELECT COALESCE(NULLIF(TRIM(CategoriesName), ''), ?) AS name,
		CASE
			WHEN TRIM(CategoriesType) = '2' THEN 1
			WHEN TRIM(CategoriesType) = '1' THEN 0
			ELSE LedgerAmount > 0
		END AS is_income,
		SUM(LedgerAmount) AS amount
		FROM Ledger
		LEFT JOIN Categories ON Categories.CategoriesId = Ledger.LedgerCategoryId
		WHERE LedgerAccountId = ? AND LedgerDate >= ? AND LedgerDate < ?
		GROUP BY 1, 2`

	rows := []struct {
		Name     string
		IsIncome bool
		Amount   float64
	}{}

	// Run query
	err := db.New().Raw(sql, uncategorizedName, accountId, start.Format("2006-01-02"), dayAfter(end)).Scan(&rows).Error

	if err != nil {
		return rt, err
	}

	// Totals add up the rounded lines so the printed statement always foots.
	for _, row := range rows {
		if row.IsIncome {
			amount := roundCents(row.Amount)
			rt.Income = append(rt.Income, NameValue{Name: row.Name, Amount: amount})
			rt.TotalIncome = roundCents(rt.TotalIncome + amount)
		} else {
			amount := roundCents(-row.Amount)
			rt.Expenses = append(rt.Expenses, NameValue{Name: row.Name, Amount: amount})
			rt.TotalExpenses = roundCents(rt.TotalExpenses + amount)
		}
	}

	rt.NetIncome = roundCents(rt.TotalIncome - rt.TotalExpenses)

	sortLargestFirst(rt.Income)
	sortLargestFirst(rt.Expenses)

	// Return happy.
	return rt, nil
}

//
// roundCents rounds to two decimals.
//
func roundCents(v float64) float64 {
	return math.Round(v*100) / 100
}

//
// sortLargestFirst orders lines by amount, using the name to break ties so output is stable.
//
func sortLargestFirst(lines []NameValue) {
	sort.Slice(lines, func(i, j int) bool {
		if lines[i].Amount != lines[j].Amount {
			return lines[i].Amount > lines[j].Amount
		}
		return lines[i].Name < lines[j].Name
	})
}

/* End File */
