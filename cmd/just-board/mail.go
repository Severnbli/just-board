package main

import (
	"crypto/tls"
	"fmt"
	"html"
	"net"
	"net/smtp"
	"time"
)

var deliveries = make(chan struct{}, 4)

func (a *app) deliver(to, subject, body string) error {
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
	_, err = fmt.Fprintf(writer, "From: Just Board <%s>\r\nTo: <%s>\r\nSubject: %s\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=board\r\n\r\n--board\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n%s\r\n--board\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n<pre>%s</pre>\r\n--board--\r\n", a.sender, to, subject, body, html.EscapeString(body))
	if err != nil {
		return err
	}
	return writer.Close()
}
