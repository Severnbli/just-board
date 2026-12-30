package main

import (
	"html/template"
	"net/http"
)

var pages = template.Must(template.New("pages").Parse(`
{{define "start"}}<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Just Board</title><link rel="stylesheet" href="/assets/pages.css"><body><section>{{end}}
{{define "login"}}{{template "start"}}<h1>Sign in</h1>
<form id="request" method="post" action="/auth/code"><label>Email<input type="email" name="email" required autocomplete="email"></label>
{{if .}}<div id="challenge" data-key="{{.}}"></div>{{end}}<button{{if .}} disabled{{end}}>Send code</button></form>
<form id="verify" method="post" action="/auth/verify" hidden><label>Sign-in code<input name="code" required inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code"></label><button>Sign in</button></form>
<p role="status"></p><script src="/assets/login.js"></script>{{if .}}<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=ready" async defer></script>{{end}}</section></body></html>{{end}}
{{define "csrf"}}<input type="hidden" name="csrf" value="{{.CSRF}}">{{end}}
{{define "invitation"}}{{template "start"}}<h1>Invitation</h1><p>{{.Name}}</p><form method="post">{{template "csrf" .}}<button>Accept invitation</button></form><a href="/account">Account</a></section></body></html>{{end}}
{{define "role"}}{{if eq . 3}}Owner{{else if eq . 2}}Editor{{else}}Viewer{{end}}{{end}}
{{define "roles"}}<select name="role"><option value="1">Viewer</option><option value="2" {{if eq . 2}}selected{{end}}>Editor</option></select>{{end}}
{{define "drawings"}}{{template "start"}}<a href="/account">Account</a><h1>Drawings</h1>
<form method="post">{{template "csrf" .}}<label>Drawing name<input name="name" required maxlength="100"></label><button>Create drawing</button></form>
{{range .List}}<p><a href="/drawings/{{.ID}}">{{.Name}}</a> {{template "role" .Role}} · <a href="/drawings/{{.ID}}?share=1">Sharing</a></p>{{end}}</section></body></html>{{end}}
{{define "share"}}{{template "start"}}<a href="/drawings">Drawings</a> · <a href="/drawings/{{.Drawing.ID}}">Open drawing</a><h1>{{.Drawing.Name}}</h1>
<p>{{template "role" .Drawing.Role}}</p>
{{if eq .Drawing.Role 3}}
<form method="post">{{template "csrf" .}}<label>Name<input name="name" value="{{.Drawing.Name}}" required maxlength="100"></label><button name="action" value="rename">Rename</button></form>
<form method="post">{{template "csrf" .}}<label>Invite by email<input type="email" name="email" required></label>{{template "roles" 1}} <button name="action" value="invite">Invite</button></form>
{{if .Teams}}<form method="post">{{template "csrf" .}}<input type="hidden" name="source" value="team"><select name="target">{{range .Teams}}<option value="{{.ID}}">{{.Name}}</option>{{end}}</select> {{template "roles" 1}} <button name="action" value="set">Add team</button></form>{{end}}
{{range .Pending}}<form method="post">{{template "csrf" $}}<input type="hidden" name="invite" value="{{.ID}}">{{.Email}} <button name="action" value="cancel">Cancel invitation</button></form>{{end}}
{{end}}
<h2>Access</h2>{{range .Grants}}<form method="post">{{template "csrf" $}}<input type="hidden" name="source" value="{{.Source}}"><input type="hidden" name="target" value="{{.ID}}">{{.Name}} ({{.Source}}) {{if eq $.Drawing.Role 3}}{{template "roles" .Role}} <button name="action" value="set">Save</button> <button name="action" value="revoke">Revoke</button>{{else}}{{template "role" .Role}}{{end}}</form>{{end}}</section></body></html>{{end}}
{{define "account"}}{{template "start"}}<a href="/drawings">Drawings</a><h1>Account</h1><p>{{.Email}}</p>
<form method="post"><input type="hidden" name="csrf" value="{{.CSRF}}"><input type="hidden" name="next" value="{{.Next}}"><label>Nickname<input name="nickname" value="{{.Name}}" maxlength="40" required></label><button>Save</button></form>
{{if .Name}}
<h2>Invitations</h2>{{range .Invites}}<p><a href="/invitations/{{.ID}}">{{.Name}}</a></p>{{else}}<p>No pending invitations</p>{{end}}
<h2>Teams</h2>
<form method="post" action="/teams">{{template "csrf" .}}<label>Team name<input name="name" maxlength="80" required></label><button name="action" value="create">Create team</button></form>
{{range .Teams}}{{$team:=.}}<h3>{{.Name}}</h3>
{{range .Members}}<form method="post" action="/teams">{{template "csrf" $}}<input type="hidden" name="team" value="{{$team.ID}}"><input type="hidden" name="member" value="{{.ID}}">{{.Name}} {{if and $team.Owner (ne .ID $.ID)}}<button name="action" value="remove">Remove</button>{{end}}</form>{{end}}
<form method="post" action="/teams">{{template "csrf" $}}<input type="hidden" name="team" value="{{.ID}}">{{if .Owner}}<label>Invite by email<input type="email" name="email" required></label><button name="action" value="invite">Invite</button>{{else}}<button name="action" value="leave">Leave team</button>{{end}}</form>
{{range .Pending}}<form method="post" action="/teams">{{template "csrf" $}}<input type="hidden" name="team" value="{{$team.ID}}"><input type="hidden" name="invite" value="{{.ID}}">{{.Email}} <button name="action" value="cancel">Cancel invitation</button></form>{{end}}
{{end}}{{end}}
<form method="post" action="/logout"><input type="hidden" name="csrf" value="{{.CSRF}}"><button>Sign out</button></form></section></body></html>{{end}}
`))

func render(w http.ResponseWriter, name string, value any) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	pages.ExecuteTemplate(w, name, value)
}
