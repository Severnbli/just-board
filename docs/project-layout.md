# Project layout

- [cmd/just-board](../cmd/just-board) contains the HTTP server, SQLite storage and server tests.
- [cmd/board](../cmd/board) exposes the [drawing engine](../internal/board) to the browser through WebAssembly.
- [internal/web](../internal/web) embeds the editor and its assets. The server serves the same URLs in both modes and substitutes the browser storage adapter in local mode.

The [editor](../internal/web/assets/app.js) handles input and rendering. [Link geometry](../internal/web/assets/links.js) calculates endpoints and curves using the current shapes. [Snapshot loading](../internal/web/assets/snapshot.js) upgrades older links and determines the next shape ID before recording the first undo revision.

Run `make test` to test the project or `make build` to build the server. Both commands generate the embedded WebAssembly files first.
