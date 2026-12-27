import { useEffect, useState, useSyncExternalStore } from 'react';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { LANGUAGES, isLanguage, type Language } from './languages.ts';
import type { Result } from './runner.ts';

export interface SharedRun extends Result {
  text: string;
  by: string;
}
export interface Person {
  id: number;
  name: string;
  color: string;
}
export type Status = 'connecting' | 'connected' | 'full' | 'too-large' | 'deleted';

// Codes the server closes a connection with when trying again would not help.
const CLOSED: Record<number, Status> = { 4008: 'full', 4009: 'too-large', 4010: 'deleted' };

export class Pad {
  readonly doc = new Y.Doc();
  readonly provider: WebsocketProvider;
  status: Status = 'connecting';
  readonly #info = this.doc.getMap<unknown>('info');
  readonly #listeners = new Set<() => void>();
  #version = 0;

  constructor(id: string) {
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    this.provider = new WebsocketProvider(url, id, this.doc);
    this.provider.on('status', ({ status }) => {
      if (Object.values(CLOSED).includes(this.status)) return;
      this.status = status === 'connected' ? 'connected' : 'connecting';
      this.#changed();
    });
    this.provider.on('connection-close', (event) => {
      const reason = CLOSED[event?.code ?? 0];
      if (!reason) return;
      this.status = reason;
      this.provider.shouldConnect = false;
      this.#changed();
    });
    this.#addTemplate();
    this.#info.observe(() => {
      this.#addTemplate();
      this.#changed();
    });
    this.provider.awareness.on('change', () => this.#changed());
  }

  get language(): Language {
    const language = this.#info.get('language');
    return isLanguage(language) ? language : 'python';
  }
  set language(language: Language) {
    this.#info.set('language', language);
  }
  /** Each language has its own code, so switching back and forth loses nothing. */
  get code(): Y.Text {
    return this.doc.getText(`code:${this.language}`);
  }
  get name(): string {
    const name = this.#info.get('name');
    return typeof name === 'string' ? name : 'Untitled';
  }
  set name(name: string) {
    this.#info.set('name', name);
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
  /**
   * Adds the starter code of the current language. Every browser makes exactly
   * the same edit, with the same author id, so Yjs counts it only once. It also
   * stays gone after someone deletes it.
   */
  #addTemplate() {
    const { template, templateId } = LANGUAGES[this.language];
    const source = new Y.Doc();
    source.clientID = templateId;
    source.getText(`code:${this.language}`).insert(0, template);
    Y.applyUpdate(this.doc, Y.encodeStateAsUpdate(source), 'template');
    source.destroy();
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
