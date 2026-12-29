# Just Board

Just Board is a self-hosted web app for making simple drawings with shapes and connecting lines.

## Self-hosting

Run `docker compose up -d` on your server to start the Docker Hub image. Configure a reverse proxy on the same host to forward HTTPS requests for your domain to port 8765. Set `JUST_BOARD_PORT` when starting Compose to use a different host port.

To run a local build from the repository, run `docker build -t severnbli/just-board:latest .` followed by `docker compose up -d --pull never`.

Open your domain in a browser. Use a different `board` query value for each drawing, such as `?board=ideas` or `?board=sketch`.

Drawings are saved in browser storage for the current browser profile and site. Each visitor has their own copy. The server serves the app and stores no drawings.

Stop the service with `docker compose down`.
