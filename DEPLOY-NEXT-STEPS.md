# Deploy — Remaining Steps (blocked on credentials)

Frontend is **already live**: https://blastradius-coral.vercel.app
GitHub: https://github.com/shaikmohammedyasin-create/BlastRadius (private)
Render backend: **not deployed yet** — needs `RENDER_API_KEY` and `MONGODB_URI` (Atlas).

## 1. Set environment variables

```powershell
$env:RENDER_API_KEY = "<paste your Render API key>"   # from https://dashboard.render.com/account/api-keys
$env:MONGODB_URI    = "mongodb+srv://<user>:<pass>@cluster0.xxxxx.mongodb.net/blastradius"
```

## 2. Deploy the backend from the blueprint

`render.yaml` is committed at repo root. Two options:

```powershell
# Option A — CLI deploys the blueprint as a new service
render blueprints create   # reads ./render.yaml, creates the service + initial deploy
```

```powershell
# Option B — one service by hand on the dashboard (3 fields)
# https://dashboard.render.com → New Web Service
#   Repo:       shaikmohammedyasin-create/BlastRadius (grant Render GitHub access)
#   Runtime:    Node, Root Directory: /, Build: npm install --no-audit --no-fund
#   Start:      npm start
#   Env Vars:   MONGODB_URI=<your Atlas URI>, CLIENT_ORIGIN=https://blastradius-coral.vercel.app,
#               APP_URL=https://blastradius-api.onrender.com
```

Expected URL: `https://blastradius-api.onrender.com` (or the name Render assigns).

## 3. Point the frontend at the backend + set CORS origin

The Vercel frontend already bakes in `VITE_API_URL=https://blastradius-api.onrender.com`
(source of truth: `src/api.ts`). If Render assigns a **different** host:
1. Update the Vercel frontend env var and redeploy:
   ```powershell
   vercel env rm VITE_API_URL --prod
   vercel env add VITE_API_URL --prod
   # value: https://<actual-render-host>.onrender.com
   vercel deploy --prod --yes
   ```
2. On the Render service, set `CLIENT_ORIGIN=https://blastradius-coral.vercel.app` (CORS allowlist).

## 4. Live verification (all should pass with a real Mongo)

```powershell
curl.exe https://blastradius-api.onrender.com/api/health            # 200 { ok: true }
# XSS payload → 400, self-loop service → 409: covered by jest suite; spot-check one in UI:
# open the dashboard, add a service, inspect a node's blast radius + cycle warning.
```

Notes:
- Without `MONGODB_URI` the backend **exits(1) immediately** (fail-fast) — it will crash-loop until the var is set.
- Free Render tier sleeps after ~15 min idle; first request after sleep is slow (~30s) but `/api/health` recovers it.
- Future pushes to `main` auto-deploy the Vercel frontend (GitHub already connected); Render also auto-deploys `main` by default.
