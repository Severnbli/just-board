package main

import (
	"io"
	"mime/multipart"
	"net/mail"
	"strings"
	"testing"
)

func TestEmailMessages(t *testing.T) {
	for _, message := range []emailMessage{
		{Code: "012345"},
		{Invitation: "https://example.org/invitations/abc", InvitationText: "Join a team"},
	} {
		var raw strings.Builder
		if err := message.write(&raw, "sender@example.org", "recipient@example.org"); err != nil {
			t.Fatal(err)
		}
		email, err := mail.ReadMessage(strings.NewReader(raw.String()))
		if err != nil {
			t.Fatal(err)
		}
		if message.Code != "" && strings.Contains(email.Header.Get("Subject"), message.Code) {
			t.Fatal("code in subject")
		}
		parts := multipart.NewReader(email.Body, "board")
		for _, format := range []string{"text/plain", "text/html"} {
			part, err := parts.NextPart()
			if err != nil {
				t.Fatal(err)
			}
			content, err := io.ReadAll(part)
			if err != nil {
				t.Fatal(err)
			}
			body := string(content)
			if !strings.HasPrefix(part.Header.Get("Content-Type"), format) || !strings.Contains(body, message.Code+message.Invitation) {
				t.Fatal("missing message content in", format)
			}
			if message.Code != "" && !strings.Contains(body, "10 minutes") {
				t.Fatal("missing expiration")
			}
			if message.Invitation != "" && (!strings.Contains(body, message.InvitationText) || !strings.Contains(body, "seven days")) {
				t.Fatal("missing invitation details")
			}
			if message.Invitation != "" && format == "text/html" && !strings.Contains(body, `href="`+message.Invitation+`"`) {
				t.Fatal("missing invitation link")
			}
		}
	}
}
