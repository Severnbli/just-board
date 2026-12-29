package main

import (
	"embed"
	"flag"
	"log"
	"net/http"
	"time"
)

//go:embed index.html assets/storage.js assets/login.js assets/pages.css assets/app.js assets/style.css assets/board.wasm assets/wasm_exec.js
var site embed.FS

func main() {
	addr := flag.String("addr", "127.0.0.1:8765", "HTTP listen address")
	path := flag.String("db", "board.db", "SQLite database path")
	flag.Parse()
	config, err := loadSettings()
	if err != nil {
		log.Fatal(err)
	}
	db, err := openStore(*path)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	a := &app{db: db, settings: config}
	a.verify = a.siteverify
	a.send = a.deliver
	server := &http.Server{
		Addr:              *addr,
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
		Handler:           a,
	}
	log.Fatal(server.ListenAndServe())
}
