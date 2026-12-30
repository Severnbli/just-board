package main

import (
	"database/sql"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type team struct {
	ID      int
	Name    string
	Owner   bool
	Members []member
	Pending []invitation
}
type member struct {
	ID   int
	Name string
}
type invitation struct{ ID, Email, Name string }

func (a *app) account(w http.ResponseWriter, r *http.Request, u user) {
	data := map[string]any{"Name": u.nickname, "Email": u.email, "CSRF": u.csrf, "Next": nextPath(r.URL.Query().Get("next"))}
	rows, err := a.db.Query(`SELECT t.id,t.name,t.creator=? FROM teams t JOIN memberships m ON m.team=t.id WHERE m.account=? ORDER BY t.name`, u.id, u.id)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	var teams []team
	for rows.Next() {
		var t team
		if rows.Scan(&t.ID, &t.Name, &t.Owner) != nil {
			rows.Close()
			w.WriteHeader(500)
			return
		}
		teams = append(teams, t)
	}
	rows.Close()
	for i := range teams {
		t := &teams[i]
		rows, err = a.db.Query("SELECT id,nickname FROM accounts JOIN memberships ON account=id WHERE team=? ORDER BY nickname", t.ID)
		if err != nil {
			w.WriteHeader(500)
			return
		}
		for rows.Next() {
			var m member
			if rows.Scan(&m.ID, &m.Name) == nil {
				t.Members = append(t.Members, m)
			}
		}
		rows.Close()
		if t.Owner {
			t.Pending = a.pending("team=?", t.ID)
		}
	}
	data["Teams"] = teams
	data["Invites"] = a.pending("email=?", u.email)
	data["ID"] = u.id
	render(w, "account", data)
}

func (a *app) pending(filter string, value any) []invitation {
	rows, err := a.db.Query(`SELECT i.id,i.email,coalesce(t.name,d.name) FROM invitations i LEFT JOIN teams t ON i.team=t.id LEFT JOIN drawings d ON i.drawing=d.id WHERE expires>? AND `+filter, time.Now().Unix(), value)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var list []invitation
	for rows.Next() {
		var invite invitation
		if rows.Scan(&invite.ID, &invite.Email, &invite.Name) == nil {
			list = append(list, invite)
		}
	}
	return list
}

func (a *app) teamAction(w http.ResponseWriter, r *http.Request, u user) {
	if r.Method != "POST" {
		w.WriteHeader(405)
		return
	}
	form := r.PostForm
	tx, err := a.db.Begin()
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	id, _ := strconv.Atoi(form.Get("team"))
	action := form.Get("action")
	if action == "rename" || action == "delete" || action == "invite" {
		var creator int
		if tx.QueryRow("SELECT creator FROM teams WHERE id=?", id).Scan(&creator) != nil || creator != u.id {
			w.WriteHeader(403)
			return
		}
	}
	switch action {
	case "create", "rename":
		name := strings.TrimSpace(form.Get("name"))
		if name == "" || len([]rune(name)) > 80 {
			w.WriteHeader(400)
			return
		}
		if action == "rename" {
			_, err = tx.Exec("UPDATE teams SET name=? WHERE id=? AND creator=?", name, id, u.id)
			break
		}
		result, e := tx.Exec("INSERT INTO teams(name,creator) VALUES(?,?)", name, u.id)
		if e != nil {
			w.WriteHeader(500)
			return
		}
		teamID, _ := result.LastInsertId()
		_, err = tx.Exec("INSERT INTO memberships VALUES(?,?)", teamID, u.id)
	case "delete":
		_, err = tx.Exec("DELETE FROM teams WHERE id=? AND creator=?", id, u.id)
	case "leave":
		_, err = tx.Exec("DELETE FROM memberships WHERE team=? AND account=? AND team IN (SELECT id FROM teams WHERE creator!=?)", id, u.id, u.id)
	case "remove":
		_, err = tx.Exec("DELETE FROM memberships WHERE team=? AND account=? AND account!=? AND team IN (SELECT id FROM teams WHERE creator=?)", id, form.Get("member"), u.id, u.id)
	case "cancel":
		_, err = tx.Exec("DELETE FROM invitations WHERE id=? AND sender=? AND team=?", form.Get("invite"), u.id, id)
	case "invite":
		a.invite(w, tx, u, emailAddress(form.Get("email")), id, 0, 0)
		return
	default:
		w.WriteHeader(400)
		return
	}
	if err != nil || tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	http.Redirect(w, r, "/account", 303)
}

func (a *app) invite(w http.ResponseWriter, tx *sql.Tx, u user, email string, team, drawing, role int) {
	if email == "" {
		w.WriteHeader(400)
		return
	}
	if !limit(tx, "sender", strconv.Itoa(u.id), 20, 0) || !limit(tx, "recipient", email, 5, 0) {
		w.WriteHeader(429)
		return
	}
	id := token()
	var result sql.Result
	var err error
	expires := time.Now().Unix() + 7*86400
	if team != 0 {
		result, err = tx.Exec(`INSERT INTO invitations(id,email,sender,team,expires) SELECT ?,email,?,?,? FROM accounts WHERE email=? AND NOT EXISTS(SELECT 1 FROM memberships WHERE team=? AND account=accounts.id)`, id, u.id, team, expires, email, team)
	} else {
		result, err = tx.Exec("INSERT INTO invitations(id,email,sender,drawing,role,expires) VALUES(?,?,?,?,?,?)", id, email, u.id, drawing, role, expires)
	}
	if err != nil || tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	if count, _ := result.RowsAffected(); count == 1 {
		message := emailMessage{Invitation: a.origin + "/invitations/" + id}
		switch {
		case team != 0:
			message.InvitationText = "You’re invited to join a team on Just Board."
		case role == 2:
			message.InvitationText = "You’re invited to edit a drawing on Just Board."
		default:
			message.InvitationText = "You’re invited to view a drawing on Just Board."
		}
		if a.send(email, message) != nil {
			a.db.Exec("DELETE FROM invitations WHERE id=?", id)
		}
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Write([]byte("Invitation request received."))
}

func (a *app) invitation(w http.ResponseWriter, r *http.Request, u user) {
	id := strings.TrimPrefix(r.URL.Path, "/invitations/")
	tx, err := a.db.Begin()
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	var team, drawing, role int
	var name, publicID string
	err = tx.QueryRow(`SELECT coalesce(team,0),coalesce(drawing,0),coalesce(role,0),coalesce(t.name,d.name),coalesce(d.public_id,'') FROM invitations i LEFT JOIN teams t ON t.id=i.team LEFT JOIN drawings d ON d.id=i.drawing WHERE i.id=? AND email=? AND expires>?`, id, u.email, time.Now().Unix()).Scan(&team, &drawing, &role, &name, &publicID)
	if err != nil {
		w.WriteHeader(404)
		return
	}
	if r.Method == "GET" {
		render(w, "invitation", map[string]any{"Name": name, "CSRF": u.csrf})
		return
	}
	next := "/account"
	if team != 0 {
		_, err = tx.Exec("INSERT OR IGNORE INTO memberships VALUES(?,?)", team, u.id)
	} else {
		_, err = tx.Exec("INSERT INTO grants(drawing,account,role) VALUES(?,?,?) ON CONFLICT(drawing,account) DO UPDATE SET role=excluded.role", drawing, u.id, role)
		next = "/drawings/" + publicID
	}
	if err == nil {
		_, err = tx.Exec("DELETE FROM invitations WHERE id=?", id)
	}
	if err != nil || tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	http.Redirect(w, r, next, 303)
}
