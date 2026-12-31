# Just Board

Draw shapes and connect them with lines.

![Just Board editor showing a debugging flowchart with coffee, more bugs and a cat in charge of QA](docs/editor.png)

## Local editor

With Go 1.24 or newer and Make installed, run `make local` and open [the local editor](http://127.0.0.1:8766/). It rebuilds the editor and serves it on loopback without an account, database or environment settings. Stop it with Ctrl+C.

The editor saves one board in this browser profile at this exact origin. Reloading or restarting the server restores the drawing. Clearing site data removes it. Use one tab at a time because the last edit wins across tabs.

## Self-hosting

The shared editor stores drawings in SQLite and sends sign-in codes by email. You’ll need Docker Compose, a domain pointing to your server, an HTTPS reverse proxy, an SMTP account and, by default, a Cloudflare Turnstile widget.

1. Put [compose.yaml](compose.yaml) and [.env.example](.env.example) in the same directory on your server. From that directory, create a private configuration file and generate a random key.

   ```sh
   cp -i .env.example .env
   chmod 600 .env
   openssl rand -hex 32
   ```

2. Fill in `.env` with these settings.

   - Set `PUBLIC_ORIGIN` to your public HTTPS address, such as `https://board.example.org`, without a trailing slash.
   - Set `REGISTRATION_ENABLED=false` to allow only existing accounts to sign in. The default is `true`. On a fresh instance, register your first account before disabling registration. Apply changes with `docker compose up -d --force-recreate just-board`.
   - Set `USER_STORAGE_LIMIT` to a size such as `10MB` (default), `0.5GB` or `10MiB` per account. All owned drawings count, including edits by collaborators. Copies count toward the account creating them. The 2 MiB limit per save still applies.
   - Set `MAX_STORAGE` to a size such as `1GB` to cap all saved board data across accounts. Leave it blank for unlimited total storage. Both quotas apply to new boards, copies and edits that increase size. SQLite overhead and account data require additional disk space.
   - With `TURNSTILE_ENABLED=true` (the default), configure Turnstile for that hostname and copy the widget’s site key and secret into `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET`. Set `TURNSTILE_ENABLED=false` to skip the widget and ignore both keys. Email verification and rate limits stay active.
   - Set `CODE_DIGEST_KEY` to the generated key and keep it across restarts.
   - Set `EMAIL_LIMIT` to the maximum number of sign-in and invitation emails the server may attempt in 15 minutes (default 100). Set `INVITE_SENDER_LIMIT` and `INVITE_RECIPIENT_LIMIT` for invitations per sender and recipient in the same rolling window (defaults 20 and 5). Resends count toward all three limits. Set `INVITE_RESEND_SECONDS` to 1–900 seconds between invitations to the same address (default 60).
   - Enter your provider’s `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME` and `SMTP_PASSWORD`. Set `SMTP_TLS_MODE` to `starttls` or `implicit` as required by your provider. Use an authorized sender address for `SMTP_FROM`.

3. Start the server using the published image.

   ```sh
   docker compose pull
   docker compose up -d
   docker compose ps
   ```

4. Configure your HTTPS proxy to forward requests to `http://127.0.0.1:8765` and preserve the original `Host` header. If you set `JUST_BOARD_PORT` in `.env`, use that port instead.
5. Open `/login` on your domain, request an email code and sign in. Choose a nickname and create a board. Reload the page to verify that the board was saved.

Compose stores the database in the `board-data` volume. See [backup and restore](docs/deployment.md#backup-and-restore) for instructions.

## Embed a board in Outline

1. Serve both sites over HTTPS. They can use different domains.
2. Set `EMBED_ORIGIN=https://wiki.example.org` in Just Board’s `.env` and run `docker compose up -d --force-recreate just-board`. Use `EMBED_ORIGIN=*` to allow any website to frame boards, including untrusted sites that could disguise editor controls. Make sure the reverse proxy allows the editor’s framing policy and Outline permits frames from Just Board.
3. Sign in to Just Board in a separate tab. Open the board, grant access through Sharing and copy its full URL from the address bar.
4. In the Outline document, choose [`/embed`](https://docs.getoutline.com/s/guide/doc/embeds-bqUBtgpqR0) and paste the board URL (`/boards/<id>`). Each reader needs a Just Board session and permission to view or edit the board. If prompted, choose Authorize, sign in if needed and select Verify embed in the new tab. Return to the frame, choose Open and allow browser session access. Verification refreshes the existing session cookie without extending its lifetime.
