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
| `VITE_API_URL` | No (prod: yes) | `''` (relative) | Absolute backend root baked into the frontend build. Leave empty for local dev (Vite proxies `/api` → `PORT`). For Vercel, set to your hosted backend URL at build time. |
| `DISABLE_HMR` | No | — | `true` skips Vite HMR/watch. Without `MONGODB_URI` it still refuses to boot in production. |

## Deployment (Vercel + hosted backend)
`vercel.json` configures the frontend half: build with `bun run build`, serve from `dist/`, SPA fallback rewrites `/(.*)` → `/index.html` (except `/api/*`), and Vercel handles routing.

1. **Backend host** — deploy `server.ts` to Render/Railway/Fly.
   - Build/run command: `bun install && bun run build && NODE_ENV=production bun start` (or `tsx server.ts` with `DISABLE_HMR=true`).
   - Env vars: `MONGODB_URI` (Atlas connection string), `CLIENT_ORIGIN=https://<your-vercel-domain>`, `NODE_ENV=production`.
2. **Vercel (frontend)** — import the same repo; Vercel detects the Vite build via `vercel.json`.
   - Set build-time env var `VITE_API_URL=https://<your-backend-domain>` so the bundle calls the backend directly (CORS from `CLIENT_ORIGIN` is already allowlisted).
   - The `/api/(.*)` rewrite in `vercel.json` is a passthrough safety net; with `VITE_API_URL` set, API calls never traverse Vercel.
3. **Verification** — `GET https://<backend>/api/health` → `200 {"ok":true,"mongo":true}`; open the Vercel URL, the catalog loads, and `javascript:` runbook URLs are rejected with `400` in the browser devtools tab.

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
- **Render free-tier cold start:** Free tier puts the service to sleep after ~15 min of inactivity; cold starts take ~30–60s before the first request completes (documented in DEPLOY-NEXT-STEPS.md L58).
## Live Links

- **Vercel:** https://blastradius-coral.vercel.app
- **Render API Health (FILL):** https://blastradius-api.onrender.com/api/health

_ Live links verified as of audit completion. Render /api/health placeholder pending Render dashboard deploy and Atlas 0.0.0.0/0 network access._
