import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import type { ClientMessage } from '@rong/shared';
import { LeaderboardStore } from './leaderboardStore.js';
import { RoomManager } from './roomManager.js';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = '0.0.0.0';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDistDir = path.resolve(__dirname, '../../client/dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

const DEFAULT_ALLOWED_ORIGINS = [
  'https://rong-ten.vercel.app',
  'https://localhost',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
];

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '');
}

function getAllowedOrigins(): string[] {
  const raw = process.env.CLIENT_ORIGIN?.trim();
  if (!raw) return DEFAULT_ALLOWED_ORIGINS;
  return raw
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean);
}

export function isOriginAllowed(origin: string | undefined): boolean {
  const allowed = getAllowedOrigins();
  if (!origin) return false;
  return allowed.includes(normalizeOrigin(origin));
}

export function createRongServer() {
  const leaderboardStore = new LeaderboardStore();
  const roomManager = new RoomManager({
    onMatchComplete: (match) => leaderboardStore.recordMatch(match),
  });

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url ?? '/').split('?')[0];
    const reqOrigin = req.headers.origin;
    const allowedOrigins = getAllowedOrigins();

    if (reqOrigin && allowedOrigins.includes(normalizeOrigin(reqOrigin))) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (urlPath === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('ok');
      return;
    }

    if (urlPath === '/api/leaderboard' && req.method === 'GET') {
      try {
        const payload = await leaderboardStore.getLeaderboard();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(payload));
      } catch {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Failed to load leaderboard.' }));
      }
      return;
    }

    if (fs.existsSync(clientDistDir)) {
      const safeRelPath = path
        .normalize(urlPath === '/' ? '/index.html' : urlPath)
        .replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(clientDistDir, safeRelPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(clientDistDir, 'index.html');
      }
      const ext = path.extname(filePath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
      });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Rong Card Game WebSocket server is running.');
  });

  const wss = new WebSocketServer({
    server,
    verifyClient: (info, done) => {
      const allowed = getAllowedOrigins();
      const origin = info.origin;
      if (!origin) {
        // Non-browser health/smoke clients have no Origin header
        done(true);
        return;
      }
      if (allowed.includes(normalizeOrigin(origin))) {
        done(true);
        return;
      }
      done(false, 403, 'Origin not allowed');
    },
  });

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as ClientMessage;
        roomManager.handleMessage(ws, parsed);
      } catch {
        if (ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify({ type: 'error', message: 'Invalid message payload.' }));
        }
      }
    });

    ws.on('close', () => {
      roomManager.handleDisconnect(ws);
    });
  });

  return { server, wss, leaderboardStore, roomManager };
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const { server, leaderboardStore } = createRongServer();
  server.listen(PORT, HOST, () => {
    console.log(
      `Rong server listening on http://${HOST}:${PORT} (Supabase: ${
        leaderboardStore.isConfigured() ? 'connected' : 'in-memory fallback'
      })`,
    );
  });
}
