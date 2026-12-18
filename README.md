# BlastRadius

**Service Ownership & Pre-Deploy Impact Registry** built on pure **MERN** (`MongoDB` + `Mongoose`, `Express.js`, `React 19`, `Node.js`).

Before deploying a change to a microservice, engineers need to know what breaks downstream, how severe the blast radius is, and which services are missing owners or runbooks. `BlastRadius` computes that answer deterministically using BFS traversal, DFS cycle detection, and MongoDB persistence.

## Features
- **Service Ownership Catalog:** Search and filter services by tier (`critical | standard | internal`) or missing runbooks, with live upstream/downstream counts.
- **Deterministic BFS Blast-Radius Analysis:** Groups affected downstream services by hop depth (`Hop 1`, `Hop 2`, `Hop 3+`) and deduplicates diamond paths automatically.
- **Cycle-Safe Dependency Graph:** DFS reachability check blocks self-loops and circular dependencies with `409 Conflict` and the exact cycle path.
- **Deterministic Risk Scoring (0–100):** Factors hop depth, service tier, edge criticality (`hard`/`soft`), and missing owner/runbook penalties.
- **Pre-Deploy Change Check Snapshots:** Saves immutable impact snapshots to MongoDB before deployment.
- **Fail-Fast Persistence & Hardened API:** Real MongoDB only (zero JSON/in-memory fallback), Zod validation, Helmet, strict CORS, and centralized error handling.

## Tech Stack
| Layer | Technology |
| --- | --- |
| Database | MongoDB + Mongoose ODM |
| Backend | Node.js (ESM) + Express.js + Zod + Helmet |
| Frontend | React 19 + Vite + TypeScript + Tailwind CSS + `lucide-react` |
| Testing | Jest + Supertest + `mongodb-memory-server` |

## Architecture
`server.ts` is the single backend entrypoint for both development and production, mounting the Express `/api/*` app (`server/app.ts`) alongside the Vite React app (`src/`).

```mermaid
flowchart LR
    UI["React 19 + Vite (src/)"] -->|"REST API (/api/*)"| ENTRY["server.ts (Single Entrypoint)"]
    ENTRY --> API["Express Server (server/app.ts)"]
    API -->|"Zod Validation & Error Handler"| SVC["server/impact.ts (Pure BFS / DFS)"]
    SVC -->|"Mongoose ODM"| DB[("MongoDB: services, dependencies, changechecks")]
    SEED["server/seed.ts"] -->|"10 Services, 14 Edges"| DB
```

### Folder Structure
```text
.
├── index.html                  # Vite HTML entry
├── package.json                # Root scripts & dependencies
├── server.ts                   # Single entrypoint serving both /api/* and the Vite app
├── shared/
│   └── types.ts                # Shared TypeScript domain contracts (client + server)
├── src/                        # Monochrome React 19 + TypeScript frontend
│   ├── api.ts                  # Typed REST client & Markdown summary formatter
│   ├── App.tsx                 # Top bar, search/keyboard routing & view switching
│   ├── components/
│   │   └── Dialogs.tsx         # Add Service, Link Dependency & Cmd+K command palette
│   └── pages/
│       ├── CatalogView.tsx     # Filterable service catalog table
│       └── ImpactView.tsx      # Split-pane blast-radius & change check inspector
└── server/
    ├── .env.example            # Backend environment template
    ├── app.ts                  # Express app, Helmet, CORS, routes & 503 DB guard
    ├── db.ts                   # Fail-fast env & Mongoose connection helpers
    ├── impact.ts               # Pure DFS cycle detection & BFS blast-radius engine
    ├── models.ts               # Mongoose Service, Dependency & ChangeCheck models
    ├── seed.ts                 # Idempotent MongoDB seeder
    ├── validation.ts           # Strict Zod schemas, ObjectId guard & error handler
    └── tests/                  # Jest unit & Supertest integration tests (.test.ts)
├── api/
│   └── index.ts                # Vercel serverless wrapper for the Express app
└── vercel.json                 # Build, SPA fallback, /api/* -> serverless function
```

## Setup & Installation
```bash
# Bun (primary) — or `npm install`
bun install

# Copy environment template
cp .env.example .env
```

Set `MONGODB_URI` in `.env` (local MongoDB on `127.0.0.1:27017` or MongoDB Atlas). `server.ts` is the single entrypoint serving both `/api/*` and the Vite app on port `3000`, and exits immediately with code `1` if `MONGODB_URI` is missing or unreachable (the no-DB continuation is dev-only; it never happens in production).

## Environment Variables
All variables live in `.env` at the repo root (`.env` is git-ignored; `.env.example` is the tracked template).

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `MONGODB_URI` | Yes (prod) | — | MongoDB connection string. Server exits `1` if missing or unreachable. |
| `PORT` | No | `3000` | HTTP listen port for the combined server. |
| `CLIENT_ORIGIN` | Yes (prod) | — | Allowed CORS origin. Set to your production Vercel domain; `*` is never used. |
| `APP_URL` | No | — | Fallback allowed CORS origin / app URL. |
| `NODE_ENV` | No | `development` | `production` enables hardened error responses (no stack traces). |
| `VITE_API_URL` | No | `''` (relative) | Absolute backend root baked into the frontend build. Leave empty for local dev (Vite proxies `/api` → `PORT`) and for the same-origin Vercel serverless deployment. Set it only when the Express backend is hosted separately (for example Render/Railway/Fly). |
| `DISABLE_HMR` | No | — | `true` skips Vite HMR/watch. Without `MONGODB_URI` it still refuses to boot in production. |

## Deployment (Vercel full-stack + MongoDB Atlas)
The live deployment hosts both halves on Vercel: the Vite frontend is built to `dist/`, and `api/index.ts` runs the existing Express app (`server/app.ts`) as a single Node.js serverless function that connects to MongoDB Atlas on demand.

- `vercel.json` builds with `bun run build`, serves `dist/`, rewrites `/api/(.*)` → `/api` (the serverless function, preserving the original path for Express), and falls back all other routes to `/index.html` for SPA routing.
- Vercel Production env vars: `MONGODB_URI` (Atlas connection string), `CLIENT_ORIGIN=https://<your-vercel-domain>`, `APP_URL=https://<your-vercel-domain>`. `VITE_API_URL` stays unset so the frontend calls same-origin `/api/*`.
- MongoDB Atlas **Network Access** must allow Vercel's egress IPs. Vercel Hobby functions use dynamic egress IPs, so add `0.0.0.0/0` (Allow Access from Anywhere) and protect the cluster with a strong, least-privilege database user; use Vercel Static IPs / Secure Compute or Atlas PrivateLink if you need a narrow allowlist.
- Seed Atlas once with `bun server/seed.ts` (or `npm run seed`).

**Alternative split deployment:** host `server.ts` on Render/Railway/Fly with `MONGODB_URI`, `CLIENT_ORIGIN=https://<vercel-domain>`, `NODE_ENV=production`, then set `VITE_API_URL=https://<backend-domain>` on Vercel at build time. That path is not required for the live deployment.

**Verification**
- `GET https://blastradius-coral.vercel.app/api/health` → `200 {"status":"ok","database":"connected",...}`
- `GET /api/services` → `200` with the seeded catalog and `summary`
- `GET /api/services/:id/impact` → `200` with BFS affected services, risk score, and hop breakdown
- `OPTIONS /api/services` from the production origin → `204` with `Access-Control-Allow-Origin: https://blastradius-coral.vercel.app`

## Run, Seed & Test Commands
```bash
# 1. Seed 10 services, 14 DAG edges, and 1 sample change check
npm run seed

# 2. Start full-stack dev server (http://localhost:3000)
npm run dev

# 3. Run 12 automated unit + integration tests
npm test

# 4. Production frontend build & TypeScript check
npm run build
npm run lint
```

## Screenshots / Demo
- Catalog View: *(add `docs/screenshots/catalog.png` after running locally)*
- Impact Explorer (Diamond BFS + Risk Breakdown): *(add `docs/screenshots/impact.png`)*
- Circular Dependency `409 Conflict` Guard: *(add `docs/screenshots/cycle-409.png`)*

## AI Development Experience — CodeZero (`frigga.code0`)
CodeZero (`frigga.code0`) was used inside VS Code to index the repository, verify cross-file contracts, audit graph traversal/security logic, and review tests before submission:

| # | Task | Files Checked | How CodeZero Helped | Independent Verification | Outcome |
| --- | --- | --- | --- | --- | --- |
| 1 | Architecture & Contract Trace | `server.ts`, `server/app.ts`, `src/api.ts` | Traced all REST calls from the typed client in `src/api.ts` (`/api/services`, `/api/dependencies`, `/change-checks`, `/impact`) against route definitions in `server/app.ts` and the shared contracts in `shared/types.ts`; flagged that `src/api.ts` previously hardcoded relative paths only, so a hosted backend needs a base URL — added `VITE_API_URL` support (empty = relative, dev proxy unchanged). | Every client method maps to a route; `shared/types.ts` is imported by both halves (no drift) | Verified: all client calls match routes (live 200/400/409 smoke tests) |
| 2 | BFS/DFS Edge-Case Audit | `server/impact.ts` | Hand-traced diamond `user-db -> checkout-web`: the BFS `visited` Map (`impact.ts` L148-189) deduplicates to shortest hop (2) instead of double-counting; `wouldCreateCycle` (`L67-115`) returns the exact cycle path, which `app.ts` converts to `409` with the path in the response. | Traced diamond + self-loop by hand against the seeded graph (10 services, 14 edges) | Verified: self-loop and circular POSTs return `409` with cycle path (live) |
| 3 | Security & Validation Audit | `server/validation.ts`, `server/app.ts`, `server/db.ts`, `server.ts` | Verified `safeRunbookUrlSchema` rejects `javascript:`/`data:` protocols (`validation.ts` L15-30); `validateObjectId` guards `:id` params → `400 INVALID_OBJECT_ID`; `express.json({ limit: '100kb' })` → `413`; `loadEnv` exits `1` on missing `MONGODB_URI`. **Caught a real gap**: the `DISABLE_HMR=true` path let the server boot *without* a DB even in production — fixed by gating the no-DB continuation to non-production (`server.ts` L20). | Ran each probe live: `javascript:alert(1)` → `400`, malformed ObjectId → `400`, oversized body → `413`, missing `MONGODB_URI` in prod → `exit 1` | Verified: all probes returned expected codes (live smoke tests) |
| 4 | Automated Test Suite Review | `server/tests/impactService.test.ts`, `server/tests/api.test.ts` | Confirmed both suites are self-contained — `mongodb-memory-server` spins up an in-memory instance in `beforeAll` (no external DB, no 27017 requirement) and `mongodb-memory-server` downloads a platform binary on first run; `jest --runInBand` avoids Windows flaky parallelism. | Full suite run: all tests pass with 0 failures | Verified: `jest --runInBand` green (12 tests, live run) |
| 5 | Frontend State & Error Handling | `src/pages/ImpactView.tsx`, `src/api.ts` | Verified `AbortController` cancels stale impact fetches when the selected service changes (no out-of-order response overwrite); `ApiError` surfaces backend `code`/`details` instead of opaque 500s; delete/unlink errors render inline. Confirmed no hardcoded backend hosts remain after the `VITE_API_URL` addition. | Selected a service, deleted it, and re-linked in the running UI; no network errors in devtools | Verified: stale-fetch race cannot overwrite UI (code path + devtools) |

## Known Limitations
- **No Authentication / RBAC:** Intentionally omitted for a focused single-team internal registry.
- **No Canvas Graph Library:** Renders blast-radius results as ranked hop-depth cards for deterministic readability rather than a D3/ReactFlow canvas.
- **Manual Dependency Registration:** Services/edges are registered via UI/API rather than auto-discovered from OpenTelemetry or Kubernetes manifests.
- **Serverless cold start & Atlas allowlist:** Vercel functions scale to zero, so the first request after idle reconnects to Atlas (typically 1–5s); the serverless connection helper retries on the next request if a connection attempt fails. Vercel Hobby egress IPs are dynamic, so Atlas Network Access needs `0.0.0.0/0` unless you upgrade to static egress IPs / PrivateLink.
## Live Links

- **App (Vercel full-stack):** https://blastradius-coral.vercel.app
- **API Health:** https://blastradius-coral.vercel.app/api/health

_Verified: `/api/health` returns `200 {"status":"ok","database":"connected",...}`, `/api/services` returns the seeded catalog, `/api/services/:id/impact` returns BFS results, and the production origin passes CORS preflight._
