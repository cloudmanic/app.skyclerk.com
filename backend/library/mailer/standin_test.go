//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package mailer

import (
	"testing"

	"github.com/nbio/st"

	"app.skyclerk.com/backend/library/email"
)

//
// TestUseStandIn01 - the stand-in is gone after the test that asked for it, and it refuses what it does not have.
//
func TestUseStandIn01(t *testing.T) {
	t.Run("inside", func(t *testing.T) {
		mail := UseStandIn(t)

		_, err := downloadObject("accounts/33/email/a/missing.pdf")
		st.Expect(t, err != nil, true)
		st.Expect(t, uploadObject("/no/such/file.pdf", "accounts/33/email/a/file.pdf") != nil, true)

		_, err = sendMessage(email.Message{Attachments: []string{"/no/such/file.pdf"}})
		st.Expect(t, err != nil, true)

		result, err := sendMessage(email.Message{Subject: "Hello"})
		st.Expect(t, err, nil)
		st.Expect(t, result.ProviderMessageID, "provider-1")
		st.Expect(t, len(mail.Sent()), 1)
		st.Expect(t, len(mail.Objects()), 0)

		mail.Block("ben@acme.example")
		result, err = sendMessage(email.Message{To: []string{"ana@acme.example"}, CC: []string{"ben@acme.example"}})
		st.Expect(t, err, nil)
		st.Expect(t, result, email.Result{ProviderMessageID: "provider-2", Blocked: []string{"ben@acme.example"}})

		_, err = sendMessage(email.Message{To: []string{"ben@acme.example"}})
		st.Expect(t, email.IsPermanent(err), true)
		st.Expect(t, len(mail.Sent()), 2)
	})

	// The real one sends nothing in a test, and so it gives no id.
	result, err := sendMessage(email.Message{Subject: "Hello"})
	st.Expect(t, err, nil)
	st.Expect(t, result.ProviderMessageID, "")
}

/* End File */
