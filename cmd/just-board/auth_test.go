package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
)

func testApp(t *testing.T) *app {
	return testAppAt(t, filepath.Join(t.TempDir(), "test.db"))
}

func testAppAt(t *testing.T, path string) *app {
	t.Helper()
	db, err := openStore(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return &app{db: db, settings: settings{mailLimits: defaultMailLimits, storageLimit: defaultStorageLimit, siteKey: "test-site", origin: "https://example.org", digestKey: "test"}, verify: func(token string) bool { return token == "valid" }}
}

func post(a *app, path string, data url.Values, cookie *http.Cookie) *httptest.ResponseRecorder {
	r := httptest.NewRequest("POST", path, strings.NewReader(data.Encode()))
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	r.Header.Set("Origin", a.origin)
	if cookie != nil {
		r.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	a.ServeHTTP(w, r)
	return w
}

func TestLogin(t *testing.T) {
	t.Run("enabled", func(t *testing.T) { checkLogin(t, true) })
	t.Run("disabled", func(t *testing.T) { checkLogin(t, false) })
}

func checkLogin(t *testing.T, enabled bool) {
	a := testApp(t)
	var code string
	a.send = func(to string, message emailMessage) error { code = message.Code; return nil }
	data := url.Values{"email": {"a@example.org"}, "token": {"valid"}}
	if !enabled {
		a.siteKey = ""
		a.verify = nil
	}
	page := httptest.NewRecorder()
	a.ServeHTTP(page, httptest.NewRequest("GET", "/login", nil))
	for _, content := range []string{page.Body.String(), page.Header().Get("Content-Security-Policy")} {
		if strings.Contains(content, "challenges.cloudflare.com") != enabled {
			t.Fatal("unexpected Cloudflare access")
		}
	}
	if enabled {
		if post(a, "/auth/code", url.Values{"email": {"a@example.org"}}, nil).Code != 400 {
			t.Fatal("accepted missing token")
		}
	} else {
		data.Del("token")
	}
	result := post(a, "/auth/code", data, nil)
	if result.Code != 204 {
		t.Fatal(result.Code)
	}
	challenge := result.Result().Cookies()[0]
	verify := url.Values{"code": {code}}
	if post(a, "/auth/verify", verify, nil).Code != 400 {
		t.Fatal("unbound challenge")
	}
	status := make(chan int, 2)
	for range 2 {
		go func() { status <- post(a, "/auth/verify", verify, challenge).Code }()
	}
	if first, second := <-status, <-status; first+second != 604 {
		t.Fatal(first, second)
	}
	var count int
	if err := a.db.QueryRow("SELECT count(*) FROM sessions").Scan(&count); err != nil || count != 1 {
		t.Fatal(count, err)
	}
}

func TestNicknameSubmission(t *testing.T) {
	a := testApp(t)
	var code string
	a.send = func(to string, message emailMessage) error { code = message.Code; return nil }
	issue := post(a, "/auth/code", url.Values{"email": {"a@example.org"}, "token": {"valid"}}, nil)
	login := post(a, "/auth/verify", url.Values{"code": {code}}, issue.Result().Cookies()[0])
	session := login.Result().Cookies()[1]
	const path = "/account?next=%2Fdrawings"
	page := httptest.NewRequest("GET", path, nil)
	page.AddCookie(session)
	w := httptest.NewRecorder()
	a.ServeHTTP(w, page)
	if w.Code != 200 || w.Header().Get("Referrer-Policy") != "same-origin" {
		t.Fatal(w.Code, w.Header().Get("Referrer-Policy"))
	}
	form := url.Values{"nickname": {"Alex"}, "next": {"/drawings"}}
	if post(a, path, form, session).Code != 403 {
		t.Fatal("accepted missing CSRF token")
	}
	form.Set("csrf", a.session(page).csrf)
	result := post(a, path, form, session)
	if result.Code != 303 || result.Header().Get("Location") != "/drawings" || a.session(page).nickname != "Alex" {
		t.Fatal("nickname submission failed", result.Code)
	}
	form.Set("nickname", "Sam")
	result = post(a, "/account", form, session)
	if result.Code != 303 || result.Header().Get("Location") != "/account?notice=saved" || a.session(page).nickname != "Sam" {
		t.Fatal("account edit should stay on the account page")
	}
}

func TestChallengeLimits(t *testing.T) {
	a := testApp(t)
	var code string
	a.send = func(to string, message emailMessage) error { code = message.Code; return nil }
	data := url.Values{"email": {"a@example.org"}, "token": {"valid"}}
	result := post(a, "/auth/code", data, nil)
	if result.Code != 204 {
		t.Fatal(result.Code)
	}
	if post(a, "/auth/code", data, nil).Code != 429 {
		t.Fatal("resend delay")
	}
	challenge := result.Result().Cookies()[0]
	for range 5 {
		post(a, "/auth/verify", url.Values{"code": {"wrong"}}, challenge)
	}
	if post(a, "/auth/verify", url.Values{"code": {code}}, challenge).Code != 400 {
		t.Fatal("accepted correct code after five failures")
	}
	var failures int
	if err := a.db.QueryRow("SELECT failures FROM challenges").Scan(&failures); err != nil || failures != 5 {
		t.Fatal(failures, err)
	}
}

func TestCodeLifecycle(t *testing.T) {
	a := testApp(t)
	data := url.Values{"email": {"a@example.org"}, "token": {"valid"}}
	var code string
	a.send = func(to string, message emailMessage) error {
		code = message.Code
		return nil
	}
	issue := func() *http.Cookie {
		t.Helper()
		w := post(a, "/auth/code", data, nil)
		if w.Code != 204 {
			t.Fatal(w.Code)
		}
		return w.Result().Cookies()[0]
	}
	first := issue()
	oldCode := code
	if _, err := a.db.Exec("UPDATE attempts SET created=created-60"); err != nil {
		t.Fatal(err)
	}
	second := issue()
	if post(a, "/auth/verify", url.Values{"code": {oldCode}}, first).Code != 400 {
		t.Fatal("resend left the first challenge valid")
	}
	if _, err := a.db.Exec("UPDATE challenges SET expires=0"); err != nil {
		t.Fatal(err)
	}
	if post(a, "/auth/verify", url.Values{"code": {code}}, second).Code != 400 {
		t.Fatal("accepted expired code")
	}
	if _, err := a.db.Exec("UPDATE attempts SET created=created-60"); err != nil {
		t.Fatal(err)
	}
	a.send = func(to string, message emailMessage) error {
		return errors.New("delivery failed")
	}
	failed := post(a, "/auth/code", data, nil)
	if failed.Code != 503 || len(failed.Result().Cookies()) != 0 {
		t.Fatal("unexpected response after delivery failure", failed.Code)
	}
	var count int
	if err := a.db.QueryRow("SELECT count(*) FROM challenges").Scan(&count); err != nil || count != 0 {
		t.Fatal(count, err)
	}
	if _, err := a.db.Exec("UPDATE attempts SET created=created-60"); err != nil {
		t.Fatal(err)
	}
	if post(a, "/auth/code", data, nil).Code != 429 {
		t.Fatal("delivery failure bypassed the three-request limit")
	}
}

func TestSignInRateLimits(t *testing.T) {
	a := testApp(t)
	a.send = func(to string, message emailMessage) error { return nil }
	for i := 0; i <= 10; i++ {
		data := url.Values{"email": {fmt.Sprintf("user%d@example.org", i)}, "token": {"valid"}}
		want := 204
		if i == 10 {
			want = 429
		}
		if got := post(a, "/auth/code", data, nil).Code; got != want {
			t.Fatalf("request %d returned %d", i+1, got)
		}
	}
	for i := 0; i <= 30; i++ {
		want := 400
		if i == 30 {
			want = 429
		}
		if got := post(a, "/auth/verify", url.Values{"code": {"000000"}}, nil).Code; got != want {
			t.Fatalf("verification %d returned %d", i+1, got)
		}
	}
}

func TestSessionRestartAndLogout(t *testing.T) {
	path := filepath.Join(t.TempDir(), "test.db")
	a := testAppAt(t, path)
	var code string
	a.send = func(to string, message emailMessage) error { code = message.Code; return nil }
	issue := post(a, "/auth/code", url.Values{"email": {"a@example.org"}, "token": {"valid"}}, nil)
	login := post(a, "/auth/verify", url.Values{"code": {code}}, issue.Result().Cookies()[0])
	session := login.Result().Cookies()[1]
	if session.Name != "__Host-session" || session.MaxAge != 30*86400 || !session.Secure || !session.HttpOnly || session.Path != "/" || session.SameSite != http.SameSiteLaxMode {
		t.Fatal("unexpected session cookie settings")
	}
	if err := a.db.Close(); err != nil {
		t.Fatal(err)
	}
	a = testAppAt(t, path)
	r := httptest.NewRequest("GET", "/account", nil)
	r.AddCookie(session)
	u := a.session(r)
	if u.email != "a@example.org" || u.csrf == "" {
		t.Fatal("session lost after restart")
	}
	logout := post(a, "/logout", url.Values{"csrf": {u.csrf}}, session)
	if logout.Code != 303 || logout.Result().Cookies()[0].MaxAge >= 0 || a.session(r).id != 0 {
		t.Fatal("logout failed to revoke session")
	}
}

func TestRegistrationDisabled(t *testing.T) {
	a := testApp(t)
	var code string
	a.send = func(to string, message emailMessage) error { code = message.Code; return nil }
	data := url.Values{"email": {"a@example.org"}, "token": {"valid"}}
	pending := post(a, "/auth/code", data, nil)
	if pending.Code != 204 {
		t.Fatal(pending.Code)
	}
	a.registrationDisabled = true
	data.Set("email", "b@example.org")
	verify := url.Values{"code": {code}}
	if got := post(a, "/auth/verify", verify, pending.Result().Cookies()[0]); got.Code != 403 {
		t.Fatal(got.Code)
	}
	code = ""
	if got := post(a, "/auth/code", data, nil); got.Code != 403 || code != "" {
		t.Fatal("unexpected code request result", got.Code)
	}
	if _, err := a.db.Exec("INSERT INTO accounts(email) VALUES(?)", data.Get("email")); err != nil {
		t.Fatal(err)
	}
	existing := post(a, "/auth/code", data, nil)
	if existing.Code != 204 || code == "" {
		t.Fatal(existing.Code)
	}
	verify.Set("code", code)
	if got := post(a, "/auth/verify", verify, existing.Result().Cookies()[0]); got.Code != 204 {
		t.Fatal(got.Code)
	}
}
