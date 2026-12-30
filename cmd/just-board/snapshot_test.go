package main

import (
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestDrawingAccess(t *testing.T) {
	a := testApp(t)
	_, err := a.db.Exec(`INSERT INTO accounts(email,nickname) VALUES('owner@example.org','Owner'),('reader@example.org','Reader');
 INSERT INTO drawings(owner,name,public_id) VALUES(1,'Sketch',lower(hex(randomblob(32))));
 INSERT INTO teams(name,creator) VALUES('Design',1);
 INSERT INTO memberships VALUES(1,2);
 INSERT INTO grants(drawing,account,role) VALUES(1,2,1);
 INSERT INTO grants(drawing,team,role) VALUES(1,1,2);`)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = a.db.Exec("INSERT INTO sessions VALUES(?,2,?)", hash("test"), time.Now().Unix()+600); err != nil {
		t.Fatal(err)
	}
	var publicID string
	if err := a.db.QueryRow("SELECT public_id FROM drawings WHERE id=1").Scan(&publicID); err != nil {
		t.Fatal(err)
	}
	request := func(body string, expected int) {
		r := httptest.NewRequest("PUT", "/api/drawings/"+publicID, strings.NewReader(body))
		r.Header.Set("Origin", a.origin)
		r.Header.Set("Cookie", "__Host-session=test")
		r.Header.Set("X-CSRF-Token", a.session(r).csrf)
		w := httptest.NewRecorder()
		a.ServeHTTP(w, r)
		if w.Code != expected {
			t.Fatalf("got %d, want %d", w.Code, expected)
		}
	}
	request(`{"revision":0,"snapshot":[{"type":"circle","size":10,"color":"red"}]}`, 400)
	const input = `{"revision":0,"snapshot":[{"type":"circle","size":10,"color":"#12abEF"}]}`
	request(input, 200)
	request(input, 409)
	request(`{"revision":1,"snapshot":[{"type":"link","variant":"simple","from":{"id":1},"to":{"id":2},"relativeControls":true}]}`, 400)
	request(`{"revision":1,"snapshot":[{"type":"circle","size":10,"id":1},{"type":"link","variant":"simple","color":"#f03a65","title":"Route","titleFontSize":18,"titleOffset":{"x":4,"y":12},"from":{"id":1},"to":{"x":12,"y":4},"relativeControls":true},{"type":"link","variant":"curved","from":{"x":20},"to":{"y":30},"startControl":{"x":0.3},"endControl":{"x":0.3},"relativeControls":true}]}`, 200)
	if _, err = a.db.Exec("DELETE FROM memberships"); err != nil {
		t.Fatal(err)
	}
	request(input, 403)
	if _, err = a.db.Exec("DELETE FROM grants WHERE account=2"); err != nil {
		t.Fatal(err)
	}
	request(input, 404)
}

func TestStorageLimit(t *testing.T) {
	for value, want := range map[string]int64{"": 10000000, "10MB": 10000000, "0.5GB": 500000000, "10MiB": 10485760, "1.5 KB": 1500} {
		if got, err := parseStorageLimit(value); err != nil || got != want {
			t.Errorf("%q got %d, %v", value, got, err)
		}
	}
	for _, value := range []string{"0MB", "10", "-1GB", "0.1B", "1e2MB", "999999999TB"} {
		if _, err := parseStorageLimit(value); err == nil {
			t.Errorf("accepted %q", value)
		}
	}
}

func TestOwnerStorageQuota(t *testing.T) {
	a := testApp(t)
	_, err := a.db.Exec(`INSERT INTO accounts(email,nickname) VALUES('owner@example.org','Owner'),('editor@example.org','Editor');
    INSERT INTO drawings(owner,name,public_id) VALUES(1,'Sketch',lower(hex(randomblob(32)))),(1,'Other',lower(hex(randomblob(32))));
    INSERT INTO grants(drawing,account,role) VALUES(1,2,2);`)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = a.db.Exec("INSERT INTO sessions VALUES(?,2,?)", hash("test"), time.Now().Unix()+600); err != nil {
		t.Fatal(err)
	}
	const figure = `[{"type":"circle","size":10,"title":"é"}]`
	a.storageLimit = int64(len(figure) + 2)
	var publicID string
	if err := a.db.QueryRow("SELECT public_id FROM drawings WHERE id=1").Scan(&publicID); err != nil {
		t.Fatal(err)
	}
	request := func(method, body string, expected int) {
		t.Helper()
		r := httptest.NewRequest(method, "/api/drawings/"+publicID, strings.NewReader(body))
		r.Header.Set("Origin", a.origin)
		r.Header.Set("Cookie", "__Host-session=test")
		r.Header.Set("X-CSRF-Token", a.session(r).csrf)
		w := httptest.NewRecorder()
		a.ServeHTTP(w, r)
		if w.Code != expected {
			t.Fatalf("got %d, want %d", w.Code, expected)
		}
	}
	request("PUT", `{"revision":0,"snapshot":`+figure+`}`, 200)
	request("PUT", `{"revision":1,"snapshot":`+strings.Replace(figure, "é", "éx", 1)+`}`, 507)
	request("POST", `{"snapshot":`+figure+`}`, 200)
	request("POST", `{"snapshot":`+figure+`}`, 507)
	a.storageLimit = defaultStorageLimit
	a.maxStorage = int64(2*len(figure) + 2)
	request("POST", `{"snapshot":[]}`, 507)
	request("PUT", `{"revision":1,"snapshot":`+strings.Replace(figure, "é", "éx", 1)+`}`, 507)
	a.storageLimit = 1
	request("PUT", `{"revision":1,"snapshot":[]}`, 200)
}
