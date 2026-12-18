import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import type { ClientMessage } from '@rong/shared';
import { LeaderboardStore } from './leaderboardStore.js';
import { RoomManager } from './roomManager.js';

const PORT = Number(process.env.PORT ?? 3001);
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

const leaderboardStore = new LeaderboardStore();
const roomManager = new RoomManager({
  onMatchComplete: (match) => leaderboardStore.recordMatch(match),
});

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url ?? '/').split('?')[0];

  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        supabaseConfigured: leaderboardStore.isConfigured(),
      }),
    );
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

const wss = new WebSocketServer({ server, path: '/ws' });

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

server.listen(PORT, () => {
  console.log(
    `Rong server listening on http://localhost:${PORT} (Supabase: ${
      leaderboardStore.isConfigured() ? 'connected' : 'in-memory fallback'
    })`,
  );
});
