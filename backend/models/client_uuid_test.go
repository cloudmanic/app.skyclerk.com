//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
)

// uuidTestRow is a table that a client can create rows in, with a second unique column beside the
// client_uuid.
type uuidTestRow struct {
	Id         uint `gorm:"primary_key"`
	DeletedAt  *time.Time
	AccountId  uint    `sql:"not null" gorm:"unique_index:idx_uuid_test_rows_client_uuid"`
	ClientUuid *string `gorm:"type:varchar(36);unique_index:idx_uuid_test_rows_client_uuid"`
	Number     string  `gorm:"unique_index:idx_uuid_test_rows_number"`
}

const (
	uuidOne = "0c0b8f5e-5b0e-4a43-9d0c-6f6f0f0a7c11"
	uuidTwo = "9a7e6c1e-2d5b-4d27-8c39-0a4a6b1b5f20"
)

//
// newUuidTestDB returns a test database that has the table of uuidTestRow, and a function that
// removes it again.
//
func newUuidTestDB() (*DB, func()) {
	db, dbName, _ := NewTestDB("")
	db.AutoMigrate(&uuidTestRow{})

	return db, func() { TestingTearDown(db, dbName) }
}

//
// uuidText returns a pointer to a text, which a literal cannot give.
//
func uuidText(value string) *string {
	return &value
}

//
// TestCleanClientUuid01 - blank is no UUID, a UUID comes back in lower case, anything else is refused
// on the field client_uuid.
//
func TestCleanClientUuid01(t *testing.T) {
	for _, value := range []*string{nil, uuidText(""), uuidText("  ")} {
		clean, err := CleanClientUuid(value)
		st.Expect(t, err, nil)
		st.Expect(t, clean == nil, true)
	}

	sent := uuidText("0C0B8F5E-5B0E-4A43-9D0C-6F6F0F0A7C11")
	clean, err := CleanClientUuid(sent)
	st.Expect(t, err, nil)
	st.Assert(t, clean != nil, true)
	st.Expect(t, *clean, uuidOne)
	st.Expect(t, *sent, "0C0B8F5E-5B0E-4A43-9D0C-6F6F0F0A7C11")

	for _, value := range []string{"abc", uuidOne + "0", "{" + uuidOne + "}", "0c0b8f5e5b0e4a439d0c6f6f0f0a7c11", uuidOne + "\n"} {
		clean, err := CleanClientUuid(uuidText(value))
		st.Expect(t, clean == nil, true)

		var refusal *apperr.Error
		st.Assert(t, errors.As(err, &refusal), true)
		st.Expect(t, refusal.Status, 400)
		st.Expect(t, refusal.Code, "validation_failed")
		st.Expect(t, refusal.Fields, map[string]string{"client_uuid": "The client_uuid field must be a UUID."})
	}
}

//
// TestClientUuidIndex01 - many rows of one business can have no client_uuid. The same one is refused
// inside a business and allowed in another.
//
func TestClientUuidIndex01(t *testing.T) {
	db, done := newUuidTestDB()
	defer done()

	st.Expect(t, db.Create(&uuidTestRow{AccountId: 33, Number: "1"}).Error, nil)
	st.Expect(t, db.Create(&uuidTestRow{AccountId: 33, Number: "2"}).Error, nil)

	st.Expect(t, db.Create(&uuidTestRow{AccountId: 33, Number: "3", ClientUuid: uuidText(uuidOne)}).Error, nil)
	st.Expect(t, db.Create(&uuidTestRow{AccountId: 34, Number: "4", ClientUuid: uuidText(uuidOne)}).Error, nil)
	st.Expect(t, db.Create(&uuidTestRow{AccountId: 33, Number: "5", ClientUuid: uuidText(uuidTwo)}).Error, nil)

	err := db.Create(&uuidTestRow{AccountId: 33, Number: "6", ClientUuid: uuidText(uuidOne)}).Error
	st.Reject(t, err, nil)
	st.Expect(t, IsDuplicateClientUuid(err), true)
	st.Expect(t, IsDuplicateClientUuid(fmt.Errorf("saving: %w", err)), true)
}

//
// TestIsDuplicateClientUuid01 - other errors are not taken for a repeated create, also when they are
// about another unique column or only mention the client_uuid.
//
func TestIsDuplicateClientUuid01(t *testing.T) {
	db, done := newUuidTestDB()
	defer done()

	st.Expect(t, db.Create(&uuidTestRow{AccountId: 33, Number: "1", ClientUuid: uuidText(uuidOne)}).Error, nil)

	err := db.Create(&uuidTestRow{AccountId: 33, Number: "1", ClientUuid: uuidText(uuidTwo)}).Error
	st.Reject(t, err, nil)
	st.Expect(t, IsDuplicateClientUuid(err), false)

	db.Exec("CREATE TABLE uuid_required_rows (client_uuid varchar(36) NOT NULL)")
	err = db.Exec("INSERT INTO uuid_required_rows (client_uuid) VALUES (NULL)").Error
	st.Assert(t, err != nil, true)
	st.Expect(t, err.Error(), "NOT NULL constraint failed: uuid_required_rows.client_uuid")
	st.Expect(t, IsDuplicateClientUuid(err), false)

	st.Expect(t, IsDuplicateClientUuid(errors.New("UNIQUE constraint failed: uuid_test_rows.client_uuid")), false)
	st.Expect(t, IsDuplicateClientUuid(nil), false)
}

//
// TestFindByClientUuid01 - the row of this business is found, also after it was deleted. The row of
// another business is not.
//
func TestFindByClientUuid01(t *testing.T) {
	db, done := newUuidTestDB()
	defer done()

	db.Create(&uuidTestRow{AccountId: 34, Number: "1", ClientUuid: uuidText(uuidOne)})
	db.Create(&uuidTestRow{AccountId: 33, Number: "2"})
	mine := uuidTestRow{AccountId: 33, Number: "3", ClientUuid: uuidText(uuidTwo)}
	db.Create(&mine)

	row := uuidTestRow{}
	found, err := db.FindByClientUuid(&row, 33, uuidText(uuidTwo))
	st.Expect(t, err, nil)
	st.Expect(t, found, true)
	st.Expect(t, row.Id, mine.Id)
	st.Expect(t, row.DeletedAt == nil, true)

	db.Delete(&mine)
	row = uuidTestRow{}
	found, err = db.FindByClientUuid(&row, 33, uuidText(uuidTwo))
	st.Expect(t, err, nil)
	st.Expect(t, found, true)
	st.Expect(t, row.Id, mine.Id)
	st.Expect(t, row.DeletedAt != nil, true)

	for _, uuid := range []*string{uuidText(uuidOne), nil} {
		row = uuidTestRow{}
		found, err = db.FindByClientUuid(&row, 33, uuid)
		st.Expect(t, err, nil)
		st.Expect(t, found, false)
		st.Expect(t, row.Id, uint(0))
	}
}

//
// TestFindByClientUuid02 - a search that fails is an error and not "there is none", because the
// caller would then create a second row.
//
func TestFindByClientUuid02(t *testing.T) {
	db, done := newUuidTestDB()
	defer done()

	db.DropTable(&uuidTestRow{})

	found, err := db.FindByClientUuid(&uuidTestRow{}, 33, uuidText(uuidOne))
	st.Expect(t, found, false)
	st.Reject(t, err, nil)
}

/* End File */
