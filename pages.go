package main

import (
	"html/template"
	"net/http"
)

var pages = template.Must(template.New("pages").Parse(`
{{define "start"}}<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Just Board</title><link rel="stylesheet" href="/assets/pages.css"><body><section>{{end}}
{{define "login"}}{{template "start"}}<h1>Sign in</h1>
<form id="request" method="post" action="/auth/code"><label>Email<input type="email" name="email" required autocomplete="email"></label>
<div id="challenge" data-key="{{.}}"></div><button disabled>Send code</button></form>
<form id="verify" method="post" action="/auth/verify" hidden><label>Sign-in code<input name="code" required inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code"></label><button>Sign in</button></form>
<p role="status"></p><script src="/assets/login.js"></script><script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=ready" async defer></script></section></body></html>{{end}}
{{define "csrf"}}<input type="hidden" name="csrf" value="{{.CSRF}}">{{end}}
{{define "invitation"}}{{template "start"}}<h1>Invitation</h1><p>{{.Name}}</p><form method="post">{{template "csrf" .}}<button>Accept invitation</button></form><a href="/account">Account</a></section></body></html>{{end}}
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
