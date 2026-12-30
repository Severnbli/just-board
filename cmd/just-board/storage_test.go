package main

import (
	"path/filepath"
	"testing"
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
