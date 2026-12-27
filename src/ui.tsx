import { useCallback, useRef, useState } from 'react';
import { api, newPadId, type Me } from './api.ts';

/** A short message at the bottom of the screen. */
export function useToast() {
  const [message, setMessage] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((text: string) => {
    clearTimeout(timer.current);
    setMessage(text);
    timer.current = setTimeout(() => setMessage(''), 3500);
  }, []);
  const toast = <div className={message ? 'toast visible' : 'toast'} role="status">{message}</div>;
  return { toast, show };
}

export async function copyLink(url: string, show: (text: string) => void) {
  try {
    await navigator.clipboard.writeText(url);
    show('Link copied. Anyone with it can edit.');
  } catch {
    show(`Could not copy. The link is ${url}`);
  }
}

export async function createFile() {
  const id = newPadId();
  await api.keep(id);
  location.assign(`/p/${id}`);
}

export function Nav({ me, onError }: { me: Me | null; onError?: (message: string) => void }) {
  const report = (error: Error) => onError?.(error.message);
  return (
    <header className="nav">
      <a className="logo" href="/">RunPad</a>
      <nav aria-label="Account">
        {me?.email && (
          <>
            <span className="email">{me.email}</span>
            <a className="button" href="/files">Your files</a>
            <button onClick={() => createFile().catch(report)}>New file</button>
            <button onClick={() => api.logOut().then(() => location.assign('/login'), report)}>Log out</button>
          </>
        )}
        {me && !me.email && (
          <>
            <a className="button" href="/login">Log in</a>
            <a className="button primary" href="/signup">Sign up</a>
          </>
        )}
      </nav>
    </header>
  );
}
