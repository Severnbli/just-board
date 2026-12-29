# Project layout

- [cmd/just-board](../cmd/just-board) contains the HTTP server, SQLite storage and server tests.
- [cmd/board](../cmd/board) exposes the [drawing engine](../internal/board) to the browser through WebAssembly.
- [internal/web](../internal/web) embeds the editor and its assets. The server serves the same URLs in both modes and substitutes the browser storage adapter in local mode.

Run `make test` to test the project or `make build` to build the server. Both commands generate the embedded WebAssembly files first.
