# Deploy — Architecture & Optional Self-Hosted Path

Live demo: https://blastradius-coral.vercel.app
GitHub: https://github.com/shaikmohammedyasin-create/BlastRadius (private)

## 1. Live architecture — single self-contained Vercel deployment

The Vercel deployment **hosts the entire stack** (frontend + API) and is already fully configured:

- `vercel.json` builds the frontend (`bun run build` → `dist`) and rewrites `/api/(.*)` to the
  serverless Express API in `api/index.ts` (SPA fallback for everything else).
- The frontend calls the API with **same-origin relative paths** (`/api/...` in `src/api.ts`).
  There is **no `VITE_API_URL` / API-base env var** anywhere in the source — the Vercel build
  bakes in nothing external.
- The serverless API connects lazily per request (`server/db.ts`: `globalThis` mongoose cache,
  retry = 2 attempts / 1200 ms gap, within Vercel's 10 s window). A cold wake that cannot reach
  MongoDB returns `503 DATABASE_DISCONNECTED` (`server/app.ts` middleware guard); the client
  retries transparently.
- `MONGODB_URI` (MongoDB Atlas) is **already set on Vercel** — proven by the live probe below.

Live-verified 2026-12-19:

| Probe | Result |
| --- | --- |
| `GET https://blastradius-coral.vercel.app/` and `/3d` | 200 — frontend + SPA fallback |
| `GET …/api/health` | 200 `{"status":"ok","database":"connected",…}` |
| `GET …/api/services` | 200 — persisted catalog returned |

**No further action is needed to keep the live deployment running.** Pushes to `main`
auto-deploy the whole stack to Vercel (GitHub already connected).

## 2. Optional — self-hosted Render backend (NOT deployed)

`render.yaml` at repo root is an **optional** blueprint for self-hosting the `server.ts`
monolith (fail-fast: `exit(1)` immediately without `MONGODB_URI`; clean `disconnectDB` on
`SIGINT`/`SIGTERM`). The Render service has **never been created** —
`https://blastradius-api.onrender.com` currently returns 404 (verified 2026-12-19).

> **Important:** the live Vercel frontend does **not** call a Render backend — its API calls
> are hardcoded to same-origin `/api/*`. Deploying the Render blueprint only self-hosts the API
> (with its own `CLIENT_ORIGIN` CORS allowlist). Pointing a separate frontend at a self-hosted
> API would require a code change in `src/api.ts` (configurable base URL); that is out of scope
> and not part of this repo.

If you do want the self-hosted path:

```powershell
# 1. Credentials
$env:RENDER_API_KEY = "<paste your Render API key>"   # from https://dashboard.render.com/account/api-keys

# 2a. Option A — CLI deploys the blueprint as a new service
render blueprints create   # reads ./render.yaml

# 2b. Option B — one service by hand on the dashboard
# https://dashboard.render.com → New Web Service
#   Repo:  shaikmohammedyasin-create/BlastRadius (grant Render GitHub access)
#   Runtime: Node · Build: npm install --no-audit --no-fund · Start: npm start
#   Env Vars: MONGODB_URI=<your Atlas URI>, CLIENT_ORIGIN=https://blastradius-coral.vercel.app
```

3. Verify the self-hosted API (only meaningful if you deployed it):

```powershell
curl.exe https://blastradius-api.onrender.com/api/health   # expect 200 {"status":"ok","database":"connected",…}
```

## Notes

- Free Render tier sleeps after ~15 min idle; first request after sleep is slow (~30 s) but
  `/api/health` recovers it.
- XSS payload → 400 and self-loop dependency → 409 are covered by the jest suite (see
  `server/tests/`); no manual step required.
