# Pawn Up

A browser chess trainer with rated puzzles from beginner to 2700+, bots that play like humans, and engine-backed game review. Everything runs client-side: the whole app ships as one HTML file with Stockfish 19 compiled to WebAssembly. A Go service in the same repo wraps native Stockfish to re-verify the puzzle set and serve puzzles and analysis over HTTP. It ships as Docker images and Kubernetes manifests, and CI tests it end to end on a kind cluster.

**Live demo:** [fahranalam04-cmd.github.io/pawn-up](https://fahranalam04-cmd.github.io/pawn-up/) &nbsp;·&nbsp; [![ci](https://github.com/fahranalam04-cmd/pawn-up/actions/workflows/ci.yml/badge.svg)](https://github.com/fahranalam04-cmd/pawn-up/actions/workflows/ci.yml)

**How this was built.** Pawn Up was built by its owner directing AI coding agents (Anthropic's Claude, through Claude Code; the commits say so); the code was not typed by hand. What stands behind it is outside checking, not trust in the author: every puzzle rated 1500 or higher was re-checked by native Stockfish before it shipped, each tier's description comes from a census of the full 6.16M-puzzle Lichess database, and CI builds the container images, deploys them to a kind cluster and smoke-tests the running service.

## Highlights

![The puzzle path on a phone](docs/screenshots/path-mobile.png)

- **Puzzle path.** The Puzzles tab opens on an illustrated trail of 78 stops that climbs through the eight tier zones, from a Starter meadow to a snowy Super-GM summit. Each stop is a set of 8 puzzles a little harder than the last, and solving 6 of 8 on the first try clears it. A Level row above the map lets you pick any of the eight levels, up to Super-GM (2700+), and play it straight away; Rated mode follows the same choice. All the map art is original SVG.
- **22,475 puzzles across eight difficulty tiers**, from Starter to Super-GM (2700+), sampled from the 6.16M-puzzle Lichess database (CC0). Each tier's description comes from a census of the full database, not guesswork.
- **Two ways to pick difficulty.** The tier ladder is unrated practice inside a fixed band. The relative offsets (Easier −300, Normal, Harder +300, Hardest +600) stay rated against your own puzzle rating.
- **Stockfish verification gate.** `cmd/verify` replays a puzzle's solution under a fixed node budget with MultiPV 2. It checks that each solver move is still the best move (or an alternative forced mate). All 9,000 puzzles rated 1500+ were checked, and the 104 that failed were replaced with ones that pass. The 13,475 puzzles under 1500 come from the earlier beginner pool and have not been run through it.
- **Go API** with a bounded Stockfish process pool, backpressure (429 when full), per-request timeouts, structured logs and Prometheus metrics.
- **Containers and Kubernetes:** a distroless non-root image with a read-only root filesystem and a pinned, checksummed Stockfish binary. Kustomize manifests cover a Deployment, HPA, PDB and a verification Job. CI builds the images, deploys them to kind and smoke-tests the live service.
- **In the browser:** 14 bots from 250 to 3000. Bots from 1100 to 1900 use Maia neural networks, which predict human moves, so they make human-looking mistakes rather than random blunders. Game review labels moves (Best, Mistake, Blunder…) with plain-English explanations.

## Difficulty tiers

Ratings are on the **Lichess puzzle scale**, which is not FIDE and not chess.com. Puzzle ratings come from Glicko-2 "games" between puzzles and solvers.

| Tier | Puzzle rating | Puzzles | What this level tests |
|---|---|---:|---|
| Starter | up to 899 | 7,627 | One- and two-move tactics: a fork, a pin or mate in one. |
| Improver | 900–1199 | 3,705 | Short combinations: work out your opponent's replies before you move. |
| Club | 1200–1499 | 2,143 | Three-move lines and sacrifices: hold a short line in your head. |
| Advanced | 1500–1799 | 2,150 | Accurate calculation after a first-move sacrifice or a defensive resource. |
| Expert | 1800–2099 | 2,250 | Usually three moves deep. Quiet and defensive key moves appear. |
| Master | 2100–2399 | 2,200 | Long lines where the winning move often isn't a check, capture or threat. |
| Grandmaster | 2400–2699 | 2,000 | Very long lines. About 1 in 5 key moves is a defensive only-move. |
| Super-GM | 2700+ | 400 | Deep, non-forcing calculation, mostly in endgames. |

The census finding that shaped the tiers: harder puzzles are **not** longer mates. Mean solution length only rises from 1.7 to 3.7 moves across the whole range. What climbs is the share of quiet moves (0.4% → 23%), defensive moves (0.5% → 24%), zugzwang (0.2% → 5%) and very long lines (0.7% → 46%). The beginner filters were tuned to remove exactly those, so above 1500 they relax tier by tier. Without that change, the high tiers would have been short puzzles with big numbers. See [docs/research/tiers.md](docs/research/tiers.md) and [tier-census.json](docs/research/tier-census.json).

## Architecture

```mermaid
flowchart LR
  DB[(Lichess puzzle DB<br/>6.16M rows, .csv.zst)] -->|stream, stratify by tier| MP[make-puzzles.js]
  MP --> PJ[src/puzzles.json]
  PJ --> VF[Go cmd/verify<br/>Stockfish pool, MultiPV 2]
  VF -->|manifest: ok=false ids| MP
  PJ --> B[src/build.js] --> HTML[pawn-up.html<br/>single file, Stockfish WASM]
  PJ --> API[Go cmd/api]
  API --> SF[(native Stockfish pool)]
  HTML --> Pages[GitHub Pages]
  API --> K8s[kind / Kubernetes<br/>Deployment, HPA, PDB, Job]
```

| Layer | Tech |
|---|---|
| Page | Vanilla JS, a custom board UI, chess.js, Stockfish 19 lite (WASM), Maia networks run by a hand-written lc0 policy evaluator, localStorage with versioned migration |
| Data pipeline | Node streaming zstd decoder (pzstd frames, one in memory at a time), reservoir sampling per rating × phase × motif cell |
| Service | Go 1.27, `net/http` routing, `log/slog`, Prometheus `client_golang`, a UCI engine pool with context cancellation |
| Infra | Multi-stage Docker builds (distroless, nginx-unprivileged), Kustomize, kind, GitHub Actions with SHA-pinned actions |

The service layout, API reference and exactly what CI proves are in [services/README.md](services/README.md).

## Verification results

Every puzzle rated 1500 or higher was re-checked with native Stockfish 19 at a fixed 300k nodes per search, with MultiPV 2, Threads=1 (reproducible) and 8 workers. The full rules are in [services/README.md](services/README.md#what-cmdverify-checks-and-what-it-does-not), and the manifest is in [docs/verify/](docs/verify/).

| | Puzzles |
|---|---:|
| Checked in the first pass | 9,000 |
| Passed (solution best at every move, or an equal forced mate) | 8,896 (98.8%) |
| Rejected: position not clearly winning for the solver at the first move | 104 |
| Replacements drawn from the database and checked | 104, all passed |
| **Puzzles rated 1500+ in the shipped pool that passed the check** | **9,000 of 9,000** |

The pass rate falls as puzzles get harder: 99.2% at 1400–1599, 98.6% at 2400–2599, 96.6% at 2600–2799 and 94.0% at 2800+. Hard puzzles have narrower margins, which a fixed node budget resolves less reliably. The gate is deliberately conservative: some rejected puzzles are probably fine at a deeper search (one scored +31 at 300k nodes and +282 at 3M). A wrongly dropped puzzle costs nothing, while a broken one in the pool would teach the wrong move. In the shipped pool, the median gap between the best and second-best move is 566 cp. 99.3% of puzzles have a gap of at least 100 cp at every solver move, so the solution really is the only good move. Two puzzles in the shipped pool are flagged ambiguous: somewhere in the line, an alternative move scores within 50 cp of the solution. With 8 workers on a desktop CPU, the check averaged 0.21 s per puzzle.

## Run it

**The page.** Open `pawn-up.html` in a browser; it needs no server. To rebuild from source:

```sh
node src/build.js            # writes pawn-up.html
node src/serve.js 5180       # optional: serve it at http://localhost:5180
```

**Tests** (headless, the same as CI):

```sh
node src/tools/puzzle-test.js
node src/tools/tiers-test.js
node src/tools/progress-test.js
cd services && go test ./...
```

**The service:**

```sh
docker compose up --build    # API on :8080, page on :8081 (CI builds and runs both images, but not via compose)
curl localhost:8080/v1/tiers
curl "localhost:8080/v1/puzzles/random?tier=master"
curl -X POST localhost:8080/v1/analyze -d '{"fen":"6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1"}'
```

**On Kubernetes (kind):**

```sh
kind create cluster --name pawn-up --config deploy/kind/cluster.yaml
docker build -f services/Dockerfile --target api -t pawn-up-api:ci .
kind load docker-image pawn-up-api:ci --name pawn-up
kubectl apply -k deploy/k8s/overlays/kind
```

**Rebuilding the puzzle pool** needs the Lichess database in `data/` (download `lichess_db_puzzle.csv.zst` from [database.lichess.org](https://database.lichess.org/#puzzles)):

```sh
node src/tools/tier-census.js                     # per-band statistics
cd services && go run ./cmd/verify -engine /path/to/stockfish -min-rating 1500 -workers 4 -out ../docs/verify/verify-1500plus.jsonl
cd .. && node src/tools/make-puzzles.js --exclude docs/verify/verify-1500plus.jsonl
```

## Repository layout

```
src/              the page: board, puzzles, play, learn, progress; build.js inlines everything into one file
src/tools/        data pipeline (make-puzzles, tier-census), headless tests, browser smoke tests
services/         Go module: cmd/api, cmd/verify, internal/{uci,verify,puzzles,api,chessfen}, Dockerfile
deploy/           kustomize base and kind overlay, kind cluster config
docs/research/    the research the design decisions rest on
docs/verify/      Stockfish verification manifests
.github/workflows CI (page tests, Go, images + kind e2e) and GitHub Pages
```

## Licence

GPL-3.0 for the code, because the project bundles Stockfish and Maia. Some optional piece sets are CC BY-NC-SA (non-commercial); every third-party component and its licence is listed in [NOTICE](NOTICE).
