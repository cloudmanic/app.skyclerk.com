//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package snapclerk

import (
	"errors"
	"flag"

	"app.skyclerk.com/backend/emails"
	"app.skyclerk.com/backend/library/email"
	"app.skyclerk.com/backend/models"
	"app.skyclerk.com/backend/services"
)

//
// NotifyProcessed emails everyone who sees the books that the receipt is now a ledger entry.
//
func NotifyProcessed(db models.Datastore, sc models.SnapClerk, ledger models.Ledger) {
	if sc.AccountId <= 0 {
		services.Info(errors.New("no AccountId was passed into NotifyProcessed()"))
		return
	}

	for _, user := range db.GetUsersWhoSeeBooks(sc.AccountId) {
		send(user.Email, "Your Snap!Clerk Receipt Has Been Processed", emails.GetSnapClerkProcessedHTML(user, ledger), []string{})
	}
}

//
// NotifyRejected emails everyone who sees the books that the receipt could not be filed. filePath is a
// local copy of the receipt, which goes with the email so the person can see what was wrong with it.
//
func NotifyRejected(db models.Datastore, sc models.SnapClerk, filePath string) {
	if sc.AccountId <= 0 {
		services.Info(errors.New("no AccountId was passed into NotifyRejected()"))
		return
	}

	attachments := []string{}

	if len(filePath) > 0 {
		attachments = append(attachments, filePath)
	}

	for _, user := range db.GetUsersWhoSeeBooks(sc.AccountId) {
		send(user.Email, "Your Snap!Clerk Receipt Was Rejected", emails.GetSnapClerkRejectedHTML(user), attachments)
	}
}

//
// send mails one message. It does not make the caller wait for the mail server, except in tests,
// where a test must be able to see the result before it ends.
//
func send(to string, subject string, html string, attachments []string) {
	if flag.Lookup("test.v") != nil {
		email.Send(to, "", subject, html, attachments)
		return
	}

	go email.Send(to, "", subject, html, attachments)
}

/* End File */
