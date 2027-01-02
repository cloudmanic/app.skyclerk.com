//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"net/http"
	"testing"

	"github.com/jinzhu/gorm"
	"github.com/nbio/st"
)

//
// TestGetBusinessProfile01 - a logo that is gone, or that belongs to somebody else, is no logo.
//
func TestGetBusinessProfile01(t *testing.T) {
	db, _, _ := newMemberTestDB(t)

	file := File{AccountId: 33, Name: "logo.png", Type: "image/png", Size: 42, Path: "accounts/33/1_logo.png"}
	st.Assert(t, db.New().Create(&file).Error, nil)
	other := File{AccountId: 34, Name: "theirs.png", Type: "image/png"}
	st.Assert(t, db.New().Create(&other).Error, nil)

	profile, err := db.SetBusinessLogo(33, file.Id)
	st.Assert(t, err, nil)
	st.Assert(t, profile.Logo != nil, true)
	st.Expect(t, *profile.Logo, BusinessLogo{FileId: file.Id, Name: "logo.png", Type: "image/png", Size: 42, Url: db.GetSignedFileUrl(file.Path)})

	for _, id := range []uint{0, other.Id, 999} {
		profile, err = db.SetBusinessLogo(33, id)
		st.Expect(t, err, nil)
		st.Expect(t, profile.Logo == nil, true)
	}

	_, err = db.GetBusinessProfile(99)
	expectRefusal(t, err, http.StatusNotFound, "not_found")
}

//
// TestGetBusinessProfile02 - a fault of the database is an error, not a business without a logo or without a profile.
//
func TestGetBusinessProfile02(t *testing.T) {
	db, _, _ := newMemberTestDB(t)
	_, err := db.SetBusinessLogo(33, 5)
	st.Assert(t, err, nil)

	st.Assert(t, db.New().Exec("ALTER TABLE Files RENAME TO Gone").Error, nil)
	_, err = db.GetBusinessProfile(33)
	st.Expect(t, err != nil, true)

	st.Assert(t, db.New().Exec("ALTER TABLE accounts RENAME TO gone_too").Error, nil)
	_, err = db.GetBusinessProfile(33)
	st.Expect(t, err != nil, true)
}

//
// TestUpdateBusinessProfile01 - when nothing was saved, the caller hears of it.
//
func TestUpdateBusinessProfile01(t *testing.T) {
	db, _, _ := newMemberTestDB(t)
	failWrites(t, db, "UPDATE ON accounts")

	_, err := db.UpdateBusinessProfile(33, BusinessProfileInput{Name: "New name"})
	st.Expect(t, err != nil, true)

	_, err = db.SetFirstTimeZone(33, "America/Denver")
	st.Expect(t, err != nil, true)
}

//
// TestUpdateBusinessProfile02 - the form and the logo each write their own columns only, so neither can undo what
// another request saves at the same moment.
//
func TestUpdateBusinessProfile02(t *testing.T) {
	db, _, _ := newMemberTestDB(t)
	failWrites(t, db, "UPDATE OF owner_id, billing_id, locale, currency, starred, logo_file_id ON accounts")

	_, err := db.UpdateBusinessProfile(33, BusinessProfileInput{Name: "New name", TimeZone: "America/Denver", WeekStart: "sunday"})
	st.Expect(t, err, nil)

	st.Assert(t, db.New().Exec("DROP TRIGGER stop").Error, nil)
	failWrites(t, db, "UPDATE OF name, address, tax_id, time_zone, week_start, currency ON accounts")

	_, err = db.SetBusinessLogo(33, 5)
	st.Expect(t, err, nil)
}

//
// TestSetFirstTimeZone01 - a stored zone that the server does not know counts as never set.
//
func TestSetFirstTimeZone01(t *testing.T) {
	db, _, _ := newMemberTestDB(t)
	st.Assert(t, db.New().Model(&Account{}).Where("id = 33").Update("time_zone", "Mars/Olympus").Error, nil)

	profile, err := db.GetBusinessProfile(33)
	st.Expect(t, err, nil)
	st.Expect(t, profile.TimeZone, "America/Los_Angeles")
	st.Expect(t, profile.TimeZoneIsSet, false)

	profile, err = db.SetFirstTimeZone(33, "America/Denver")
	st.Expect(t, err, nil)
	st.Expect(t, profile.TimeZone, "America/Denver")
	st.Expect(t, profile.TimeZoneIsSet, true)

	profile, err = db.SetFirstTimeZone(33, "Europe/Paris")
	st.Expect(t, err, nil)
	st.Expect(t, profile.TimeZone, "America/Denver")
}

//
// TestSetFirstTimeZone02 - a zone that somebody chooses after this request looked for one stays.
//
func TestSetFirstTimeZone02(t *testing.T) {
	db, _, _ := newMemberTestDB(t)
	chosen := false

	db.Callback().Query().After("gorm:query").Register("test:choose_zone", func(scope *gorm.Scope) {
		if !chosen {
			chosen = true
			st.Assert(t, db.New().Exec("UPDATE accounts SET time_zone = 'Europe/Paris' WHERE id = 33").Error, nil)
		}
	})

	profile, err := db.SetFirstTimeZone(33, "America/Denver")
	st.Expect(t, err, nil)
	st.Expect(t, chosen, true)
	st.Expect(t, profile.TimeZone, "Europe/Paris")
}

/* End File */
