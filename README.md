# Just Board

Draw shapes and connect them with lines. Each browser saves its own drawings.

## Docker Compose

Save this as `compose.yaml` and run `docker compose up -d`.

```yaml
services:
  just-board:
    image: severnbli/just-board:latest
    ports:
      - "127.0.0.1:${JUST_BOARD_PORT:-8765}:8080"
    read_only: true
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
```

Open [http://localhost:8765](http://localhost:8765) on the host. Use `?board=ideas` or `?board=sketch` to switch between drawings.
