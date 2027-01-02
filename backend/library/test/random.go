//
// Date: 2019-03-14
// Author: Spicer Matthews (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Copyright: 2019 Cloudmanic Labs, LLC. All rights reserved.
//

package test

import (
	"fmt"
	"math/rand"
	"time"

	"app.skyclerk.com/backend/library/day"
	"app.skyclerk.com/backend/library/helpers"
	"app.skyclerk.com/backend/library/invoicing"
	"app.skyclerk.com/backend/models"
)

//
// GetRandomAccount returns a random account.
//
func GetRandomAccount(accountId int64) models.Account {
	rand.Seed(time.Now().UnixNano())

	dates := []time.Time{
		time.Date(2017, 10, 29, 17, 20, 01, 507451, time.UTC),
		time.Date(2018, 8, 19, 17, 20, 01, 507451, time.UTC),
		time.Date(2019, 1, 10, 17, 20, 01, 507451, time.UTC),
		time.Date(2019, 10, 29, 17, 20, 01, 507451, time.UTC),
		time.Date(2020, 2, 29, 17, 20, 01, 507451, time.UTC),
		time.Date(2020, 11, 29, 17, 20, 01, 507451, time.UTC),
	}

	zip := []string{"13601", "97222", "12384", "97345", "97701"}
	state := []string{"NY", "OR", "TX", "NC", "SC", "VT", "CA"}
	city := []string{"Newberg", "Watertown", "New York", "Clayton", "Portland", "Road Town", "Seattle"}

	acc := models.Account{
		Id:           uint(accountId),
		OwnerId:      uint(1),
		Name:         "Name " + helpers.RandStr(16),
		Address:      "Address " + helpers.RandStr(16),
		City:         city[rand.Intn(len(city))],
		State:        state[rand.Intn(len(state))],
		Zip:          zip[rand.Intn(len(zip))],
		Country:      "USA",
		Currency:     "USD",
		Locale:       "en-US",
		LastActivity: dates[rand.Intn(len(dates))],
		UpdatedAt:    time.Now(),
		CreatedAt:    time.Now(),
	}

	return acc
}

//
// GetRandomBilling returns a random billing entry.
//
func GetRandomBilling(billingID int64, accountID int64) models.Billing {
	// Get billing model
	b := models.Billing{
		Id:                 uint(billingID),
		UpdatedAt:          time.Now(),
		CreatedAt:          time.Now(),
		StripeCustomer:     "cus_HDNy0kYb6Q8Zh8",
		StripeSubscription: "",
		Status:             "Active",
		TrialExpire:        time.Now().AddDate(0, 1, 0),
	}

	return b
}

//
// GetRandomApplication returns a random application.
//
func GetRandomApplication() models.Application {
	app := models.Application{
		Name:      "Unit Test Application - " + helpers.RandStr(16),
		ClientId:  helpers.RandStr(16),
		Secret:    helpers.RandStr(16),
		GrantType: "password",
	}

	return app
}

//
// GetRandomUser returns a random user.
//
func GetRandomUser(accountId int64) models.User {
	rand.Seed(time.Now().UnixNano())

	first := []string{"Bob", "Sue", "Jack", "AH", "Joe", "Spicer", "Steve"}
	last := []string{"Smith", "Doe", "Johnson", "Kaufmann", "Matthews", "Jobs"}

	salt := "salt123"
	pass := "F00bAr123"
	passMd5 := helpers.GetMd5(pass + salt)

	user := models.User{
		FirstName:   first[rand.Intn(len(first))],
		LastName:    last[rand.Intn(len(last))],
		Email:       helpers.RandStr(16) + "@example.com",
		Md5Password: passMd5,
		Md5Salt:     salt,
		Status:      "Active",
	}

	return user
}

//
// GetRandomAccountMember returns an admin with random rates. To open the account the person also needs a row in
// acct_to_users. AddUserToAccount writes both.
//
func GetRandomAccountMember(accountId int64, userId uint) models.AccountMember {
	rates := []int64{4500, 7500, 9000, 12500, 15000}

	member := models.AccountMember{
		AccountId:        uint(accountId),
		UserId:           userId,
		Role:             models.RoleAdmin,
		DefaultRateCents: rates[rand.Intn(len(rates))],
		CostRateCents:    rates[rand.Intn(len(rates))] / 2,
	}

	return member
}

//
// GetRandomLedger returns a random ledger.
//
func GetRandomLedger(accountId int64) models.Ledger {
	rand.Seed(time.Now().UnixNano())

	dates := []time.Time{
		time.Date(2020, 10, 29, 17, 20, 01, 507451, time.UTC),
		time.Date(2021, 8, 19, 17, 20, 01, 507451, time.UTC),
		time.Date(2022, 1, 10, 17, 20, 01, 507451, time.UTC),
		time.Date(2023, 10, 29, 17, 20, 01, 507451, time.UTC),
		time.Date(2024, 3, 15, 17, 20, 01, 507451, time.UTC),
		time.Date(2025, 1, 5, 17, 20, 01, 507451, time.UTC),
	}
	amounts := []float64{1234.56, 33.44, 99.00, 555.32, 4583.01, 3.01, 0.20, 3429.34, 823.19, -44.34, -1234.53, -10.66, -3453.12, -192.33}

	ledger := models.Ledger{
		AccountId: uint(accountId),
		Date:      dates[rand.Intn(len(dates))],
		Amount:    amounts[rand.Intn(len(amounts))],
		Note:      "Test Note - " + helpers.RandStr(16),
		Contact:   GetRandomContact(accountId),
		Category:  GetRandomCategory(accountId),
		Labels:    []models.Label{GetRandomLabel(accountId), GetRandomLabel(accountId), GetRandomLabel(accountId)},
	}

	return ledger
}

//
// GetRandomContact returns a random contact.
//
func GetRandomContact(accountId int64) models.Contact {
	rand.Seed(time.Now().UnixNano())

	first := []string{"Bob", "Sue", "Jack", "AH", "Joe", "Spicer", "Steve"}
	last := []string{"Smith", "Doe", "Johnson", "Kaufmann", "Matthews", "Jobs"}
	company := []string{"Cloudmanic Labs, LLC", "Options Cafe", "Skyckerk", "Apple Inc.", "Home Depot"}

	contact := models.Contact{
		AccountId: uint(accountId),
		Name:      company[rand.Intn(len(company))],
		FirstName: first[rand.Intn(len(first))],
		LastName:  last[rand.Intn(len(last))],
		Email:     helpers.RandStr(16) + "@example.com",
		Avatar:    fmt.Sprintf("accounts/%d/avatars/5.png", accountId),
	}

	return contact
}

//
// GetRandomClientPerson returns somebody at a client who receives the invoices.
//
func GetRandomClientPerson(accountId int64, contactId uint) models.ClientPerson {
	first := []string{"Nora", "Leo", "Ana", "Omar", "Priya"}
	last := []string{"Quist", "Park", "Ruiz", "Haddad", "Nair"}
	title := []string{"Accounts payable", "Owner", "Office manager"}

	person := models.ClientPerson{
		AccountId: uint(accountId),
		ContactId: contactId,
		FirstName: first[rand.Intn(len(first))],
		LastName:  last[rand.Intn(len(last))],
		Email:     helpers.RandStr(16) + "@example.com",
		Title:     title[rand.Intn(len(title))],
		Phone:     "(503) 555-0190",
		InvoiceTo: true,
	}

	return person
}

//
// GetRandomCategory returns a random category.
//
func GetRandomCategory(accountId int64) models.Category {
	rand.Seed(time.Now().UnixNano())

	catType := []string{"1", "2"}
	name := []string{"Sales", "Mailing", "Marketing", "Taxes", "Computers"}

	category := models.Category{
		AccountId: uint(accountId),
		Name:      name[rand.Intn(len(name))],
		Type:      catType[rand.Intn(len(catType))],
	}

	return category
}

//
// GetRandomTask returns a random task. Its name has random letters, because a business has each name only once.
//
func GetRandomTask(accountId int64) models.Task {
	rates := []int64{0, 6500, 9000, 11000, 15000}
	name := []string{"Copywriting", "Photography", "Research", "Support", "Training"}

	task := models.Task{
		AccountId:         uint(accountId),
		Name:              name[rand.Intn(len(name))] + " " + helpers.RandStr(8),
		BillableByDefault: rand.Intn(2) == 1,
		DefaultRateCents:  rates[rand.Intn(len(rates))],
		IsDefault:         rand.Intn(2) == 1,
	}

	return task
}

//
// GetRandomProject returns a project that is billed by the hour. Its name has random letters, because a client has
// each name only once among its active projects. It has no tasks, so nobody can track time to it.
//
func GetRandomProject(accountId int64, contactId uint) models.Project {
	rates := []int64{6500, 9000, 11000, 15000}
	name := []string{"Website refresh", "Brand guide", "Annual report", "Care plan", "Photo library"}

	project := models.Project{
		AccountId:                 uint(accountId),
		ContactId:                 contactId,
		Name:                      name[rand.Intn(len(name))] + " " + helpers.RandStr(8),
		Type:                      models.ProjectTimeMaterials,
		BillBy:                    models.BillByProject,
		RateCents:                 rates[rand.Intn(len(rates))],
		BudgetBy:                  models.BudgetByNone,
		BudgetIncludesNonBillable: true,
		BudgetAlertPercent:        models.DefaultBudgetAlertPercent,
		FeeSchedule:               models.FeeScheduleSingle,
	}

	return project
}

//
// GetRandomTimeEntry returns finished, billable time of one person that is on no invoice.
//
func GetRandomTimeEntry(accountId int64, userId uint, projectId uint, taskId uint) models.TimeEntry {
	seconds := int64(rand.Intn(16)+1) * 15 * 60

	entry := models.TimeEntry{
		AccountId:      uint(accountId),
		UserId:         userId,
		ProjectId:      projectId,
		TaskId:         taskId,
		Date:           day.Day("2027-01-04").AddDays(rand.Intn(28)),
		Seconds:        seconds,
		RoundedSeconds: seconds,
		Billable:       true,
		RateCents:      11000,
	}

	return entry
}

//
// GetRandomInvoice returns a draft for a client, with a number and an amount that fit together. It has no lines.
//
func GetRandomInvoice(accountId int64, contactId uint) models.Invoice {
	value := int64(rand.Intn(900000) + 100000)
	total := int64(rand.Intn(5000)+1) * 100
	issued := day.Day("2027-01-04").AddDays(rand.Intn(28))

	return models.Invoice{
		AccountId:     uint(accountId),
		ContactId:     contactId,
		Number:        fmt.Sprintf("INV-%d", value),
		NumberHead:    "INV-",
		NumberValue:   value,
		State:         models.InvoiceDraft,
		IssueDate:     issued,
		DueDate:       issued.AddDays(30),
		Terms:         invoicing.TermsNet30,
		Currency:      "USD",
		SubtotalCents: total,
		TotalCents:    total,
		DueCents:      total,
		PublicToken:   helpers.RandStr(32),
		OnlineState:   models.InvoiceOnlineNone,
		Source:        models.InvoiceSourceBlank,
	}
}

//
// GetRandomLabel returns a random label.
//
func GetRandomLabel(accountId int64) models.Label {
	rand.Seed(time.Now().UnixNano())

	name := []string{"Options Cafe", "Skyclerk", "Clients", "Refund", "Non-Taxable", "Marketing", "1099", "Deposit", "125 Main Street"}

	label := models.Label{
		AccountId: uint(accountId),
		Name:      name[rand.Intn(len(name))],
	}

	return label
}

//
// GetRandomSnapClerk returns a random SnapClerk.
//
func GetRandomSnapClerk(accountId int64) models.SnapClerk {
	rand.Seed(time.Now().UnixNano())

	amounts := []float64{1234.56, 33.44, 99.00, 555.32, 4583.01, 3.01, 0.20, 3429.34, 823.19}

	sc := models.SnapClerk{
		AccountId: uint(accountId),
		Status:    "Pending",
		AddedById: 1,
		FileId:    0,
		File:      GetRandomFile(accountId),
		Amount:    amounts[rand.Intn(len(amounts))],
		Contact:   helpers.RandStr(10),
		Category:  helpers.RandStr(5),
		Labels:    fmt.Sprintf("%s,%s,%s", helpers.RandStr(5), helpers.RandStr(5), helpers.RandStr(5)),
		Note:      "Test Note - " + helpers.RandStr(16),
		Lat:       helpers.RandStr(6), // TODO(spicer): Make these real random lat / lons
		Lon:       helpers.RandStr(6),
		UpdatedAt: time.Now(),
		CreatedAt: time.Now(),
	}

	// Return Happy
	return sc
}

//
// GetRandomFile - We do not really upload a file to S3
//
func GetRandomFile(accountId int64) models.File {
	rand.Seed(time.Now().UnixNano())

	name := helpers.RandStr(10) + ".jpeg"

	f := models.File{
		AccountId:        uint(accountId),
		UpdatedAt:        time.Now(),
		CreatedAt:        time.Now(),
		Host:             "amazon-s3",
		Name:             name,
		Path:             fmt.Sprintf("accounts/%d/55_%s", accountId, name),
		ThumbPath:        fmt.Sprintf("accounts/%d/55_thumb_%s", accountId, name),
		Type:             "image/jpeg",
		Hash:             "6f27495962c7e17bcf5352cdc142b26a",
		Size:             1368944,
		Url:              "",
		Thumb600By600Url: "",
	}

	// Return Happy
	return f
}

/* End File */
