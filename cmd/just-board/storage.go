package main

import (
	"database/sql"
	"fmt"

	"net/mail"
	"net/url"
	"os"
	"strconv"
	"strings"

	_ "modernc.org/sqlite"
)

type settings struct {
	registrationDisabled                                    bool
	origin, siteKey, secret, digestKey                      string
	smtpHost, smtpPort, tlsMode, username, password, sender string
}

func loadSettings() (settings, error) {
	var c settings
	for name, target := range map[string]*string{
		"PUBLIC_ORIGIN":   &c.origin,
		"CODE_DIGEST_KEY": &c.digestKey, "SMTP_HOST": &c.smtpHost, "SMTP_PORT": &c.smtpPort,
		"SMTP_TLS_MODE": &c.tlsMode, "SMTP_USERNAME": &c.username, "SMTP_PASSWORD": &c.password, "SMTP_FROM": &c.sender,
	} {
		*target = os.Getenv(name)
		if strings.TrimSpace(*target) == "" {
			return c, fmt.Errorf("missing %s", name)
		}
	}
	switch strings.TrimSpace(os.Getenv("REGISTRATION_ENABLED")) {
	case "", "true":
	case "false":
		c.registrationDisabled = true
	default:
		return c, fmt.Errorf("REGISTRATION_ENABLED must be true or false")
	}
	switch strings.TrimSpace(os.Getenv("TURNSTILE_ENABLED")) {
	case "", "true":
		c.siteKey = strings.TrimSpace(os.Getenv("TURNSTILE_SITE_KEY"))
		c.secret = strings.TrimSpace(os.Getenv("TURNSTILE_SECRET"))
		if c.siteKey == "" || c.secret == "" {
			return c, fmt.Errorf("Turnstile requires TURNSTILE_SITE_KEY and TURNSTILE_SECRET")
		}
	case "false":
	default:
		return c, fmt.Errorf("TURNSTILE_ENABLED must be true or false")
	}
	u, err := url.Parse(c.origin)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || c.origin != "https://"+u.Host {
		return c, fmt.Errorf("invalid PUBLIC_ORIGIN")
	}
	port, err := strconv.Atoi(c.smtpPort)
	if err != nil || port < 1 || port > 65535 {
		return c, fmt.Errorf("invalid SMTP_PORT")
	}
	if c.tlsMode != "implicit" && c.tlsMode != "starttls" {
		return c, fmt.Errorf("invalid SMTP_TLS_MODE")
	}
	address, err := mail.ParseAddress(c.sender)
	if err != nil || address.Address != c.sender || strings.ContainsAny(c.sender, "\r\n") {
		return c, fmt.Errorf("invalid SMTP_FROM")
	}
	return c, nil
}

var migrations = []string{`
CREATE TABLE accounts(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, nickname TEXT NOT NULL DEFAULT '');
CREATE TABLE sessions(token BLOB PRIMARY KEY, account INTEGER NOT NULL REFERENCES accounts, expires INTEGER NOT NULL);
CREATE TABLE challenges(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, digest BLOB NOT NULL, expires INTEGER NOT NULL, failures INTEGER NOT NULL DEFAULT 0);
CREATE TABLE attempts(kind TEXT NOT NULL, subject TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX attempt_lookup ON attempts(kind,subject,created);
CREATE TABLE teams(id INTEGER PRIMARY KEY, name TEXT NOT NULL, creator INTEGER NOT NULL REFERENCES accounts);
CREATE TABLE memberships(team INTEGER REFERENCES teams ON DELETE CASCADE, account INTEGER REFERENCES accounts, PRIMARY KEY(team,account));
CREATE TABLE drawings(id INTEGER PRIMARY KEY, owner INTEGER NOT NULL REFERENCES accounts, name TEXT NOT NULL, snapshot TEXT NOT NULL DEFAULT '[]', revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE grants(drawing INTEGER NOT NULL REFERENCES drawings ON DELETE CASCADE, account INTEGER REFERENCES accounts, team INTEGER REFERENCES teams ON DELETE CASCADE, role INTEGER NOT NULL CHECK(role IN (1,2)), CHECK((account IS NULL) != (team IS NULL)), UNIQUE(drawing,account), UNIQUE(drawing,team));
CREATE TABLE invitations(id TEXT PRIMARY KEY, email TEXT NOT NULL, sender INTEGER NOT NULL REFERENCES accounts, team INTEGER REFERENCES teams ON DELETE CASCADE, drawing INTEGER REFERENCES drawings ON DELETE CASCADE, role INTEGER CHECK(role IN (1,2)), expires INTEGER NOT NULL, CHECK((team IS NULL) != (drawing IS NULL)), CHECK((role IS NULL) = (drawing IS NULL)));
`}

func openStore(path string) (*sql.DB, error) {
	db, err := sql.Open("sqlite", path+"?_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)&_txlock=immediate")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if err = migrate(db); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func migrate(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var version int
	if err = tx.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version > len(migrations) {
		return fmt.Errorf("unsupported database version %d", version)
	}
	for ; version < len(migrations); version++ {
		if _, err = tx.Exec(migrations[version]); err != nil {
			return err
		}
		if _, err = tx.Exec(fmt.Sprintf("PRAGMA user_version=%d", version+1)); err != nil {
			return err
		}
	}
	return tx.Commit()
}
