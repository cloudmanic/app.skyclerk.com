//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package sendy

import (
	"errors"
	"testing"

	"github.com/nbio/st"
	gock "gopkg.in/h2non/gock.v1"
)

// TestSubscribe01 - a newsletter server that is away, or that fails, does not crash ours.
func TestSubscribe01(t *testing.T) {
	defer gock.Off()

	gock.New("https://sendy.cloudmanic.com").Post("/").Times(2).ReplyError(errors.New("connection refused"))
	Subscribe("subscribers", "jane@example.com", "Jane", "Wells", "", "Yes")
	st.Expect(t, gock.IsDone(), true)

	gock.New("https://sendy.cloudmanic.com").Post("/").Times(2).Reply(500)
	Subscribe("subscribers", "jane@example.com", "Jane", "Wells", "", "Yes")
	st.Expect(t, gock.IsDone(), true)
}

// TestSubscribe02 - someone who left the list is taken off again after the update.
func TestSubscribe02(t *testing.T) {
	defer gock.Off()

	gock.New("https://sendy.cloudmanic.com").Post("/api/subscribers/subscription-status.php").Reply(200).BodyString("Unsubscribed")
	gock.New("https://sendy.cloudmanic.com").Post("/subscribe").Reply(200)
	gock.New("https://sendy.cloudmanic.com").Post("/unsubscribe").Reply(200)
	Subscribe("subscribers", "jane@example.com", "Jane", "Wells", "", "Yes")
	st.Expect(t, gock.IsDone(), true)
}
