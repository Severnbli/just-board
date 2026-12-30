package main

import (
	"crypto/tls"
	"fmt"
	"html/template"
	"io"
	"net"
	"net/smtp"
	"time"
)

var deliveries = make(chan struct{}, 4)

type emailMessage struct {
	Code           string
	Invitation     string
	InvitationText string
}

var emailHTML = template.Must(template.New("email").Parse(`<!doctype html>
<html lang="en">
<body style="margin:0;background:#f5f7fb;color:#17243b;font:16px/1.5 Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background:#fff;border:1px solid #dce4ef;border-radius:12px">
<tr><td style="padding:28px">
<div style="color:#2459ba;font-size:18px;font-weight:bold">Just Board</div>
{{if .Code}}
<h1 style="font-size:24px;line-height:1.3;margin:24px 0 12px">Sign in to your board</h1>
<p style="margin:0">Your one-time verification code is</p>
<p style="margin:12px 0 20px;font:bold 34px/1.3 Consolas,monospace;letter-spacing:4px;color:#2459ba">{{.Code}}</p>
<p style="margin:0">Enter this code on the sign-in page within 10 minutes.</p>
<p style="margin:20px 0 0;color:#526078;font-size:14px">If you didn’t request this code, you can ignore this email.</p>
{{else}}
<h1 style="font-size:24px;line-height:1.3;margin:24px 0 12px">You’re invited</h1>
<p style="margin:0 0 24px">{{.InvitationText}}</p>
<a href="{{.Invitation}}" style="display:inline-block;background:#2459ba;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold">Open invitation</a>
<p style="margin:20px 0 0;color:#526078;font-size:14px">Sign in with the email address that received this invitation. The link expires in seven days.</p>
{{end}}
</td></tr></table>
</td></tr></table>
</body></html>`))

func (message emailMessage) write(w io.Writer, from, to string) error {
	subject := "Your Just Board invitation"
	body := message.InvitationText + "\r\n\r\nOpen invitation: " + message.Invitation + "\r\n\r\n" +
		"Sign in with the email address that received this invitation. The link expires in seven days."
	if message.Code != "" {
		subject = "Your Just Board sign-in code"
		body = "Your one-time verification code for Just Board is " + message.Code + ".\r\n\r\n" +
			"Enter this code on the sign-in page within 10 minutes.\r\n" +
			"If you didn't request this code, you can ignore this email."
	}
	_, err := fmt.Fprintf(w, "From: Just Board <%s>\r\nTo: <%s>\r\nSubject: %s\r\n"+
		"MIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=board\r\n\r\n"+
		"--board\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n%s\r\n"+
		"--board\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n", from, to, subject, body)
	if err != nil {
		return err
	}
	if err := emailHTML.Execute(w, message); err != nil {
		return err
	}
	_, err = io.WriteString(w, "\r\n--board--\r\n")
	return err
}

func (a *app) deliver(to string, message emailMessage) error {
	select {
	case deliveries <- struct{}{}:
		defer func() { <-deliveries }()
	default:
		return fmt.Errorf("mail queue full")
	}
	conn, err := net.DialTimeout("tcp", net.JoinHostPort(a.smtpHost, a.smtpPort), 5*time.Second)
	if err != nil {
		return err
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(15 * time.Second))
	config := &tls.Config{ServerName: a.smtpHost, MinVersion: tls.VersionTLS12}
	if a.tlsMode == "implicit" {
		conn = tls.Client(conn, config)
	}
	client, err := smtp.NewClient(conn, a.smtpHost)
	if err != nil {
		return err
	}
	defer client.Close()
	if a.tlsMode == "starttls" {
		if err = client.StartTLS(config); err != nil {
			return err
		}
	}
	if err = client.Auth(smtp.PlainAuth("", a.username, a.password, a.smtpHost)); err != nil {
		return err
	}
	if err = client.Mail(a.sender); err != nil {
		return err
	}
	if err = client.Rcpt(to); err != nil {
		return err
	}
	writer, err := client.Data()
	if err != nil {
		return err
	}
	if err := message.write(writer, a.sender, to); err != nil {
		return err
	}
	return writer.Close()
}
