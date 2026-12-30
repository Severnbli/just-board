FROM golang:1.27-alpine AS build
WORKDIR /src
COPY . .
RUN apk add --no-cache ca-certificates make && mkdir /data && chown 65532:65532 /data && \
    make test build

FROM scratch
COPY --from=build /src/just-board /just-board
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build --chown=65532:65532 /data /data
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/just-board", "-addr", ":8080", "-db", "/data/board.db"]
