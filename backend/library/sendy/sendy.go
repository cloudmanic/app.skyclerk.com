//
// Date: 8/27/2017
// Author(s): Spicer Matthews (spicer@options.cafe)
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//

package sendy

import (
	"errors"
	"flag"
	"io/ioutil"
	"net/http"
	"net/url"
	"os"

	"app.skyclerk.com/backend/services"
)

// init sets default environment variables for sendy functionality during tests
func init() {
	// Only set defaults during tests
	if flag.Lookup("test.v") != nil {
		setDefaultIfEmpty("SENDY_API_KEY", "test-sendy-key")
		setDefaultIfEmpty("SENDY_EXPIRED_LIST", "")
		setDefaultIfEmpty("SENDY_SUBSCRIBE_LIST", "")
	}
}

// setDefaultIfEmpty sets an environment variable to a default value if it's not already set
func setDefaultIfEmpty(key, defaultValue string) {
	if os.Getenv(key) == "" {
		os.Setenv(key, defaultValue)
	}
}

//
// IsUnSubscribed Get a subscriber's status
//
func IsUnSubscribed(listId string, email string) (bool, error) {

	listIdString := GetListId(listId)

	// Build form request
	form := url.Values{
		"api_key": {os.Getenv("SENDY_API_KEY")},
		"list_id": {listIdString},
		"email":   {email},
	}

	// Send request.
	resp, err := http.PostForm("https://sendy.cloudmanic.com/api/subscribers/subscription-status.php", form)

	if err != nil {
		services.Info(errors.New("SendySubscriberStatus - Unable to get subscribe status " + email + " to Sendy Subscriber list. (" + err.Error() + ")"))
		return false, err
	}

	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return false, errors.New("SendySubscriberStatus (no 200) - " + resp.Status)
	}

	// Read the data we got.
	body, err := ioutil.ReadAll(resp.Body)

	if err != nil {
		return false, err
	}

	if string(body) == "Unsubscribed" {
		return true, nil
	}

	// Return happy
	return false, nil
}

//
// Subscribe to a sendy newsletter list
//
func Subscribe(listId string, email string, first string, last string, ip string, paid string) {

	listIdString := GetListId(listId)

	// Build form request
	form := url.Values{
		"list":      {listIdString},
		"email":     {email},
		"name":      {first + " " + last},
		"FirstName": {first},
		"LastName":  {last},
		"api_key":   {os.Getenv("SENDY_API_KEY")},
		"Paid":      {paid},
	}

	// Do we have an ip address
	if len(ip) > 0 {
		form["ipaddress"] = []string{ip}
	}

	// Check to see if this user is unsubscripted.
	unsubscribed, err := IsUnSubscribed(listId, email)

	if err != nil {
		services.Info(errors.New("SendySubscribe - Unable to check if unsubscribed " + email + " to Sendy Subscriber list. (" + err.Error() + ")"))
	}

	// Log
	services.Info(errors.New("Subscribing " + email + " to Sendy List - " + listIdString))

	// Send request.
	resp, err := http.PostForm("https://sendy.cloudmanic.com/subscribe", form)

	// This runs beside a request, where a crash would take the whole server down. A newsletter is not worth that.
	if err != nil {
		services.Info(errors.New("SendySubscribe - Unable to subscribe " + email + " to Sendy Subscriber list. (" + err.Error() + ")"))
		return
	}

	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		services.Info(errors.New("SendySubscribe (no 200) - Unable to subscribe " + email + " to Sendy Subscriber list. (" + resp.Status + ")"))
	}

	// If the user was already unsubscripted set it back to unsubbed. We often just want to update a var with the subscriber. The action above will subscribe them.
	if unsubscribed {
		Unsubscribe(listId, email)
	}
}

//
// Unsubscribe to a sendy newsletter list
//
func Unsubscribe(listId string, email string) {

	listIdString := GetListId(listId)

	// Build form request
	form := url.Values{
		"list":    {listIdString},
		"email":   {email},
		"api_key": {os.Getenv("SENDY_API_KEY")},
	}

	// Log
	services.Info(errors.New("Unsubscribing " + email + " to Sendy List - " + listIdString))

	// Send request.
	resp, err := http.PostForm("https://sendy.cloudmanic.com/unsubscribe", form)

	if err != nil {
		services.Info(errors.New("SendySubscribe - Unable to unsubscribe " + email + " to Sendy Subscriber list. (" + err.Error() + ")"))
		return
	}

	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		services.Info(errors.New("SendySubscribe (no 200) - Unable to unsubscribe " + email + " to Sendy Subscriber list."))
	}

}

//
// Get the list id.
//
func GetListId(listId string) string {

	var listIdString = ""

	// Get the proper list id from our configs
	switch listId {

	case "expired":
		if len(os.Getenv("SENDY_EXPIRED_LIST")) > 0 {
			listIdString = os.Getenv("SENDY_EXPIRED_LIST")
		}

	case "subscribers":
		if len(os.Getenv("SENDY_SUBSCRIBE_LIST")) > 0 {
			listIdString = os.Getenv("SENDY_SUBSCRIBE_LIST")
		}

	}

	// Make sure we have a list id.
	if len(listIdString) == 0 {
		services.Critical(errors.New("No listIdString found in SendySubscribe : " + listId + " - " + listIdString))
		return ""
	}

	return listIdString
}

/* End File */
