package main

import (
	"database/sql"
	"net/http"
	"strconv"
	"strings"

	"just-board/internal/web"
)

const accessQuery = `SELECT d.id,d.name,CASE WHEN d.owner=? THEN 3 ELSE coalesce(max(g.role),0) END AS effective
 FROM drawings d LEFT JOIN grants g ON g.drawing=d.id AND (g.account=? OR g.team IN (SELECT team FROM memberships WHERE account=?))`

type drawing struct {
	ID   int
	Name string
	Role int
}
type grant struct {
	ID, Role     int
	Source, Name string
}

func storageMB(bytes int64) string {
    return strconv.FormatFloat(float64(bytes)/1e6, 'f', -1, 64)
}

func storageUsed(db interface{ QueryRow(string, ...any) *sql.Row }, owner int) (int64, error) {
	var used int64
	err := db.QueryRow("SELECT coalesce(sum(length(CAST(snapshot AS BLOB))),0) FROM drawings WHERE owner=?", owner).Scan(&used)
	return used, err
}

func (a *app) drawings(w http.ResponseWriter, r *http.Request, u user) {
	path := strings.TrimPrefix(r.URL.Path, "/drawings")
	if path == "" {
		if r.Method == "POST" {
			name := strings.TrimSpace(r.PostForm.Get("name"))
			if name == "" || len([]rune(name)) > 100 {
				w.WriteHeader(400)
				return
			}
			tx, err := a.db.Begin()
			if err != nil {
				w.WriteHeader(500)
				return
			}
			defer tx.Rollback()
			used, err := storageUsed(tx, u.id)
			if err != nil {
				w.WriteHeader(500)
				return
			}
			if used > a.storageLimit-int64(len("[]")) {
				http.Error(w, "Account storage limit reached. Reduce the size of your drawings before creating another.", http.StatusInsufficientStorage)
				return
			}
			result, err := tx.Exec("INSERT INTO drawings(owner,name) VALUES(?,?)", u.id, name)
			if err != nil || tx.Commit() != nil {
				w.WriteHeader(500)
				return
			}
			id, _ := result.LastInsertId()
			http.Redirect(w, r, "/drawings/"+strconv.FormatInt(id, 10), 303)
			return
		}
		used, err := storageUsed(a.db, u.id)
		if err != nil {
			w.WriteHeader(500)
			return
		}
		rows, err := a.db.Query(accessQuery+" GROUP BY d.id HAVING effective>0 ORDER BY d.name", u.id, u.id, u.id)
		if err != nil {
			w.WriteHeader(500)
			return
		}
		defer rows.Close()
		var list []drawing
		for rows.Next() {
			var item drawing
			if rows.Scan(&item.ID, &item.Name, &item.Role) != nil {
				w.WriteHeader(500)
				return
			}
			list = append(list, item)
		}
		render(w, "drawings", map[string]any{"CSRF": u.csrf, "List": list, "Used": storageMB(used), "Limit": storageMB(a.storageLimit)})
		return
	}
	id, err := strconv.Atoi(strings.TrimPrefix(path, "/"))
	if err != nil || id < 1 {
		w.WriteHeader(404)
		return
	}
	tx, err := a.db.Begin()
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	var d drawing
	if tx.QueryRow(accessQuery+" WHERE d.id=? GROUP BY d.id", u.id, u.id, u.id, id).Scan(&d.ID, &d.Name, &d.Role) != nil || d.Role == 0 {
		w.WriteHeader(404)
		return
	}
	if r.Method == "POST" {
		if d.Role != 3 {
			w.WriteHeader(403)
			return
		}
		a.share(w, r, u, tx, id)
		return
	}
	if r.URL.Query().Get("share") != "1" {
		r.URL.Path = "/"
		http.FileServer(http.FS(web.Site)).ServeHTTP(w, r)
		return
	}
	rows, err := tx.Query(`SELECT coalesce(g.team,g.account),g.role,CASE WHEN g.team IS NULL THEN 'account' ELSE 'team' END,coalesce(t.name,a.email)
 FROM grants g LEFT JOIN teams t ON t.id=g.team LEFT JOIN accounts a ON a.id=g.account WHERE g.drawing=? AND (?=3 OR g.account=? OR g.team IN (SELECT team FROM memberships WHERE account=?))`, id, d.Role, u.id, u.id)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	var grants []grant
	for rows.Next() {
		var g grant
		if rows.Scan(&g.ID, &g.Role, &g.Source, &g.Name) == nil {
			grants = append(grants, g)
		}
	}
	rows.Close()
	data := map[string]any{"CSRF": u.csrf, "Drawing": d, "Grants": grants}
	if d.Role == 3 {
		rows, err = tx.Query("SELECT id,name FROM teams JOIN memberships ON team=id WHERE account=?", u.id)
		if err != nil {
			w.WriteHeader(500)
			return
		}
		var teams []team
		for rows.Next() {
			var t team
			if rows.Scan(&t.ID, &t.Name) == nil {
				teams = append(teams, t)
			}
		}
		rows.Close()
		data["Teams"] = teams
		if tx.Commit() != nil {
			w.WriteHeader(500)
			return
		}
		data["Pending"] = a.pending("drawing=?", id)
	}
	render(w, "share", data)
}

func (a *app) share(w http.ResponseWriter, r *http.Request, u user, tx *sql.Tx, id int) {
	form := r.PostForm
	target, _ := strconv.Atoi(form.Get("target"))
	role, _ := strconv.Atoi(form.Get("role"))
	action := form.Get("action")
	source := form.Get("source")
	if (action == "set" || action == "invite") && role != 1 && role != 2 {
		w.WriteHeader(400)
		return
	}
	var err error
	switch action {
	case "rename":
		name := strings.TrimSpace(form.Get("name"))
		if name == "" || len([]rune(name)) > 100 {
			w.WriteHeader(400)
			return
		}
		_, err = tx.Exec("UPDATE drawings SET name=? WHERE id=?", name, id)
	case "invite":
		a.invite(w, tx, u, emailAddress(form.Get("email")), 0, id, role)
		return
	case "cancel":
		_, err = tx.Exec("DELETE FROM invitations WHERE drawing=? AND id=?", id, form.Get("invite"))
	case "set", "revoke":
		if source != "account" && source != "team" {
			w.WriteHeader(400)
			return
		}
		if action == "revoke" {
			_, err = tx.Exec("DELETE FROM grants WHERE drawing=? AND "+source+"=?", id, target)
		} else if source == "account" {
			_, err = tx.Exec("UPDATE grants SET role=? WHERE drawing=? AND account=?", role, id, target)
		} else {
			result, e := tx.Exec(`INSERT INTO grants(drawing,team,role) SELECT ?,team,? FROM memberships WHERE account=? AND team=? ON CONFLICT(drawing,team) DO UPDATE SET role=excluded.role`, id, role, u.id, target)
			if e != nil {
				w.WriteHeader(500)
				return
			}
			if count, _ := result.RowsAffected(); count == 0 {
				_, err = tx.Exec("UPDATE grants SET role=? WHERE drawing=? AND team=?", role, id, target)
			}
		}
	default:
		w.WriteHeader(400)
		return
	}
	if err != nil || tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	http.Redirect(w, r, r.URL.Path+"?share=1", 303)
}
