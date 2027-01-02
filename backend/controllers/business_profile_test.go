//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"hash/crc32"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/nbio/st"
	"github.com/tidwall/gjson"

	"app.skyclerk.com/backend/library/pdf"
	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
)

// fakeStore stands in for the object store, and remembers what was put in it.
type fakeStore struct {
	paths   []string
	refuses bool
}

//
// newFakeStore points the settings of the object store at a server of this test.
//
func newFakeStore(t *testing.T) *fakeStore {
	store := &fakeStore{}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// The client asks where the bucket is before it stores the first file.
		if r.Method == "GET" {
			w.Write([]byte(`<LocationConstraint xmlns="http://s3.amazonaws.com/doc/2006-03-01/"></LocationConstraint>`))
			return
		}

		if store.refuses {
			w.WriteHeader(http.StatusForbidden)
			return
		}

		store.paths = append(store.paths, strings.TrimPrefix(r.URL.Path, "/books/"))
		w.Header().Set("ETag", `"0"`)
	}))
	t.Cleanup(server.Close)

	t.Setenv("OBJECT_ENDPOINT", strings.TrimPrefix(server.URL, "http://"))
	t.Setenv("OBJECT_INSECURE", "true")
	t.Setenv("OBJECT_BUCKET", "books")
	t.Setenv("OBJECT_ACCESS_KEY_ID", "key")
	t.Setenv("OBJECT_SECRET_ACCESS_KEY", "secret")
	t.Setenv("OBJECT_BASE_URL", "https://files.skyclerk.example")
	t.Setenv("AWS_CLOUDFRONT_PRIVATE_SIGN_KEY", "")
	t.Setenv("CACHE_DIR", t.TempDir())

	return store
}

//
// upload sends a file as the logo of business 33.
//
func (s *roleTest) upload(user models.User, name string, content []byte) *httptest.ResponseRecorder {
	body := &bytes.Buffer{}
	form := multipart.NewWriter(body)
	part, err := form.CreateFormFile("file", name)
	st.Assert(s.t, err, nil)
	part.Write(content)
	form.Close()

	req, _ := http.NewRequest("POST", "/api/v3/33/business-profile/logo", body)
	req.Header.Set("Authorization", "Bearer "+s.tokens[user.Id])
	req.Header.Set("Content-Type", form.FormDataContentType())
	w := httptest.NewRecorder()
	s.router.ServeHTTP(w, req)

	return w
}

//
// account reads business 33 from the database, without the time of the last request.
//
func (s *roleTest) account() models.Account {
	account := models.Account{}
	st.Assert(s.t, s.db.New().Where("id = ?", 33).First(&account).Error, nil)
	account.LastActivity = time.Time{}

	return account
}

//
// picture draws an image of one colour as "png", "jpeg" or "gif".
//
func picture(t *testing.T, format string, width int, height int) []byte {
	content := &bytes.Buffer{}
	canvas := image.NewPaletted(image.Rect(0, 0, width, height), color.Palette{color.White, color.Black})
	var err error

	switch format {
	case "png":
		err = png.Encode(content, canvas)
	case "jpeg":
		err = jpeg.Encode(content, canvas, nil)
	case "gif":
		err = gif.Encode(content, canvas, nil)
	}

	st.Assert(t, err, nil)

	return content.Bytes()
}

//
// hugePNG returns a few bytes that say they are a picture of the given size, with 8 or 16 bits per color.
//
func hugePNG(width uint32, height uint32, bits byte) []byte {
	header := []byte("IHDR")
	header = binary.BigEndian.AppendUint32(header, width)
	header = binary.BigEndian.AppendUint32(header, height)
	header = append(header, bits, 2, 0, 0, 0)

	content := append([]byte("\x89PNG\r\n\x1a\n"), 0, 0, 0, 13)
	content = append(content, header...)

	return binary.BigEndian.AppendUint32(content, crc32.ChecksumIEEE(header))
}

// fullProfile is a form with a value in every field, with the spaces that people leave around them.
const fullProfile = `{"name":" Hilltop Studio ","address_line1":" 120 Oak Street ","address_line2":" Suite 4 ","city":" Portland ","state":" OR ",
	"zip":" 97201 ","country":" United States ","phone":" 503-555-0100 ","email":" hello@hilltopstudio.example ","website":" hilltopstudio.example ",
	"tax_id":" EIN 12-3456789 ","time_zone":" America/Denver ","week_start":" sunday "}`

//
// TestGetBusinessProfile01 - a business that nobody filled in yet has blanks, and a time zone all the same.
//
func TestGetBusinessProfile01(t *testing.T) {
	s := newRoleTest(t)

	// A business made by the app itself, not by the helpers of the tests.
	w := s.call(s.owner, "POST", "/33/account/new", `{"name":"Second Studio"}`)
	st.Assert(t, w.Code, 200)
	id := gjson.Get(w.Body.String(), "id").Uint()

	w = s.call(s.owner, "GET", fmt.Sprintf("/%d/business-profile", id), "")
	st.Expect(t, w.Code, 200)

	updatedAt := gjson.Get(w.Body.String(), "updated_at").String()
	st.Expect(t, len(updatedAt), len("2027-01-15T17:00:00Z"))
	st.Expect(t, w.Body.String(), `{"name":"Second Studio","address_line1":"","address_line2":"","city":"","state":"","zip":"","country":"","phone":"","email":"","website":"",`+
		`"tax_id":"","time_zone":"America/Los_Angeles","week_start":"monday","logo":null,"time_zone_is_set":false,"currency":"USD","updated_at":"`+updatedAt+`"}`)
}

//
// TestUpdateBusinessProfile01 - every field is saved without the spaces around it, and returned.
//
func TestUpdateBusinessProfile01(t *testing.T) {
	s := newRoleTest(t)

	w := s.call(s.owner, "PUT", "/33/business-profile", fullProfile)
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), "time_zone_is_set").Bool(), true)

	for field, value := range map[string]string{
		"name": "Hilltop Studio", "address_line1": "120 Oak Street", "address_line2": "Suite 4", "city": "Portland", "state": "OR",
		"zip": "97201", "country": "United States", "phone": "503-555-0100", "email": "hello@hilltopstudio.example",
		"website": "hilltopstudio.example", "tax_id": "EIN 12-3456789", "time_zone": "America/Denver", "week_start": "sunday",
	} {
		st.Expect(t, gjson.Get(w.Body.String(), field).String(), value)
	}

	st.Expect(t, s.call(s.owner, "GET", "/33/business-profile", "").Body.String(), w.Body.String())

	account := s.account()
	st.Expect(t, account.Address, "120 Oak Street")
	st.Expect(t, account.OwnerId, s.owner.Id)
	st.Expect(t, account.BillingId, uint(5))
}

//
// TestUpdateBusinessProfile02 - each rule refuses with its own sentence, and nothing is saved.
//
func TestUpdateBusinessProfile02(t *testing.T) {
	s := newRoleTest(t)
	before := s.account()

	// long returns a text with more than max characters, in letters of two bytes.
	long := func(max int) string { return strings.Repeat("é", max+1) }

	website := "Type a web address, such as example.com."
	email := "That email address does not look right."
	zone := "Choose a time zone from the list."
	week := "Choose Monday or Sunday."

	cases := []struct{ field, value, message string }{
		{"name", "", "The name field is required."},
		{"name", "   ", "The name field is required."},
		{"name", long(50), "That is too long. Use up to 50 characters."},
		{"address_line1", long(100), "That is too long. Use up to 100 characters."},
		{"address_line2", long(100), "That is too long. Use up to 100 characters."},
		{"city", long(60), "That is too long. Use up to 60 characters."},
		{"state", long(60), "That is too long. Use up to 60 characters."},
		{"zip", long(20), "That is too long. Use up to 20 characters."},
		{"country", long(60), "That is too long. Use up to 60 characters."},
		{"phone", long(40), "That is too long. Use up to 40 characters."},
		{"email", long(254), "That is too long. Use up to 254 characters."},
		{"email", "hello", email},
		{"email", "hello@studio", email},
		{"email", "Hello <hello@studio.example>", email},
		{"website", long(200), "That is too long. Use up to 200 characters."},
		{"website", "hilltop", website},
		{"website", "hilltop studio.example", website},
		{"website", "javascript:alert(1)", website},
		{"website", "ftp://studio.example", website},
		{"website", "https://", website},
		{"website", "https://owner@studio.example", website},
		{"tax_id", long(60), "That is too long. Use up to 60 characters."},
		{"time_zone", "", zone},
		{"time_zone", "Local", zone},
		{"time_zone", "Mars/Olympus", zone},
		{"time_zone", "../etc/passwd", zone},
		{"week_start", "", week},
		{"week_start", "Monday", week},
		{"week_start", "friday", week},
	}

	for _, one := range cases {
		form := map[string]string{"name": "Hilltop Studio", "time_zone": "America/Denver", "week_start": "monday"}
		form[one.field] = one.value
		body, _ := json.Marshal(form)
		reply, _ := json.Marshal(map[string]interface{}{"errors": map[string]string{one.field: one.message}, "code": "validation_failed"})

		w := s.call(s.owner, "PUT", "/33/business-profile", string(body))
		st.Expect(t, w.Code, 400)
		st.Expect(t, gjson.Get(w.Body.String(), "errors."+one.field).String(), one.message)
		st.Expect(t, len(w.Body.String()), len(reply))
	}

	st.Expect(t, s.call(s.owner, "PUT", "/33/business-profile", "{").Code, 400)
	st.Expect(t, s.account(), before)

	// These are at the limits, or look unusual, and are right.
	for field, values := range map[string][]string{
		"name":      {strings.Repeat("é", 50)},
		"email":     {"", "first.last+tag@mail.studio.example"},
		"website":   {"", "Studio.Example", "https://www.studio.example/", "http://studio.example:8080", "studio.example/work", "studio.example/?next=https://other.example", "bücher.example"},
		"time_zone": {"UTC", "Asia/Kolkata", "America/Argentina/Buenos_Aires"},
	} {
		for _, value := range values {
			form := map[string]string{"name": "Hilltop Studio", "time_zone": "America/Denver", "week_start": "monday"}
			form[field] = value
			body, _ := json.Marshal(form)

			w := s.call(s.owner, "PUT", "/33/business-profile", string(body))
			st.Expect(t, w.Code, 200)
			st.Expect(t, gjson.Get(w.Body.String(), field).String(), value)
		}
	}
}

//
// TestUpdateBusinessProfile03 - a field that is left out is saved as blank, and the form cannot set the logo or the currency.
//
func TestUpdateBusinessProfile03(t *testing.T) {
	s := newRoleTest(t)
	st.Assert(t, s.call(s.owner, "PUT", "/33/business-profile", fullProfile).Code, 200)

	file := test.GetRandomFile(33)
	st.Assert(t, s.db.New().Create(&file).Error, nil)
	_, err := s.db.SetBusinessLogo(33, file.Id)
	st.Assert(t, err, nil)

	w := s.call(s.owner, "PUT", "/33/business-profile", `{"name":"Hilltop Studio","time_zone":"America/Denver","week_start":"monday","logo":null,"currency":"EUR","owner_id":1}`)
	st.Expect(t, w.Code, 200)

	for _, field := range []string{"address_line1", "address_line2", "city", "state", "zip", "country", "phone", "email", "website", "tax_id"} {
		st.Expect(t, gjson.Get(w.Body.String(), field).Raw, `""`)
	}

	account := s.account()
	st.Expect(t, account.Address, "")
	st.Expect(t, account.LogoFileId, file.Id)
	st.Expect(t, account.Currency, "USD")
	st.Expect(t, account.OwnerId, s.owner.Id)
}

//
// TestUpdateBusinessProfile04 - a member may read the profile, and an admin may change it too.
//
func TestUpdateBusinessProfile04(t *testing.T) {
	s := newRoleTest(t)
	before := s.account()

	w := s.call(s.member, "PUT", "/33/business-profile", fullProfile)
	st.Expect(t, w.Code, 403)
	st.Expect(t, w.Body.String(), forbiddenReply)
	st.Expect(t, s.account(), before)

	w = s.call(s.admin, "PUT", "/33/business-profile", fullProfile)
	st.Expect(t, w.Code, 200)

	read := s.call(s.member, "GET", "/33/business-profile", "")
	st.Expect(t, read.Code, 200)
	st.Expect(t, read.Body.String(), w.Body.String())
}

//
// TestUpdateBusinessProfile05 - nobody reaches the profile of a business they are not in.
//
func TestUpdateBusinessProfile05(t *testing.T) {
	s := newRoleTest(t)
	s.business(34, s.login("Nora", "Neighbor", "nora@neighbor.example"))

	st.Expect(t, s.call(s.owner, "GET", "/34/business-profile", "").Code, 401)
	st.Expect(t, s.call(s.owner, "PUT", "/34/business-profile", fullProfile).Code, 401)

	account, err := s.db.GetAccountById(34)
	st.Expect(t, err, nil)
	st.Expect(t, account.TaxId, "")
}

//
// TestSetFirstTimeZone01 - the zone of the browser is taken once, and never over a zone that somebody chose.
//
func TestSetFirstTimeZone01(t *testing.T) {
	s := newRoleTest(t)

	w := s.call(s.owner, "POST", "/33/business-profile/time-zone", `{"time_zone":"Mars/Olympus"}`)
	st.Expect(t, w.Code, 400)
	st.Expect(t, gjson.Get(w.Body.String(), "errors.time_zone").String(), "Choose a time zone from the list.")
	st.Expect(t, s.account().TimeZone, "")

	w = s.call(s.owner, "POST", "/33/business-profile/time-zone", `{"time_zone":"America/Denver"}`)
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), "time_zone").String(), "America/Denver")
	st.Expect(t, gjson.Get(w.Body.String(), "time_zone_is_set").Bool(), true)

	w = s.call(s.admin, "POST", "/33/business-profile/time-zone", `{"time_zone":"Europe/Paris"}`)
	st.Expect(t, w.Code, 200)
	st.Expect(t, gjson.Get(w.Body.String(), "time_zone").String(), "America/Denver")
	st.Expect(t, s.account().TimeZone, "America/Denver")
}

//
// TestUploadLogo01 - a PNG and a JPEG become the logo, with a link to the picture as it was sent.
//
func TestUploadLogo01(t *testing.T) {
	s := newRoleTest(t)
	store := newFakeStore(t)

	w := s.upload(s.owner, "Our Logo.png", picture(t, "png", 400, 100))
	st.Assert(t, w.Code, 200)
	first := s.account().LogoFileId
	st.Expect(t, gjson.Get(w.Body.String(), "logo.file_id").Uint(), uint64(first))
	st.Expect(t, gjson.Get(w.Body.String(), "logo.name").String(), "our-logo.png")
	st.Expect(t, gjson.Get(w.Body.String(), "logo.type").String(), "image/png")
	st.Expect(t, gjson.Get(w.Body.String(), "logo.size").Int(), int64(len(picture(t, "png", 400, 100))))
	st.Expect(t, gjson.Get(w.Body.String(), "logo.url").String(), fmt.Sprintf("https://files.skyclerk.example/accounts/33/%d_our-logo.png?Expires=", first))
	st.Expect(t, store.paths[0], fmt.Sprintf("accounts/33/%d_our-logo.png", first))

	// The ending of the name does not say what a file is, so a JPEG with the wrong one is stored with the right one.
	w = s.upload(s.admin, "logo.png", picture(t, "jpeg", 400, 100))
	st.Assert(t, w.Code, 200)
	second := s.account().LogoFileId
	st.Expect(t, second != first, true)
	st.Expect(t, gjson.Get(w.Body.String(), "logo.type").String(), "image/jpeg")
	st.Expect(t, gjson.Get(w.Body.String(), "logo.name").String(), "logo.jpg")

	// The first file stays, because an invoice may print it. Each logo has a thumbnail for the list of files.
	_, err := s.db.GetFileByAccountAndId(33, first)
	st.Expect(t, err, nil)
	st.Expect(t, len(store.paths), 4)

	left, err := os.ReadDir(filepath.Join(os.Getenv("CACHE_DIR"), "uploads"))
	st.Expect(t, err, nil)
	st.Expect(t, len(left), 0)
}

//
// TestUploadLogo02 - anything that cannot print as a logo is refused, and the old logo stays.
//
func TestUploadLogo02(t *testing.T) {
	s := newRoleTest(t)
	store := newFakeStore(t)
	st.Assert(t, s.upload(s.owner, "logo.png", picture(t, "png", 40, 10)).Code, 200)
	before := s.account()

	sharp := picture(t, "png", 40, 10)
	padded := func(size int) []byte { return append(append([]byte{}, sharp...), make([]byte, size-len(sharp))...) }
	wrongType := "Choose a PNG or JPEG."
	tooWide := "That picture is too large. Use one up to 6000 pixels wide."
	tooManyPixels := "That picture is too large. Use a smaller one."

	pdf, err := os.ReadFile(test.GetTestFilePath("apple.pdf"))
	st.Assert(t, err, nil)

	cases := []struct {
		name    string
		content []byte
		message string
	}{
		{"logo.gif", picture(t, "gif", 40, 10), wrongType},
		{"logo.png", picture(t, "gif", 40, 10), wrongType},
		{"logo.pdf", pdf, wrongType},
		{"logo.png", []byte("This is only text."), wrongType},
		{"logo.png", sharp[:len(sharp)-20], wrongType},
		{"logo.png", []byte("\x89PNG\r\n\x1a\n"), wrongType},
		{"logo.png", []byte{}, wrongType},
		{"logo.png", padded(5*1024*1024 + 1), "A logo can be up to 5 MB."},
		{"logo.png", hugePNG(6001, 10, 8), tooWide},
		{"logo.png", hugePNG(10, 6001, 8), tooWide},
		{"logo.png", hugePNG(6000, 6000, 8), tooManyPixels},
		{"logo.png", hugePNG(5000, 3000, 16), tooManyPixels},
	}

	for _, one := range cases {
		w := s.upload(s.owner, one.name, one.content)
		st.Expect(t, w.Code, 400)
		st.Expect(t, w.Body.String(), `{"code":"validation_failed","errors":{"file":"`+one.message+`"}}`)
	}

	w := s.call(s.owner, "POST", "/33/business-profile/logo", "{}")
	st.Expect(t, w.Code, 400)
	st.Expect(t, gjson.Get(w.Body.String(), "errors.file").String(), "A file is required.")

	w = s.upload(s.member, "logo.png", sharp)
	st.Expect(t, w.Code, 403)
	st.Expect(t, w.Body.String(), forbiddenReply)

	// When the store is down, the file is not the logo.
	store.refuses = true
	st.Expect(t, s.upload(s.owner, "logo.png", sharp).Code, 500)
	store.refuses = false
	st.Expect(t, s.account(), before)

	left, err := os.ReadDir(filepath.Join(os.Getenv("CACHE_DIR"), "uploads"))
	st.Expect(t, err, nil)
	st.Expect(t, len(left), 0)

	// Exactly 5 MB is allowed.
	st.Expect(t, s.upload(s.owner, "logo.png", padded(5*1024*1024)).Code, 200)
}

//
// TestLogoFileName01 - the ending says what the picture is, and a long name is cut between two letters.
//
func TestLogoFileName01(t *testing.T) {
	st.Expect(t, logoFileName("Our Logo.PNG", "png"), "Our Logo.PNG")
	st.Expect(t, logoFileName("logo.jpeg", "jpeg"), "logo.jpeg")
	st.Expect(t, logoFileName("logo.v2", "png"), "logo.png")
	st.Expect(t, logoFileName("../../etc/logo", "jpeg"), "logo.jpg")
	st.Expect(t, logoFileName(strings.Repeat("é", 200)+".png", "png"), strings.Repeat("é", 75)+".png")
	st.Expect(t, logoFileName("a"+strings.Repeat("é", 200)+".png", "png"), "a"+strings.Repeat("é", 74)+".png")
}

//
// TestUploadLogo03 - a logo at the limit of the PDF toolkit is accepted, and the stored file can be drawn.
//
func TestUploadLogo03(t *testing.T) {
	s := newRoleTest(t)
	newFakeStore(t)

	// The name is longer than a disk takes.
	wide := picture(t, "png", 6000, 3333)
	st.Expect(t, s.upload(s.owner, strings.Repeat("logo", 80)+".png", wide).Code, 200)

	path := filepath.Join(t.TempDir(), "logo.png")
	st.Assert(t, os.WriteFile(path, wide, 0644), nil)
	_, err := pdf.LoadImage(path)
	st.Expect(t, err, nil)
}

//
// TestDeleteLogo01 - the logo leaves the profile, its file stays, and doing it again is fine.
//
func TestDeleteLogo01(t *testing.T) {
	s := newRoleTest(t)
	newFakeStore(t)
	st.Assert(t, s.upload(s.owner, "logo.png", picture(t, "png", 40, 10)).Code, 200)
	fileId := s.account().LogoFileId

	st.Expect(t, s.call(s.member, "DELETE", "/33/business-profile/logo", "").Code, 403)
	st.Expect(t, s.account().LogoFileId, fileId)

	for i := 0; i < 2; i++ {
		w := s.call(s.admin, "DELETE", "/33/business-profile/logo", "")
		st.Expect(t, w.Code, 200)
		st.Expect(t, gjson.Get(w.Body.String(), "logo").Raw, "null")
		st.Expect(t, s.account().LogoFileId, uint(0))
	}

	_, err := s.db.GetFileByAccountAndId(33, fileId)
	st.Expect(t, err, nil)
}

/* End File */
