FROM golang:1.27-alpine AS build
WORKDIR /src
COPY . .
RUN GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o assets/board.wasm ./cmd/board && \
    cp "$(go env GOROOT)/lib/wasm/wasm_exec.js" assets/ && \
    go test ./... && CGO_ENABLED=0 go build -trimpath -o just-board .

FROM scratch
COPY --from=build /src/just-board /just-board
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/just-board", "-addr", ":8080"]
