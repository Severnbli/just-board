.PHONY: build run local test

build:
	GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o assets/board.wasm ./cmd/board
	cp "$(shell go env GOROOT)/lib/wasm/wasm_exec.js" assets/
	CGO_ENABLED=0 go build -trimpath -o just-board .

run: build
	./just-board

local: build
	./just-board -local -addr 127.0.0.1:8766

test:
	go test ./...
