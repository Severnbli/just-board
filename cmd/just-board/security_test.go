package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

func setTestSettings(t *testing.T) {
	for name, value := range map[string]string{
		"PUBLIC_ORIGIN": "https://example.org", "CODE_DIGEST_KEY": "test",
		"SMTP_HOST": "smtp.example.org", "SMTP_PORT": "465", "SMTP_TLS_MODE": "implicit",
		"SMTP_USERNAME": "test", "SMTP_PASSWORD": "test", "SMTP_FROM": "test@example.org",
		"REGISTRATION_ENABLED": "true", "TURNSTILE_ENABLED": "true",
		"TURNSTILE_SITE_KEY": "site", "TURNSTILE_SECRET": "secret",
	} {
		t.Setenv(name, value)
	}
}

func TestTurnstileSettings(t *testing.T) {
	setTestSettings(t)
	for _, missing := range []string{"TURNSTILE_SITE_KEY", "TURNSTILE_SECRET"} {
		t.Run(missing, func(t *testing.T) {
			t.Setenv(missing, "")
			if _, err := loadSettings(); err == nil {
				t.Fatal("accepted incomplete Turnstile configuration")
			}
		})
	}
	t.Setenv("TURNSTILE_ENABLED", "false")
	t.Setenv("TURNSTILE_SITE_KEY", "")
	t.Setenv("TURNSTILE_SECRET", "")
	if _, err := loadSettings(); err != nil {
		t.Fatal(err)
	}
}

func TestEmbedOrigin(t *testing.T) {
	setTestSettings(t)
	for _, origin := range []string{"http://wiki.example.org", "https://wiki.example.org/", "https://*.example.org", "https://wiki.example.org;"} {
		t.Setenv("EMBED_ORIGIN", origin)
		if _, err := loadSettings(); err == nil {
			t.Fatalf("accepted %q", origin)
		}
	}
	for _, origin := range []string{"*", "https://wiki.example.org:8443"} {
		t.Setenv("EMBED_ORIGIN", origin)
		c, err := loadSettings()
		if err != nil || c.embedOrigin != origin {
			t.Fatalf("expected valid embed origin %q", origin)
		}
	}
}

func TestEmbeddedBoardSession(t *testing.T) {
	a := testApp(t)
	path := "/boards/" + strings.Repeat("a", 64)
	for _, origin := range []string{"", "*", "https://wiki.example.org"} {
		a.embedOrigin = origin
		w := httptest.NewRecorder()
		a.cookie(w, "session", "test", 60)
		cookie := w.Result().Cookies()[0]
		if !cookie.Secure || !cookie.HttpOnly || (cookie.SameSite == http.SameSiteNoneMode) != (origin != "") {
			t.Fatal("unexpected session cookie policy")
		}
		for _, target := range []string{path, path + "?share=1", "/account"} {
			r := httptest.NewRequest("GET", target, nil)
			r.Header.Set("Sec-Fetch-Dest", "iframe")
			w := httptest.NewRecorder()
			a.ServeHTTP(w, r)
			if origin != "" && target == path {
				if w.Code != 200 || !strings.Contains(w.Body.String(), "open-board") || !strings.Contains(w.Header().Get("Content-Security-Policy"), "frame-ancestors "+origin) {
					t.Fatal("missing embedded session prompt")
				}
			} else if w.Code != 303 || !strings.Contains(w.Header().Get("Content-Security-Policy"), "frame-ancestors 'none'") {
				t.Fatal("unexpected framing permission")
			}
		}
	}
}

func TestCodeRequestPeerLimit(t *testing.T) {
	a := testApp(t)
	a.send = func(string, emailMessage) error { return nil }
	for i := 0; i <= 10; i++ {
		form := url.Values{"email": {fmt.Sprintf("user%d@example.org", i)}, "token": {"valid"}}
		r := httptest.NewRequest("POST", "/auth/code", strings.NewReader(form.Encode()))
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		r.Header.Set("Origin", a.origin)
		r.Header.Set("X-Forwarded-For", fmt.Sprintf("192.0.2.%d", i+1))
		w := httptest.NewRecorder()
		a.ServeHTTP(w, r)
		want := 204
		if i == 10 {
			want = 429
		}
		if w.Code != want {
			t.Fatalf("request %d returned %d, want %d", i, w.Code, want)
		}
	}
}

func TestInvitationAcceptance(t *testing.T) {
	a := testApp(t)
	now := time.Now().Unix()
	_, err := a.db.Exec(`INSERT INTO accounts(email,nickname) VALUES('owner@example.org','Owner'),('guest@example.org','Guest');
 INSERT INTO teams(name,creator) VALUES('<script>alert(1)</script>',1);
 INSERT INTO invitations(id,email,sender,team,expires) VALUES
 ('valid','guest@example.org',1,1,?),('cancelled','guest@example.org',1,1,?),('expired','guest@example.org',1,1,?);`, now+600, now+600, now-1)
	if err != nil {
		t.Fatal(err)
	}
	session := func(id int, value string) (*http.Cookie, string) {
		if _, err := a.db.Exec("INSERT INTO sessions VALUES(?,?,?)", hash(value), id, now+600); err != nil {
			t.Fatal(err)
		}
		cookie := &http.Cookie{Name: "__Host-session", Value: value}
		r := httptest.NewRequest("GET", "/invitations/valid", nil)
		r.AddCookie(cookie)
		return cookie, a.session(r).csrf
	}
	owner, ownerToken := session(1, "owner")
	guest, guestToken := session(2, "guest")
	if w := post(a, "/teams", url.Values{"csrf": {ownerToken}, "team": {"1"}, "action": {"cancel"}, "invite": {"cancelled"}}, owner); w.Code != 303 {
		t.Fatal("cancel", w.Code)
	}
	r := httptest.NewRequest("GET", "/invitations/valid", nil)
	r.AddCookie(guest)
	page := httptest.NewRecorder()
	a.ServeHTTP(page, r)
	if page.Code != 200 || !strings.Contains(page.Body.String(), "&lt;script&gt;") {
		t.Fatal("expected escaped team name")
	}
	for _, tc := range []struct {
		id     string
		cookie *http.Cookie
		csrf   string
		want   int
	}{
		{"valid", owner, ownerToken, 404},
		{"valid", guest, ownerToken, 403},
		{"cancelled", guest, guestToken, 404},
		{"expired", guest, guestToken, 404},
		{"valid", guest, guestToken, 303},
		{"valid", guest, guestToken, 404},
	} {
		w := post(a, "/invitations/"+tc.id, url.Values{"csrf": {tc.csrf}}, tc.cookie)
		if w.Code != tc.want {
			t.Fatalf("%s: got %d, want %d", tc.id, w.Code, tc.want)
		}
	}
	var count int
	if err := a.db.QueryRow("SELECT count(*) FROM memberships WHERE account=2 AND team=1").Scan(&count); err != nil || count != 1 {
		t.Fatal("missing membership", err)
	}
}

func TestInvitationResend(t *testing.T) {
	a := testApp(t)
	a.total = 2
	now := time.Now().Unix()
	_, err := a.db.Exec(`INSERT INTO accounts(email,nickname) VALUES('owner@example.org','Owner'),('guest@example.org','Guest');
		INSERT INTO teams(name,creator) VALUES('Team',1),('Other',1);
		INSERT INTO memberships VALUES(1,1),(2,1);
		INSERT INTO sessions VALUES(?,1,?)`, hash("owner"), now+600)
	if err != nil {
		t.Fatal(err)
	}
	var sent []emailMessage
	a.send = func(to string, msg emailMessage) error {
		if to != "guest@example.org" {
			t.Fatal("wrong recipient")
		}
		sent = append(sent, msg)
		return nil
	}
	cookie := &http.Cookie{Name: "__Host-session", Value: "owner"}
	form := url.Values{"csrf": {fmt.Sprintf("%x", hash("csrf:owner"))}, "team": {"1"}, "action": {"invite"}, "email": {"guest@example.org"}}
	check := func(notice string) {
		t.Helper()
		w := post(a, "/teams", form, cookie)
		if w.Code != 303 || w.Header().Get("Location") != "/account?notice="+notice {
			t.Fatal(w.Code, w.Header().Get("Location"))
		}
	}
	check("invited")
	check("pending")
	pending := a.pending("team=?", 1)
	if len(pending) != 1 || pending[0].Wait <= 0 {
		t.Fatal("missing invitation or cooldown")
	}
	form.Set("action", "resend")
	form.Set("invite", pending[0].ID)
	form.Set("email", "other@example.org")
	check("wait")
	form.Set("team", "2")
	check("unavailable")
	form.Set("team", "1")
	if _, err := a.db.Exec("UPDATE invitations SET expires=expires-60; UPDATE attempts SET created=created-60"); err != nil {
		t.Fatal(err)
	}
	check("invited")
	if len(sent) != 2 || sent[0].Invitation != sent[1].Invitation {
		t.Fatal("unexpected invitation delivery")
	}
	if post(a, "/auth/code", url.Values{"email": {"guest@example.org"}, "token": {"valid"}}, nil).Code != 429 {
		t.Fatal("shared mail quota was bypassed")
	}
}

func TestVerifyEmbed(t *testing.T) {
	a := testApp(t)
	const path = "/verify-embed"
	const value = "existing-session"
	_, err := a.db.Exec(`INSERT INTO accounts(email,nickname) VALUES('owner@example.org','Owner');
		INSERT INTO sessions VALUES(?,1,?)`, hash(value), time.Now().Unix()+600)
	if err != nil {
		t.Fatal(err)
	}
	cookie := &http.Cookie{Name: "__Host-session", Value: value}
	if post(a, path, nil, cookie).Code != 404 {
		t.Fatal("verification available with embedding disabled")
	}
	a.embedOrigin = "https://wiki.example.org"
	page := httptest.NewRequest("GET", path, nil)
	w := httptest.NewRecorder()
	a.ServeHTTP(w, page)
	if w.Code != 303 || w.Header().Get("Location") != "/login?next=%2Fverify-embed" {
		t.Fatal("missing sign-in redirect")
	}
	page.AddCookie(cookie)
	w = httptest.NewRecorder()
	a.ServeHTTP(w, page)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "Verify embed") || !strings.Contains(w.Header().Get("Content-Security-Policy"), "frame-ancestors 'none'") {
		t.Fatal("missing first-party confirmation")
	}
	if post(a, path, nil, cookie).Code != 403 {
		t.Fatal("verification accepted without CSRF")
	}
	form := url.Values{"csrf": {a.session(page).csrf}}
	result := post(a, path, form, cookie)
	cookies := result.Result().Cookies()
	if result.Code != 200 || len(cookies) != 1 || cookies[0].Value != value || cookies[0].SameSite != http.SameSiteNoneMode || cookies[0].MaxAge <= 0 || cookies[0].MaxAge > 600 {
		t.Fatal("verification did not refresh the existing session")
	}
}
