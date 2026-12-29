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
{{define "account"}}{{template "start"}}<h1>Account</h1><p>{{.Email}}</p>
<form method="post"><input type="hidden" name="csrf" value="{{.CSRF}}"><input type="hidden" name="next" value="{{.Next}}"><label>Nickname<input name="nickname" value="{{.Name}}" maxlength="40" required></label><button>Save</button></form>
<form method="post" action="/logout"><input type="hidden" name="csrf" value="{{.CSRF}}"><button>Sign out</button></form></section></body></html>{{end}}
`))

func render(w http.ResponseWriter, name string, value any) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	pages.ExecuteTemplate(w, name, value)
}
