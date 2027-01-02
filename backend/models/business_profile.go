//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode"

	validation "github.com/go-ozzo/ozzo-validation"

	"app.skyclerk.com/backend/library/apperr"
	"app.skyclerk.com/backend/library/checkmail"
	"app.skyclerk.com/backend/library/day"
)

// The days a week can start on.
const (
	WeekStartMonday = "monday"
	WeekStartSunday = "sunday"
)

// websiteHost is a name with at least one dot, such as example.com. Letters of every language are allowed.
var websiteHost = regexp.MustCompile(`^([\pL\pN]([\pL\pM\pN-]*[\pL\pM\pN])?\.)+\pL([\pL\pM\pN-]*[\pL\pM\pN])?$`)

// websiteScheme is the start of an address that names its scheme, such as https://.
var websiteScheme = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9+.-]*://`)

// BusinessProfileInput is the part of a business profile that a person can change.
type BusinessProfileInput struct {
	Name         string `json:"name"`
	AddressLine1 string `json:"address_line1"`
	AddressLine2 string `json:"address_line2"`
	City         string `json:"city"`
	State        string `json:"state"`
	Zip          string `json:"zip"`
	Country      string `json:"country"`
	Phone        string `json:"phone"`
	Email        string `json:"email"`
	Website      string `json:"website"`
	TaxId        string `json:"tax_id"`
	TimeZone     string `json:"time_zone"`
	WeekStart    string `json:"week_start"`
}

// BusinessLogo is the logo as it was uploaded. The thumbnail of a file is square and would cut off a wide logo.
type BusinessLogo struct {
	FileId uint   `json:"file_id"`
	Name   string `json:"name"`
	Type   string `json:"type"`
	Size   int64  `json:"size"`
	Url    string `json:"url"`
}

// BusinessProfile holds the facts about a business that print on an invoice, and its time zone and week start.
type BusinessProfile struct {
	BusinessProfileInput
	Logo          *BusinessLogo `json:"logo"`
	TimeZoneIsSet bool          `json:"time_zone_is_set"`
	Currency      string        `json:"currency"`
	UpdatedAt     time.Time     `json:"updated_at"`
}

// FirstTimeZoneInput is the time zone that a browser reports for a business that has none yet.
type FirstTimeZoneInput struct {
	TimeZone string `json:"time_zone"`
}

//
// Validate trims every text, because it is saved that way, and then checks it.
//
func (p *BusinessProfileInput) Validate(db Datastore, action string, userId uint, accountId uint, objId uint) error {
	for _, text := range []*string{
		&p.Name, &p.AddressLine1, &p.AddressLine2, &p.City, &p.State, &p.Zip, &p.Country,
		&p.Phone, &p.Email, &p.Website, &p.TaxId, &p.TimeZone, &p.WeekStart,
	} {
		*text = strings.TrimSpace(*text)
	}

	return validation.ValidateStruct(p,
		validation.Field(&p.Name, validation.Required.Error("The name field is required."), maxLength(50)),
		validation.Field(&p.AddressLine1, maxLength(100)),
		validation.Field(&p.AddressLine2, maxLength(100)),
		validation.Field(&p.City, maxLength(60)),
		validation.Field(&p.State, maxLength(60)),
		validation.Field(&p.Zip, maxLength(20)),
		validation.Field(&p.Country, maxLength(60)),
		validation.Field(&p.Phone, maxLength(40)),
		validation.Field(&p.Email, maxLength(254), validation.By(func(value interface{}) error { return validateBusinessEmail(p.Email) })),
		validation.Field(&p.Website, maxLength(200), validation.By(func(value interface{}) error { return validateWebsite(p.Website) })),
		validation.Field(&p.TaxId, maxLength(60)),
		validation.Field(&p.TimeZone, validation.By(func(value interface{}) error { return validateTimeZone(p.TimeZone) })),
		validation.Field(&p.WeekStart, validation.By(func(value interface{}) error { return validateWeekStart(p.WeekStart) })),
	)
}

//
// Validate checks the zone as the form of the business profile does.
//
func (z *FirstTimeZoneInput) Validate(db Datastore, action string, userId uint, accountId uint, objId uint) error {
	z.TimeZone = strings.TrimSpace(z.TimeZone)

	return validation.ValidateStruct(z,
		validation.Field(&z.TimeZone, validation.By(func(value interface{}) error { return validateTimeZone(z.TimeZone) })),
	)
}

//
// GetBusinessProfile returns the profile with a fresh link to the logo, which works for five minutes.
//
func (t *DB) GetBusinessProfile(accountId uint) (BusinessProfile, error) {
	account, err := findBusiness(t, accountId)

	if err != nil {
		return BusinessProfile{}, err
	}

	logo, err := findLogo(t, account)

	if err != nil {
		return BusinessProfile{}, err
	}

	location, isSet := account.storedLocation()

	return BusinessProfile{
		BusinessProfileInput: BusinessProfileInput{
			Name:         account.Name,
			AddressLine1: account.Address,
			AddressLine2: account.AddressLine2,
			City:         account.City,
			State:        account.State,
			Zip:          account.Zip,
			Country:      account.Country,
			Phone:        account.Phone,
			Email:        account.Email,
			Website:      account.Website,
			TaxId:        account.TaxId,
			TimeZone:     location.String(),
			WeekStart:    account.WeekStart,
		},
		Logo:          logo,
		TimeZoneIsSet: isSet,
		Currency:      account.Currency,
		UpdatedAt:     account.UpdatedAt.UTC().Truncate(time.Second),
	}, nil
}

//
// UpdateBusinessProfile saves the fields of the form. It writes no other column, so it cannot undo a change that
// another request makes to the same account, such as a new logo.
//
func (t *DB) UpdateBusinessProfile(accountId uint, input BusinessProfileInput) (BusinessProfile, error) {
	return saveProfileColumns(t, accountId, map[string]interface{}{
		"name":          input.Name,
		"address":       input.AddressLine1,
		"address_line2": input.AddressLine2,
		"city":          input.City,
		"state":         input.State,
		"zip":           input.Zip,
		"country":       input.Country,
		"phone":         input.Phone,
		"email":         input.Email,
		"website":       input.Website,
		"tax_id":        input.TaxId,
		"time_zone":     input.TimeZone,
		"week_start":    input.WeekStart,
	})
}

//
// SetFirstTimeZone stores a time zone for a business that has none. A zone that somebody chose stays.
//
func (t *DB) SetFirstTimeZone(accountId uint, zone string) (BusinessProfile, error) {
	account, err := findBusiness(t, accountId)

	if err != nil {
		return BusinessProfile{}, err
	}

	if _, isSet := account.storedLocation(); !isSet {
		// The old value is part of the condition, because somebody may have chosen a zone since it was read.
		err := t.New().Model(&Account{}).Where("id = ? AND time_zone = ?", accountId, account.TimeZone).Update("time_zone", zone).Error

		if err != nil {
			return BusinessProfile{}, err
		}
	}

	return t.GetBusinessProfile(accountId)
}

//
// SetBusinessLogo makes a stored file the logo, or takes the logo away with 0. The old file stays, because an
// invoice that was sent with it still prints it.
//
func (t *DB) SetBusinessLogo(accountId uint, fileId uint) (BusinessProfile, error) {
	return saveProfileColumns(t, accountId, map[string]interface{}{"logo_file_id": fileId})
}

// ------------------ Helper Functions --------------------- //

//
// saveProfileColumns writes some columns of an account and returns the profile as it is then.
//
func saveProfileColumns(t *DB, accountId uint, columns map[string]interface{}) (BusinessProfile, error) {
	if err := t.New().Model(&Account{}).Where("id = ?", accountId).Updates(columns).Error; err != nil {
		return BusinessProfile{}, err
	}

	return t.GetBusinessProfile(accountId)
}

//
// findBusiness returns an account. Unlike GetAccountById, it does not hide a fault of the database, which would
// look like a business without a profile.
//
func findBusiness(t Datastore, accountId uint) (Account, error) {
	account := Account{}
	result := t.New().Where("id = ?", accountId).First(&account)

	if result.RecordNotFound() {
		return Account{}, apperr.NotFound("Business")
	}

	return account, result.Error
}

//
// findLogo returns the logo of a business, or nil when it has none or its file is gone.
//
func findLogo(t *DB, account Account) (*BusinessLogo, error) {
	if account.LogoFileId == 0 {
		return nil, nil
	}

	file := File{}
	result := t.New().Where("FilesAccountId = ? AND FilesId = ?", account.Id, account.LogoFileId).First(&file)

	if result.RecordNotFound() {
		return nil, nil
	}

	if result.Error != nil {
		return nil, result.Error
	}

	return &BusinessLogo{FileId: file.Id, Name: file.Name, Type: file.Type, Size: file.Size, Url: t.GetSignedFileUrl(file.Path)}, nil
}

//
// maxLength limits a text. It counts characters, not bytes, so an accent does not make a name too long.
//
func maxLength(max int) validation.Rule {
	return validation.RuneLength(0, max).Error(fmt.Sprintf("That is too long. Use up to %d characters.", max))
}

//
// validateBusinessEmail checks the address that clients write to. It may be blank. A domain without a dot is
// valid by the rules of email, but nobody outside can reach it.
//
func validateBusinessEmail(email string) error {
	if len(email) == 0 {
		return nil
	}

	if checkmail.ValidateFormat(email) != nil || !strings.Contains(email[strings.LastIndex(email, "@"):], ".") {
		return errors.New("That email address does not look right.")
	}

	return nil
}

//
// validateWebsite checks a web address that a page or a PDF can link to. It may be blank, and it may lack the
// scheme. A path is allowed, because a small business often has only a page on another site.
//
func validateWebsite(website string) error {
	if len(website) == 0 {
		return nil
	}

	problem := errors.New("Type a web address, such as example.com.")
	address := website

	if !websiteScheme.MatchString(address) {
		address = "https://" + address
	}

	site, err := url.Parse(address)

	if err != nil || (site.Scheme != "http" && site.Scheme != "https") || site.User != nil {
		return problem
	}

	if !websiteHost.MatchString(site.Hostname()) || strings.ContainsFunc(website, unicode.IsSpace) {
		return problem
	}

	return nil
}

//
// validateTimeZone checks that the server can use the zone. Blank and "Local" do not name a place.
//
func validateTimeZone(zone string) error {
	if _, err := day.LoadZone(zone); err != nil {
		return errors.New("Choose a time zone from the list.")
	}

	return nil
}

//
// validateWeekStart checks that the week starts on one of the two days that the calendar can draw.
//
func validateWeekStart(weekStart string) error {
	if weekStart != WeekStartMonday && weekStart != WeekStartSunday {
		return errors.New("Choose Monday or Sunday.")
	}

	return nil
}

/* End File */
