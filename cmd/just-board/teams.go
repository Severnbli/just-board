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

const invitationLifetime = 7 * 86400

type invitation struct {
	ID, Email, Name string
	Wait            int64
}

func (a *app) account(w http.ResponseWriter, r *http.Request, u user) {
	data := map[string]any{"Notice": notices[r.URL.Query().Get("notice")], "Name": u.nickname, "Email": u.email, "CSRF": u.csrf, "Next": nextPath(r.URL.Query().Get("next"))}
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
	rows, err := a.db.Query(`SELECT i.id,i.email,coalesce(t.name,d.name),i.expires FROM invitations i LEFT JOIN teams t ON i.team=t.id LEFT JOIN drawings d ON i.drawing=d.id WHERE expires>? AND `+filter, time.Now().Unix(), value)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var list []invitation
	for rows.Next() {
		var invite invitation
		var expires int64
		if rows.Scan(&invite.ID, &invite.Email, &invite.Name, &expires) == nil {
			invite.Wait = max(0, expires-invitationLifetime+int64(a.delay)-time.Now().Unix())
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
	if action == "rename" || action == "delete" || action == "invite" || action == "resend" {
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
	case "invite", "resend":
		a.invite(w, r, tx, u, id, 0, 0)
		return
	default:
		w.WriteHeader(400)
		return
	}
	if err != nil || tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	notice := "saved"
	if action == "delete" {
		notice = "deleted"
	}
	http.Redirect(w, r, "/account?notice="+notice, 303)
}

func (a *app) invite(w http.ResponseWriter, r *http.Request, tx *sql.Tx, u user, team, drawing, role int) {
	target := "/account?"
	if drawing != 0 {
		target = r.URL.Path + "?share=1&"
	}
	notify := func(key string) {
		http.Redirect(w, r, target+"notice="+key, http.StatusSeeOther)
	}
	now := time.Now().Unix()
	expires := now + invitationLifetime
	form := r.PostForm
	email := emailAddress(form.Get("email"))
	id := form.Get("invite")
	resend := form.Get("action") == "resend"
	var result sql.Result
	var err error
	if resend {
		var previous int64
		err = tx.QueryRow(`SELECT email,coalesce(role,0),expires FROM invitations
			WHERE id=? AND sender=? AND team IS ? AND drawing IS ? AND expires>?`,
			id, u.id, nullableID(team), nullableID(drawing), now).Scan(&email, &role, &previous)
		if err != nil {
			notify("unavailable")
			return
		}
		if previous-invitationLifetime+int64(a.delay) > now {
			notify("wait")
			return
		}
		result, err = tx.Exec("UPDATE invitations SET expires=? WHERE id=?", expires, id)
	} else {
		if email == "" {
			notify("invalid")
			return
		}
		var pending bool
		err = tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM invitations WHERE email=? AND team IS ? AND drawing IS ? AND expires>?)`,
			email, nullableID(team), nullableID(drawing), now).Scan(&pending)
		if err != nil {
			w.WriteHeader(500)
			return
		}
		if pending {
			notify("pending")
			return
		}
		id = token()
		if team != 0 {
			result, err = tx.Exec(`INSERT INTO invitations(id,email,sender,team,expires) SELECT ?,email,?,?,? FROM accounts WHERE email=? AND NOT EXISTS(SELECT 1 FROM memberships WHERE team=? AND account=accounts.id)`, id, u.id, team, expires, email, team)
		} else {
			result, err = tx.Exec("INSERT INTO invitations(id,email,sender,drawing,role,expires) VALUES(?,?,?,?,?,?)", id, email, u.id, drawing, role, expires)
		}
	}
	if err != nil {
		w.WriteHeader(500)
		return
	}
	var latest int64
	if err := tx.QueryRow("SELECT coalesce(max(created),0) FROM attempts WHERE kind='recipient' AND subject=?", email).Scan(&latest); err != nil {
		w.WriteHeader(500)
		return
	}
	if now-latest < int64(a.delay) {
		notify("wait")
		return
	}
	if !limit(tx, "sender", strconv.Itoa(u.id), a.senderLimit, 0) || !limit(tx, "recipient", email, a.recipient, 0) || !a.allowEmail(tx) {
		notify("limited")
		return
	}
	if tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	if count, _ := result.RowsAffected(); count == 1 {
		message := emailMessage{Invitation: a.origin + "/invitations/" + id}
		switch {
		case team != 0:
			message.InvitationText = "You’re invited to join a team on Just Board."
		case role == 2:
			message.InvitationText = "You’re invited to edit a board on Just Board."
		default:
			message.InvitationText = "You’re invited to view a board on Just Board."
		}
		if a.send(email, message) != nil {
			if !resend {
				a.db.Exec("DELETE FROM invitations WHERE id=? AND expires=?", id, expires)
			}
			notify("failed")
			return
		}
	}
	notify("invited")
}

func nullableID(id int) any {
	if id == 0 {
		return nil
	}
	return id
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
