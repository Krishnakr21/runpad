import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import sirv from 'sirv';
import { WebSocketServer, type WebSocket } from 'ws';
import { Rooms, defaultLimits, type Limits } from './rooms.ts';
import { memoryStore, postgresStore, type Store } from './store.ts';

const DIST = fileURLToPath(new URL('../dist', import.meta.url));
const PAD_PATH = /^\/ws\/([a-z0-9]{16})$/;

export function createApp(store: Store, limits: Limits = defaultLimits) {
  const rooms = new Rooms(store, limits);
  const serveFiles = sirv(DIST, { single: true, dev: process.env.NODE_ENV !== 'production' });
  const server = createServer((request, response) => {
    if (request.url === '/healthz') return void response.end('ok');
    serveFiles(request, response, () => {
      response.statusCode = 404;
      response.end('Not found');
    });
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: limits.maxStateBytes });
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => socket.destroy());
    const id = PAD_PATH.exec(request.url?.split('?')[0] ?? '')?.[1];
    if (!id) return void socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
    sockets.handleUpgrade(request, socket, head, (client) => {
      client.on('error', () => client.terminate());
      void rooms.join(id, client);
    });
  });

  // Finds connections that vanished without closing, such as a laptop asleep.
  const answered = new WeakSet<WebSocket>();
  const heartbeat = setInterval(() => {
    for (const client of sockets.clients) {
      if (client.listenerCount('pong') === 0) client.on('pong', () => answered.add(client));
      else if (!answered.delete(client)) {
        client.terminate();
        continue;
      }
      client.ping();
    }
  }, 30_000);

  return {
    server,
    rooms,
    async close() {
      clearInterval(heartbeat);
      await rooms.saveAll();
      for (const client of sockets.clients) client.terminate();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

if (import.meta.main) {
  const { DATABASE_URL, PORT = '3000' } = process.env;
  if (!DATABASE_URL) console.warn('DATABASE_URL is not set: pads are lost when the server stops');
  const app = createApp(DATABASE_URL ? await postgresStore(DATABASE_URL) : memoryStore());
  app.server.listen(Number(PORT), () => console.log(`RunPad is on http://localhost:${PORT}`));
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => void app.close().then(() => process.exit(0)));
  }
}
