# Just Board

Just Board is a self-hosted web app for making simple drawings with shapes and connecting lines.

## Self-hosting

Run `docker compose up --build -d` on your server. Configure a reverse proxy on the same host to forward HTTPS requests for your domain to port 8765. Set `WHITEBOARD_PORT` when starting Compose to use a different host port.

Open your domain in a browser. Use a different `board` query value for each drawing, such as `?board=ideas` or `?board=sketch`.

Drawings are saved in browser storage for the current browser profile and site. Each visitor has their own copy. The server serves the app and stores no drawings.

Stop the service with `docker compose down`.

## Development

Install Go 1.24 or later and run `make run`. Run `make test` after building. Rebuild and restart after changes to the embedded assets.

The Go server embeds the HTML and assets. The browser runs the Go geometry and history code from `internal/board` through the WebAssembly bridge in `cmd/board`. Browser events, rendering and local storage use `assets/app.js`.

See the [editor controls reference](docs/controls.md) for development and testing.
