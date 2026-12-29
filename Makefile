.PHONY: build run test

build:
	GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o assets/board.wasm ./cmd/board
	cp "$(shell go env GOROOT)/lib/wasm/wasm_exec.js" assets/
	CGO_ENABLED=0 go build -trimpath -o whiteboard .

run: build
	./whiteboard

test:
	go test ./...
