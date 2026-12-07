# Patchday

**A crowd-mutating website where visitors pay $1 to pitch a change, vote on the queue, and an isolated daily AI runner rewrites the sandboxed canvas at midnight UTC.**

Every generation is archived forever so visitors can time-travel through the site's entire mutation history—while the floating control panel, payment flow, and database stay permanently locked outside the AI's reach.

---

## Screenshots

| Day 1 Genesis Canvas + Floating Dock | Slide-Over Queue Drawer (`$1` Pitches & Boosts) |
| --- | --- |
| ![Day 1 live canvas and floating dock](docs/screenshots/01-live-canvas-dock.png) | ![Slide-over crowd queue drawer](docs/screenshots/02-drawer-queue.png) |

| Day 2 AI-Mutated Canvas + Generation History | Mobile Responsive View (`390px`) |
| --- | --- |
| ![Mutated Generation 02 and history tab](docs/screenshots/03-mutated-gen2-history.png) | ![Mobile view of mutated generation](docs/screenshots/04-mobile-live.png) |

---

## How It Works

1. **Protected Shell (`public/`)**: A permanent, AI-untouchable frame containing the floating bottom-right dock (`GEN 01 / countdown / Suggest a change`) and slide-over drawer (`Queue`, `History`, `Sandbox`).
2. **Sandboxed Living Canvas (`canvas/generations/gen-NNN.html`)**: Rendered inside `<iframe sandbox="allow-scripts">` (no `allow-same-origin`, no `allow-top-navigation`, no `allow-forms`, no `allow-popups`) with a strict zero-network Content Security Policy:
   ```http
   Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src 'self'; connect-src 'none'; form-action 'none'; frame-ancestors 'self'; base-uri 'none'
   ```
3. **Crowd Queue & Monetization (`src/db.mjs`, `src/server.mjs`)**:
   - Visitors submit a pitch (`$1`, Stripe Checkout ready / dev-simulated locally), upvote suggestions for free (1 vote per voter per suggestion), or boost (`+3` votes for `$2`).
   - Deterministic prompt moderation rejects shell-escape attempts, external URLs, phishing, and credential harvesting before a pitch enters the queue.
4. **Isolated Daily AI Runner (`scripts/mutate.mjs`, `.github/workflows/daily-mutate.yml`)**:
   - Picks the #1 queued suggestion at midnight UTC.
   - Generates a self-contained single-file HTML/CSS/JS mutation (via OpenAI-compatible API when `OPENAI_API_KEY` is configured, or an interactive deterministic generator for offline/local testing).
   - Validates the candidate HTML against the static security scanner (`src/moderation.mjs`) — blocking `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, external `<script src>`, `document.cookie`, `window.top`, and `eval`.
   - Runs a headless Chromium smoke test (`scripts/smoke-test.mjs`) under the exact canvas CSP before publishing the new generation.

---

## Quick Start (Zero npm Dependencies)

Requires **Node.js 24+** (uses built-in `node:http`, `node:sqlite`, `node:test`).

```bash
# Run locally on http://127.0.0.1:4173
npm start

# Run automated unit, security, API, and mutation tests
npm test

# Run headless Chromium CSP smoke test on Generation 001
npm run smoke-test

# Trigger a daily mutation from CLI (or click "Simulate daily patch now" in the drawer)
npm run mutate
```

---

## Hosting Off Home Hardware (Cloudflare + GitHub Actions)

`deploy/cloudflare/` includes starter config for zero-home-server production hosting:

- **Cloudflare Pages / Workers** serves the protected shell and immutable `canvas/generations/` snapshots.
- **Cloudflare D1** (`deploy/cloudflare/schema.sql`) stores generations, suggestions, votes, and Stripe payment receipts.
- **Stripe Checkout** webhooks verify `$1` pitches and `$2` boosts.
- **GitHub Actions** (`.github/workflows/daily-mutate.yml`) runs the daily AI mutation on an ephemeral cloud runner with `OPENAI_API_KEY`, runs the security scanner + Chromium smoke test, commits the new `gen-NNN.html`, and triggers a Pages deploy.

---

## Project Layout

```text
patchday/
├── PRODUCT.md                        # Product thesis & monetization model
├── DESIGN.md                         # Visual system (warm archival paper + obsidian ink dock)
├── src/
│   ├── server.mjs                    # Protected shell HTTP server, CSP headers, REST API
│   ├── db.mjs                        # SQLite persistence & atomic vote/boost/generation logic
│   └── moderation.mjs                # Prompt filter & canvas HTML/JS security scanner
├── public/                           # Protected floating dock & slide-over drawer + self-hosted fonts
├── canvas/generations/gen-001.html   # Day 1 genesis canvas specimen
├── scripts/
│   ├── mutate.mjs                    # Daily AI / deterministic mutation runner
│   ├── smoke-test.mjs                # Headless Chromium CSP render verifier
│   └── capture-screenshots.mjs       # Reproducible desktop + mobile screenshot generator
├── deploy/cloudflare/                # Wrangler config & D1 SQL schema
├── .github/workflows/                # CI test suite + scheduled daily mutation workflow
└── test/app.test.mjs                 # Security, API, and mutation pipeline tests
```
