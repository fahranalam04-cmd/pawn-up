# syntax=docker/dockerfile:1
# Build from the repo root (the context needs src/):
#   docker build -f services/Dockerfile --target api -t pawn-up-api:dev .
#   docker build -f services/Dockerfile --target web -t pawn-up-web:dev .
# Targets: api (cmd/api + cmd/verify + Stockfish + puzzle data), web (the built single-file page on nginx).

ARG GO_IMAGE=golang:1.27-bookworm
ARG NODE_IMAGE=node:24-bookworm-slim
ARG FETCH_IMAGE=debian:bookworm-slim
ARG API_RUNTIME=gcr.io/distroless/cc-debian12:nonroot
ARG WEB_RUNTIME=nginxinc/nginx-unprivileged:stable-alpine

# ---- Go binaries (static, no cgo) ----
FROM ${GO_IMAGE} AS gobuild
WORKDIR /src
COPY services/go.mod services/go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY services/ ./
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/api && \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/verify ./cmd/verify

# ---- Official Stockfish release binary, pinned and checksummed ----
# sf_19 "linux-x86-64-universal": one binary that picks the best code path for the CPU at runtime, so it runs on
# any x86-64 CI runner. SHA-256 is the digest GitHub publishes for this release asset.
FROM ${FETCH_IMAGE} AS stockfish
ARG SF_TAG=sf_19
ARG SF_ASSET=stockfish-linux-x86-64-universal
ARG SF_SHA256=9defc0d4e55d49c65a6d042f3e571a39fcea499ade6dbe741b53b8c65e03611f
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
WORKDIR /sf
RUN curl -fsSL -o sf.tar.gz "https://github.com/official-stockfish/Stockfish/releases/download/${SF_TAG}/${SF_ASSET}.tar.gz" && \
    echo "${SF_SHA256}  sf.tar.gz" | sha256sum -c - && \
    tar xzf sf.tar.gz && \
    install -m 0755 "stockfish/${SF_ASSET}" /usr/local/bin/stockfish && \
    cp stockfish/Copying.txt /COPYING-stockfish.txt && \
    cd / && rm -rf /sf && \
    printf 'uci\nisready\nquit\n' | /usr/local/bin/stockfish | grep -q readyok

# ---- Puzzle data (tiers.json is optional: the API falls back to built-in tiers) ----
FROM ${FETCH_IMAGE} AS data
COPY src/ /src/
RUN mkdir -p /data && cp /src/puzzles.json /data/ && \
    if [ -f /src/tiers.json ]; then cp /src/tiers.json /data/; fi

# ---- api: Go API + verify CLI + Stockfish, distroless, non-root (uid 65532), read-only-rootfs friendly ----
FROM ${API_RUNTIME} AS api
COPY --from=gobuild /out/api /out/verify /app/
COPY --from=stockfish /usr/local/bin/stockfish /usr/local/bin/stockfish
COPY --from=stockfish /COPYING-stockfish.txt /usr/share/doc/stockfish/COPYING
COPY --from=data /data/ /data/
ENV PORT=8080 \
    STOCKFISH_PATH=/usr/local/bin/stockfish \
    PUZZLES_PATH=/data/puzzles.json \
    TIERS_PATH=/data/tiers.json
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/app/api"]

# ---- page build ----
FROM ${NODE_IMAGE} AS page
WORKDIR /repo
COPY src/ ./src/
# build-standalone wraps the page in a full document (doctype, charset) and inlines chess.js, so it needs no CDN
RUN mkdir -p /out && node src/build.js /tmp/page.html && node src/build-standalone.js /tmp/page.html /out/index.html

# ---- web: static page on unprivileged nginx (uid 101, port 8080) ----
FROM ${WEB_RUNTIME} AS web
COPY --from=page /out/index.html /usr/share/nginx/html/index.html
COPY services/web/nginx.conf /etc/nginx/conf.d/default.conf
USER 101
EXPOSE 8080
