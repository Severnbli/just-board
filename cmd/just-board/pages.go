package main

import (
	"fmt"
	"html/template"
	"net/http"
)

func edit(csrf, name string, id any, team bool) map[string]any {
	kind, path := "Board", fmt.Sprintf("/boards/%s", id)
	if team {
		kind, path = "Team", "/teams"
	}
	return map[string]any{"CSRF": csrf, "Name": name, "ID": id, "Team": team, "Kind": kind, "URL": path}
}

var notices = map[string]string{
	"invited":     "Invitation request received.",
	"wait":        "Please wait before sending another invitation to this address.",
	"pending":     "An invitation is already pending. Use Resend when available.",
	"limited":     "Invitation limit reached. Try again in 15 minutes.",
	"failed":      "Email delivery failed. Try again later.",
	"unavailable": "This invitation is no longer available.",
	"invalid":     "Enter a valid email address.",
	"saved":       "Changes saved.",
	"deleted":     "Deleted.",
}

var pages = template.Must(template.New("pages").Funcs(template.FuncMap{"edit": edit}).Parse(`
{{define "start"}}<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>{{if .}}Just Board – Online drawing board{{else}}Just Board{{end}}</title>
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" href="/assets/icon-96.png" type="image/png" sizes="96x96">
<link rel="apple-touch-icon" href="/assets/icon-180.png" sizes="180x180">
<meta name="theme-color" content="#4744cf">
{{if .}}
<meta name="robots" content="index, follow, max-image-preview:large">
<link rel="canonical" href="{{.}}/login">
<meta name="description" content="Draw diagrams with circles, squares, notes and links in Just Board. Sign in to save and share boards with your team.">
<meta property="og:type" content="website">
<meta property="og:url" content="{{.}}/login">
<meta property="og:title" content="Just Board – Online drawing board">
<meta property="og:description" content="Draw diagrams with circles, squares, notes and links in Just Board.">
<meta property="og:image" content="{{.}}/assets/preview.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Just Board logo beside a circle linked to a square on a dotted grid">
<meta name="twitter:card" content="summary_large_image">
{{end}}
<link rel="stylesheet" href="/assets/pages.css"><script defer src="/assets/pages.js"></script><body><main><header><strong class="brand">Just Board</strong>{{end}}
{{define "icon"}}<svg class="menu-icon" aria-hidden="true"><use href="/assets/menu.svg#{{.}}"></use></svg>{{end}}
{{define "content"}}</header><section>{{end}}
{{define "notice"}}<p class="notice" role="status">{{.Notice}}</p>{{end}}
{{define "resend"}}<button name="action" value="resend" data-wait="{{.Wait}}" {{if .Wait}}disabled{{end}}>Resend{{if .Wait}} in {{.Wait}}s{{end}}</button>{{end}}
{{define "embed"}}{{template "start"}}{{template "content"}}
<div id="embed"><h1>Open board</h1>
<p id="instructions">Authorize Just Board in a new tab to use your session here.</p>
<button id="authorize">Authorize</button><button id="open-board" hidden>Open</button>
<p class="notice" role="status"></p></div></section></main></body></html>{{end}}
{{define "verifyEmbed"}}{{template "start"}}{{template "content"}}
<div id="embed"><h1>Verify embed</h1>
<p>Allow embedded boards to use your Just Board session for {{.Email}}.</p>
<form method="post">{{template "csrf" .}}<button>Verify embed</button></form>
</div></section></main></body></html>{{end}}
{{define "verified"}}{{template "start"}}{{template "content"}}
<div id="embed" data-verified><h1>Embed verified</h1>
<p>Close this tab and select Open on the embedded board.</p></div></section></main></body></html>{{end}}
{{define "login"}}{{template "start" .origin}}{{template "content"}}<h1>Sign in</h1>
<p>Draw diagrams with circles, squares, notes and links. Sign in to save and share boards with your team.</p>
<form id="request" method="post" action="/auth/code"><label>Email<input type="email" name="email" required autocomplete="email"></label>
{{if .siteKey}}<div id="challenge" data-key="{{.siteKey}}"></div>{{end}}<button{{if .siteKey}} disabled{{end}}>Send code</button></form>
<form id="verify" method="post" action="/auth/verify" hidden><label>Sign-in code<input name="code" required inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code"></label><button>Sign in</button></form>
<p class="notice" role="status"></p><script src="/assets/login.js"></script>{{if .siteKey}}<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=ready" async defer></script>{{end}}</section></main></body></html>{{end}}
{{define "csrf"}}<input type="hidden" name="csrf" value="{{.CSRF}}">{{end}}
{{define "invitation"}}{{template "start"}}<a href="/account">{{template "icon" "account"}}Account</a>{{template "content"}}<h1>Invitation</h1><p>{{.Name}}</p><form method="post">{{template "csrf" .}}<button>Accept invitation</button></form></section></main></body></html>{{end}}
{{define "role"}}{{if eq . 3}}Owner{{else if eq . 2}}Editor{{else}}Viewer{{end}}{{end}}
{{define "roles"}}<select name="role" aria-label="Access level"><option value="1">Viewer</option><option value="2" {{if eq . 2}}selected{{end}}>Editor</option></select>{{end}}
{{define "edit"}}
<button class="pencil" type="button" aria-label="Edit {{.Name}}" popovertarget="{{.Kind}}-{{.ID}}">
<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 16 16 4a3 3 0 0 1 4 4L8 20l-5 1zM14 6l4 4"/></svg></button>
<div class="panel edit" popover id="{{.Kind}}-{{.ID}}">
<form method="post" action="{{.URL}}">
{{template "csrf" .}}{{if .Team}}<input type="hidden" name="team" value="{{.ID}}">{{end}}
<label>{{.Kind}} name<input name="name" value="{{.Name}}" required maxlength="{{if .Team}}80{{else}}100{{end}}"></label>
<button name="action" value="rename">Rename</button>
<button type="button" class="danger" data-delete="{{.Kind}}">Delete</button>
</form>
</div>{{end}}
{{define "confirm"}}<dialog class="panel" id="confirm" aria-labelledby="question">
<h2 id="question"></h2><p></p><button autofocus type="button">Cancel</button> <button type="button" class="danger" value="delete">Delete</button>
</dialog>{{end}}
{{define "drawings"}}{{template "start"}}<a href="/account">{{template "icon" "account"}}Account</a>{{template "content"}}<h1>{{template "icon" "boards"}}Boards</h1>{{template "notice" .}}
<p>Storage for boards you own – {{.Used}} of {{.Limit}} MB</p>
<form method="post">{{template "csrf" .}}<label>Board name<input name="name" required maxlength="100"></label><button>Create board</button></form>
{{range .List}}<article><a class="drawing" href="/boards/{{.PublicID}}">{{.Name}}</a><span>{{template "role" .Role}}</span> <a href="/boards/{{.PublicID}}?share=1" data-share>Sharing</a>
{{if eq .Role 3}}{{template "edit" (edit $.CSRF .Name .PublicID false)}}{{end}}</article>{{else}}<p>Create your first board to get started.</p>{{end}}{{template "confirm"}}</section></main></body></html>{{end}}
{{define "share"}}{{template "start"}}<a href="/boards">{{template "icon" "boards"}}Boards</a> <a href="/boards/{{.Drawing.PublicID}}">Open board</a>{{template "content"}}<h1>{{.Drawing.Name}}</h1>{{template "notice" .}}
<p>{{template "role" .Drawing.Role}}</p>
{{if eq .Drawing.Role 3}}
<form method="post" action="/boards/{{$.Drawing.PublicID}}?share=1">{{template "csrf" .}}<label>Invite by email<input type="email" name="email" required></label>{{template "roles" 1}} <button name="action" value="invite">Invite</button></form>
{{if .Teams}}<form method="post" action="/boards/{{$.Drawing.PublicID}}?share=1">{{template "csrf" .}}<input type="hidden" name="source" value="team"><select name="target" aria-label="Team">{{range .Teams}}<option value="{{.ID}}">{{.Name}}</option>{{end}}</select> {{template "roles" 1}} <button name="action" value="set">Add team</button></form>{{end}}
{{if .Pending}}<h3>Pending invitations</h3>{{end}}{{range .Pending}}<form method="post" action="/boards/{{$.Drawing.PublicID}}?share=1">{{template "csrf" $}}<input type="hidden" name="invite" value="{{.ID}}">{{.Email}} {{template "resend" .}} <button name="action" value="cancel">Cancel invitation</button></form>{{end}}
{{end}}
<h2>Access</h2>{{range .Grants}}<form method="post" action="/boards/{{$.Drawing.PublicID}}?share=1">{{template "csrf" $}}<input type="hidden" name="source" value="{{.Source}}"><input type="hidden" name="target" value="{{.ID}}">{{.Name}} ({{.Source}}) {{if eq $.Drawing.Role 3}}{{template "roles" .Role}} <button name="action" value="set">Save</button> <button name="action" value="revoke">Revoke</button>{{else}}{{template "role" .Role}}{{end}}</form>{{end}}</section></main></body></html>{{end}}
{{define "account"}}{{template "start"}}<a href="/boards">{{template "icon" "boards"}}Boards</a>{{template "content"}}<h1>{{template "icon" "account"}}Account</h1>{{template "notice" .}}<p>{{.Email}}</p>
<form method="post"><input type="hidden" name="csrf" value="{{.CSRF}}"><input type="hidden" name="next" value="{{.Next}}"><label>Nickname<input name="nickname" value="{{.Name}}" maxlength="40" required></label><button>Save</button></form>
{{if .Name}}
<h2>Invitations</h2>{{range .Invites}}<p><a href="/invitations/{{.ID}}">{{.Name}}</a></p>{{else}}<p>No pending invitations</p>{{end}}
<h2>{{template "icon" "teams"}}Teams</h2>
<form method="post" action="/teams">{{template "csrf" .}}<label>Team name<input name="name" maxlength="80" required></label><button name="action" value="create">Create team</button></form>
{{range .Teams}}{{$team:=.}}<article><h3>{{.Name}}</h3>{{if .Owner}}{{template "edit" (edit $.CSRF .Name .ID true)}}{{end}}</article>
{{range .Members}}<form method="post" action="/teams">{{template "csrf" $}}<input type="hidden" name="team" value="{{$team.ID}}"><input type="hidden" name="member" value="{{.ID}}">{{.Name}} {{if and $team.Owner (ne .ID $.ID)}}<button name="action" value="remove">Remove</button>{{end}}</form>{{end}}
<form method="post" action="/teams">{{template "csrf" $}}<input type="hidden" name="team" value="{{.ID}}">{{if .Owner}}<label>Invite by email<input type="email" name="email" required></label><button name="action" value="invite">Invite</button>{{else}}<button name="action" value="leave">Leave team</button>{{end}}</form>
{{if .Pending}}<h3>Pending invitations</h3>{{end}}{{range .Pending}}<form method="post" action="/teams">{{template "csrf" $}}<input type="hidden" name="team" value="{{$team.ID}}"><input type="hidden" name="invite" value="{{.ID}}">{{.Email}} {{template "resend" .}} <button name="action" value="cancel">Cancel invitation</button></form>{{end}}
{{end}}{{end}}
{{template "confirm"}}<form method="post" action="/logout"><input type="hidden" name="csrf" value="{{.CSRF}}"><button>Sign out</button></form></section></main></body></html>{{end}}
`))

func render(w http.ResponseWriter, name string, value any) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	pages.ExecuteTemplate(w, name, value)
}
