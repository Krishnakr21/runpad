import { connect, type AddressInfo } from 'node:net';
import { afterEach, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { createApp } from '../server/index.ts';
import { defaultLimits } from '../server/rooms.ts';
import { memoryStore, type Store } from '../server/store.ts';

const PAD = 'abcdefgh12345678';
const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

async function start(store: Store = memoryStore(), limits = {}) {
  const app = createApp(store, { ...defaultLimits, saveDelayMs: 20, ...limits });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const url = `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws`;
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
  return { app, url, join };
}

it('merges edits made at the same moment, without losing either', async () => {
  const { join } = await start();
  const [a, b] = [join(), join()];
  await Promise.all([a.synced, b.synced]);
  a.text.insert(0, 'from a. ');
  b.text.insert(0, 'from b. ');
  await vi.waitFor(() => {
    expect(a.text.toString()).toBe(b.text.toString());
    expect(a.text.toString()).toContain('from a.');
    expect(a.text.toString()).toContain('from b.');
  });
});

it('keeps pads separate', async () => {
  const { join } = await start();
  const [a, b] = [join(), join('zzzzzzzz00000000')];
  await Promise.all([a.synced, b.synced]);
  a.text.insert(0, 'private');
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(b.text.toString()).toBe('');
});

it('brings a pad back after everyone leaves, and frees its memory', async () => {
  const { app, join } = await start();
  const first = join();
  await first.synced;
  first.text.insert(0, 'saved');
  await vi.waitFor(() => expect(first.provider.wsconnected).toBe(true));
  await new Promise((resolve) => setTimeout(resolve, 30));
  first.provider.destroy();
  await vi.waitFor(() => expect(app.rooms.size).toBe(0));

  const second = join();
  await second.synced;
  expect(second.text.toString()).toBe('saved');
});

it('saves unsaved edits when the server shuts down', async () => {
  const store = memoryStore();
  const { app, join } = await start(store, { saveDelayMs: 60_000 });
  const client = join();
  const watcher = join();
  await Promise.all([client.synced, watcher.synced]);
  client.text.insert(0, 'last words');
  await vi.waitFor(() => expect(watcher.text.toString()).toBe('last words'));
  await app.rooms.saveAll();

  const doc = new Y.Doc();
  Y.applyUpdate(doc, (await store.load(PAD))!);
  expect(doc.getText('code').toString()).toBe('last words');
});

it('tries again when saving fails, even after everyone has left', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const store = memoryStore();
  const save = vi.spyOn(store, 'save').mockRejectedValueOnce(new Error('database down'));
  const { app, join } = await start(store);
  const client = join();
  await client.synced;
  client.text.insert(0, 'keep me');
  await new Promise((resolve) => setTimeout(resolve, 10));
  client.provider.destroy();
  await vi.waitFor(() => expect(app.rooms.size).toBe(0));
  expect(save.mock.calls.length).toBeGreaterThan(1);
  expect(await store.load(PAD)).not.toBeNull();
});

it("removes a person's cursor when they leave", async () => {
  const { join } = await start();
  const [a, b] = [join(), join()];
  await Promise.all([a.synced, b.synced]);
  a.provider.awareness.setLocalStateField('user', { name: 'Ana' });
  const names = () =>
    [...b.provider.awareness.getStates().values()].map((state) => state.user?.name);
  await vi.waitFor(() => expect(names()).toContain('Ana'));
  (a.provider.ws as unknown as WebSocket).terminate();
  a.provider.shouldConnect = false;
  await vi.waitFor(() => expect(names()).not.toContain('Ana'));
});

const closeCode = (socket: WebSocket) =>
  new Promise<number>((resolve) => socket.once('close', resolve));

it('turns people away when a pad is full', async () => {
  const { url, join } = await start(undefined, { maxClients: 1 });
  await join().synced;
  expect(await closeCode(new WebSocket(`${url}/${PAD}`))).toBe(4008);
});

it('does not save a pad that grows past the limit', async () => {
  const store = memoryStore();
  const { url, join } = await start(store, { maxStateBytes: 2000 });
  const small = join();
  await small.synced;
  small.text.insert(0, 'fine');
  await vi.waitFor(async () => expect(await store.load(PAD)).not.toBeNull());
  const before = await store.load(PAD);

  const watcher = new WebSocket(`${url}/${PAD}`);
  await new Promise((resolve) => watcher.once('open', resolve));
  small.text.insert(0, 'x'.repeat(1500));
  await new Promise((resolve) => setTimeout(resolve, 5));
  small.text.insert(0, 'y'.repeat(1500));
  expect(await closeCode(watcher)).toBe(4009);
  small.provider.destroy();
  const after = new Y.Doc();
  Y.applyUpdate(after, (await store.load(PAD))!);
  expect(after.getText('code').toString().length).toBeLessThan(2000);
  expect(before).not.toBeNull();
});

it('survives broken messages and rejects bad pad ids', async () => {
  const { url, join } = await start();
  const good = join();
  await good.synced;
  const bad = new WebSocket(`${url}/${PAD}`);
  await new Promise((resolve) => bad.once('open', resolve));
  bad.send(new Uint8Array([0, 2, 255, 255, 255]));
  expect(await closeCode(bad)).toBe(1003);
  good.text.insert(0, 'still here');
  const other = join();
  await other.synced;
  await vi.waitFor(() => expect(other.text.toString()).toBe('still here'));

  const rejected = new WebSocket(`${url}/../admin`);
  await expect(
    new Promise((_, reject) => rejected.once('error', reject)),
  ).rejects.toThrow('404');
});

it('survives malformed addresses and connections that drop at once', async () => {
  const { app, join } = await start();
  const { port } = app.server.address() as AddressInfo;
  const headers = 'Host: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n';
  const answer = await new Promise<string>((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => socket.write(`GET // HTTP/1.1\r\n${headers}`));
    socket.once('data', (data) => resolve(data.toString()));
    socket.once('error', reject);
    socket.once('close', () => reject(new Error('closed without an answer')));
  });
  expect(answer).toContain('404');

  await Promise.all(
    Array.from({ length: 20 }, () => new Promise<void>((resolve) => {
      const socket = connect(port, '127.0.0.1', () => {
        socket.write(`GET /nope HTTP/1.1\r\n${headers}`, () => socket.resetAndDestroy());
      });
      socket.once('close', () => resolve());
    })),
  );
  const client = join();
  await client.synced;
});
