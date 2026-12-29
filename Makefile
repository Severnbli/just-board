.PHONY: assets build run local test

assets:
	GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o internal/web/assets/board.wasm ./cmd/board
	cp "$(shell go env GOROOT)/lib/wasm/wasm_exec.js" internal/web/assets/

build: assets
	CGO_ENABLED=0 go build -trimpath -o just-board ./cmd/just-board

run: build
	./just-board

local: build
	./just-board -local -addr 127.0.0.1:8766

test: assets
	go test ./...
