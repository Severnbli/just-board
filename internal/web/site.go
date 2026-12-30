package web

import "embed"

// Site contains the files served by both the authenticated and local editors.
//
//go:embed assets/favicon.ico assets/icon-96.png assets/icon-180.png assets/preview.png
//go:embed index.html assets/app.js assets/style.css assets/storage.js assets/local.js
//go:embed assets/links.js assets/snapshot.js
//go:embed assets/pages.js assets/login.js assets/pages.css assets/ui.css assets/menu.svg
//go:embed assets/board.wasm assets/wasm_exec.js
var Site embed.FS
