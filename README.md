# Just Board

Draw shapes and connect them with lines.

## Project layout

- [cmd/just-board](cmd/just-board) contains the HTTP server, SQLite storage and server tests.
- [cmd/board](cmd/board) exposes the [drawing engine](internal/board) to the browser through WebAssembly.
- [internal/web](internal/web) embeds the editor and its assets. The server serves the same URLs in both modes and substitutes the browser storage adapter in local mode.

Run `make build` to generate the WebAssembly files and build the server. On a fresh checkout, build before running Go tests so the embedded files exist.

## Local editor

With Go 1.24 or newer and Make installed, run `make local` and open [the local editor](http://127.0.0.1:8766/). It rebuilds the editor and serves it on loopback without an account, database or environment settings. Stop it with Ctrl+C.

The editor saves one board in this browser profile at this exact origin. Reloading or restarting the server restores the drawing. Clearing site data removes it. Use one tab at a time because the last edit wins across tabs.

## Deployment

Production runs at [just-board.severnbli.dev](https://just-board.severnbli.dev/) using Docker Compose. Integrate changes on `dev` and release through a PR to `main`. Each push to `main` publishes `severnbli/just-board` with the commit SHA and `latest` tags.

Publishing and deployment are separate steps. Before updating the VPS, compare its Compose file with the release version, including IPv6 support for SMTP. Back up the database, then run `docker compose pull just-board` and `docker compose up -d` in the production directory.

To verify the deployment, run these commands there and compare the registry digest with `containerimage.digest` in the Build and push log of the corresponding [main workflow run](https://github.com/Severnbli/just-board/actions/workflows/docker.yml).

```sh
image=$(docker inspect --format '{{.Image}}' "$(docker compose ps -q just-board)")
docker image inspect --format '{{.RepoDigests}}' "$image"
```

### Server configuration

Copy `.env.example` to `.env` and fill every setting. Keep this file private. Use a persistent random secret for `CODE_DIGEST_KEY`, the HTTPS origin without a trailing slash. Configure SMTP with authenticated STARTTLS or implicit TLS and a verified sender. Set up SPF, DKIM and DMARC and disable tracking.

Run `docker compose up -d` with the supplied Compose file and matching image. The service listens on loopback port 8765 by default. Terminate HTTPS at the reverse proxy.

```nginx
location / {
    proxy_pass http://127.0.0.1:8765;
    proxy_set_header Host $host;
}
```

## Backup and restore

The named volume holds `/data/board.db`. For a bind mount, give UID and GID 65532 write access to the directory. Stop the service with `docker compose stop` before copying the database. Keep backups private.

```sh
docker compose cp just-board:/data/board.db ./backup.db
docker compose start
```

To restore, stop the service and save a separate copy of the current database. Replace the database in the volume with the backup and ensure ownership is 65532:65532 before starting. Substitute the actual volume name from `docker volume ls`.

```sh
docker run --rm -v just-board_board-data:/data -v "$PWD/backup.db:/backup:ro" alpine sh -ec 'cp /backup /data/restore.db && chown 65532:65532 /data/restore.db && mv /data/restore.db /data/board.db'
docker compose start
```

Open the configured HTTPS origin, sign in with an email code and create a drawing. Use Account to manage teams and Sharing to grant drawing access.
