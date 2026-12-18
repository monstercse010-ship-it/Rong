# Deploying Rong (Vercel Client + Render WebSocket Server)

Rong uses a split deployment so rooms, timers, and bot turns remain authoritative on a persistent WebSocket server:

- **Client (`client/`)**: React + Vite static app hosted on **Vercel** (`https://rong-ten.vercel.app`).
- **Server (`server/`)**: Node.js + `ws` WebSocket server hosted on **Render** (`https://rong-server.onrender.com`).

## One-Time Setup

1. **Render (`rong-server`)**: Connected to `monstercse010-ship-it/Rong` (`main`) via `render.yaml` with `healthCheckPath: /health`, `NODE_ENV=production`, and `CLIENT_ORIGIN` defaulting in code to `https://rong-ten.vercel.app`.
2. **Vercel (`rong`)**: Connected to `monstercse010-ship-it/Rong` (`main`) using `npm run build -w shared && npm run build -w client`, `client/vercel.json` SPA rewrites, and `VITE_SERVER_URL` defaulting in code to `https://rong-server.onrender.com`.

## Automatic Deployment

Every push to `main` automatically triggers **both** Vercel (client) and Render (server) to rebuild and redeploy without manual steps.

## Known Limits

- **Render Free Tier Sleep**: Free Render instances sleep after inactivity; the first connection can take ~30 seconds. The client displays `"Connecting to server..."` and retries with exponential backoff (`1s`, `2s`, `4s`, `8s`, `15s`).
- **In-Memory Rooms**: Active rooms are stored in server memory, so a server restart or redeploy clears active rooms.
