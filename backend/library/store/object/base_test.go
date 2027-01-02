//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package object

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/nbio/st"
)

// TestUseTLS01 - the object store is reached over HTTPS unless the setting says otherwise.
func TestUseTLS01(t *testing.T) {
	t.Setenv("OBJECT_INSECURE", "")
	st.Expect(t, useTLS(), true)

	t.Setenv("OBJECT_INSECURE", "false")
	st.Expect(t, useTLS(), true)

	t.Setenv("OBJECT_INSECURE", "true")
	st.Expect(t, useTLS(), false)
}

// TestNewClient01 - a client is built from the OBJECT_* settings for both kinds of store.
func TestNewClient01(t *testing.T) {
	t.Setenv("OBJECT_ENDPOINT", "127.0.0.1:9000")
	t.Setenv("OBJECT_ACCESS_KEY_ID", "key")
	t.Setenv("OBJECT_SECRET_ACCESS_KEY", "secret")

	t.Setenv("OBJECT_INSECURE", "true")
	client, err := newClient()
	st.Expect(t, err, nil)
	st.Expect(t, client != nil, true)

	t.Setenv("OBJECT_INSECURE", "")
	client, err = newClient()
	st.Expect(t, err, nil)
	st.Expect(t, client != nil, true)
}

//
// TestDownloadObject01 - a file arrives whole or not at all. After an error there is no half file left, because
// the caller gets no path to remove.
//
func TestDownloadObject01(t *testing.T) {
	// Longer than what the copy reads at once, and not a multiple of it.
	content := strings.Repeat("invoice ", 10000) + "end"

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, asked := r.URL.Query()["location"]; asked {
			fmt.Fprint(w, `<LocationConstraint xmlns="http://s3.amazonaws.com/doc/2006-03-01/">us-east-1</LocationConstraint>`)
			return
		}

		w.Header().Set("Last-Modified", "Tue, 02 Mar 2027 17:00:00 GMT")
		w.Header().Set("ETag", `"1"`)

		size := len(content)

		// The connection ends before the last byte.
		if strings.HasSuffix(r.URL.Path, "broken.pdf") {
			size++
		}

		// A store that does not say how long the file is cannot be checked.
		if !strings.HasSuffix(r.URL.Path, "unknown.pdf") {
			w.Header().Set("Content-Length", strconv.Itoa(size))
		}

		fmt.Fprint(w, content)
	}))
	defer server.Close()

	cache := t.TempDir()
	t.Setenv("CACHE_DIR", cache)
	t.Setenv("OBJECT_ENDPOINT", strings.TrimPrefix(server.URL, "http://"))
	t.Setenv("OBJECT_ACCESS_KEY_ID", "key")
	t.Setenv("OBJECT_SECRET_ACCESS_KEY", "secret")
	t.Setenv("OBJECT_BUCKET", "bucket")
	t.Setenv("OBJECT_INSECURE", "true")

	for _, name := range []string{"whole.pdf", "unknown.pdf"} {
		path, err := DownloadObject("accounts/33/email/a/" + name)
		st.Assert(t, err, nil)
		st.Expect(t, path, filepath.Join(cache, "object-store/accounts/33/email/a", name))

		stored, err := os.ReadFile(path)
		st.Expect(t, err, nil)
		st.Expect(t, string(stored) == content, true)
	}

	path, err := DownloadObject("accounts/33/email/b/broken.pdf")
	st.Assert(t, err != nil, true)
	st.Expect(t, err.Error(), "the download stopped after 80003 of 80004 bytes")
	st.Expect(t, path, "")

	_, err = os.Stat(filepath.Join(cache, "object-store/accounts/33/email/b/broken.pdf"))
	st.Expect(t, os.IsNotExist(err), true)
}

/* End File */
