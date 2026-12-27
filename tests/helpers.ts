import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { WebSocket } from 'ws';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { openDatabase, type Database } from '../server/database.ts';
import { createApp } from '../server/index.ts';
import { defaultLimits, type Limits } from '../server/rooms.ts';
import type { GoogleConfig } from '../server/google.ts';
import type { Store } from '../server/store.ts';

export const PAD = 'abcdefgh12345678';

// One in-memory PostgreSQL per test file, emptied after each test.
let db: Database;
beforeAll(async () => {
  db = await openDatabase();
});
afterAll(() => db.close());

export const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
  await db.query('DELETE FROM pads');
  await db.query('DELETE FROM users');
});

export function memoryStore(): Omit<Store, 'load'> & { load(id: string): Promise<Uint8Array | null> } {
  const pads = new Map<string, Uint8Array>();
  return {
    load: async (id) => pads.get(id) ?? null,
    save: async (id, state) => void pads.set(id, state),
  };
}

interface Options {
  store?: Store;
  limits?: Partial<Limits>;
  google?: GoogleConfig;
}

export async function start({ store, limits, google }: Options = {}) {
  const app = createApp(
    { query: db.query, close: async () => {} },
    { limits: { ...defaultLimits, saveDelayMs: 20, ...limits }, ...(store && { store }), ...(google && { google }) },
  );
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address() as AddressInfo;
  const url = `ws://127.0.0.1:${port}/ws`;
  cleanup.push(() => app.close());

  const join = (pad = PAD) => {
    const doc = new Y.Doc();
    const provider = new WebsocketProvider(url, pad, doc, {
      WebSocketPolyfill: WebSocket as never,
      disableBc: true,
    });
    cleanup.push(() => provider.destroy());
    const synced = new Promise((resolve) => provider.once('sync', resolve));
    return { doc, provider, synced, text: doc.getText('code') };
  };

  /** A browser with its own cookies. */
  const browser = () => {
    const cookies = new Map<string, string>();
    return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        redirect: 'manual',
        headers: { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
        if (value) cookies.set(name, value);
        else cookies.delete(name);
      }
      const text = await response.text();
      const json = response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : undefined;
      return { status: response.status, json, headers: response.headers };
    };
  };
  return { app, db, port, url, join, browser };
}

export const closeCode = (socket: WebSocket) =>
  new Promise<number>((resolve) => socket.once('close', resolve));
