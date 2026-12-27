# Krikbuzz Live

Real-time mobile-first cricket match centre built with **TypeScript, Express, `ws`, PostgreSQL, Zod, and Vitest** — served on **one single origin** (`/` live match app, `/judge` verification console, `/api/*` REST API, and `/ws` WebSocket hub).

## Quick Start

```bash
npm install
npm run build
npm start
```

Open:
- **Live Match Centre:** http://localhost:3000
- **Judge Mode Console:** http://localhost:3000/judge
- **Health Check:** http://localhost:3000/api/health

> **Database note:** In `development`, if PostgreSQL is unreachable at `DATABASE_URL`, the server logs a warning and falls back cleanly to an in-memory repository so you can run and demo immediately. In `NODE_ENV=production`, PostgreSQL is strictly required.
> To run with real PostgreSQL:
> ```bash
> cp .env.example .env
> docker compose up -d
> npm run db:migrate
> npm start
> ```

## Verification & Load Test Results

```bash
npm run typecheck   # Strict TypeScript check
npm run build       # Compile server to dist/
npm test            # 3 suites, 14 Vitest tests
npm run load:test   # 50 concurrent WebSocket clients
```

Actual local **50-client WebSocket load test** result:
```json
{
  "clients": 50,
  "ballsObserved": 3,
  "missedBalls": 0,
  "duplicates": 0,
  "p95DelayMs": 41,
  "maxDelayMs": 42,
  "passUnder1s": true
}
```

## Deploy (One-Click Free Hosting)

> **Important:** Krikbuzz Live runs **Express + WebSockets (`/ws`) + a live simulator** on one Node.js server. Do **not** deploy to static-only hosts like GitHub Pages. Use **Render**, **Railway**, **Fly.io**, or any Docker host.

### Option 1: Render (Free, uses `render.yaml`)
1. Go to [render.com](https://render.com) → **New → Web Service** → connect `Ponabinanth/Krikbuzz-Live`.
2. Render automatically reads `render.yaml`, or set:
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
3. Works immediately without a database (in-memory mode). For persistence across redeploys, create a free **Neon** or **Supabase** PostgreSQL database and add `DATABASE_URL` in Render's **Environment** tab (SSL is auto-enabled for cloud Postgres).

### Option 2: Docker / Railway / Fly.io
A multi-stage `Dockerfile` and `Procfile` are included — deploy straight from the repo root.

### Option 3: Vercel (`*.vercel.app`)
`vercel.json`, `api/index.js`, and `public/config.js` are ready out of the box:
1. Go to [vercel.com/new](https://vercel.com/new) → import `Ponabinanth/Krikbuzz-Live` (default settings are picked up from `vercel.json`).
2. Click **Deploy** — runs standalone immediately with the serverless `/api/*` handler (`api/index.js`) and automatic 2.5s live HTTP polling fallback (no WebSocket errors).
3. **Optional upgrades:**
   - Add `DATABASE_URL` in Vercel **Project Settings → Environment Variables** for persistent PostgreSQL storage (SSL auto-enabled for Neon/Supabase).
   - For persistent WebSockets (`<1s` fan-out), deploy the backend on Render/Railway and set `window.KRIKBUZZ_API_BASE = 'https://your-backend.onrender.com';` in `public/config.js`.

## Architecture

```text
Browser (PWA: /, /judge)
   │  HTTP (REST) + WebSocket (/ws?matchId=demo&since=<seq>)
   ▼
Express + ws (single origin)
   ├── DemoSimulator (1 ball / 2.5s forever, deterministic Chargers vs Mariners)
   ├── Pure computeScorecard(match, cycleBalls)
   ├── Auth (scrypt + HS256 JWT; failed-login-only throttle)
   ├── Moderation (EN/HI/TA blocklist + optional 1.5s LLM check)
   ├── AI Service (cached background commentary + intent-only Ask)
   └── MatchRepository (PostgreSQL with FOR UPDATE seq lock; dev fallback)
```

## Fictional Demo Match (`id = "demo"`)
- **Chennai Chargers** vs **Mumbai Mariners** at **Marina Lights Arena**
- 11 fictional players per side (no real players, teams, or logos)
- Deterministic 4-over chase: Chargers **46/4 (4.0)** → Mariners **47/4 (4.0)** winning off the final legal ball with a **SIX** (includes wides, no-balls, byes, run-outs, and two hat-trick chances)
- One delivery every **2.5 s** forever; `seq` never resets; each loop starts a new `cycle`

## API Contract

| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | `{ status: "ok", db, dbMode, ai, ws }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (always `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` (throttles failures only) |
| `POST /api/auth/demo-fan` | Public | One-click demo **fan** login for `/judge` |
| `GET /api/matches` | Public | List matches + live scorecards + win probability estimate |
| `GET /api/matches/:id` | Public | Match, scorecard, win probability, recent balls + commentary |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Stored balls with `seq > since` ascending |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Live-only without `since`; replays `seq > since` before live balls |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`/`6-10`/`11+`); next over only; 409 late/dup |
| `GET /api/matches/:id/leaderboard` | Public | Live scored leaderboard with streaks & badges |
| `GET /api/matches/:id/chat` | Public | Recent approved fan chat messages |
| `POST /api/matches/:id/chat` | Bearer | 5/10s (`429`), EN/HI/TA + LLM moderation (`422`), escaped output |
| `POST /api/matches/:id/ask` | Public | Intent-only Ask → `{ answer, source, intent }` (server writes all numbers) |
| `POST /api/matches/:id/reactions` | Public | Broadcasts live emoji reaction |
| `POST /api/matches/:id/simulate` | **Admin** | `401` unauth, `403` fan, `200` admin |

## What breaks first at 100,000 concurrent fans
1. **Single-node WebSocket memory & event loop** → Horizontally scale multiple WS nodes behind a load balancer using Redis Pub/Sub.
2. **PostgreSQL read/write saturation on reconnect storms** → Cache the latest 500 balls in Redis so `since=` replays rarely hit Postgres; keep Postgres primary for transactional writes and add read replicas.
3. **Thundering herd reconnects** → Client exponential backoff + jitter (implemented) + CDN caching for static assets and read-heavy snapshots.
4. **LLM rate limits & cost** → Commentary runs once per ball centrally and is cached by ball content; Ask uses intent-only classification with keyword fallback.
5. **Global chat N×M broadcast fan-out** → Partition chat into sharded rooms (~500 fans each) or batch deliveries every 500 ms.

## Assumptions
- Demo match uses 4 overs per innings so a full chase + loop completes in ~2 minutes for judges while using the exact same T20 scorecard rules as 20 overs.
- No secrets are committed; copy `.env.example` to `.env` for local overrides. Admin credentials are never shown on public pages.
