package main

import (
	"embed"
	"flag"
	"log"
	"net/http"
	"time"
)

//go:embed index.html assets/app.js assets/style.css assets/board.wasm assets/wasm_exec.js
var site embed.FS

func main() {
	addr := flag.String("addr", "127.0.0.1:8765", "HTTP listen address")
	path := flag.String("db", "board.db", "SQLite database path")
	flag.Parse()
	if _, err := loadSettings(); err != nil {
		log.Fatal(err)
	}
	db, err := openStore(*path)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	files := http.FileServer(http.FS(site))
	server := &http.Server{
		Addr:              *addr,
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-cache")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			files.ServeHTTP(w, r)
		}),
	}
	log.Fatal(server.ListenAndServe())
}
