//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package models

import (
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/apperr"
)

//
// addPerson stores a login with a name that is easy to find again.
//
func addPerson(t *testing.T, db *DB, name string) User {
	user := User{FirstName: name, LastName: "Test", Email: name + "@hilltopstudio.example"}
	st.Assert(t, db.New().Create(&user).Error, nil)

	return user
}

//
// addBusiness stores a business, and lets people in only through acct_to_users, so they have no role yet. The
// first person is the owner.
//
func addBusiness(t *testing.T, db *DB, id uint, people ...User) {
	account := Account{Id: id, OwnerId: people[0].Id, Name: "Hilltop Studio", LastActivity: time.Now()}
	st.Assert(t, db.New().Create(&account).Error, nil)

	for _, person := range people {
		st.Assert(t, db.New().Create(&AcctToUsers{AccountId: id, UserId: person.Id}).Error, nil)
	}
}

//
// newMemberTestDB returns a test database with business 33 of an owner and an admin, who both have a row.
//
func newMemberTestDB(t *testing.T) (*DB, User, User) {
	db, dbName, _ := NewTestDB("")
	t.Cleanup(func() { TestingTearDown(db, dbName) })

	owner, admin := addPerson(t, db, "owner"), addPerson(t, db, "admin")
	addBusiness(t, db, 33, owner, admin)
	st.Assert(t, backfillAccountMembers(db.DB), nil)

	return db, owner, admin
}

//
// hasAccess says whether acct_to_users lets a person into a business, and checks that it does so only once.
//
func hasAccess(t *testing.T, db *DB, accountId uint, userId uint) bool {
	count := 0
	st.Expect(t, db.New().Model(&AcctToUsers{}).Where("account_id = ? AND user_id = ?", accountId, userId).Count(&count).Error, nil)
	st.Expect(t, count <= 1, true)

	return count == 1
}

//
// expectMember checks the role, the rate and the archive state of a row.
//
func expectMember(t *testing.T, db *DB, accountId uint, userId uint, role string, rate int64, archived bool) AccountMember {
	member, err := db.GetAccountMember(accountId, userId)
	st.Expect(t, err, nil)
	st.Expect(t, member.Role, role)
	st.Expect(t, member.DefaultRateCents, rate)
	st.Expect(t, member.ArchivedAt != nil, archived)

	return member
}

//
// expectRefusal checks the status and the code of an error that the API shows.
//
func expectRefusal(t *testing.T, err error, status int, code string) {
	var refusal *apperr.Error
	st.Assert(t, errors.As(err, &refusal), true)
	st.Expect(t, refusal.Status, status)
	st.Expect(t, refusal.Code, code)
}

//
// setRate gives a person a rate, which every change of role or access must keep.
//
func setRate(t *testing.T, db *DB, accountId uint, userId uint, cents int64) {
	st.Assert(t, db.New().Model(&AccountMember{}).Where("account_id = ? AND user_id = ?", accountId, userId).Update("default_rate_cents", cents).Error, nil)
}

//
// failWrites makes the database refuse a kind of write, such as "INSERT ON acct_to_users".
//
func failWrites(t *testing.T, db *DB, write string) {
	st.Assert(t, db.New().Exec("CREATE TRIGGER stop BEFORE "+write+" BEGIN SELECT RAISE(ABORT, 'stop'); END").Error, nil)
}

//
// TestPersonName01 - the email stands in for a name that is blank, and the entities of sign-up are gone.
//
func TestPersonName01(t *testing.T) {
	st.Expect(t, PersonName("Jane", "Baker", "jane@x.example"), "Jane Baker")
	st.Expect(t, PersonName(" Jane ", "", "jane@x.example"), "Jane")
	st.Expect(t, PersonName("", "Baker", "jane@x.example"), "Baker")
	st.Expect(t, PersonName(" ", "", "jane@x.example"), "jane@x.example")
	st.Expect(t, PersonName("Conan", "O&#39;Brien", ""), "Conan O'Brien")
}

//
// TestBackfillAccountMembers01 - a server that starts on a database without roles gives the owner the role
// owner and everybody else admin. The next start changes nothing and brings nobody back.
//
func TestBackfillAccountMembers01(t *testing.T) {
	t.Setenv("DB_PATH", filepath.Join(t.TempDir(), "books.db"))

	db, err := NewDB()
	st.Assert(t, err, nil)

	// Take the database back to the time before roles, with a link whose business is gone.
	st.Assert(t, db.New().DropTable(&AccountMember{}).Error, nil)
	st.Assert(t, db.New().Exec("ALTER TABLE invites DROP COLUMN role").Error, nil)
	st.Assert(t, db.New().Exec("INSERT INTO invites (created_at, updated_at, account_id, email, first_name, last_name, message, token, expires_at) VALUES (?, ?, 33, 'new@hilltopstudio.example', 'New', 'Person', '', 'abc', ?)", time.Now(), time.Now(), time.Now()).Error, nil)

	owner, admin, leaver := addPerson(t, db, "owner"), addPerson(t, db, "admin"), addPerson(t, db, "leaver")
	addBusiness(t, db, 33, owner, admin, leaver)
	addBusiness(t, db, 34, admin)
	st.Assert(t, db.New().Create(&AcctToUsers{AccountId: 99, UserId: owner.Id}).Error, nil)
	db.Close()

	before := time.Now()
	db, err = NewDB()
	st.Assert(t, err, nil)

	count := 0
	st.Expect(t, db.New().Model(&AccountMember{}).Count(&count).Error, nil)
	st.Expect(t, count, 4)

	first := expectMember(t, db, 33, owner.Id, RoleOwner, 0, false)
	expectMember(t, db, 33, admin.Id, RoleAdmin, 0, false)
	expectMember(t, db, 33, leaver.Id, RoleAdmin, 0, false)
	expectMember(t, db, 34, admin.Id, RoleOwner, 0, false)
	st.Expect(t, first.CreatedAt.Before(before.Add(-time.Second)), false)
	st.Expect(t, first.UpdatedAt.Equal(first.CreatedAt), true)

	// The stored text compares with the times that GORM writes.
	st.Expect(t, db.New().Model(&AccountMember{}).Where("updated_at >= ? AND updated_at <= ?", before, time.Now()).Count(&count).Error, nil)
	st.Expect(t, count, 4)

	// A waiting invitation has no role of its own, and gives admin.
	waiting := Invite{}
	st.Expect(t, db.New().First(&waiting).Error, nil)
	st.Expect(t, waiting.Role, RoleAdmin)

	_, err = db.AddUserToAccount(33, admin.Id, RoleMember)
	st.Expect(t, err, nil)
	setRate(t, db, 33, admin.Id, 9000)
	st.Expect(t, db.ArchiveMember(33, leaver.Id), nil)
	db.Close()

	db, err = NewDB()
	st.Assert(t, err, nil)
	defer db.Close()

	st.Expect(t, db.New().Model(&AccountMember{}).Count(&count).Error, nil)
	st.Expect(t, count, 4)
	again := expectMember(t, db, 33, owner.Id, RoleOwner, 0, false)
	st.Expect(t, again.UpdatedAt.Equal(first.UpdatedAt), true)
	expectMember(t, db, 33, admin.Id, RoleMember, 9000, false)
	expectMember(t, db, 33, leaver.Id, RoleAdmin, 0, true)
	st.Expect(t, hasAccess(t, db, 33, leaver.Id), false)
}

//
// TestBackfillAccountMembers02 - a link that is in the table twice gives one row, and a backfill that fails
// is an error.
//
func TestBackfillAccountMembers02(t *testing.T) {
	db, dbName, _ := NewTestDB("")
	defer TestingTearDown(db, dbName)

	st.Assert(t, db.New().Exec("DROP TABLE acct_to_users").Error, nil)
	st.Assert(t, db.New().Exec("CREATE TABLE acct_to_users (account_id integer, user_id integer)").Error, nil)

	owner := addPerson(t, db, "owner")
	addBusiness(t, db, 33, owner, owner)
	st.Expect(t, backfillAccountMembers(db.DB), nil)

	count := 0
	st.Expect(t, db.New().Model(&AccountMember{}).Count(&count).Error, nil)
	st.Expect(t, count, 1)

	st.Assert(t, db.New().DropTable(&AccountMember{}).Error, nil)
	st.Reject(t, backfillAccountMembers(db.DB), nil)
}

//
// TestBackfillAccountMembers03 - the server does not start when somebody cannot get a row.
//
func TestBackfillAccountMembers03(t *testing.T) {
	t.Setenv("DB_PATH", filepath.Join(t.TempDir(), "books.db"))

	db, err := NewDB()
	st.Assert(t, err, nil)
	addBusiness(t, db, 33, addPerson(t, db, "owner"))
	failWrites(t, db, "INSERT ON account_members")
	db.Close()

	_, err = NewDB()
	st.Reject(t, err, nil)
}

//
// TestAddUserToAccount01 - a new person gets access and a row. Doing it again changes only the role.
//
func TestAddUserToAccount01(t *testing.T) {
	db, _, _ := newMemberTestDB(t)
	sam := addPerson(t, db, "sam")

	added, err := db.AddUserToAccount(33, sam.Id, RoleMember)
	st.Expect(t, err, nil)
	st.Expect(t, added.AccountId, uint(33))
	st.Expect(t, added.UserId, sam.Id)
	st.Expect(t, added.Role, RoleMember)
	st.Expect(t, hasAccess(t, db, 33, sam.Id), true)
	expectMember(t, db, 33, sam.Id, RoleMember, 0, false)

	setRate(t, db, 33, sam.Id, 9000)
	again, err := db.AddUserToAccount(33, sam.Id, RoleAdmin)
	st.Expect(t, err, nil)
	st.Expect(t, again.Id, added.Id)
	st.Expect(t, hasAccess(t, db, 33, sam.Id), true)
	expectMember(t, db, 33, sam.Id, RoleAdmin, 9000, false)
}

//
// TestAddUserToAccount02 - somebody who was archived comes back with the new role and the old rates.
//
func TestAddUserToAccount02(t *testing.T) {
	db, _, admin := newMemberTestDB(t)
	setRate(t, db, 33, admin.Id, 9000)
	st.Assert(t, db.ArchiveMember(33, admin.Id), nil)
	archived := expectMember(t, db, 33, admin.Id, RoleAdmin, 9000, true)

	restored, err := db.AddUserToAccount(33, admin.Id, RoleMember)
	st.Expect(t, err, nil)
	st.Expect(t, restored.Id, archived.Id)
	st.Expect(t, restored.UpdatedAt.After(archived.UpdatedAt), true)
	st.Expect(t, hasAccess(t, db, 33, admin.Id), true)
	expectMember(t, db, 33, admin.Id, RoleMember, 9000, false)
}

//
// TestAddUserToAccount03 - a business keeps exactly one owner, whatever role is asked for.
//
func TestAddUserToAccount03(t *testing.T) {
	db, owner, admin := newMemberTestDB(t)
	sam := addPerson(t, db, "sam")

	for _, role := range []string{RoleOwner, "boss", ""} {
		_, err := db.AddUserToAccount(33, sam.Id, role)
		expectRefusal(t, err, 400, "validation_failed")
	}

	st.Expect(t, hasAccess(t, db, 33, sam.Id), false)

	_, err := db.AddUserToAccount(99, sam.Id, RoleAdmin)
	expectRefusal(t, err, 404, "not_found")
	st.Expect(t, hasAccess(t, db, 99, sam.Id), false)

	// The owner was once removed, and is invited again as an admin.
	st.Assert(t, db.New().Exec("DELETE FROM acct_to_users WHERE user_id = ?", owner.Id).Error, nil)
	st.Assert(t, db.New().Exec("DELETE FROM account_members WHERE user_id = ?", owner.Id).Error, nil)

	_, err = db.AddUserToAccount(33, owner.Id, RoleAdmin)
	st.Expect(t, err, nil)
	expectMember(t, db, 33, owner.Id, RoleOwner, 0, false)
	expectMember(t, db, 33, admin.Id, RoleAdmin, 0, false)
}

//
// TestAddUserToAccount04 - when the row cannot be written, the person gets no access either.
//
func TestAddUserToAccount04(t *testing.T) {
	db, _, _ := newMemberTestDB(t)
	sam := addPerson(t, db, "sam")
	failWrites(t, db, "INSERT ON account_members")

	_, err := db.AddUserToAccount(33, sam.Id, RoleAdmin)
	st.Reject(t, err, nil)
	st.Expect(t, hasAccess(t, db, 33, sam.Id), false)
}

//
// TestGetAccountMember01 - a row is found by person and by its own id, and never through another business.
//
func TestGetAccountMember01(t *testing.T) {
	db, _, admin := newMemberTestDB(t)
	addBusiness(t, db, 34, addPerson(t, db, "stranger"))

	member, err := db.GetAccountMember(33, admin.Id)
	st.Expect(t, err, nil)
	st.Expect(t, member.UserId, admin.Id)

	same, err := db.GetAccountMemberByAccountAndId(33, member.Id)
	st.Expect(t, err, nil)
	st.Expect(t, same.UserId, admin.Id)

	_, err = db.GetAccountMember(34, admin.Id)
	expectRefusal(t, err, 404, "not_found")
	_, err = db.GetAccountMemberByAccountAndId(34, member.Id)
	expectRefusal(t, err, 404, "not_found")
}

//
// TestGetMemberRole01 - the role comes from the row. Without a row it is what the backfill would give, and
// without access there is none.
//
func TestGetMemberRole01(t *testing.T) {
	db, owner, admin := newMemberTestDB(t)
	stranger := addPerson(t, db, "stranger")

	// Business 34 has only acct_to_users.
	addBusiness(t, db, 34, admin, owner)

	_, err := db.AddUserToAccount(33, stranger.Id, RoleMember)
	st.Assert(t, err, nil)

	expect := func(accountId uint, userId uint, role string) {
		got, err := db.GetMemberRole(accountId, userId)
		st.Expect(t, err, nil)
		st.Expect(t, got, role)
	}

	expect(33, owner.Id, RoleOwner)
	expect(33, admin.Id, RoleAdmin)
	expect(33, stranger.Id, RoleMember)
	expect(34, admin.Id, RoleOwner)
	expect(34, owner.Id, RoleAdmin)
	expect(34, stranger.Id, "")
	expect(99, owner.Id, "")

	// It only reads.
	_, err = db.GetAccountMember(34, admin.Id)
	expectRefusal(t, err, 404, "not_found")

	st.Assert(t, db.ArchiveMember(33, stranger.Id), nil)
	expect(33, stranger.Id, "")

	st.Assert(t, db.New().DropTable(&AccountMember{}).Error, nil)
	_, err = db.GetMemberRole(33, owner.Id)
	st.Reject(t, err, nil)
}

//
// TestGetUsersWhoSeeBooks01 - somebody who only tracks time gets no email about a receipt.
//
func TestGetUsersWhoSeeBooks01(t *testing.T) {
	db, owner, admin := newMemberTestDB(t)
	sam, lee := addPerson(t, db, "sam"), addPerson(t, db, "lee")

	_, err := db.AddUserToAccount(33, sam.Id, RoleMember)
	st.Assert(t, err, nil)
	st.Assert(t, db.New().Create(&AcctToUsers{AccountId: 33, UserId: lee.Id}).Error, nil)

	ids := []uint{}

	for _, user := range db.GetUsersWhoSeeBooks(33) {
		ids = append(ids, user.Id)
	}

	st.Expect(t, ids, []uint{owner.Id, admin.Id, lee.Id})
	st.Expect(t, len(db.GetUsersByAccount(33)), 4)
}

//
// TestArchiveMember01 - archiving ends access to this business only, and keeps the role and the rates. A
// second time changes nothing.
//
func TestArchiveMember01(t *testing.T) {
	db, owner, admin := newMemberTestDB(t)
	addBusiness(t, db, 34, owner, admin)
	setRate(t, db, 33, admin.Id, 9000)

	st.Expect(t, db.ArchiveMember(33, admin.Id), nil)
	st.Expect(t, hasAccess(t, db, 33, admin.Id), false)
	st.Expect(t, hasAccess(t, db, 34, admin.Id), true)
	st.Expect(t, hasAccess(t, db, 33, owner.Id), true)
	first := expectMember(t, db, 33, admin.Id, RoleAdmin, 9000, true)

	st.Expect(t, db.ArchiveMember(33, admin.Id), nil)
	again := expectMember(t, db, 33, admin.Id, RoleAdmin, 9000, true)
	st.Expect(t, again.ArchivedAt.Equal(*first.ArchivedAt), true)

	_, err := db.GetUserById(admin.Id)
	st.Expect(t, err, nil)
}

//
// TestArchiveMember02 - the owner is refused, a stranger is no error, and somebody who has access without a row
// gets one.
//
func TestArchiveMember02(t *testing.T) {
	db, owner, admin := newMemberTestDB(t)
	stranger := addPerson(t, db, "stranger")
	addBusiness(t, db, 34, owner, admin)

	// In business 34 the owner has no row yet.
	for _, accountId := range []uint{33, 34} {
		expectRefusal(t, db.ArchiveMember(accountId, owner.Id), 409, "owner_required")
		st.Expect(t, hasAccess(t, db, accountId, owner.Id), true)
	}

	st.Expect(t, db.ArchiveMember(33, stranger.Id), nil)
	_, err := db.GetAccountMember(33, stranger.Id)
	expectRefusal(t, err, 404, "not_found")

	st.Expect(t, db.ArchiveMember(34, admin.Id), nil)
	expectMember(t, db, 34, admin.Id, RoleAdmin, 0, true)

	// Access that was ended without this function still leaves a row to archive.
	st.Assert(t, db.New().Exec("DELETE FROM acct_to_users WHERE account_id = 33 AND user_id = ?", admin.Id).Error, nil)
	st.Expect(t, db.ArchiveMember(33, admin.Id), nil)
	expectMember(t, db, 33, admin.Id, RoleAdmin, 0, true)
}

//
// TestArchiveMember03 - when the row cannot be written, the person keeps their access.
//
func TestArchiveMember03(t *testing.T) {
	db, _, admin := newMemberTestDB(t)
	failWrites(t, db, "UPDATE ON account_members")

	st.Reject(t, db.ArchiveMember(33, admin.Id), nil)
	st.Expect(t, hasAccess(t, db, 33, admin.Id), true)
}

//
// TestArchiveMember04 - the timer of the person stops and keeps its time, in the same transaction. Nobody else's timer and
// none of another business stops.
//
func TestArchiveMember04(t *testing.T) {
	s := newProjectTest(t)
	project := s.create(s.draft("Website"))
	sam, kim := s.person("sam"), s.person("kim")
	addBusiness(t, s.db, 35, s.owner, sam)
	began := wholeSecond(time.Now().Add(-90 * time.Minute))

	// runs stores a timer that started an hour and a half ago.
	runs := func(accountId uint, userId uint) uint {
		return s.time(project.Id, s.design.Id, func(e *TimeEntry) {
			e.AccountId, e.UserId, e.Seconds, e.TimerStartedAt = accountId, userId, 600, &began
		}).Id
	}

	timer, others := runs(33, sam.Id), []uint{runs(33, kim.Id), runs(35, sam.Id)}

	failWrites(t, s.db, "UPDATE ON account_members")
	st.Reject(t, s.db.ArchiveMember(33, sam.Id), nil)
	st.Expect(t, s.entry(timer).TimerStartedAt != nil, true)
	st.Assert(t, s.db.New().Exec("DROP TRIGGER stop").Error, nil)

	st.Expect(t, s.db.ArchiveMember(33, sam.Id), nil)
	stopped := s.entry(timer)
	st.Expect(t, stopped.TimerStartedAt == nil, true)
	st.Expect(t, stopped.Seconds >= 6000 && stopped.Seconds < 6060, true)
	st.Expect(t, stopped.EndedAt != nil, true)

	for _, id := range others {
		st.Expect(t, s.entry(id).TimerStartedAt != nil, true)
	}

	// A timer that cannot be stopped keeps the person in.
	failWrites(t, s.db, "UPDATE ON time_entries")
	st.Reject(t, s.db.ArchiveMember(33, kim.Id), nil)
	st.Expect(t, hasAccess(t, s.db, 33, kim.Id), true)
}

//
// ownerOf returns the person in accounts.owner_id.
//
func ownerOf(t *testing.T, db *DB, accountId uint) uint {
	account, err := db.GetAccountById(accountId)
	st.Expect(t, err, nil)

	return account.OwnerId
}

//
// TestTransferOwnership01 - both records change, the old owner is an admin and both keep their rates. The
// other business of the old owner stays theirs.
//
func TestTransferOwnership01(t *testing.T) {
	db, owner, admin := newMemberTestDB(t)
	addBusiness(t, db, 34, owner)
	st.Assert(t, backfillAccountMembers(db.DB), nil)
	setRate(t, db, 33, owner.Id, 12500)
	setRate(t, db, 33, admin.Id, 9000)

	st.Expect(t, db.TransferOwnership(33, admin.Id), nil)
	st.Expect(t, ownerOf(t, db, 33), admin.Id)
	expectMember(t, db, 33, owner.Id, RoleAdmin, 12500, false)
	expectMember(t, db, 33, admin.Id, RoleOwner, 9000, false)
	st.Expect(t, ownerOf(t, db, 34), owner.Id)
	expectMember(t, db, 34, owner.Id, RoleOwner, 0, false)

	// To the person who already has it changes nothing.
	st.Expect(t, db.TransferOwnership(33, admin.Id), nil)
	expectMember(t, db, 33, admin.Id, RoleOwner, 9000, false)
}

//
// TestTransferOwnership02 - a person without access and a business that does not exist are refused. When a
// write fails, nothing has changed.
//
func TestTransferOwnership02(t *testing.T) {
	db, owner, admin := newMemberTestDB(t)
	stranger, leaver := addPerson(t, db, "stranger"), addPerson(t, db, "leaver")
	_, err := db.AddUserToAccount(33, leaver.Id, RoleAdmin)
	st.Assert(t, err, nil)
	st.Assert(t, db.ArchiveMember(33, leaver.Id), nil)

	expectRefusal(t, db.TransferOwnership(33, stranger.Id), 404, "not_found")
	expectRefusal(t, db.TransferOwnership(33, leaver.Id), 404, "not_found")
	expectRefusal(t, db.TransferOwnership(99, admin.Id), 404, "not_found")

	// The last write of the three fails.
	failWrites(t, db, "UPDATE ON account_members WHEN NEW.role = 'owner'")
	st.Reject(t, db.TransferOwnership(33, admin.Id), nil)

	st.Expect(t, ownerOf(t, db, 33), owner.Id)
	expectMember(t, db, 33, owner.Id, RoleOwner, 0, false)
	expectMember(t, db, 33, admin.Id, RoleAdmin, 0, false)
}

//
// TestGetOwnerRate01 - the rate of the owner and of nobody else. A business without an owner row has none.
//
func TestGetOwnerRate01(t *testing.T) {
	db, owner, admin := newMemberTestDB(t)
	setRate(t, db, 33, admin.Id, 9000)

	expect := func(accountId uint, rate int64) {
		found, err := db.GetOwnerRate(accountId)
		st.Expect(t, err, nil)
		st.Expect(t, found, rate)
	}

	expect(33, 0)
	setRate(t, db, 33, owner.Id, 11000)
	expect(33, 11000)
	expect(34, 0)
}

/* End File */
