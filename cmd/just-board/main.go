package main

import (
	"flag"
	"log"
	"net"
	"net/http"
	"time"

	"just-board/internal/web"
)

func localEditor() http.Handler {
	files := http.FileServer(http.FS(web.Site))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.NotFound(w, r)
			return
		}
		switch r.URL.Path {
		case "/favicon.ico":
			r.URL.Path = "/assets/favicon.ico"
		case "/assets/icon-96.png", "/assets/icon-180.png":
		case "/assets/storage.js":
			r.URL.Path = "/assets/local.js"
		case "/", "/assets/app.js", "/assets/links.js", "/assets/snapshot.js",
			"/assets/pages.js", "/assets/style.css", "/assets/ui.css", "/assets/board.wasm", "/assets/wasm_exec.js":
		default:
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		files.ServeHTTP(w, r)
	})
}

func main() {
	local := flag.Bool("local", false, "Serve a single browser-local board on loopback")
	addr := flag.String("addr", "127.0.0.1:8765", "HTTP listen address")
	path := flag.String("db", "board.db", "SQLite database path")
	flag.Parse()
	server := &http.Server{
		Addr:              *addr,
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	if *local {
		host, _, err := net.SplitHostPort(*addr)
		if err != nil || !net.ParseIP(host).IsLoopback() {
			log.Fatal("Local mode requires a loopback IP address")
		}
		server.Handler = localEditor()
		log.Printf("Local editor at http://%s/", *addr)
		log.Fatal(server.ListenAndServe())
	}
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
	server.Handler = a
	log.Fatal(server.ListenAndServe())
}
