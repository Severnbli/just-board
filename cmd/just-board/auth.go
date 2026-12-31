package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"net"
	"net/http"
	"net/mail"
	"net/url"
	"regexp"
	"strings"
	"time"

	"just-board/internal/web"
)

type app struct {
	db *sql.DB
	settings
	verify func(string) bool
	send   func(string, emailMessage) error
}

func token() string { return hex.EncodeToString([]byte(rand.Text())) }

func hash(value string) []byte {
	sum := sha256.Sum256([]byte(value))
	return sum[:]
}

func (a *app) digest(id, email, code string) []byte {
	mac := hmac.New(sha256.New, []byte(a.digestKey))
	fmt.Fprintf(mac, "%s\x00%s\x00%s", id, email, code)
	return mac.Sum(nil)
}

func (a *app) siteverify(value string) bool {
	client := http.Client{Timeout: 8 * time.Second}
	response, err := client.PostForm("https://challenges.cloudflare.com/turnstile/v0/siteverify", url.Values{"secret": {a.secret}, "response": {value}})
	if err != nil {
		return false
	}
	defer response.Body.Close()
	var result struct {
		Success          bool
		Action, Hostname string
	}
	origin, _ := url.Parse(a.origin)
	return response.StatusCode == 200 && json.NewDecoder(response.Body).Decode(&result) == nil && result.Success && result.Action == "auth_code" && result.Hostname == origin.Hostname()
}

func emailAddress(value string) string {
	for _, r := range value {
		if r < 32 || r == 127 {
			return ""
		}
	}
	value = strings.ToLower(strings.TrimSpace(value))
	parsed, err := mail.ParseAddress(value)
	if err != nil || parsed.Address != value || len(value) > 254 {
		return ""
	}
	return value
}

func limit(tx *sql.Tx, kind, subject string, max, delay int) bool {
	now := time.Now().Unix()
	if _, err := tx.Exec("DELETE FROM attempts WHERE created<=?", now-900); err != nil {
		return false
	}
	var count int
	var latest int64
	if tx.QueryRow("SELECT count(*),coalesce(max(created),0) FROM attempts WHERE kind=? AND subject=?", kind, subject).Scan(&count, &latest) != nil || count >= max || now-latest < int64(delay) {
		return false
	}
	_, err := tx.Exec("INSERT INTO attempts VALUES(?,?,?)", kind, subject, now)
	return err == nil
}

func (a *app) allowEmail(tx *sql.Tx) bool {
	return limit(tx, "outgoing-email", "", a.total, 0)
}

func (a *app) cookie(w http.ResponseWriter, name, value string, seconds int) {
	sameSite := http.SameSiteLaxMode
	if name == "session" && a.embedOrigin != "" {
		sameSite = http.SameSiteNoneMode
	}
	http.SetCookie(w, &http.Cookie{Name: "__Host-" + name, Value: value, Path: "/", Secure: true, HttpOnly: true, SameSite: sameSite, MaxAge: seconds})
}

func readCookie(r *http.Request, name string) string {
	c, err := r.Cookie("__Host-" + name)
	if err != nil {
		return ""
	}
	return c.Value
}

func (a *app) allowSignIn(w http.ResponseWriter, tx *sql.Tx, email string) bool {
	if !a.registrationDisabled {
		return true
	}
	var exists bool
	if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM accounts WHERE email=?)", email).Scan(&exists); err != nil {
		w.WriteHeader(503)
		return false
	}
	if !exists {
		http.Error(w, "New registrations are disabled", http.StatusForbidden)
		return false
	}
	return true
}

func (a *app) issue(w http.ResponseWriter, r *http.Request, ip string) {
	email := emailAddress(r.PostForm.Get("email"))
	challenge := r.PostForm.Get("token")
	if email == "" || (a.siteKey != "" && (challenge == "" || !a.verify(challenge))) {
		http.Error(w, "Check your email and try the challenge again", 400)
		return
	}
	number, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		w.WriteHeader(503)
		return
	}
	code := fmt.Sprintf("%06d", number)
	id := token()
	tx, err := a.db.Begin()
	if err != nil {
		w.WriteHeader(503)
		return
	}
	defer tx.Rollback()
	if !limit(tx, "code-ip", ip, 10, 0) || !limit(tx, "code-email", email, 3, 60) {
		http.Error(w, "Please wait before requesting another code", 429)
		return
	}
	if !a.allowSignIn(w, tx, email) {
		return
	}
	if !a.allowEmail(tx) {
		http.Error(w, "Email limit reached. Try again in 15 minutes.", 429)
		return
	}
	_, err = tx.Exec("INSERT OR REPLACE INTO challenges(id,email,digest,expires) VALUES(?,?,?,?)", id, email, a.digest(id, email, code), time.Now().Unix()+600)
	if err != nil || tx.Commit() != nil {
		w.WriteHeader(503)
		return
	}
	if a.send(email, emailMessage{Code: code}) != nil {
		a.db.Exec("DELETE FROM challenges WHERE id=?", id)
		http.Error(w, "Email delivery failed. Try again later.", 503)
		return
	}
	a.cookie(w, "challenge", id, 600)
	w.WriteHeader(204)
}

func (a *app) redeem(w http.ResponseWriter, r *http.Request, ip string) {
	tx, err := a.db.Begin()
	if err != nil {
		w.WriteHeader(503)
		return
	}
	defer tx.Rollback()
	if !limit(tx, "verify", ip, 30, 0) {
		w.WriteHeader(429)
		return
	}
	id := readCookie(r, "challenge")
	var email string
	var digest []byte
	now := time.Now().Unix()
	err = tx.QueryRow("SELECT email,digest FROM challenges WHERE id=? AND expires>? AND failures<5", id, now).Scan(&email, &digest)
	if err != nil || !hmac.Equal(digest, a.digest(id, email, r.PostForm.Get("code"))) {
		if err == nil {
			tx.Exec("UPDATE challenges SET failures=failures+1 WHERE id=?", id)
		}
		if tx.Commit() != nil {
			w.WriteHeader(503)
			return
		}
		http.Error(w, "Invalid or expired code", 400)
		return
	}
	if !a.allowSignIn(w, tx, email) {
		return
	}
	session := token()
	const lifetime = 30 * 86400
	for _, statement := range []struct {
		query string
		args  []any
	}{
		{"DELETE FROM challenges WHERE id=?", []any{id}},
		{"INSERT INTO accounts(email) VALUES(?) ON CONFLICT DO NOTHING", []any{email}},
		{"DELETE FROM sessions WHERE token=? OR expires<=?", []any{hash(readCookie(r, "session")), now}},
		{"INSERT INTO sessions SELECT ?,id,? FROM accounts WHERE email=?", []any{hash(session), now + lifetime, email}},
	} {
		if _, err = tx.Exec(statement.query, statement.args...); err != nil {
			w.WriteHeader(503)
			return
		}
	}
	if tx.Commit() != nil {
		w.WriteHeader(503)
		return
	}
	a.cookie(w, "challenge", "", -1)
	a.cookie(w, "session", session, lifetime)
	w.WriteHeader(204)
}

var destination = regexp.MustCompile("^/(?:boards(?:/(?:[0-9]+|[a-f0-9]{64}))?|invitations/[a-f0-9]+|account|verify-embed)$")

func nextPath(path string) string {
	if destination.MatchString(path) {
		return path
	}
	return "/boards"
}

type user struct {
	id                    int
	expires               int64
	email, nickname, csrf string
}

func (a *app) session(r *http.Request) user {
	var u user
	value := readCookie(r, "session")
	if value == "" {
		return u
	}
	if a.db.QueryRow("SELECT id,email,nickname,expires FROM accounts JOIN sessions ON account=id WHERE token=? AND expires>?", hash(value), time.Now().Unix()).Scan(&u.id, &u.email, &u.nickname, &u.expires) == nil {
		u.csrf = hex.EncodeToString(hash("csrf:" + value))
	}
	return u
}

func (a *app) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	// Native form submissions need the same-origin Origin header for validation.
	w.Header().Set("Referrer-Policy", "same-origin")
	policy := "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'"
	path := r.URL.Path
	if path == "/login" && a.siteKey != "" {
		policy = "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com"
	}
	w.Header().Set("Content-Security-Policy", policy)
	if path == "/drawings" || strings.HasPrefix(path, "/drawings/") || strings.HasPrefix(path, "/api/drawings/") {
		http.NotFound(w, r)
		return
	}
	if r.Method == "POST" || r.Method == "PUT" {
		if r.Header.Get("Origin") != a.origin {
			w.WriteHeader(403)
			return
		}
		if !strings.HasPrefix(path, "/api/boards/") {
			if r.Method == "PUT" {
				w.WriteHeader(405)
				return
			}
			r.Body = http.MaxBytesReader(w, r.Body, 8192)
			if r.ParseForm() != nil {
				w.WriteHeader(400)
				return
			}
			ip, _, _ := net.SplitHostPort(r.RemoteAddr)
			switch path {
			case "/auth/code":
				a.issue(w, r, ip)
				return
			case "/auth/verify":
				a.redeem(w, r, ip)
				return
			}
		}
	} else if r.Method == "GET" || r.Method == "HEAD" {
		switch path {
		case "/robots.txt":
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			fmt.Fprintf(w, "User-agent: *\nAllow: /\nSitemap: %s/sitemap.xml\n", a.origin)
			return
		case "/sitemap.xml":
			w.Header().Set("Content-Type", "application/xml; charset=utf-8")
			fmt.Fprintf(w, `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>%s/login</loc></url>
</urlset>
`, a.origin)
			return
		case "/favicon.ico":
			r.URL.Path = "/assets/favicon.ico"
			http.FileServer(http.FS(web.Site)).ServeHTTP(w, r)
			return
		case "/assets/icon-96.png", "/assets/icon-180.png", "/assets/preview.png":
			http.FileServer(http.FS(web.Site)).ServeHTTP(w, r)
			return
		case "/login":
			render(w, "login", map[string]string{"origin": a.origin, "siteKey": a.siteKey})
			return
		case "/assets/pages.js", "/assets/login.js", "/assets/pages.css", "/assets/ui.css":
			http.FileServer(http.FS(web.Site)).ServeHTTP(w, r)
			return
		}
	} else {
		w.WriteHeader(405)
		return
	}
	if r.Method == "HEAD" {
		w.WriteHeader(405)
		return
	}
	if path == "/verify-embed" && a.embedOrigin == "" {
		http.NotFound(w, r)
		return
	}
	u := a.session(r)
	if u.id == 0 {
		if r.Method == "GET" && r.Header.Get("Sec-Fetch-Dest") == "iframe" && a.embedOrigin != "" &&
			strings.HasPrefix(path, "/boards/") && nextPath(path) == path && r.URL.Query().Get("share") != "1" {
			a.allowBoardFrame(w)
			render(w, "embed", path)
			return
		}
		if r.Method == "GET" && !strings.HasPrefix(path, "/assets/") && !strings.HasPrefix(path, "/api/") {
			http.Redirect(w, r, "/login?next="+url.QueryEscape(nextPath(path)), 303)
		} else {
			w.WriteHeader(401)
		}
		return
	}
	w.Header().Set("X-Robots-Tag", "noindex")
	if strings.HasPrefix(path, "/api/boards/") {
		if u.nickname == "" {
			w.WriteHeader(403)
			return
		}
		a.snapshot(w, r, u)
		return
	}
	if r.Method == "POST" && !hmac.Equal([]byte(u.csrf), []byte(r.PostForm.Get("csrf"))) {
		w.WriteHeader(403)
		return
	}
	if path == "/logout" && r.Method == "POST" {
		if _, err := a.db.Exec("DELETE FROM sessions WHERE token=?", hash(readCookie(r, "session"))); err != nil {
			w.WriteHeader(503)
			return
		}
		a.cookie(w, "session", "", -1)
		http.Redirect(w, r, "/login", 303)
		return
	}
	if path == "/account" {
		if r.Method == "POST" {
			name := strings.TrimSpace(r.PostForm.Get("nickname"))
			if len([]rune(name)) < 1 || len([]rune(name)) > 40 {
				http.Error(w, "Enter a nickname of 1–40 characters", 400)
				return
			}
			if _, err := a.db.Exec("UPDATE accounts SET nickname=? WHERE id=?", name, u.id); err != nil {
				w.WriteHeader(503)
				return
			}
			target := "/account?notice=saved"
			if u.nickname == "" {
				target = nextPath(r.PostForm.Get("next"))
			}
			http.Redirect(w, r, target, 303)
			return
		}
		a.account(w, r, u)
		return
	}
	if u.nickname == "" {
		http.Redirect(w, r, "/account?next="+url.QueryEscape(nextPath(path)), 303)
		return
	}
	if path == "/verify-embed" {
		if r.Method == "POST" {
			remaining := u.expires - time.Now().Unix()
			if remaining <= 0 {
				w.WriteHeader(401)
				return
			}
			a.cookie(w, "session", readCookie(r, "session"), int(remaining))
			render(w, "verified", nil)
			return
		}
		render(w, "verifyEmbed", map[string]string{"Email": u.email, "CSRF": u.csrf})
		return
	}
	if path == "/teams" {
		a.teamAction(w, r, u)
		return
	}
	if strings.HasPrefix(path, "/invitations/") {
		a.invitation(w, r, u)
		return
	}
	if path == "/boards" || strings.HasPrefix(path, "/boards/") {
		a.drawings(w, r, u)
		return
	}
	if r.Method != "GET" {
		w.WriteHeader(405)
		return
	}
	if path == "/" {
		http.Redirect(w, r, "/boards", 303)
		return
	}
	if !strings.HasPrefix(path, "/assets/") {
		w.WriteHeader(404)
		return
	}
	http.FileServer(http.FS(web.Site)).ServeHTTP(w, r)
}
