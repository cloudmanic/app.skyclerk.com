//
// Date: 2026-09-09
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/nbio/st"
)

// turnstileTestTransport adapts a function into an isolated HTTP transport.
type turnstileTestTransport func(*http.Request) (*http.Response, error)

// RoundTrip invokes the fake verifier without changing the global HTTP transport.
func (transport turnstileTestTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	return transport(request)
}

// mockTurnstileResponse validates outgoing form fields and supplies a deterministic
// response or network error. The previous client is restored after each test.
func mockTurnstileResponse(t *testing.T, status int, body string) *int {
	previous := turnstileClient
	calls := 0
	// Restore the production client even when an assertion fails.
	t.Cleanup(func() { turnstileClient = previous })
	// Keep all verification traffic in-process and assert the endpoint and payload.
	turnstileClient = &http.Client{Transport: turnstileTestTransport(func(request *http.Request) (*http.Response, error) {
		calls++
		st.Expect(t, request.URL.String(), "https://challenges.cloudflare.com/turnstile/v0/siteverify")
		st.Expect(t, request.Method, http.MethodPost)
		st.Expect(t, request.Header.Get("Content-Type"), "application/x-www-form-urlencoded")
		// Decode the POST fields to ensure neither secret nor token is omitted.
		if err := request.ParseForm(); err != nil {
			t.Fatal(err)
		}
		st.Expect(t, request.PostForm.Get("secret"), "test-secret")
		st.Expect(t, request.PostForm.Get("response"), "test-token")
		if status == -1 {
			return nil, errors.New("verification unavailable")
		}
		if status == 0 {
			t.Fatal("unexpected verification request")
		}
		return &http.Response{StatusCode: status, Header: make(http.Header), Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	return &calls
}

// TestVerifyTurnstileTestToken01 - with a test token set, only that exact token passes and Cloudflare is not asked.
func TestVerifyTurnstileTestToken01(t *testing.T) {
	t.Setenv("TURNSTILE_SECRET_KEY", "")
	t.Setenv("TURNSTILE_TEST_TOKEN", "preview-token")
	calls := mockTurnstileResponse(t, 0, "")
	request, _ := http.NewRequest(http.MethodPost, "/register", nil)

	st.Expect(t, verifyTurnstile(request, "preview-token", "register", "example.com"), true)
	st.Expect(t, verifyTurnstile(request, "preview-token-and-more", "register", "example.com"), false)
	st.Expect(t, verifyTurnstile(request, "other", "register", "example.com"), false)
	st.Expect(t, verifyTurnstile(request, "", "register", "example.com"), false)
	st.Expect(t, *calls, 0)
}

// TestVerifyTurnstileTestToken02 - without a test token the real check runs, so the test token value means nothing.
func TestVerifyTurnstileTestToken02(t *testing.T) {
	t.Setenv("TURNSTILE_SECRET_KEY", "test-secret")
	t.Setenv("TURNSTILE_TEST_TOKEN", "")
	calls := mockTurnstileResponse(t, http.StatusOK, `{"success":false}`)
	request, _ := http.NewRequest(http.MethodPost, "/register", nil)

	st.Expect(t, verifyTurnstile(request, "test-token", "register", "example.com"), false)
	st.Expect(t, *calls, 1)
}

/* End File */
