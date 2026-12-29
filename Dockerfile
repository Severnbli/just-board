FROM golang:1.27-alpine AS build
WORKDIR /src
COPY . .
RUN GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o assets/board.wasm ./cmd/board && \
    cp "$(go env GOROOT)/lib/wasm/wasm_exec.js" assets/ && \
    go test ./... && CGO_ENABLED=0 go build -trimpath -o whiteboard .

FROM scratch
COPY --from=build /src/whiteboard /whiteboard
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/whiteboard", "-addr", ":8080"]
