package main

import (
	"database/sql"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestBackupRestore(t *testing.T) {
	dir := t.TempDir()
	db, err := openStore(filepath.Join(dir, "board.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec("INSERT INTO sessions VALUES(x'01',1,10)"); err == nil {
		t.Fatal("missing foreign key enforcement")
	}
	_, err = db.Exec(`INSERT INTO accounts(email) VALUES('a@example.org');
 INSERT INTO sessions VALUES(x'01',1,10);
 INSERT INTO drawings(owner,name,snapshot,revision) VALUES(1,'Sketch','[{}]',3);`)
	if err != nil {
		t.Fatal(err)
	}
	backup := filepath.Join(dir, "backup.db")
	if _, err = db.Exec("VACUUM INTO ?", backup); err != nil {
		t.Fatal(err)
	}
	restored, err := openStore(backup)
	if err != nil {
		t.Fatal(err)
	}
	defer restored.Close()
	var snapshot string
	err = restored.QueryRow(`SELECT snapshot FROM drawings JOIN accounts ON owner=accounts.id JOIN sessions ON account=accounts.id WHERE email='a@example.org' AND token=x'01' AND revision=3`).Scan(&snapshot)
	if err != nil || snapshot != "[{}]" {
		t.Fatal(snapshot, err)
	}
}

func TestDrawingPublicIDMigration(t *testing.T) {
	path := filepath.Join(t.TempDir(), "old.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(migrations[0] + `
        PRAGMA user_version=1;
        INSERT INTO accounts(email,nickname) VALUES('owner@example.org','Owner');
        INSERT INTO drawings(owner,name) VALUES(1,'Sketch'),(1,'Other');`)
	db.Close()
	if err != nil {
		t.Fatal(err)
	}
	a := testAppAt(t, path)
	if _, err = a.db.Exec("INSERT INTO sessions VALUES(?,1,?)", hash("test"), time.Now().Unix()+600); err != nil {
		t.Fatal(err)
	}
	get := func(path string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", path, nil)
		r.Header.Set("Cookie", "__Host-session=test")
		w := httptest.NewRecorder()
		a.ServeHTTP(w, r)
		return w
	}
	for _, path := range []string{"/drawings", "/drawings/1", "/api/drawings/1"} {
		if get(path).Code != 404 {
			t.Fatalf("unexpected old route %s", path)
		}
	}
	old := get("/boards/1")
	target := old.Header().Get("Location")
	if old.Code != 302 || len(target) != len("/boards/")+64 || nextPath(target) != target {
		t.Fatal(old.Code, target)
	}
	if get("/boards/2").Header().Get("Location") == target || get(target).Code != 200 || get("/api"+target).Code != 200 {
		t.Fatal("drawing IDs must be unique and usable")
	}
	if get("/api/boards/1").Code != 404 || !strings.Contains(get("/boards").Body.String(), target) {
		t.Fatal("expected public drawing links")
	}
}
