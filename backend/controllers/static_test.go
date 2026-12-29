//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/nbio/st"
)

// newStaticTestRouter builds a router that serves a small web app and admin app from temp folders,
// with one API route in front, the way the real router is laid out.
func newStaticTestRouter(t *testing.T) *gin.Engine {
	frontend := t.TempDir()
	centcom := t.TempDir()

	// Write the files a build of each app would hold.
	files := map[string]string{
		filepath.Join(frontend, "index.html"):            "<html>web app</html>",
		filepath.Join(frontend, "favicon.ico"):           "icon",
		filepath.Join(frontend, "assets", "app-abc1.js"): "console.log('app')",
		filepath.Join(centcom, "index.html"):             "<html>admin app</html>",
	}
	for name, body := range files {
		if err := os.MkdirAll(filepath.Dir(name), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(name, []byte(body), 0644); err != nil {
			t.Fatal(err)
		}
	}

	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.GET("/api/v3/ping", func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"status": "ok"}) })
	registerStatic(r, frontend, centcom)
	return r
}

// staticTestGet sends one GET through the router and returns what came back.
func staticTestGet(r *gin.Engine, target string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, target, nil))
	return w
}

// TestRegisterStaticServesPage01 - the root address answers with the web app's page, checked on every visit.
func TestRegisterStaticServesPage01(t *testing.T) {
	w := staticTestGet(newStaticTestRouter(t), "/")

	st.Expect(t, w.Code, http.StatusOK)
	st.Expect(t, strings.Contains(w.Body.String(), "web app"), true)
	st.Expect(t, w.Header().Get("Cache-Control"), "no-cache")
}

// TestRegisterStaticDeepLink01 - an address only the web app knows answers with the page, so a reload
// or a link from an email lands in the app.
func TestRegisterStaticDeepLink01(t *testing.T) {
	r := newStaticTestRouter(t)

	for _, target := range []string{"/ledger/912", "/reset-password?hash=abc", "/register/?email=a@example.com&token=t", "/settings/billing"} {
		w := staticTestGet(r, target)
		st.Expect(t, w.Code, http.StatusOK)
		st.Expect(t, strings.Contains(w.Body.String(), "web app"), true)
		st.Expect(t, w.Header().Get("Cache-Control"), "no-cache")
	}
}

// TestRegisterStaticHashedAsset01 - a hashed asset is served and may be kept for a year.
func TestRegisterStaticHashedAsset01(t *testing.T) {
	w := staticTestGet(newStaticTestRouter(t), "/assets/app-abc1.js")

	st.Expect(t, w.Code, http.StatusOK)
	st.Expect(t, w.Body.String(), "console.log('app')")
	st.Expect(t, w.Header().Get("Cache-Control"), "public, max-age=31536000, immutable")
}

// TestRegisterStaticMissingAsset01 - an asset that is gone answers 404, never the page, and is not kept.
func TestRegisterStaticMissingAsset01(t *testing.T) {
	r := newStaticTestRouter(t)

	for _, target := range []string{"/assets/app-old9.js", "/assets/", "/assets/../assets/nope.css"} {
		w := staticTestGet(r, target)
		st.Expect(t, w.Code, http.StatusNotFound)
		st.Expect(t, strings.Contains(w.Body.String(), "web app"), false)
		st.Expect(t, w.Header().Get("Cache-Control"), "no-store")
	}
}

// TestRegisterStaticNoTraversal01 - an asset address cannot climb out of the web app's folder.
func TestRegisterStaticNoTraversal01(t *testing.T) {
	w := staticTestGet(newStaticTestRouter(t), "/assets/../../etc/passwd")

	st.Expect(t, strings.Contains(w.Body.String(), "root:"), false)
}

// TestRegisterStaticOtherFile01 - a file without a hash in its name is checked with the server each time.
func TestRegisterStaticOtherFile01(t *testing.T) {
	w := staticTestGet(newStaticTestRouter(t), "/favicon.ico")

	st.Expect(t, w.Code, http.StatusOK)
	st.Expect(t, w.Body.String(), "icon")
	st.Expect(t, w.Header().Get("Cache-Control"), "no-cache")
}

// TestRegisterStaticCentcom01 - the admin app is served under its own address with default caching.
func TestRegisterStaticCentcom01(t *testing.T) {
	w := staticTestGet(newStaticTestRouter(t), "/centcom/")

	st.Expect(t, w.Code, http.StatusOK)
	st.Expect(t, strings.Contains(w.Body.String(), "admin app"), true)
	st.Expect(t, w.Header().Get("Cache-Control"), "")
}

// TestRegisterStaticLeavesApiAlone01 - a route registered before the static files keeps its own headers.
func TestRegisterStaticLeavesApiAlone01(t *testing.T) {
	w := staticTestGet(newStaticTestRouter(t), "/api/v3/ping")

	st.Expect(t, w.Code, http.StatusOK)
	st.Expect(t, w.Header().Get("Cache-Control"), "")
}

// TestStaticDir01 - the image's folder is used unless the environment names another one.
func TestStaticDir01(t *testing.T) {
	t.Setenv("FRONTEND_DIR", "")
	st.Expect(t, staticDir("FRONTEND_DIR", "/app/frontend"), "/app/frontend")

	t.Setenv("FRONTEND_DIR", "  /tmp/build  ")
	st.Expect(t, staticDir("FRONTEND_DIR", "/app/frontend"), "/tmp/build")
}

/* End File */
