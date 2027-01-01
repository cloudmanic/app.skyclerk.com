//
// Date: 2019-09-13
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2019 Cloudmanic Labs, LLC. All rights reserved.
//

package controllers

import (
	"encoding/json"
	"net/http"
	"os"
	"time"

	"github.com/gin-gonic/gin"

	"app.skyclerk.com/backend/library/helpers"
	"app.skyclerk.com/backend/library/realip"
	"app.skyclerk.com/backend/models"
	"app.skyclerk.com/backend/services"
)

const registerStandardErrorMsg = "Something went wrong while logging into your account. Please try again or contact help@skyclerk.com. Sorry for the trouble."

// DoRegister a new account.
func (t *Controller) DoRegister(c *gin.Context) {
	// Set response
	if os.Getenv("APP_ENV") == "local" {
		c.Writer.Header().Set("Access-Control-Allow-Origin", "*")
	}

	// Decode json passed in
	decoder := json.NewDecoder(c.Request.Body)

	type RegisterPost struct {
		First          string `json:"first"`
		Last           string `json:"last"`
		Email          string `json:"email"`
		Company        string `json:"company"`
		Password       string `json:"password"`
		ClientId       string `json:"client_id"`
		Token          string `json:"token"`
		TurnstileToken string `json:"turnstile_token"`
	}

	var post RegisterPost

	err := decoder.Decode(&post)

	if err != nil {
		services.Info(err)
		c.JSON(http.StatusBadRequest, gin.H{"error": registerStandardErrorMsg})
		return
	}

	defer c.Request.Body.Close()

	// Validate client id
	app, err := t.db.ValidateClientIdGrantType(post.ClientId, "password")

	if err != nil {
		services.InfoMsg("Register: Invalid client_id")
		c.JSON(http.StatusBadRequest, gin.H{"error": registerStandardErrorMsg})
		return
	}

	// Validate user.
	if err := t.db.ValidateCreateUser(post.First, post.Last, post.Email, false); err != nil {
		// Respond with error
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	// Make sure the password is at least 6 chars long
	if err := t.db.ValidatePassword(post.Password); err != nil {
		// Respond with error
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	// Validate invite token
	invite := models.Invite{}

	if len(post.Token) > 0 {
		t.db.New().Where("token = ? AND expires_at > ?", post.Token, time.Now()).First(&invite)

		if invite.Id == 0 {
			// Respond with error
			c.JSON(http.StatusBadRequest, gin.H{"error": "Your invite token is not found."})
			return
		}

		// Get the account (this is more or less making sure the account is still there)
		_, err := t.db.GetAccountById(invite.AccountId)

		if err != nil {
			// Respond with error
			c.JSON(http.StatusBadRequest, gin.H{"error": "Your invite token is not found. Unknown account."})
			return
		}
	}

	// Verify the single-use challenge before creating users, accounts, or sessions.
	if !verifyTurnstile(c.Request, post.TurnstileToken, "register", os.Getenv("SITE_DOMAIN")) {
		// Return a recoverable error without exposing the secret or challenge token.
		c.JSON(http.StatusBadRequest, gin.H{"error": "Please complete the security check and try again."})
		return
	}

	// Install new user.
	user, err := t.db.CreateUser(post.First, post.Last, post.Email, post.Password, app.Id, c.Request.UserAgent(), realip.RealIP(c.Request))

	if err != nil {
		services.Info(err)

		// Respond with error
		c.JSON(http.StatusBadRequest, gin.H{"error": registerStandardErrorMsg})
		return
	}

	// Figure out name.
	name := post.First + "'s Skyclerk"
	if len(post.Company) > 0 {
		name = post.Company
	}

	// Setup the account
	var acct models.Account

	// Add the account entry
	if len(post.Token) == 0 {
		acct = models.Account{
			OwnerId:      user.Id,
			Name:         name,
			LastActivity: time.Now(),
		}

		if err := t.createAccount(&acct); err != nil {
			services.Critical(err)
			t.undoSignUp(user.Id)
			c.JSON(http.StatusBadRequest, gin.H{"error": registerStandardErrorMsg})
			return
		}

		// Days to expire
		daysToExpire := helpers.StringToInt(os.Getenv("TRIAL_DAY_COUNT"))

		// Trail expire
		now := time.Now()
		tExpire := now.Add(time.Hour * 24 * time.Duration(daysToExpire))

		// Setup the billing profile for this account.
		bp := models.Billing{
			Status:      "Trial",
			TrialExpire: tExpire,
		}
		t.db.New().Save(&bp)

		// Add billing profile to account.
		acct.BillingId = bp.Id
		t.db.New().Save(&acct)

		// Load default categories.
		t.db.LoadDefaultCategories(acct.Id)

		// The next start adds the tasks when this fails, so it does not stop the request.
		if err := t.db.LoadDefaultTasks(acct.Id); err != nil {
			services.Critical(err)
		}
	} else {
		// We know there is no error because this is checked above.
		acct, _ = t.db.GetAccountById(invite.AccountId)

		// The invites are used up only when the person gets in, so that the link works for a second try. All of them
		// go, because one that is left would let somebody back in after they are archived.
		err = t.db.Transaction(func(tx models.Datastore) error {
			if _, err := tx.AddUserToAccount(acct.Id, user.Id, invite.Role); err != nil {
				return err
			}

			return tx.New().Where("id = ? OR (account_id = ? AND email = ?)", invite.Id, invite.AccountId, invite.Email).Delete(&models.Invite{}).Error
		})

		if err != nil {
			services.Critical(err)
			t.undoSignUp(user.Id)
			c.JSON(http.StatusBadRequest, gin.H{"error": registerStandardErrorMsg})
			return
		}
	}

	// JSON Response
	type Response struct {
		UserId      uint   `json:"user_id"`
		AccessToken string `json:"access_token"`
		AccountId   uint   `json:"account_id"`
	}

	resObj := &Response{
		UserId:      user.Id,
		AccessToken: user.Session.AccessToken,
		AccountId:   acct.Id,
	}

	// Return success json.
	c.JSON(200, resObj)
}

// undoSignUp removes a login that got no business, because it would block a second try with the same email.
func (t *Controller) undoSignUp(userId uint) {
	t.db.New().Exec("DELETE FROM sessions WHERE user_id = ?", userId)
	t.db.New().Exec("DELETE FROM users WHERE id = ?", userId)
}

// RegisterConfig exposes only the public widget key, with caching disabled so key
// rotations take effect on the next page load. Missing configuration fails closed.
func (t *Controller) RegisterConfig(c *gin.Context) {
	// Prevent browsers and proxies from retaining a rotated site key.
	c.Header("Cache-Control", "no-store")
	// Read runtime configuration rather than embedding credentials in the frontend build.
	siteKey := os.Getenv("TURNSTILE_SITE_KEY")
	if siteKey == "" || os.Getenv("TURNSTILE_SECRET_KEY") == "" {
		// Keep registration unavailable until both sides of verification are configured.
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "Registration is temporarily unavailable. Please try again later."})
		return
	}
	// Never include the secret key in the browser response.
	c.JSON(http.StatusOK, gin.H{"site_key": siteKey})
}

/* End File */
