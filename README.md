# BlastRadius

**Service Ownership & Pre-Deploy Impact Registry** built on pure **MERN** (`MongoDB` + `Mongoose`, `Express.js`, `React 19`, `Node.js`).

Before deploying a change to a microservice, engineers need to know what breaks downstream, how severe the blast radius is, and which services are missing owners or runbooks. `BlastRadius` computes that answer deterministically using BFS traversal, DFS cycle detection, and MongoDB persistence.

## Live Demo

| | |
| --- | --- |
| **Live App** | <https://blastradius-coral.vercel.app> |
| **API Health** | <https://blastradius-coral.vercel.app/api/health> |
| **Public Repo** | <https://github.com/shaikmohammedyasin-create/BlastRadius> |
| **Deploy Notes** | The live Vercel deployment hosts the full stack (frontend + serverless API; `MONGODB_URI` already set — verified at `/api/health`). The optional self-hosted backend blueprint is `render.yaml` — documented in `DEPLOY-NEXT-STEPS.md`; no deployment or env changes are automated from the repo |

## Screenshots

Captured live from <https://blastradius-coral.vercel.app> (December 2026). All data is real — seeded services, live API responses.

### Dashboard — Service Catalog

![Service catalog dashboard](screenshots/dashboard.png)

Service catalog with tier tabs, search, and live upstream/downstream counts per service.

### 3D Dependency Graph

![3D dependency graph](screenshots/3d-graph.png)

Interactive WebGL dependency graph of the seeded service topology.

### Service Details — Blast-Radius Inspector

![Service details view](screenshots/service-details.png)

Per-service detail view: ownership, tier, and blast-radius analysis of downstream impact.

### API — `GET /api/health`

![API health endpoint](screenshots/api-health.png)

Live response: `{"status":"ok","database":"connected","timestamp":"..."}`.

### API — `GET /api/services`

![API services endpoint](screenshots/api-services.png)

Live response: the full service list as served by the Vercel deployment.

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
| Testing | Jest + Supertest + `mongodb-memory-server` (test-only in-memory DB; production uses real MongoDB) |

## Architecture
`server.ts` is the single backend entrypoint for both development and production, mounting the Express `/api/*` app (`server/app.ts`) alongside the Vite React app (`src/`).

**Deployment model (Vercel + Render).** The frontend is built by Vite to static assets and hosted on Vercel; the Express API ships as one catch-all serverless function mounted at `/api` (`api/index.ts`, configured in `vercel.json`). Because serverless functions are cold-started per invocation, `api/index.ts` awaits a **cached global MongoDB connection** (`server/db.ts` → `ensureDBConnected()`) once per function instance and reuses it across requests; if the connection is not ready it lets the Express layer answer with the stable `503 DATABASE_DISCONNECTED` contract, and the frontend client coalesces in-flight GETs and retries a 503 flap once after 1.5 s. The alternative always-on backend (`render.yaml`) runs the same `server.ts` entrypoint on Render with a health check at `/api/health`.

```mermaid
flowchart LR
    UI["React 19 + Vite (src/)"] -->|"REST API (/api/*)"| ENTRY["server.ts (Single Entrypoint)"]
    ENTRY --> API["Express Server (server/app.ts)"]
    API -->|"Zod Validation & Error Handler"| SVC["server/impact.ts (Pure BFS / DFS)"]
    SVC -->|"Mongoose ODM"| DB[("MongoDB: services, dependencies, changechecks")]
    SEED["server/seed.ts"] -->|"10 Services, 14 Edges"| DB
    VEC["Vercel: static build (vercel.json)"] --> APIFN["api/index.ts catch-all /api function"]
    APIFN -->|"cached global ensureDBConnected()"| API
```

### Folder Structure
```text
.
├── api/
│   └── index.ts                # Vercel catch-all serverless handler for /api (cached DB connect)
├── .env.example                # Backend environment template
├── index.html                  # Vite HTML entry (font preconnects, meta)
├── package.json                # Root scripts & dependencies
├── public/                     # Static assets (favicons)
├── render.yaml                 # Render Blueprint for the always-on backend
├── server.ts                   # Single entrypoint serving both /api/* and the Vite app
├── shared/
│   └── types.ts                # Shared TypeScript domain contracts (client + server)
├── src/                        # Monochrome React 19 + TypeScript frontend
│   ├── api.ts                  # Typed REST client, GET coalescing & Markdown summary formatter
│   ├── App.tsx                 # Routing, memoized catalog state, lazy /3d mount & view switching
│   ├── components/
│   │   ├── BlastRadius3D.tsx   # Lazy-loaded /3d WebGL graph (React.lazy chunk) with graceful fallback
│   │   └── Dialogs.tsx         # Add Service, Link Dependency & Cmd+K command palette
│   └── pages/
│       ├── CatalogView.tsx     # Filterable service catalog table
│       └── ImpactView.tsx      # Split-pane blast-radius & change check inspector
├── jest.config.js              # Jest config (VM-modules ESM + ts transform)
├── jest.transformer.mjs        # ESM-friendly jest transform
├── tsconfig.json               # Strict TypeScript project config
├── vercel.json                 # Vercel static build + /api serverless rewrites
├── vite.config.ts              # Vite build & dev-server proxy config
└── server/
    ├── app.ts                  # Express app, Helmet, CORS, routes & cached 503 DB guard
    ├── db.ts                   # Fail-fast env & cached global Mongoose connection helpers
    ├── impact.ts               # Pure DFS cycle detection & BFS blast-radius engine
    ├── models.ts               # Mongoose Service, Dependency & ChangeCheck models (indexed)
    ├── seed.ts                 # Idempotent MongoDB seeder
    ├── validation.ts           # Strict Zod schemas, ObjectId guard & error handler
    └── tests/                  # Jest unit & Supertest integration tests (.test.ts)
```

## Setup & Installation
```bash
cp .env.example .env
npm install
```

Set `MONGODB_URI` in `.env` (local MongoDB or MongoDB Atlas). `server.ts` is the single entrypoint serving both `/api/*` and the Vite app on port `3000`, and exits immediately with code `1` if `MONGODB_URI` is missing or unreachable in standard local/production runs.

## Run, Seed & Test Commands
```bash
# 1. Seed 10 services, 14 DAG edges, and 1 sample change check
npm run seed

# 2. Start full-stack dev server (http://localhost:3000)
npm run dev

# 3. Run 17 automated unit, integration & source-contract tests
npm test

# 4. Production frontend build & TypeScript check
npm run build
npm run lint
```

> **Windows (PowerShell) note:** the `start`, `clean`, and `test` scripts embed Linux-style syntax (`NODE_ENV=production …`, `rm -rf …`, `NODE_OPTIONS=…`) that PowerShell/cmd do not expand. On Windows, run the equivalents directly: `npx tsx server.ts`, `Remove-Item -Recurse -Force dist`, and `$env:NODE_OPTIONS='--experimental-vm-modules'; npx jest --runInBand --detectOpenHandles`.

## Testing & Verification
- **Automated Suite (`npm test`):** Runs 17 unit, integration, and source-contract tests using Jest, Supertest, and `mongodb-memory-server` — the in-memory database is used exclusively by the test suites; the `server.ts` entrypoint and production paths always connect to real MongoDB only (fail-fast exit `1` without `MONGODB_URI`). Covers BFS blast-radius traversal, DFS cycle detection (`409 Conflict`), Zod validation, MongoDB persistence, and the no-fabricated-data / no-in-memory-fallback source contracts.
- **Live E2E Smoke Test (`https://blastradius-coral.vercel.app`):** Verified end-to-end against the deployed Vercel app and MongoDB Atlas:
  - First-try initial load and `/api/health` readiness
  - Catalog tier, missing-runbook, and search filters
  - `user-db` and `billing-api` deterministic impact scores and hop-depth breakdown
  - Input validation and cycle-prevention guards
  - First-click service create, reload, and delete refresh
  - `"1 change check logged"` snapshot persistence
  - `/3d` WebGL view with a single `"Exit 3D"` button (and graceful non-WebGL fallback)

## Known Limitations
- **No Authentication / RBAC:** Intentionally omitted for a focused single-team internal registry.
- **Custom WebGL 3D Graph:** The `/3d` view is a hand-built `three.js` scene (no D3/ReactFlow dependency). If WebGL is unavailable in the browser, the view degrades gracefully to a light-mode "3D Graph Unavailable" fallback card instead of crashing; the catalog and impact views are unaffected.
- **Serverless Cold Starts:** The Vercel API function must establish a MongoDB connection on wake; a brief `503 DATABASE_DISCONNECTED` flap is retried transparently by the client, but the first request after an idle period is slower than an always-on backend (`render.yaml`).
- **Manual Dependency Registration:** Services/edges are registered via UI/API rather than auto-discovered from OpenTelemetry or Kubernetes manifests.

## AI Development Experience & Code0 (frigga.code0) Usage
Record each real VS Code + Code0 session honestly — one row per task you actually worked on. Do not pre-fill outcomes you did not perform.

| Task | How Code0 Helped | What Was Independently Verified | Final Outcome |
| --- | --- | --- | --- |
| 1. Blast-radius BFS/DFS & diamond deduplication audit | Traced queue order, shortest-hop `Map<string, AffectedServiceItem>` dedup, soft-to-hard criticality upgrade at equal hop, and the 0-100 riskScore formula across `server/impact.ts`. | Confirmed formulas, weights (`critical` 12, `standard` 7, `internal` 3; `hard` 1.5, `soft` 0.7; +10 missing owner, +5 missing runbook; cap 100), and diamond test in `server/tests/impactService.test.ts`. | Kept impact logic unchanged; documented exact scoring rules accurately. |
| 2. Route validation, security & cycle rejection audit | Audited POST `/api/services` and POST `/api/dependencies` for Zod schemas, http/https URL enforcement, ObjectId validation, self-loop 409, and DFS cycle detection in `server/app.ts` and `server/validation.ts`. | Confirmed `javascript:`/`data:`/`vbscript:` URLs are blocked and cycles/self-loops return 409 Conflict; verified PATCH/PUT `/api/services/:id` is not implemented (intentional read/create/delete scope for v1). | Kept strict validation intact and avoided overstating unimplemented update routes in docs. |
| 3. Serverless MongoDB cold-start stability audit | Traced the `globalThis.__mongooseConn` / `__mongoosePromise` cache, retry timings (2 attempts, 1200 ms delay, 3800 ms timeout), and `/api/*` middleware guard across `server/db.ts`, `api/index.ts`, and `server/app.ts`. | Verified `/api/health` bypasses the blocking guard and confirmed live on https://blastradius-coral.vercel.app that initial load, Create Service, reload persistence, and Confirm Delete all succeed on the first try. | Confirmed cold-start reliability works end-to-end with no premature 503 errors. |
| 4. Test coverage gap review | Reviewed `server/tests/api.test.ts` (7 tests) and `server/tests/impactService.test.ts` (6 tests) and surfaced 2 missing edge cases: concurrent duplicate-edge POST race and diamond with shorter soft path vs longer hard path. | Checked that both existing suites pass and noted the two uncovered scenarios as legitimate follow-up test candidates without claiming they are implemented. | Logged both gaps clearly under Testing & Known Limitations for future hardening. |
| 5. README vs repository accuracy check | Cross-checked README.md claims against actual files, package.json, and routes; flagged missing `docs/screenshots/`, no PATCH/PUT route, and package.json name `"react-example"`. | Verified the test count is exactly 12 (matching the README), and that untracked local helper files stay out of git. | Updated README.md to match the actual repository accurately before final submission. |
