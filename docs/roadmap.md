# Just Board roadmap

The shared drawings release supports verified email accounts, teams and drawings across devices. The milestones below describe the implementation and release checks.

## Production and local testing

1. [PR #5](https://github.com/Severnbli/just-board/pull/5) – Document production on the VPS and verify the image published from `main`.
2. [PR #6](https://github.com/Severnbli/just-board/pull/6) – Add a local editor with browser storage for testing drawing tools without an account.

Both PRs target `dev`. See the [deployment guide](deployment.md) for release and verification steps.

## Production setup

- [x] Configure the VPS environment for the existing Turnstile widget, SMTP and HTTPS origin.
- [x] Enable the Nginx site and proxy HTTPS to the Compose service on `127.0.0.1:8765`.
- [x] Start production and verify that [Just Board](https://just-board.severnbli.dev/) serves the editor and WebAssembly over HTTPS.

Live email delivery and Turnstile verification require the HTTPS deployment.

## 1. Persistent storage and deployment

- Run one Go server with SQLite on a persistent Docker volume. Use versioned migrations, foreign keys and transactions for accounts, sessions, challenges, teams, memberships, invitations, drawings and grants.
- Keep the container read-only outside the volume. Add CA certificates for outbound TLS. Document volume ownership, database backup and restore, HTTPS proxy setup and SMTP configuration.
- Load settings at runtime using the names in [the environment template](../.env.example). Keep deployment values in local `.env` and fail startup when required settings are missing. Verify a backup restores accounts, sessions and drawings.

## 2. Email codes and persistent sessions

- [ ] Make Turnstile optional for self-hosted instances. Disable it when both `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET` are absent or blank in `.env`. Reject incomplete configurations at startup when only one key is set.
- With Turnstile disabled, omit the widget and Cloudflare scripts from `/login` and accept email code requests without a CAPTCHA token. Keep email verification and rate limits active.
- With both keys set, provide the public site key only to `/login` and keep the secret on the server. On `POST /auth/code`, verify a fresh token with [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/). Require success, action `auth_code` and the hostname from `PUBLIC_ORIGIN`. Reject timeouts and failures. Reset the widget for retries and resends.
- Generate a random six-digit code with leading zeroes allowed. Store a keyed digest bound to the email and challenge ID. Bind the challenge to the requesting browser with a short-lived HttpOnly cookie. Expire codes after 10 minutes or five failed attempts. Invalidate the previous code on resend.
- Limit requests to three per email and ten per IP per 15 minutes with a 60-second resend delay. Limit verification to 30 attempts per IP per 15 minutes. Give new and returning users the same request response.
- Send through authenticated SMTP with verified TLS, bounded concurrency and timeouts. Use a consistent sender and a subject such as “Your Just Board sign-in code is 123456”. Place the code on its own line near the start of both plain-text and HTML parts. Include expiry and instructions for unsolicited messages. Configure SPF, DKIM and DMARC and disable tracking.
- Support paste, numeric keyboards and `autocomplete="one-time-code"`. Test recognition in target mail clients since support varies.
- On `POST /auth/verify`, consume the code atomically and create or retrieve the account. Store a hash of the fresh session token in SQLite. Set a 30-day `__Host-` cookie with Secure, HttpOnly, SameSite=Lax and Path=/. Logout revokes the session and clears the cookie.
- Preserve the requested drawing or invitation through login using a validated local destination. Require a nickname on first sign-in before entering the editor.

## 3. Account and teams

- Show the verified email, editable nickname, teams, pending invitations and sign-out at `/account`. Accept trimmed nicknames of 1–40 characters. Allow duplicates and identify accounts by stable IDs.
- Let users create teams. Only the creator can invite existing users by email, cancel invitations and remove members. Members can leave. Use a generic invitation response to protect registration status.
- Email links to `/invitations/{id}`. Show the invitation after sign-in and require explicit acceptance by the verified recipient. Expire invitations after seven days. Check expiry, revocation and recipient identity in the acceptance transaction.

## 4. Drawing access

- List owned and shared drawings with effective roles at `/drawings`. Support creation and open the editor at `/drawings/{id}`.
- Let owners rename drawings, invite any email address directly and add teams they belong to. New invitees register before accepting. Only owners can change or revoke grants.
- Offer Viewer for navigation and Editor for content changes. Show each source of access in the sharing panel. Apply the strongest active grant on every read and write. Team grants include future members and end immediately for removed members.

## 5. Autosave and recovery

- Load the shape snapshot, revision and role from `GET /api/drawings/{id}`. Keep undo and redo. Scope viewport and tool preferences to the account and drawing. Leave legacy browser drawings untouched and skip legacy reads.
- Debounce and serialize saves to `PUT /api/drawings/{id}`. Validate size, shape types, numeric bounds, text lengths and link references. Check permissions and the expected revision in the same transaction as the update.
- Show saving, saved, offline and conflict states. Retry transient failures with backoff. Keep an account-scoped recovery draft per drawing and recheck access before restoring it.
- On a stale revision, return HTTP 409 and pause autosave. Preserve the draft until the user chooses **Reload latest** or **Save my changes as a new drawing**. Check for remote changes on focus and periodically. On revocation, stop writes, close the drawing and clear its draft.

## Security and release checks

- Gate private routes and editor assets by session. Use parameterized SQL, bounded request bodies, strict decoding, escaped templates and DOM text APIs. Reject email control characters and use fixed mail headers and the configured origin for links.
- Require same-origin mutations and session-bound CSRF tokens for authenticated writes. Use the connection peer for IP limits and ignore forwarded headers. Behind Nginx, clients share the proxy limit. Rate-limit invitations by sender and recipient. Keep credentials, tokens and email addresses out of logs.
- Apply private response cache restrictions with `no-store`, a restrictive content security policy and `same-origin` referrer policy. Allow Cloudflare scripts and frames only on login when Turnstile is enabled.
- Test sign-in with both keys omitted and with both blank. Verify that either key alone prevents startup. Update the environment template and self-hosting guide to describe both modes.
- Test code expiry, resend, concurrent redemption, guess limits, delivery failures and session persistence. Test wrong recipients, revoked invitations, overlapping grants, viewer writes, direct ID access, injection, CSRF and spoofed proxy headers.
- Exercise two browsers editing one drawing, including notes, curved links, offline recovery, conflicts, logout and revocation. Verify the configured HTTPS deployment accepts a fresh real Turnstile token and rejects replay. Live verification requires the widget secret and public hostname.
- Run `go test -race ./...`, `go vet ./...` and `make build`. Restart the service and verify changed behavior in a browser. Commit each verified step separately on `dev`.
