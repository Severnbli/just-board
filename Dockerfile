FROM golang:1.27-alpine AS build
WORKDIR /src
COPY . .
RUN apk add --no-cache ca-certificates && mkdir /data && chown 65532:65532 /data && \
    GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o internal/web/assets/board.wasm ./cmd/board && \
    cp "$(go env GOROOT)/lib/wasm/wasm_exec.js" internal/web/assets/ && \
    go test ./... && CGO_ENABLED=0 go build -trimpath -o just-board ./cmd/just-board

FROM scratch
COPY --from=build /src/just-board /just-board
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build --chown=65532:65532 /data /data
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/just-board", "-addr", ":8080", "-db", "/data/board.db"]
