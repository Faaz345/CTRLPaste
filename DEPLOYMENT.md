# Deploying CTRLPaste to Railway

CTRLPaste runs as a **single persistent Node process** (`server.js`) that serves
Next.js **and** the WebSocket relay from one port. It must run as **one replica**
— world/hub presence lives in memory, so a second replica would split state.
Railway fits this model perfectly; Vercel does not (serverless can't hold a
persistent WebSocket).

Everything in the repo is already configured (`railway.json`, health endpoint,
graceful shutdown, `PORT` handling). The steps below are the only things **you**
do inside Railway.

## What you must do in Railway

### 1. Create a Neon database (if you don't have one)
1. Go to https://neon.tech, create a free project.
2. Copy the **Pooled connection** string (it includes `?sslmode=require`).

### 2. Create the Railway service
1. https://railway.app → **New Project** → **Deploy from GitHub repo** → pick this repo.
2. Railway auto-detects Node + `railway.json`. No build/start config needed —
   it builds with `npm run build` and starts with `npm start`.

### 3. Set environment variables
In the service's **Variables** tab, add:

| Variable | Value | Required |
|---|---|---|
| `DATABASE_URL` | your Neon **pooled** connection string | **Yes** |
| `GOOGLE_CLIENT_ID` | Google OAuth client id | No (only for Google sign-in) |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | same value as above | No (only for Google sign-in) |

- **Do NOT set `PORT`** — Railway injects it.
- **Do NOT set `HOST`** — the server binds all interfaces automatically.
- `NODE_ENV=production` is set by the `start` script; you don't need to add it.

> Anonymous mode works with only `DATABASE_URL`. Skip the Google vars unless you
> want the "Continue with Google" option.

### 4. Generate a public domain
**Settings → Networking → Generate Domain.** Railway terminates TLS at the edge,
so the browser connects over `https`/`wss` and the app derives the right protocol
automatically. No extra WebSocket config required.

### 5. (Google sign-in only) Authorize the domain
If you set the Google vars: in Google Cloud Console → your OAuth client →
**Authorized JavaScript origins**, add `https://<your-railway-domain>`.

## Done

That's it. Railway builds, runs the health check at `/healthz`, and serves the
app. The database schema is created automatically on first boot (idempotent —
safe on every restart).

## Notes
- **Scaling:** keep it at **1 replica**. Horizontal scaling needs a shared
  presence backend (e.g. Redis pub/sub), which isn't built yet.
- **Redeploys:** Railway sends `SIGTERM`; the server drains sockets and closes
  the DB pool before exiting.
- **Cold DB:** Neon autosuspends when idle; the first request after idle may lag
  briefly while it wakes. The health check answers instantly regardless.
