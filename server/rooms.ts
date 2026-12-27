import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import type { WebSocket } from 'ws';
import * as awareness from 'y-protocols/awareness';
import * as sync from 'y-protocols/sync';
import * as Y from 'yjs';
import type { PadInfo, Store } from './store.ts';

// Message types used by the y-websocket client.
const SYNC = 0;
const AWARENESS = 1;

export interface Limits {
  saveDelayMs: number;
  maxStateBytes: number;
  maxClients: number;
}
export const defaultLimits: Limits = {
  saveDelayMs: 2000,
  maxStateBytes: 1024 * 1024,
  maxClients: 20,
};

const message = (type: number, write: (encoder: encoding.Encoder) => void) => {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, type);
  write(encoder);
  return encoding.toUint8Array(encoder);
};

/** One open pad: its document, who is connected, and when to save it. */
class Room {
  // Each connection, with the cursor ids it controls.
  readonly clients = new Map<WebSocket, Set<number>>();
  readonly #id: string;
  readonly #store: Store;
  readonly #limits: Limits;
  readonly #doc = new Y.Doc();
  readonly #cursors = new awareness.Awareness(this.#doc);
  #unsaved = false;
  #discarded = false;
  #timer: NodeJS.Timeout | undefined;

  constructor(id: string, store: Store, limits: Limits, state: Uint8Array | null) {
    this.#id = id;
    this.#store = store;
    this.#limits = limits;
    if (state) Y.applyUpdate(this.#doc, state);
    this.#cursors.setLocalState(null);

    this.#doc.on('update', (update: Uint8Array) => {
      this.#broadcast(message(SYNC, (encoder) => sync.writeUpdate(encoder, update)));
      this.#unsaved = true;
      this.#timer ??= setTimeout(() => this.save(), this.#limits.saveDelayMs);
    });
    this.#cursors.on(
      'update',
      (change: Record<'added' | 'updated' | 'removed', number[]>, origin: unknown) => {
        const owned = this.clients.get(origin as WebSocket);
        change.added.forEach((id) => owned?.add(id));
        change.removed.forEach((id) => owned?.delete(id));
        const ids = [...change.added, ...change.updated, ...change.removed];
        this.#broadcast(this.#cursorMessage(ids));
      },
    );
  }

  add(socket: WebSocket) {
    this.clients.set(socket, new Set());
    socket.send(message(SYNC, (encoder) => sync.writeSyncStep1(encoder, this.#doc)));
    const ids = [...this.#cursors.getStates().keys()];
    if (ids.length > 0) socket.send(this.#cursorMessage(ids));
  }

  remove(socket: WebSocket) {
    const owned = this.clients.get(socket) ?? [];
    this.clients.delete(socket);
    awareness.removeAwarenessStates(this.#cursors, [...owned], null);
  }

  receive(socket: WebSocket, data: Uint8Array) {
    const decoder = decoding.createDecoder(data);
    const type = decoding.readVarUint(decoder);
    if (type === SYNC) {
      const reply = encoding.createEncoder();
      encoding.writeVarUint(reply, SYNC);
      sync.readSyncMessage(decoder, reply, this.#doc, socket, (error) => {
        throw error;
      });
      if (encoding.length(reply) > 1) socket.send(encoding.toUint8Array(reply));
    } else if (type === AWARENESS) {
      const update = decoding.readVarUint8Array(decoder);
      awareness.applyAwarenessUpdate(this.#cursors, update, socket);
    }
  }

  /** Saves pending changes. Returns false if they are still unsaved. */
  async save(): Promise<boolean> {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (!this.#unsaved || this.#discarded) return true;

    const state = Y.encodeStateAsUpdate(this.#doc);
    if (state.length > this.#limits.maxStateBytes) {
      // Drop the oversized edits: everyone reconnects to the last saved copy.
      this.#unsaved = false;
      for (const socket of this.clients.keys()) socket.close(4009, 'This pad is too large');
      return true;
    }
    // Cleared first, so an edit made while saving is saved next time.
    this.#unsaved = false;
    try {
      await this.#store.save(this.#id, state, this.#info());
      return !this.#unsaved;
    } catch (error) {
      console.error(`Could not save pad ${this.#id}:`, error);
      this.#unsaved = true;
      this.#timer ??= setTimeout(() => this.save(), this.#limits.saveDelayMs * 5);
      return false;
    }
  }

  /** Closes a deleted pad for everyone, without saving it again. */
  discard() {
    this.#discarded = true;
    for (const socket of this.clients.keys()) socket.close(4010, 'This pad was deleted');
  }

  destroy() {
    clearTimeout(this.#timer);
    this.#cursors.destroy();
    this.#doc.destroy();
  }

  // Copied out of the document, for the list of files.
  #info(): PadInfo {
    const info = this.#doc.getMap('info');
    const text = (key: string, fallback: string) => {
      const value = info.get(key); // Anyone in the pad can set this to anything.
      return typeof value === 'string' ? value.replaceAll('\0', '').trim().slice(0, 80) || fallback : fallback;
    };
    return { name: text('name', 'Untitled'), language: text('language', 'python') };
  }

  #cursorMessage(ids: number[]) {
    const update = awareness.encodeAwarenessUpdate(this.#cursors, ids);
    return message(AWARENESS, (encoder) => encoding.writeVarUint8Array(encoder, update));
  }

  #broadcast(data: Uint8Array) {
    for (const socket of this.clients.keys()) {
      if (socket.readyState === socket.OPEN) socket.send(data);
    }
  }
}

export class Rooms {
  readonly #rooms = new Map<string, Promise<Room | null>>();
  readonly #store: Store;
  readonly #limits: Limits;

  constructor(store: Store, limits: Limits = defaultLimits) {
    this.#store = store;
    this.#limits = limits;
  }

  get size() {
    return this.#rooms.size;
  }

  /** Saves a pad now, if it is open. */
  async save(id: string) {
    await (await this.#rooms.get(id))?.save();
  }

  async discard(id: string) {
    (await this.#rooms.get(id))?.discard();
  }

  async join(id: string, socket: WebSocket) {
    socket.pause(); // Hold early messages until the pad has loaded.
    let room: Room | null;
    try {
      room = await this.#open(id);
    } catch (error) {
      console.error(`Could not load pad ${id}:`, error);
      socket.resume();
      socket.close(1011, 'Could not load this pad');
      return;
    }
    socket.resume();
    if (!room) return socket.close(4010, 'This pad was deleted');
    if (socket.readyState !== socket.OPEN) return void this.#closeIfEmpty(id, room);
    if (room.clients.size >= this.#limits.maxClients) {
      return socket.close(4008, 'This pad is full');
    }

    socket.on('message', (data: Buffer) => {
      try {
        room.receive(socket, new Uint8Array(data));
      } catch {
        socket.close(1003, 'Invalid message');
      }
    });
    socket.on('close', () => {
      room.remove(socket);
      void this.#closeIfEmpty(id, room);
    });
    room.add(socket);
  }

  async saveAll() {
    await Promise.all([...this.#rooms.values()].map(async (room) => (await room)?.save()));
  }

  async #open(id: string): Promise<Room | null> {
    for (;;) {
      let pending = this.#rooms.get(id);
      if (!pending) {
        pending = this.#store
          .load(id)
          .then((state) => (state === 'deleted' ? null : new Room(id, this.#store, this.#limits, state)));
        this.#rooms.set(id, pending);
        pending.then((room) => room ?? this.#rooms.delete(id), () => this.#rooms.delete(id));
      }
      const room = await pending;
      if (!room) return null;
      // The last person may have left, and closed the room, while we waited.
      if (this.#rooms.get(id) === pending) return room;
    }
  }

  async #closeIfEmpty(id: string, room: Room) {
    // If saving fails the room stays in memory and tries again by itself.
    while (room.clients.size === 0) {
      if (await room.save()) break;
      await new Promise((resolve) => setTimeout(resolve, this.#limits.saveDelayMs));
    }
    if (room.clients.size > 0 || (await this.#rooms.get(id)) !== room) return;
    if (room.clients.size > 0) return;
    this.#rooms.delete(id);
    room.destroy();
  }
}
