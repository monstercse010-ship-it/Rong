import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createRongServer } from '../src/index.js';

describe('Server /health and CLIENT_ORIGIN enforcement', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    delete process.env.CLIENT_ORIGIN;
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('returns plain text "ok" on GET /health and enforces CLIENT_ORIGIN on WebSocket upgrades', async () => {
    process.env.CLIENT_ORIGIN = 'https://rong-game.vercel.app';
    const { server, wss } = createRongServer();

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          for (const c of wss.clients) c.terminate();
          wss.close(() => server.close(() => resolve()));
        }),
    );

    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    expect(healthRes.status).toBe(200);
    expect(await healthRes.text()).toBe('ok');

    // Allowed origin connects
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
        headers: { Origin: 'https://rong-game.vercel.app' },
      });
      ws.on('open', () => {
        ws.close();
        resolve();
      });
      ws.on('error', reject);
    });

    // Disallowed origin is rejected
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
        headers: { Origin: 'https://evil.example' },
      });
      ws.on('open', () => reject(new Error('Expected disallowed origin to be rejected')));
      ws.on('unexpected-response', (_req, res) => {
        expect(res.statusCode).toBe(403);
        resolve();
      });
      ws.on('error', () => resolve());
    });
  });

  it('when CLIENT_ORIGIN is unset, allows https://rong-ten.vercel.app and rejects unknown origins', async () => {
    delete process.env.CLIENT_ORIGIN;
    const { server, wss } = createRongServer();

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          for (const c of wss.clients) c.terminate();
          wss.close(() => server.close(() => resolve()));
        }),
    );

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
        headers: { Origin: 'https://rong-ten.vercel.app' },
      });
      ws.on('open', () => {
        ws.close();
        resolve();
      });
      ws.on('error', reject);
    });

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
        headers: { Origin: 'https://evil.example' },
      });
      ws.on('open', () => reject(new Error('Expected unknown origin to be rejected')));
      ws.on('unexpected-response', (_req, res) => {
        expect(res.statusCode).toBe(403);
        resolve();
      });
      ws.on('error', () => resolve());
    });
  });

  it('accepts WebSocket connection with Origin https://localhost when CLIENT_ORIGIN is unset', async () => {
    delete process.env.CLIENT_ORIGIN;
    const { server, wss } = createRongServer();

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          for (const c of wss.clients) c.terminate();
          wss.close(() => server.close(() => resolve()));
        }),
    );

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
        headers: { Origin: 'https://localhost' },
      });
      ws.on('open', () => {
        ws.close();
        resolve();
      });
      ws.on('unexpected-response', (_req, res) => {
        reject(new Error(`Unexpected response ${res.statusCode}`));
      });
      ws.on('error', reject);
    });
  });

  it('rejects WebSocket connection with an unknown origin such as https://evil.example', async () => {
    delete process.env.CLIENT_ORIGIN;
    const { server, wss } = createRongServer();

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          for (const c of wss.clients) c.terminate();
          wss.close(() => server.close(() => resolve()));
        }),
    );

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
        headers: { Origin: 'https://evil.example' },
      });
      ws.on('open', () => reject(new Error('Expected unknown origin to be rejected')));
      ws.on('unexpected-response', (_req, res) => {
        expect(res.statusCode).toBe(403);
        resolve();
      });
      ws.on('error', () => resolve());
    });
  });
});
