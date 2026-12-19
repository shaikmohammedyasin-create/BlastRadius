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

# 3. Run 12 automated unit + integration tests
npm test

# 4. Production frontend build & TypeScript check
npm run build
npm run lint
```

## Known Limitations
- **No Authentication / RBAC:** Intentionally omitted for a focused single-team internal registry.
- **No Canvas Graph Library:** Renders blast-radius results as ranked hop-depth cards for deterministic readability rather than a D3/ReactFlow canvas.
- **Manual Dependency Registration:** Services/edges are registered via UI/API rather than auto-discovered from OpenTelemetry or Kubernetes manifests.
