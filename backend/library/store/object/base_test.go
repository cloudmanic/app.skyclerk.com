//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package object

import (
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

/* End File */
