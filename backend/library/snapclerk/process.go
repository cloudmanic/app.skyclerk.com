//
// Date: 2026-12-30
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package snapclerk

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"

	"app.skyclerk.com/backend/library/store/object"
	"app.skyclerk.com/backend/models"
	"app.skyclerk.com/backend/services"
)

// maxAttempts is how often one receipt is read before it is left for a person. A reading costs
// money, and a receipt that failed three times will most likely fail again.
const maxAttempts = 3

// retryWindow is how far back the sweep looks for receipts that were not read. An older pending
// receipt is left alone, so nobody gets an email about a receipt they sent long ago.
const retryWindow = 48 * time.Hour

// readTimeout is the longest one reading may take.
const readTimeout = 3 * time.Minute

// inFlight holds the ids of the receipts that are being read now. A reading takes a while, and
// the sweep must not start a second one for a receipt whose first is still running.
var inFlight sync.Map

// Processor reads pending receipts and files them in the ledger.
type Processor struct {
	DB     models.Datastore
	Reader *Reader

	// Download fetches a stored file and returns the path of a local copy.
	Download func(objectPath string) (string, error)
}

//
// Enabled says whether receipts are read by the model. Without an API key they wait as pending.
// Tests never read through the real API, also when the key is set in the shell that runs them.
//
func Enabled() bool {
	return len(os.Getenv("ANTHROPIC_API_KEY")) > 0 && flag.Lookup("test.v") == nil
}

//
// NewProcessor returns a processor that uses the API key and the object store of the environment.
//
func NewProcessor(db models.Datastore) *Processor {
	return &Processor{DB: db, Reader: NewReader(os.Getenv("ANTHROPIC_API_KEY")), Download: object.DownloadObject}
}

//
// ReadInBackground starts the reading of one receipt and returns at once, so the upload that
// brought the receipt does not wait for the model.
//
func ReadInBackground(db models.Datastore, id uint) {
	if !Enabled() {
		return
	}

	go func() {
		if err := NewProcessor(db).Process(id); err != nil {
			services.Info(fmt.Errorf("Snap!Clerk receipt %d was not read: %w", id, err))
		}
	}()
}

//
// ReadPending reads the recent receipts that are still pending. These are the ones whose first
// reading failed, or that came in while the server was restarting.
//
func ReadPending(db models.Datastore) {
	if !Enabled() {
		return
	}

	processor := NewProcessor(db)

	for _, row := range db.GetSnapClerksToRead(time.Now().Add(-retryWindow), maxAttempts, 25) {
		if err := processor.Process(row.Id); err != nil {
			services.Info(fmt.Errorf("Snap!Clerk receipt %d was not read: %w", row.Id, err))
		}
	}
}

//
// Process reads one pending receipt and files or rejects it. When the reading fails the receipt
// stays pending, so that the sweep can try again.
//
func (p *Processor) Process(id uint) error {
	if _, busy := inFlight.LoadOrStore(id, true); busy {
		return nil
	}

	defer inFlight.Delete(id)

	sc, pending := p.pending(id)

	if !pending {
		return nil
	}

	if err := p.DB.AddSnapClerkReadAttempt(id); err != nil {
		return err
	}

	if len(sc.File.Path) == 0 {
		return errors.New("the receipt has no file")
	}

	path, err := p.Download(sc.File.Path)

	if err != nil {
		return err
	}

	file, err := LoadAttachment(path, sc.File.Type)

	if err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(context.Background(), readTimeout)
	defer cancel()

	reading, err := p.Reader.Read(ctx, p.DB, sc, file)

	if err != nil {
		return err
	}

	// A person can file or reject the receipt while the model reads it. Their answer stands.
	if _, pending := p.pending(id); !pending {
		return nil
	}

	if reading.Rejected {
		return p.reject(sc, reading, path)
	}

	return p.file(sc, reading)
}

//
// pending loads a receipt with its file, and says whether it still waits to be read.
//
func (p *Processor) pending(id uint) (models.SnapClerk, bool) {
	sc := models.SnapClerk{}

	if p.DB.New().Preload("File").Where("SnapClerkId = ?", id).First(&sc).RecordNotFound() {
		return sc, false
	}

	return sc, sc.Status == "Pending"
}

//
// file stores the ledger entry that the model chose for a receipt, marks the receipt as processed
// and tells the account.
//
func (p *Processor) file(sc models.SnapClerk, reading Reading) error {
	// An expense is a negative amount in the ledger, and the model gives the money spent.
	sc.Amount = reading.Amount * -1
	sc.Note = reading.Note
	sc.Contact = contactName(reading.Contact.Name, reading.Contact.FirstName, reading.Contact.LastName)
	sc.Category = reading.Category.Name
	sc.Labels = strings.Join(reading.Labels, ",")

	// The ledger entry takes its date from here. Only the copy in memory changes, so the receipt
	// keeps the day it was uploaded.
	if !reading.Date.IsZero() {
		sc.CreatedAt = reading.Date
	}

	ledger, err := p.DB.FileSnapClerk(sc, reading.Contact, reading.Category)

	if err != nil {
		return err
	}

	now := time.Now()

	// Only these columns change, so nothing else that touched the receipt in the meantime is undone.
	err = p.DB.New().Model(&models.SnapClerk{}).Where("SnapClerkId = ?", sc.Id).Updates(map[string]interface{}{
		"SnapClerkStatus":      "Processed",
		"SnapClerkLedgerId":    ledger.Id,
		"SnapClerkAmount":      sc.Amount,
		"SnapClerkContact":     sc.Contact,
		"SnapClerkCategory":    sc.Category,
		"SnapClerkLabels":      sc.Labels,
		"SnapClerkNote":        sc.Note,
		"SnapClerkProcessedAt": now,
		"SnapClerkUpdatedAt":   now,
	}).Error

	if err != nil {
		return err
	}

	p.logActivity(sc, ledger.Id)

	// The email shows the entry as the ledger has it, with the contact and the category filled in.
	if stored, err := p.DB.GetLedgerByAccountAndId(sc.AccountId, ledger.Id); err == nil {
		ledger = stored
	}

	NotifyProcessed(p.DB, sc, ledger)

	return nil
}

//
// reject marks a receipt that can not be filed as rejected and tells the account. filePath is the
// local copy of the receipt that goes with the email.
//
func (p *Processor) reject(sc models.SnapClerk, reading Reading, filePath string) error {
	now := time.Now()

	err := p.DB.New().Model(&models.SnapClerk{}).Where("SnapClerkId = ?", sc.Id).Updates(map[string]interface{}{
		"SnapClerkStatus":      "Rejected",
		"SnapClerkProcessedAt": now,
		"SnapClerkUpdatedAt":   now,
	}).Error

	if err != nil {
		return err
	}

	services.InfoMsg(fmt.Sprintf("Snap!Clerk receipt %d was rejected: %s", sc.Id, reading.Reason))

	p.logActivity(sc, 0)
	NotifyRejected(p.DB, sc, filePath)

	return nil
}

//
// logActivity records in the account's activity feed that a receipt was handled.
//
func (p *Processor) logActivity(sc models.SnapClerk, ledgerId uint) {
	p.DB.New().Create(&models.Activity{
		AccountId:   sc.AccountId,
		UserId:      sc.AddedById,
		Action:      "snapclerk",
		SubAction:   "update",
		SnapClerkId: sc.Id,
		LedgerId:    ledgerId,
	})
}

/* End File */
