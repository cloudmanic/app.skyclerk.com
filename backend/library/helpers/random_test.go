//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package helpers

import (
	"strings"
	"testing"

	"github.com/nbio/st"
)

// TestGenerateRandomString01 checks the length and that only letters and digits come back,
// because these strings go into URLs and headers without escaping.
func TestGenerateRandomString01(t *testing.T) {
	const letters = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

	s, err := GenerateRandomString(50)

	st.Expect(t, err, nil)
	st.Expect(t, len(s), 50)

	for _, c := range s {
		st.Expect(t, strings.ContainsRune(letters, c), true)
	}
}

// TestGenerateRandomString02 checks that many strings made in a row are all different.
// Strings made in the same instant must not repeat, since each one is a token.
func TestGenerateRandomString02(t *testing.T) {
	seen := map[string]bool{}

	for i := 0; i < 10000; i++ {
		s, err := GenerateRandomString(32)

		st.Expect(t, err, nil)
		st.Expect(t, seen[s], false)

		seen[s] = true
	}
}

// TestGenerateRandomBytes01 checks that the number of bytes asked for comes back.
func TestGenerateRandomBytes01(t *testing.T) {
	b, err := GenerateRandomBytes(64)

	st.Expect(t, err, nil)
	st.Expect(t, len(b), 64)
}

// TestRandStr01 checks the shortcut returns a string of the length asked for.
func TestRandStr01(t *testing.T) {
	st.Expect(t, len(RandStr(16)), 16)
}

/* End File */
