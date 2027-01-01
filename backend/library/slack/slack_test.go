//
// Date: 9/4/2017
// Author(s): Spicer Matthews (spicer@options.cafe)
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package slack

import (
	"os"
	"testing"

	"github.com/nbio/st"
	"gopkg.in/h2non/gock.v1"
)

//
// Test - Notify
//
func TestNotify(t *testing.T) {
	// Tests should not load .env file - use environment variables or defaults

	if len(os.Getenv("SLACK_HOOK")) > 0 {

		// Flush pending mocks after test execution
		defer gock.Off()

		// Setup mock request.
		gock.New(os.Getenv("SLACK_HOOK")).
			Reply(200).
			BodyString("ok")

		// Run a test webhook to slack.
		res, err := Notify("#events", "Test from unit testing")

		if err != nil {
			panic(err)
		}

		// Verify the data was return as expected
		st.Expect(t, res, "ok")

		// Verify that we don't have pending mocks
		st.Expect(t, gock.IsDone(), true)

	}

}

//
// TestNotify02 - an error from Slack, or an address that cannot be one, comes back as an error. Callers send notes
// in a goroutine of their own, where a panic would stop the server.
//
func TestNotify02(t *testing.T) {
	t.Setenv("SLACK_HOOK", "https://hooks.slack.test/services/1")
	defer gock.Off()

	gock.New("https://hooks.slack.test").Post("/services/1").Reply(500).BodyString("no")

	res, err := Notify("#events", "Test from unit testing")
	st.Expect(t, res, "")
	st.Expect(t, err != nil, true)
	st.Expect(t, gock.IsDone(), true)

	t.Setenv("SLACK_HOOK", "://not an address")

	res, err = Notify("#events", "Test from unit testing")
	st.Expect(t, res, "")
	st.Expect(t, err != nil, true)
}

/* End File */
