# Just Board

Draw shapes and connect them with lines.

## Deployment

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
