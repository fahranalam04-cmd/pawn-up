# Pawn Up services

Go services next to the static page: an HTTP API for puzzles, tiers and Stockfish analysis (`cmd/api`), and a
puzzle re-check tool (`cmd/verify`). The page itself (`pawn-up.html`, built by `node src/build.js`) does not
need them: it runs fully in the browser.

## Architecture

```mermaid
flowchart LR
  subgraph repo
    PJ[src/puzzles.json v3] --> L
    TJ[src/tiers.json] --> L
    MF[verify manifest JSONL] -. optional .-> L
  end
  subgraph "cmd/api"
    L[internal/puzzles Store] --> H[net/http mux + slog + Prometheus]
    H -->|POST /v1/analyze| SEM{in-flight limit\n429 when full}
    SEM --> P[internal/uci Pool]
  end
  P --> S1[stockfish #1]
  P --> S2[stockfish #2]
  subgraph "cmd/verify"
    V[internal/verify] --> P2[uci Pool] --> S3[stockfish xN]
    V --> MF
  end
```

```
internal/uci       UCI client: one process per Engine, one reader goroutine, node-bounded searches, MultiPV,
                   ctx cancel -> "stop" -> drain to bestmove, else kill. Pool: fixed size, replaces dead engines.
internal/chessfen  FEN checks before anything reaches the engine: 8x8 shape, one king each, no back-rank pawns, field syntax, kings not adjacent, side not to move not in check, castling and en-passant consistent with the board.
internal/puzzles   v3 decoder (same ALPHA as src/puzzle.head.js), tiers (src/tiers.json or built-in defaults), manifest join, queries.
internal/verify    the per-puzzle check, JSONL manifest (resume, truncated-line repair), rating-band summary.
internal/api       handlers, validation, metrics, access logs.
```

## What `cmd/verify` checks (and what it does not)

Lichess puzzles are generated and checked by an engine already. This is a **re-check under a fixed, reproducible
budget**, not a proof: at every solver move (odd indices of `moves`; index 0 is the opponent's setup move) it runs
Stockfish with MultiPV 2 at `--nodes` (default 300k, Threads=1, hash cleared per puzzle). Scores are from the
solver's point of view; "winning" means at least +150 cp or a positive mate. A puzzle passes only if every rule holds:

1. **First solver ply**: the engine's best line is winning (>= +150 cp or a positive mate). Otherwise it fails with
   reason "not winning". An equal or merely better position fails, even when the solver's move is the engine's best.
2. **Every solver ply**: the position after the solver's move is still winning (>= +150 cp or a positive mate). The
   one allowance: after the first ply, the engine's own best move only has to keep +100 cp, so a +1.4 finish to a
   long combination is not rejected.
3. **The move itself**, in this order:
   - it is the engine's best move; or
   - the best line is mate in N and the move also mates in at most N+2 (a slower mate fails as "slow mate"); on the
     **final** solver ply the only non-best move that passes is a checkmating move (mate in 1); or
   - the best line is not a mate and the move scores within `--tol` centipawns (default 50) of the best move (rule 2
     applies: it must still be >= +150 cp).

A move outside the top two lines is scored with a second search restricted to it (`searchmoves`). The opponent's
replies are taken from the data as given. `minGapCp` is the smallest PV1-PV2 gap over the solver's moves (10000 =
only legal move, or mate vs no mate): a measure of how "only" the solution is. It does not affect `ok`.

`ambiguous: true` is set in the manifest when, at any solver ply that is not a forced mate, `minGapCp` is under 50:
an equally good alternative exists that the page would mark wrong. It never fails a puzzle; `--summary` reports the
count per rating band in the `ambiguous` column.

Manifest line: `{"id","ok","plies","minGapCp","ambiguous"?,"nodes","sfVersion","reason"}`. Results are reproducible
with `--threads 1` (the default); more threads makes Stockfish's search non-deterministic.

**Measured locally** with the current rules (Windows 10, Stockfish 19 official x86-64 build, 300k nodes, `--workers 4`,
Threads 1, Hash 32):

| run | puzzles | wall time | s/puzzle | pass | ambiguous |
|---|---|---|---|---|---|
| `--min-rating 1500 --sample 120 --seed 7` | 120 | 34 s | 0.28 | 120/120 | 0 |
| random sample, all ratings (`--sample 250 --seed 11`) | 250 | 64 s | 0.26 | 249/250 (248 best at every move, 1 alternative mate) | 0 |

The one failure is a 1867-rated puzzle that scores +31 cp at 300k nodes but +282 cp at 3M: a node-budget horizon
effect, not a bad puzzle (raise `--nodes` to clear it). Two earlier-criteria rows (200/200 and 100/100 passes under
the old, more lenient rules) were removed because they no longer reflect what is checked. A negative control (a quiet
move when mate in one is on the board) is rejected; see `TestStockfishFixture`. Your numbers will vary with the CPU.

## Run locally without Docker

Needs Go 1.27 and a Stockfish binary (official release from
https://github.com/official-stockfish/Stockfish/releases; put it in `services/.bin/`, which is gitignored).

```sh
cd services
go test ./...                                    # fake engines, no Stockfish needed
STOCKFISH_PATH=$PWD/.bin/stockfish go test ./... # plus the integration tests

# API on :8080, reading ../src/puzzles.json and ../src/tiers.json
STOCKFISH_PATH=$PWD/.bin/stockfish go run ./cmd/api

# re-check 200 random puzzles, then print pass rate by 200-point rating band
go run ./cmd/verify --engine .bin/stockfish --sample 200 --out .bin/verify.jsonl
go run ./cmd/verify --summary --out .bin/verify.jsonl
```

`cmd/verify` flags: `--puzzles --out --engine --nodes --tol --workers (2) --threads (1) --hash (32) --min-rating
--max-rating --sample --seed --summary --fail-under --puzzle-timeout`. Ids already in `--out` are skipped, so an
interrupted run (Ctrl-C) resumes where it stopped. Without `STOCKFISH_PATH` the API still serves puzzles; analysis
returns 503 and `/readyz` reports not ready.

## Run with Docker

```sh
docker compose up --build          # api on :8080, page on :8081
# or one image at a time (context is the repo root):
docker build -f services/Dockerfile --target api -t pawn-up-api:dev .
docker build -f services/Dockerfile --target web -t pawn-up-web:dev .
```

`api` is distroless (`cc-debian12:nonroot`, uid 65532) with the two Go binaries, the puzzle data and an official
Stockfish 19 release binary (`linux-x86-64-universal`, pinned and SHA-256 checked in the build). `web` builds the
page with Node and serves it from unprivileged nginx on 8080. Both run with a read-only root filesystem (only
`/tmp` writable).

Kubernetes: `kubectl apply -k deploy/k8s/overlays/kind` (see `deploy/kind/cluster.yaml`). The base has a
Namespace (Pod Security `restricted`), ConfigMap, Deployment (non-root, read-only rootfs, all capabilities
dropped, startup/liveness/readiness probes), Service, CPU HorizontalPodAutoscaler (needs metrics-server),
PodDisruptionBudget, and a `verify-sample` Job (20 puzzles, exits 1 if fewer than 80% pass). Only the API runs in
Kubernetes; the page is served by GitHub Pages or the `web` image.

## Configuration (environment)

| var | default | |
|---|---|---|
| `PORT` | 8080 | |
| `PUZZLES_PATH` | `../src/puzzles.json` | `/data/puzzles.json` in the image |
| `TIERS_PATH` | `../src/tiers.json` | missing file -> built-in tiers |
| `MANIFEST_PATH` | (none) | verify JSONL; adds `verified` and `gapCp` to puzzles |
| `STOCKFISH_PATH` | (none) | unset -> analysis disabled |
| `ENGINE_POOL_SIZE` / `ENGINE_THREADS` / `ENGINE_HASH_MB` | 2 / 1 / 32 | |
| `ANALYZE_MAX_INFLIGHT` | 2 x pool size | admitted analyze requests (running + waiting); more -> 429 |
| `ANALYZE_TIMEOUT` | 10s | per request, including the wait for an engine |
| `ANALYZE_DEFAULT_NODES` / `ANALYZE_MAX_NODES` | 500000 / 2000000 | |
| `DRAIN_DELAY` / `SHUTDOWN_GRACE` | 0 / 15s | on SIGTERM: `/readyz` fails, wait `DRAIN_DELAY`, then graceful shutdown |

Measured memory: one Stockfish 19 process at Hash 32 is about 75 MB private plus the ~100 MB binary mapped;
the API process about 75 MB with 22k puzzles loaded. The Deployment requests 512 Mi and is limited to 1 Gi.

## API

All responses are JSON. Scores are from the side to move's point of view.

| method | path | |
|---|---|---|
| GET | `/healthz` | process is up: `{"status":"ok"}` |
| GET | `/readyz` | 200 when puzzles are loaded and at least one engine is alive; 503 otherwise or while draining |
| GET | `/v1/tiers` | `{"tiers":[{"id","name","min","max","blurb","count"}],"total","verified"}` |
| GET | `/v1/puzzles/random?tier=&theme=&minRating=&maxRating=` | one random matching puzzle; 404 if none match, 400 on an unknown tier or bad numbers |
| GET | `/v1/puzzles/{id}` | `{"id","fen","moves","rating","themes","game","gameUrl","tier","verified"?,"gapCp"?}` |
| POST | `/v1/analyze` | body `{"fen","multipv":1-3,"nodes":1-2000000}` -> `{"fen","bestmove","lines":[{"multipv","depth","scoreCp"or"mate","bound"?,"pv"}],"nodes","engine","elapsedMs"}`; 400 bad input, 429 busy (with `Retry-After`), 504 timeout, 502 engine error |
| GET | `/metrics` | Prometheus: `pawnup_http_requests_total{route,method,code}`, `pawnup_http_request_duration_seconds{route}`, `pawnup_engine_pool_{in_use,alive,size}`, `pawnup_analyze_in_flight`, `pawnup_analyze_rejected_total`, `pawnup_analyze_total{outcome}`, Go/process collectors |

`theme` is a Lichess theme name (`fork`, `mateIn2`, `backRankMate`, ...). Route labels are the matched patterns,
so metric cardinality does not grow with ids, and the method label is one of the seven standard methods or
`other`, so it does not grow with made-up methods either.

```sh
curl -s localhost:8080/v1/puzzles/random?tier=club
curl -s -X POST localhost:8080/v1/analyze -d '{"fen":"6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1","multipv":2,"nodes":200000}'
```

## What CI proves

`.github/workflows/ci.yml` runs, on every push to `main`/`feat/**`/`fix/**` and on pull requests:

- **node**: `src/tools/puzzle-test.js`, `src/tools/tiers-test.js`, `src/tools/path-test.js`,
  `src/tools/progress-test.js`, `src/tools/coach-headless-test.js`, `src/tools/learn-verify.js --quick` (all
  headless, no engine, no browser), and `node src/build.js` producing a page over 1 MB. The browser smoke tests
  (`puzzle-smoke`, `play-smoke`, `learn-smoke`) and engine-backed tools are not run in CI.
- **go**: `gofmt`, `go vet`, `staticcheck`, and `go test -race` over every package, **including the integration
  tests** against the pinned, checksummed Stockfish 19 Linux binary (real UCI handshake, mate-in-one search, the
  verify gate on fixture puzzles plus a negative control, and analysis through the real pool and HTTP handler).
- **e2e**: both images build; the web image serves the page with a read-only rootfs; a kind cluster (kind
  v0.33.0, node image pinned by digest) runs the API from the kind overlay; the rollout completes with the
  readiness probe passing; through `kubectl port-forward` to the Service, `/healthz`, `/readyz`, `/v1/tiers`,
  `/v1/puzzles/random?tier=<first non-empty tier>`, `/metrics` return the expected JSON/text, a bad FEN gets 400,
  and `POST /v1/analyze` on a mate-in-one position returns `a1a8` with `mate: 1` from real Stockfish; and the
  `verify-sample` Job (20 puzzles, 300k nodes) succeeds.

It does **not** prove: autoscaling (kind has no metrics-server, so the HPA is applied but never scales), PDB
behaviour under node drains, multi-node scheduling, SIGTERM draining under load, or anything about a real cloud
cluster. `pages.yml` builds the page and deploys it to GitHub Pages on pushes to `main` (enable Pages with source
"GitHub Actions" once in the repo settings).

## Licences

Stockfish is GPL-3.0; the `api` image ships the unmodified official binary with its licence at
`/usr/share/doc/stockfish/COPYING`; its source is the `sf_19` tag of https://github.com/official-stockfish/Stockfish. Puzzles come from the Lichess puzzle database (CC0).
