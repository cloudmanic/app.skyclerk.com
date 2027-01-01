//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

package mailer

import (
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"app.skyclerk.com/backend/library/email"
)

// StandIn takes the place of the mail provider and of the object store in a test. It is exported because every
// package that emails a customer needs it in its own tests.
type StandIn struct {
	mu      sync.Mutex
	folder  string
	sent    []SentEmail
	objects map[string][]byte
	answer  func(m email.Message) error
}

// SentEmail is a message that the provider accepted.
type SentEmail struct {
	email.Message
	ProviderMessageId string
	Files             map[string]string // name and content, because the files themselves are gone after the attempt
}

//
// UseStandIn keeps every email and every attachment inside the test until it ends.
//
func UseStandIn(t testing.TB) *StandIn {
	s := &StandIn{folder: t.TempDir(), objects: map[string][]byte{}}
	send, up, down := sendMessage, uploadObject, downloadObject

	t.Cleanup(func() { sendMessage, uploadObject, downloadObject = send, up, down })
	sendMessage, uploadObject, downloadObject = s.send, s.upload, s.download

	return s
}

//
// Answer sets what the provider says from now on: nil accepts a message, an error refuses it. Use an
// email.ProviderError with code 406 for an address that is blocked.
//
func (s *StandIn) Answer(answer func(m email.Message) error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.answer = answer
}

//
// Sent returns the messages that the provider accepted, in order.
//
func (s *StandIn) Sent() []SentEmail {
	s.mu.Lock()
	defer s.mu.Unlock()

	return append([]SentEmail{}, s.sent...)
}

//
// Objects returns the paths of the stored attachments with their content.
//
func (s *StandIn) Objects() map[string]string {
	s.mu.Lock()
	defer s.mu.Unlock()

	objects := map[string]string{}

	for path, content := range s.objects {
		objects[path] = string(content)
	}

	return objects
}

//
// send takes a message like the mail provider. The answer runs without the lock, so that it can wait for
// something else that the test does.
//
func (s *StandIn) send(m email.Message) (email.Result, error) {
	s.mu.Lock()
	answer := s.answer
	s.mu.Unlock()

	if answer != nil {
		if err := answer(m); err != nil {
			return email.Result{}, err
		}
	}

	files := map[string]string{}

	for _, path := range m.Attachments {
		content, err := os.ReadFile(path)

		if err != nil {
			return email.Result{}, err
		}

		files[filepath.Base(path)] = string(content)
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	id := fmt.Sprintf("provider-%d", len(s.sent)+1)
	s.sent = append(s.sent, SentEmail{Message: m, ProviderMessageId: id, Files: files})

	return email.Result{ProviderMessageID: id}, nil
}

//
// upload keeps the content of a file, like the object store.
//
func (s *StandIn) upload(path string, objectPath string) error {
	content, err := os.ReadFile(path)

	if err != nil {
		return err
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	s.objects[objectPath] = content

	return nil
}

//
// download writes a stored file to disk, like the object store.
//
func (s *StandIn) download(objectPath string) (string, error) {
	s.mu.Lock()
	content, found := s.objects[objectPath]
	s.mu.Unlock()

	if !found {
		return "", fmt.Errorf("there is no object %s", objectPath)
	}

	path := filepath.Join(s.folder, objectPath)

	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return "", err
	}

	return path, os.WriteFile(path, content, 0644)
}

/* End File */
