import { useState, type FormEvent } from 'react';
import { api, useMe } from '../api.ts';
import { Nav } from '../ui.tsx';

const ERRORS: Record<string, string> = {
  google: 'Google login did not work. Please try again.',
  'has-password': 'This email already has an account. Log in with its password.',
};

export function AccountPage({ mode }: { mode: 'login' | 'signup' }) {
  const me = useMe();
  const query = new URLSearchParams(location.search);
  const [error, setError] = useState(ERRORS[query.get('error') ?? ''] ?? '');
  const [busy, setBusy] = useState(false);

  // Only an address on this site, so a link to this page can't lead elsewhere.
  const wanted = query.get('next') ?? '';
  const next = /^\/(?![/\\])/.test(wanted) ? wanted : '/files';
  const keepNext = `?next=${encodeURIComponent(next)}`;
  const signingUp = mode === 'signup';

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await api[signingUp ? 'signUp' : 'logIn'](String(form.get('email')), String(form.get('password')));
      location.assign(next);
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  };

  return (
    <>
      <Nav me={me} />
      <main className="account">
        <h1>{signingUp ? 'Create your account' : 'Log in'}</h1>
        <form onSubmit={submit}>
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required autoFocus />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={signingUp ? 'new-password' : 'current-password'}
              minLength={signingUp ? 8 : undefined}
              maxLength={200}
              required
            />
            {signingUp && <small>At least 8 characters</small>}
          </label>
          {error && <p className="problem" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {busy ? 'One moment…' : signingUp ? 'Sign up' : 'Log in'}
          </button>
        </form>
        {me?.google && <a className="button" href={`/api/google${keepNext}`}>Continue with Google</a>}
        {signingUp ? (
          <p>Already have an account? <a href={`/login${keepNext}`}>Log in</a></p>
        ) : (
          <p>New here? <a href={`/signup${keepNext}`}>Create an account</a></p>
        )}
      </main>
    </>
  );
}
