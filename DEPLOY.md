# Deploying Rong (Vercel Client + Render WebSocket Server)

Rong uses a split architecture so WebSocket rooms and server timers stay authoritative across players on different networks:

- **Client (`client/`)**: React + Vite static app hosted on **Vercel**.
- **Server (`server/`)**: Node.js + `ws` WebSocket server hosted on **Render**.

---

## One-Time Setup

### 1. Deploy the Server on Render
1. Open Render Blueprint setup for the GitHub repo `monstercse010-ship-it/Rong` (`render.yaml` is at the repository root), or create a Web Service manually:
   - **Branch**: `main`
   - **Root Directory**: `.` (repository root, so `@rong/shared` builds cleanly)
   - **Build Command**: `npm install --include=dev && npm run build -w shared && npm run build -w server`
   - **Start Command**: `npm run start -w server`
   - **Health Check Path**: `/health` (returns HTTP `200` `"ok"`)
   - **Auto-Deploy**: **Yes** (on commit to `main`)
2. Set Environment Variables on Render:
   - `NODE_ENV` = `production`
   - `CLIENT_ORIGIN` = `https://rong-ten.vercel.app` (no trailing slash)
3. Copy your public Render URL (e.g., `https://rong-server.onrender.com`).

### 2. Configure and Deploy the Client on Vercel
1. Connect Vercel project `rong` (`prj_NFdypfsHe6UthM1YgT61fQJlUDxY`) to GitHub repo `monstercse010-ship-it/Rong` on branch `main`:
   - **Root Directory**: `client` (uses `client/vercel.json` for SPA routing) or `.` (uses root `vercel.json`)
   - **Build Command**: `npm run build -w shared && npm run build -w client`
   - **Output Directory**: `dist` (when Root Directory is `client`) or `client/dist` (when Root Directory is `.`)
2. Set Environment Variable on Vercel (**Production** and **Preview**):
   - `VITE_SERVER_URL` = your Render URL (e.g., `https://rong-server.onrender.com`, no trailing slash).
   - Vite embeds `VITE_SERVER_URL` at build time and automatically converts `https://` to `wss://` (or `http://` to `ws://`).
3. Trigger a production redeploy on Vercel so the bundle embeds `VITE_SERVER_URL`.

---

## Automatic Deployment Flow

1. Make changes locally and verify:
   ```bash
   npm test
   npm run build
   ```
2. Commit and push to `main`:
   ```bash
   git push origin main
   ```
3. **Vercel** automatically detects the push to `main` and builds & promotes the static client.
4. **Render** automatically detects the push to `main`, builds `shared` + `server`, verifies `GET /health` returns `"ok"`, and restarts the WebSocket server.

---

## Known Limits

- **Render Free Tier Sleep**: Free Render instances sleep after ~15 minutes of inactivity. The first WebSocket connection can take ~30 seconds to wake the server; the client displays `"Connecting to server..."` and retries with exponential backoff (`1s`, `2s`, `4s`, `8s`, `15s`).
- **In-Memory Rooms**: Active rooms and match state live in server memory, so a Render restart or redeploy clears active rooms.
