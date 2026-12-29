//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/gin-contrib/static"
	"github.com/gin-gonic/gin"
)

// frontendDir and centcomDir are where the image holds the built web app and the built admin app.
const (
	frontendDir = "/app/frontend"
	centcomDir  = "/app/centcom"
)

// staticDir returns the folder an app is served from. The image's folder is the default; the named
// environment variable points the server at a build somewhere else, such as on a developer's computer.
func staticDir(envName string, fallback string) string {
	if dir := strings.TrimSpace(os.Getenv(envName)); dir != "" {
		return dir
	}
	return fallback
}

// frontendAssetsDir is the folder of the web app whose file names carry a hash of their content.
const frontendAssetsDir = "/assets"

// registerStatic serves the web app and the admin app for every request that no API route took.
// Any other address answers with the web app's page, because the web app does its own routing.
func registerStatic(r *gin.Engine, frontend string, centcom string) {
	r.Use(frontendCacheControl(frontend))
	r.Use(static.Serve("/", static.LocalFile(frontend, false)))
	r.Use(static.Serve("/centcom", static.LocalFile(centcom, true)))
	r.Use(static.Serve("/centcom/accounts", static.LocalFile(centcom, true)))
	r.Use(static.Serve("/centcom/snapclerk", static.LocalFile(centcom, true)))
	r.NoRoute(func(c *gin.Context) { c.File(filepath.Join(frontend, "index.html")) })
}

// frontendCacheControl tells browsers how long to keep each file of the web app.
// A hashed asset never changes, so it is kept for a year. The page that names the assets is checked
// with the server on every visit, so a deploy reaches people at once. A hashed asset that is gone
// answers 404 and not the page: a browser must not run HTML as a script or keep it as one.
func frontendCacheControl(frontend string) gin.HandlerFunc {
	return func(c *gin.Context) {
		urlPath := path.Clean("/" + c.Request.URL.Path)

		// The admin app keeps the browser's default caching.
		if urlPath == "/centcom" || strings.HasPrefix(urlPath, "/centcom/") {
			c.Next()
			return
		}

		if urlPath == frontendAssetsDir || strings.HasPrefix(urlPath, frontendAssetsDir+"/") {
			info, err := os.Stat(filepath.Join(frontend, filepath.FromSlash(urlPath)))
			if err != nil || info.IsDir() {
				c.Header("Cache-Control", "no-store")
				c.AbortWithStatus(http.StatusNotFound)
				return
			}
			c.Header("Cache-Control", "public, max-age=31536000, immutable")
			c.Next()
			return
		}

		c.Header("Cache-Control", "no-cache")
		c.Next()
	}
}

/* End File */
