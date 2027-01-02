//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/test"
	"app.skyclerk.com/backend/models"
)

const (
	forbiddenReply = `{"code":"forbidden","error":"Only an owner or an admin can do this."}`
	ownerOnlyReply = `{"error":"You must be the account owner."}`
)

// openRoutes are the routes that every role may call. Some check for the owner themselves.
var openRoutes = []string{
	"GET /ping",
	"GET /account",
	"PUT /account",
	"PUT /account/star",
	"POST /account/clear",
	"POST /account/delete",
	"PUT /account/subscription",
	"POST /account/stripe-token",
	"POST /account/apple-in-app",
	"GET /business-profile",
	"PUT /me",
	"POST /me/change-password",
	"GET /members",
	"GET /timer-picker",
	"GET /time-entries",
	"GET /time-entries/:id",
	"POST /time-entries",
	"PUT /time-entries/:id",
	"DELETE /time-entries/:id",
	"GET /time-totals",
	"GET /timer",
	"POST /timer/start",
	"POST /timer/stop",
	"POST /timer/confirm",
	"POST /time-entries/:id/resume",
	"GET /time-bootstrap",
	"GET /time-settings",
}

// adminRoutes are the routes that answer 403 to a member.
var adminRoutes = []string{
	"POST /account/new",
	"GET /account/billing",
	"GET /account/billing-history",
	"PUT /business-profile",
	"POST /business-profile/time-zone",
	"POST /business-profile/logo",
	"DELETE /business-profile/logo",
	"PUT /time-settings",
	"GET /users",
	"GET /users/invite",
	"POST /users/invite",
	"DELETE /users/:id",
	"DELETE /user-invite/:id",
	"PUT /members/:id",
	"POST /members/:id/reprice",
	"GET /ledger",
	"GET /ledger/:id",
	"GET /ledger-summary",
	"GET /ledger-pl-summary",
	"POST /ledger",
	"PUT /ledger/:id",
	"DELETE /ledger/:id",
	"GET /labels",
	"GET /labels/:id",
	"POST /labels",
	"PUT /labels/:id",
	"DELETE /labels/:id",
	"GET /categories",
	"GET /categories/:id",
	"POST /categories",
	"PUT /categories/:id",
	"DELETE /categories/:id",
	"GET /contacts",
	"GET /contacts/:id",
	"POST /contacts",
	"PUT /contacts/:id",
	"DELETE /contacts/:id",
	"POST /contacts/:id/archive",
	"POST /contacts/:id/restore",
	"GET /contacts/:id/people",
	"POST /contacts/:id/people",
	"PUT /client-people/:id",
	"DELETE /client-people/:id",
	"GET /invoices",
	"GET /invoices/:id",
	"POST /invoices",
	"PUT /invoices/:id",
	"DELETE /invoices/:id",
	"POST /invoices/:id/mark-sent",
	"POST /invoices/:id/mark-draft",
	"POST /invoices/:id/write-off",
	"POST /invoices/:id/reopen",
	"POST /invoices/:id/duplicate",
	"GET /invoice-summary",
	"GET /invoice-settings",
	"PUT /invoice-settings",
	"GET /tasks",
	"GET /tasks/:id",
	"POST /tasks",
	"PUT /tasks/:id",
	"DELETE /tasks/:id",
	"POST /tasks/:id/archive",
	"POST /tasks/:id/restore",
	"POST /tasks/:id/add-to-projects",
	"GET /projects",
	"GET /projects/:id",
	"POST /projects",
	"PUT /projects/:id",
	"DELETE /projects/:id",
	"PUT /projects/:id/tasks",
	"PUT /projects/:id/members",
	"POST /projects/:id/archive",
	"POST /projects/:id/restore",
	"POST /projects/:id/duplicate",
	"POST /projects/:id/reprice",
	"POST /files",
	"GET /snapclerk",
	"GET /snapclerk/usage",
	"POST /snapclerk",
	"POST /snapclerk/add-by-file-id",
	"GET /activities",
	"GET /reports/pnl",
	"GET /reports/pnl-label",
	"GET /reports/pnl-category",
	"GET /reports/income-by-contact",
	"GET /reports/expenses-by-contact",
	"GET /reports/pnl-current-year",
	"GET /reports/income-statement",
	"GET /stripe/authorize",
}

// roleTest is business 33 with an owner, an admin and a member, behind the real routes and the real sign-in.
type roleTest struct {
	t      *testing.T
	db     *models.DB
	router *gin.Engine
	app    models.Application
	tokens map[uint]string
	api    *Controller

	owner  models.User
	admin  models.User
	member models.User
}

//
// newRoleTest stores the business and its three people.
//
func newRoleTest(t *testing.T) *roleTest {
	t.Setenv("FRONTEND_DIR", t.TempDir())

	db, dbName, _ := models.NewTestDB("")
	t.Cleanup(func() { models.TestingTearDown(db, dbName) })

	s := &roleTest{t: t, db: db, app: test.GetRandomApplication(), tokens: map[uint]string{}}
	db.Save(&s.app)

	billing := test.GetRandomBilling(5, 33)
	billing.StripeCustomer = ""
	db.Save(&billing)

	s.owner = s.login("Olive", "Owner", "olive@hilltopstudio.example")
	s.business(33, s.owner)

	s.admin = s.login("Adam", "Admin", "adam@hilltopstudio.example")
	s.member = s.login("Mia", "Member", "mia@hilltopstudio.example")
	s.join(33, s.admin, models.RoleAdmin)
	s.join(33, s.member, models.RoleMember)

	s.api = &Controller{}
	s.api.SetDB(db)

	gin.SetMode("release")
	gin.DisableConsoleColor()

	s.router = gin.New()
	s.router.Use(s.api.ParamValidateMiddleware())
	s.api.DoRoutes(s.router)

	return s
}

//
// login stores a person who can sign in, and their access token.
//
func (s *roleTest) login(first string, last string, email string) models.User {
	user := test.GetRandomUser(33)
	user.FirstName, user.LastName, user.Email = first, last, email
	st.Assert(s.t, s.db.New().Create(&user).Error, nil)

	session, err := s.db.CreateSession(user.Id, s.app.Id, "Test UserAgent", "1.2.3.4")
	st.Assert(s.t, err, nil)
	s.tokens[user.Id] = session.AccessToken

	return user
}

//
// business stores a business and lets its owner in.
//
func (s *roleTest) business(id int64, owner models.User) {
	account := test.GetRandomAccount(id)
	account.OwnerId = owner.Id
	account.BillingId = 5
	st.Assert(s.t, s.db.New().Create(&account).Error, nil)
	s.join(uint(id), owner, models.RoleOwner)
}

//
// join lets a person into a business and returns their row.
//
func (s *roleTest) join(accountId uint, user models.User, role string) models.AccountMember {
	member, err := s.db.AddUserToAccount(accountId, user.Id, role)
	st.Assert(s.t, err, nil)

	return member
}

//
// call sends a request of a signed-in person. The path comes after /api/v3.
//
func (s *roleTest) call(user models.User, method string, path string, body string) *httptest.ResponseRecorder {
	req, _ := http.NewRequest(method, "/api/v3"+path, strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+s.tokens[user.Id])
	w := httptest.NewRecorder()
	s.router.ServeHTTP(w, req)

	return w
}

//
// callRoute calls a route from the lists above, with an id that no row has and a body without fields.
//
func (s *roleTest) callRoute(user models.User, route string) *httptest.ResponseRecorder {
	parts := strings.SplitN(route, " ", 2)

	return s.call(user, parts[0], "/33"+strings.Replace(parts[1], ":id", "999999", 1), "{}")
}

//
// TestRoutes01 - a member gets 403 on every route for an owner or an admin, and nobody else does.
//
func TestRoutes01(t *testing.T) {
	s := newRoleTest(t)

	for _, route := range adminRoutes {
		w := s.callRoute(s.member, route)

		if w.Code != 403 || w.Body.String() != forbiddenReply {
			t.Errorf("%s answers %d to a member: %s", route, w.Code, w.Body.String())
		}

		for _, user := range []models.User{s.admin, s.owner} {
			if w := s.callRoute(user, route); w.Code == 401 || w.Code == 403 || w.Code >= 500 {
				t.Errorf("%s answers %d to %s: %s", route, w.Code, user.FirstName, w.Body.String())
			}
		}
	}

	for _, route := range openRoutes {
		for _, user := range []models.User{s.member, s.admin} {
			if w := s.callRoute(user, route); w.Code == 401 || w.Code == 403 || w.Code >= 500 {
				t.Errorf("%s answers %d to %s: %s", route, w.Code, user.FirstName, w.Body.String())
			}
		}
	}
}

//
// TestRoutes02 - every route of a business is in one of the two lists, so that a new one cannot be open to a
// member by accident.
//
func TestRoutes02(t *testing.T) {
	s := newRoleTest(t)
	listed := map[string]int{}

	for _, route := range append(append([]string{}, openRoutes...), adminRoutes...) {
		listed[route]++
	}

	for _, route := range s.router.Routes() {
		if !strings.HasPrefix(route.Path, "/api/v3/:account/") {
			continue
		}

		name := route.Method + " " + strings.TrimPrefix(route.Path, "/api/v3/:account")

		if listed[name] != 1 {
			t.Errorf("%s must be in openRoutes or in adminRoutes, and is there %d times", name, listed[name])
		}

		delete(listed, name)
	}

	for name := range listed {
		t.Errorf("%s is listed, but it is not a route", name)
	}
}

//
// TestRoutes03 - the calls that check for the owner themselves keep the reply that the apps know.
//
func TestRoutes03(t *testing.T) {
	s := newRoleTest(t)

	for _, route := range []string{"POST /account/delete", "POST /account/clear", "PUT /account", "PUT /account/subscription", "POST /account/stripe-token", "POST /account/apple-in-app"} {
		for _, user := range []models.User{s.admin, s.member} {
			w := s.callRoute(user, route)
			st.Expect(t, w.Code, 400)
			st.Expect(t, w.Body.String(), ownerOnlyReply)
		}
	}
}

//
// TestRequireRole01 - each role may do what the roles below it may do. Somebody without a role may do nothing.
//
func TestRequireRole01(t *testing.T) {
	s := newRoleTest(t)
	c := &Controller{}
	c.SetDB(s.db)
	stranger := s.login("Sue", "Stranger", "sue@example.com")

	try := func(userId uint, role string) *httptest.ResponseRecorder {
		r := gin.New()
		r.Use(func(g *gin.Context) {
			g.Set("accountId", 33)
			g.Set("userId", int(userId))
		}, c.RoleMiddleware(role))
		r.GET("/", func(g *gin.Context) { g.String(200, c.memberRole(g)) })

		w := httptest.NewRecorder()
		req, _ := http.NewRequest("GET", "/", nil)
		r.ServeHTTP(w, req)

		return w
	}

	const ownerReply = `{"code":"forbidden","error":"Only the owner can do this."}`
	const memberReply = `{"code":"forbidden","error":"Only somebody in this business can do this."}`

	for _, row := range []struct {
		userId uint
		needed string
		status int
		body   string
	}{
		{s.owner.Id, models.RoleOwner, 200, "owner"},
		{s.owner.Id, models.RoleAdmin, 200, "owner"},
		{s.owner.Id, models.RoleMember, 200, "owner"},
		{s.admin.Id, models.RoleOwner, 403, ownerReply},
		{s.admin.Id, models.RoleAdmin, 200, "admin"},
		{s.admin.Id, models.RoleMember, 200, "admin"},
		{s.member.Id, models.RoleOwner, 403, ownerReply},
		{s.member.Id, models.RoleAdmin, 403, forbiddenReply},
		{s.member.Id, models.RoleMember, 200, "member"},
		{stranger.Id, models.RoleMember, 403, memberReply},
		{s.owner.Id, "boss", 403, forbiddenReply},
	} {
		w := try(row.userId, row.needed)
		st.Expect(t, w.Code, row.status)
		st.Expect(t, w.Body.String(), row.body)
	}

	// A fault of the database is not a refusal.
	st.Assert(t, s.db.New().DropTable(&models.AccountMember{}).Error, nil)
	st.Expect(t, try(s.owner.Id, models.RoleAdmin).Code, 500)
}

//
// TestMemberRole01 - the role is looked up once per request, and is blank when it cannot be read.
//
func TestMemberRole01(t *testing.T) {
	s := newRoleTest(t)
	c := &Controller{}
	c.SetDB(s.db)

	request := func(userId uint) *gin.Context {
		g, _ := gin.CreateTestContext(httptest.NewRecorder())
		g.Set("accountId", 33)
		g.Set("userId", int(userId))

		return g
	}

	g := request(s.admin.Id)
	st.Expect(t, c.memberRole(g), models.RoleAdmin)
	st.Expect(t, g.GetString("memberRole"), models.RoleAdmin)

	st.Assert(t, s.db.New().DropTable(&models.AccountMember{}).Error, nil)
	st.Expect(t, c.memberRole(g), models.RoleAdmin)
	st.Expect(t, c.memberRole(request(s.admin.Id)), "")
}

/* End File */
