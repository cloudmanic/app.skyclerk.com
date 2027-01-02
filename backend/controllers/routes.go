//
// Date: 2018-03-21
// Author: Spicer Matthews (spicer@cloudmanic.com)
// Last Modified by: Spicer Matthews
// Last Modified: 2019-01-13
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/models"
)

// DoRoutes - Do Routes
func (t *Controller) DoRoutes(r *gin.Engine) {

	// --------- API V1 sub-routes ----------- //

	apiV1 := r.Group("/api/v3")

	apiV1.Use(t.AuthMiddleware())

	// Routes on apiV1 are open to every role. Routes on admin are for an owner or an admin.
	admin := apiV1.Group("", t.RoleMiddleware(models.RoleAdmin))
	{
		// Ping
		apiV1.GET("/:account/ping", t.PingFromClient)

		// Accounts
		apiV1.GET("/:account/account", t.GetAccount)
		apiV1.PUT("/:account/account", t.UpdateAccount)
		apiV1.PUT("/:account/account/star", t.StarAccount)
		admin.POST("/:account/account/new", t.NewAccount)
		apiV1.POST("/:account/account/clear", t.ClearAccount)
		apiV1.POST("/:account/account/delete", t.DeleteAccount)
		apiV1.PUT("/:account/account/subscription", t.ChangeSubscription)
		apiV1.POST("/:account/account/stripe-token", t.NewStripeToken)
		admin.GET("/:account/account/billing", t.GetBilling)
		admin.GET("/:account/account/billing-history", t.GetBillingHistory)
		apiV1.POST("/:account/account/apple-in-app", t.UpdateAccountAppleInApp)

		// Business profile
		apiV1.GET("/:account/business-profile", t.GetBusinessProfile)
		admin.PUT("/:account/business-profile", t.UpdateBusinessProfile)
		admin.POST("/:account/business-profile/time-zone", t.SetFirstTimeZone)
		admin.POST("/:account/business-profile/logo", t.UploadLogo)
		admin.DELETE("/:account/business-profile/logo", t.DeleteLogo)

		// Me
		apiV1.PUT("/:account/me", t.UpdateMe)
		apiV1.POST("/:account/me/change-password", t.ChangePassword)

		// Users
		admin.GET("/:account/users", t.GetUsers)
		admin.GET("/:account/users/invite", t.GetInvitedUsers)
		admin.POST("/:account/users/invite", t.InviteUser)
		admin.DELETE("/:account/users/:id", t.DeleteUser)
		admin.DELETE("/:account/user-invite/:id", t.DeleteInvite)

		// Members
		apiV1.GET("/:account/members", t.GetMembers)
		apiV1.PUT("/:account/members/:id", t.UpdateMember)
		admin.POST("/:account/members/:id/reprice", t.RepriceMember)

		// Ledger
		admin.GET("/:account/ledger", t.GetLedgers)
		admin.GET("/:account/ledger/:id", t.GetLedger)
		admin.GET("/:account/ledger-summary", t.GetLedgerSummary)
		admin.GET("/:account/ledger-pl-summary", t.GetLedgerPlSummary)
		admin.POST("/:account/ledger", t.CreateLedger)
		admin.PUT("/:account/ledger/:id", t.UpdateLedger)
		admin.DELETE("/:account/ledger/:id", t.DeleteLedger)

		// Labels
		admin.GET("/:account/labels", t.GetLabels)
		admin.GET("/:account/labels/:id", t.GetLabel)
		admin.POST("/:account/labels", t.CreateLabel)
		admin.PUT("/:account/labels/:id", t.UpdateLabel)
		admin.DELETE("/:account/labels/:id", t.DeleteLabel)

		// Categories
		admin.GET("/:account/categories", t.GetCategories)
		admin.GET("/:account/categories/:id", t.GetCategory)
		admin.POST("/:account/categories", t.CreateCategory)
		admin.PUT("/:account/categories/:id", t.UpdateCategory)
		admin.DELETE("/:account/categories/:id", t.DeleteCategory)

		// Contacts
		admin.GET("/:account/contacts", t.GetContacts)
		admin.GET("/:account/contacts/:id", t.GetContact)
		admin.POST("/:account/contacts", t.CreateContact)
		admin.PUT("/:account/contacts/:id", t.UpdateContact)
		admin.DELETE("/:account/contacts/:id", t.DeleteContact)
		admin.POST("/:account/contacts/:id/archive", t.ArchiveClient)
		admin.POST("/:account/contacts/:id/restore", t.RestoreClient)
		admin.GET("/:account/contacts/:id/people", t.GetClientPeople)
		admin.POST("/:account/contacts/:id/people", t.CreateClientPerson)
		admin.PUT("/:account/client-people/:id", t.UpdateClientPerson)
		admin.DELETE("/:account/client-people/:id", t.DeleteClientPerson)

		// Invoices
		admin.GET("/:account/invoices", t.GetInvoices)
		admin.GET("/:account/invoices/:id", t.GetInvoice)
		admin.POST("/:account/invoices", t.CreateInvoice)
		admin.PUT("/:account/invoices/:id", t.UpdateInvoice)
		admin.DELETE("/:account/invoices/:id", t.DeleteInvoice)
		admin.POST("/:account/invoices/:id/mark-sent", t.MarkInvoiceSent)
		admin.POST("/:account/invoices/:id/mark-draft", t.MarkInvoiceDraft)
		admin.POST("/:account/invoices/:id/write-off", t.WriteOffInvoice)
		admin.POST("/:account/invoices/:id/reopen", t.ReopenInvoice)
		admin.POST("/:account/invoices/:id/duplicate", t.DuplicateInvoice)
		admin.GET("/:account/invoice-summary", t.GetInvoiceSummary)
		admin.GET("/:account/invoice-settings", t.GetInvoiceSettings)
		admin.PUT("/:account/invoice-settings", t.UpdateInvoiceSettings)

		// Tasks
		admin.GET("/:account/tasks", t.GetTasks)
		admin.GET("/:account/tasks/:id", t.GetTask)
		admin.POST("/:account/tasks", t.CreateTask)
		admin.PUT("/:account/tasks/:id", t.UpdateTask)
		admin.DELETE("/:account/tasks/:id", t.DeleteTask)
		admin.POST("/:account/tasks/:id/archive", t.ArchiveTask)
		admin.POST("/:account/tasks/:id/restore", t.RestoreTask)
		admin.POST("/:account/tasks/:id/add-to-projects", t.AddTaskToProjects)

		// Projects
		admin.GET("/:account/projects", t.GetProjects)
		admin.GET("/:account/projects/:id", t.GetProject)
		admin.POST("/:account/projects", t.CreateProject)
		admin.PUT("/:account/projects/:id", t.UpdateProject)
		admin.DELETE("/:account/projects/:id", t.DeleteProject)
		admin.PUT("/:account/projects/:id/tasks", t.UpdateProjectTasks)
		admin.PUT("/:account/projects/:id/members", t.UpdateProjectMembers)
		admin.POST("/:account/projects/:id/archive", t.ArchiveProject)
		admin.POST("/:account/projects/:id/restore", t.RestoreProject)
		admin.POST("/:account/projects/:id/duplicate", t.DuplicateProject)
		admin.POST("/:account/projects/:id/reprice", t.RepriceProject)

		// Timer picker
		apiV1.GET("/:account/timer-picker", t.GetTimerPicker)

		// Time
		apiV1.GET("/:account/time-entries", t.GetTimeEntries)
		apiV1.GET("/:account/time-entries/:id", t.GetTimeEntry)
		apiV1.POST("/:account/time-entries", t.CreateTimeEntry)
		apiV1.PUT("/:account/time-entries/:id", t.UpdateTimeEntry)
		apiV1.DELETE("/:account/time-entries/:id", t.DeleteTimeEntry)
		apiV1.GET("/:account/time-totals", t.GetTimeTotals)

		// Timer
		apiV1.GET("/:account/timer", t.GetTimer)
		apiV1.POST("/:account/timer/start", t.StartTimer)
		apiV1.POST("/:account/timer/stop", t.StopTimer)
		apiV1.POST("/:account/timer/confirm", t.ConfirmTimer)
		apiV1.POST("/:account/time-entries/:id/resume", t.ResumeTimeEntry)
		apiV1.GET("/:account/time-bootstrap", t.GetTimeBootstrap)

		// Time settings
		apiV1.GET("/:account/time-settings", t.GetTimeSettings)
		admin.PUT("/:account/time-settings", t.UpdateTimeSettings)

		// Files
		admin.POST("/:account/files", t.CreateFile)

		// Snapclerk
		admin.GET("/:account/snapclerk", t.GetSnapClerk)
		admin.GET("/:account/snapclerk/usage", t.GetSnapClerkUsage)
		admin.POST("/:account/snapclerk", t.CreateSnapClerk)
		admin.POST("/:account/snapclerk/add-by-file-id", t.CreateSnapClerkByFileId)

		// Activities
		admin.GET("/:account/activities", t.GetActivities)

		// Reports
		admin.GET("/:account/reports/pnl", t.ReportsPnl)
		admin.GET("/:account/reports/pnl-label", t.ReportsPnlLabel)
		admin.GET("/:account/reports/pnl-category", t.ReportsPnlCategory)
		admin.GET("/:account/reports/income-by-contact", t.ReportsIncomeByContact)
		admin.GET("/:account/reports/expenses-by-contact", t.ReportsExpensesByContact)
		admin.GET("/:account/reports/pnl-current-year", t.ReportsCurrentPnl)
		admin.GET("/:account/reports/income-statement", t.ReportsIncomeStatement)

		// Stripe
		admin.GET("/:account/stripe/authorize", t.StripeAuthorizeURL)
	}

	// ------------ Non-API Routes ------ //

	// oauth Routes
	r.POST("/oauth/token", t.DoOauthToken)
	r.GET("/oauth/logout", t.DoLogOut)
	r.Group("/oauth/me").Use(t.AuthNoAccountMiddleware()).GET("", t.GetMe)

	// Other Auth Routes
	r.POST("/register", t.DoRegister)
	// Serve the public Turnstile configuration for the standalone registration page.
	r.GET("/registration-config", t.RegisterConfig)
	r.POST("/reset-password", t.DoResetPassword)
	r.POST("/forgot-password", t.DoForgotPassword)

	// Webhooks
	r.POST("/webhooks/fovea", t.DoFoveaWebhook)
	r.POST("/webhooks/postmark", t.DoPostmarkWebhook)
	r.POST("/webhooks/postmark-events", t.DoPostmarkEventsWebhook)

	// Scheduled jobs
	r.POST("/cron/tick", t.CronTick)

	// Support
	r.POST("/support/contact-us", t.ContactUs)

	// Stripe Auth Callback
	r.GET("/stripe/auth/callback", t.StripeAuthCallback)

	// -------- Static Files ------------ //

	registerStatic(r, staticDir("FRONTEND_DIR", frontendDir))
}

/* End File */
