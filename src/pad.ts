import { useEffect, useState, useSyncExternalStore } from 'react';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import type { Language, Outcome } from './runner.ts';

export interface SharedRun {
  text: string;
  outcome: Outcome;
  by: string;
}
export interface Person {
  id: number;
  name: string;
  color: string;
}
export type Status = 'connecting' | 'connected' | 'full' | 'too-large';

/** The id is the only key to a pad, so it has to be impossible to guess. */
export function newPadId(): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz234567';
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => letters[n % 32]).join('');
}

export class Pad {
  readonly doc = new Y.Doc();
  readonly code = this.doc.getText('code');
  readonly undo = new Y.UndoManager(this.code);
  readonly provider: WebsocketProvider;
  status: Status = 'connecting';
  readonly #info = this.doc.getMap<unknown>('info');
  readonly #listeners = new Set<() => void>();
  #version = 0;

  constructor(id: string) {
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    this.provider = new WebsocketProvider(url, id, this.doc);
    this.provider.on('status', ({ status }) => {
      if (this.status === 'full' || this.status === 'too-large') return;
      this.status = status === 'connected' ? 'connected' : 'connecting';
      this.#changed();
    });
    this.provider.on('connection-close', (event) => {
      if (event?.code !== 4008 && event?.code !== 4009) return;
      this.status = event.code === 4008 ? 'full' : 'too-large';
      this.provider.shouldConnect = false; // Trying again would not help.
      this.#changed();
    });
    this.#info.observe(() => this.#changed());
    this.provider.awareness.on('change', () => this.#changed());
  }

  get language(): Language {
    return this.#info.get('language') === 'javascript' ? 'javascript' : 'python';
  }
  set language(language: Language) {
    this.#info.set('language', language);
  }
  get lastRun() {
    return this.#info.get('run') as SharedRun | undefined;
  }
  set lastRun(run: SharedRun | undefined) {
    this.#info.set('run', run);
  }
  get people(): Person[] {
    return [...this.provider.awareness.getStates()]
      .filter(([, state]) => state.user)
      .map(([id, { user }]) => ({ id, name: String(user.name), color: String(user.color) }));
  }
  setName(name: string) {
    const hue = (this.doc.clientID * 137) % 360;
    this.provider.awareness.setLocalStateField('user', {
      name,
      color: `hsl(${hue} 70% 62%)`,
      colorLight: `hsl(${hue} 70% 62% / 0.25)`,
    });
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
  version = () => this.#version;
  destroy() {
    this.provider.destroy();
    this.doc.destroy();
  }
  #changed() {
    this.#version++;
    this.#listeners.forEach((listener) => listener());
  }
}

const noSubscription = () => () => {};

export function usePad(id: string): Pad | null {
  const [pad, setPad] = useState<Pad | null>(null);
  useEffect(() => {
    const opened = new Pad(id);
    setPad(opened);
    return () => opened.destroy();
  }, [id]);
  useSyncExternalStore(pad?.subscribe ?? noSubscription, pad?.version ?? (() => 0));
  return pad;
}
