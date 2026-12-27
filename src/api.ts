import { useEffect, useState } from 'react';

export interface Me {
  email: string | null;
  /** Whether this server has Google login set up. */
  google: boolean;
}
export interface FileEntry {
  id: string;
  name: string;
  language: string;
  createdAt: string;
}

async function call<T>(method: string, path: string, body?: object): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body && { 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  }).catch(() => {
    throw new Error('Could not reach the server. Check your connection.');
  });
  const result = await response.json().catch(() => ({ error: 'The server is not answering. Please try again.' }));
  if (!response.ok) throw new Error(result.error);
  return result;
}

export const api = {
  me: () => call<Me>('GET', '/me'),
  signUp: (email: string, password: string) => call('POST', '/signup', { email, password }),
  logIn: (email: string, password: string) => call('POST', '/login', { email, password }),
  logOut: () => call('POST', '/logout'),
  files: () => call<FileEntry[]>('GET', '/files'),
  /** Adds a pad to your files, unless it belongs to someone else. */
  keep: (id: string) => call<{ yours: boolean }>('PUT', `/files/${id}`),
  remove: (id: string) => call('DELETE', `/files/${id}`),
};

/** Who is logged in, or null until that is known. */
export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    api.me().then(setMe, () => setMe({ email: null, google: false }));
  }, []);
  return me;
}

/** The id is the only key to a pad, so it has to be impossible to guess. */
export function newPadId(): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz234567';
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => letters[n % 32]).join('');
}

export const padUrl = (id: string) => `${location.origin}/p/${id}`;
