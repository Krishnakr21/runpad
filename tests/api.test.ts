import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { PAD, cleanup, closeCode, start } from './helpers.ts';

const ana = { email: 'ana@example.com', password: 'correct horse' };
const ben = { email: 'ben@example.com', password: 'battery staple' };

it('signs up, logs out and logs in again', async () => {
  const { browser, db } = await start();
  const call = browser();
  const signup = await call('POST', '/api/signup', { ...ana, email: ' Ana@Example.com ' });
  expect(signup.json).toEqual({ email: ana.email });
  expect(signup.headers.getSetCookie()[0]).toMatch(/^session=\S{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000$/);
  expect((await call('GET', '/api/me')).json).toEqual({ email: ana.email, google: false });

  await call('POST', '/api/logout');
  expect((await call('GET', '/api/me')).json.email).toBeNull();
  expect(await db.query('SELECT * FROM sessions')).toEqual([]);

  expect((await call('POST', '/api/login', ana)).status).toBe(200);
  expect((await call('GET', '/api/me')).json.email).toBe(ana.email);
  const [user] = await db.query<{ password: string }>('SELECT password FROM users');
  expect(user?.password).not.toContain(ana.password);
});

it('marks the login cookie as HTTPS only behind an HTTPS proxy', async () => {
  const { browser } = await start();
  const { headers } = await browser()('POST', '/api/signup', ana, { 'x-forwarded-proto': 'https' });
  expect(headers.getSetCookie()[0]).toContain('; Secure');
});

it('ends expired sessions', async () => {
  const { browser, db } = await start();
  const call = browser();
  await call('POST', '/api/signup', ana);
  await db.query("UPDATE sessions SET expires_at = now() - interval '1 second'");
  expect((await call('GET', '/api/files')).status).toBe(401);
});

it('refuses bad sign-ups and wrong passwords', async () => {
  const { browser } = await start();
  const call = browser();
  const error = async (path: string, body: unknown) => {
    const { status, json } = await call('POST', path, body);
    return `${status} ${json.error}`;
  };
  expect(await error('/api/signup', { ...ana, password: 'short' })).toMatch(/^400 .*8 characters/);
  expect(await error('/api/signup', { ...ana, email: 'nope' })).toMatch(/^400 .*valid email/);
  expect(await error('/api/signup', { ...ana, email: 'a\0@b.co' })).toMatch(/^400 .*valid email/);
  expect(await error('/api/signup', { email: { a: 1 }, password: [] })).toMatch(/^400 /);
  expect(await error('/api/signup', null)).toBe('400 Expected JSON.');
  expect(await error('/api/signup', { ...ana, extra: 'x'.repeat(20_000) })).toMatch(/^413 /);
  await browser()('POST', '/api/signup', ana);
  expect(await error('/api/signup', { ...ana, email: 'ANA@example.com' })).toMatch(/^400 .*already/);
  const wrong = await error('/api/login', { ...ana, password: 'wrong password' });
  expect(wrong).toBe('400 Wrong email or password.');
  expect(await error('/api/login', ben)).toBe(wrong);
});

it('blocks password guessing, even with many tries at once', async () => {
  const { browser } = await start();
  await browser()('POST', '/api/signup', ana);
  const guesses = await Promise.all(
    Array.from({ length: 14 }, () => browser()('POST', '/api/login', { ...ana, password: 'guess guess' })),
  );
  expect(guesses.filter(({ json }) => json.error.startsWith('Too many'))).toHaveLength(4);
  expect((await browser()('POST', '/api/login', ana)).json.error).toMatch(/Too many/);
});

it('refuses changes sent from another website', async () => {
  const { browser } = await start();
  const call = browser();
  expect((await call('POST', '/api/signup', ana, { origin: 'https://evil.example' })).status).toBe(403);
  expect((await call('POST', '/api/signup', ana, { origin: 'null' })).status).toBe(403);
});

it('lists your files with their current name and language', async () => {
  const { browser, join } = await start({ limits: { saveDelayMs: 60_000 } });
  const [a, b] = [browser(), browser()];
  await a('POST', '/api/signup', ana);
  await b('POST', '/api/signup', ben);

  const pad = join();
  await pad.synced;
  pad.doc.getMap('info').set('name', '  Homework 1 ');
  pad.doc.getMap('info').set('language', 'java');
  await vi.waitFor(async () => {
    expect((await a('PUT', `/api/files/${PAD}`)).json).toEqual({ yours: true });
    expect((await a('GET', '/api/files')).json).toMatchObject([{ id: PAD, name: 'Homework 1', language: 'java' }]);
  });

  expect((await b('PUT', `/api/files/${PAD}`)).json).toEqual({ yours: false });
  expect((await b('GET', '/api/files')).json).toEqual([]);
  expect((await b('DELETE', `/api/files/${PAD}`)).status).toBe(404);
  const stranger = browser();
  for (const [method, path] of [['GET', ''], ['PUT', `/${PAD}`], ['DELETE', `/${PAD}`]] as const) {
    expect((await stranger(method, `/api/files${path}`)).status).toBe(401);
  }
});

it('saves a pad whose name was set to something strange', async () => {
  const { browser, join, app } = await start();
  const call = browser();
  await call('POST', '/api/signup', ana);
  await call('PUT', `/api/files/${PAD}`);
  for (const [name, expected] of [['a\0b', 'ab'], [{ toString: 1 }, 'Untitled'], ['x'.repeat(500), 'x'.repeat(80)]]) {
    const pad = join();
    await pad.synced;
    pad.doc.getMap('info').set('name', name);
    await vi.waitFor(async () => {
      await app.rooms.save(PAD);
      expect((await call('GET', '/api/files')).json[0].name).toBe(expected);
    });
    pad.provider.destroy();
  }
});

it('deletes a file for everyone, and it stays deleted', async () => {
  const { browser, join, url, db, app } = await start();
  const call = browser();
  await call('POST', '/api/signup', ana);
  await call('PUT', `/api/files/${PAD}`);
  const editing = join();
  await editing.synced;
  editing.text.insert(0, 'secret plan');
  const watcher = new WebSocket(`${url}/${PAD}`);
  await new Promise((resolve) => watcher.once('open', resolve));
  const closed = closeCode(watcher);

  expect((await call('DELETE', `/api/files/${PAD}`)).status).toBe(200);
  expect(await closed).toBe(4010);
  // The other browser still has the text and tries to connect again.
  expect(await closeCode(new WebSocket(`${url}/${PAD}`))).toBe(4010);
  editing.provider.destroy();
  await vi.waitFor(() => expect(app.rooms.size).toBe(0));
  expect((await call('GET', '/api/files')).json).toEqual([]);
  expect((await call('PUT', `/api/files/${PAD}`)).json).toEqual({ yours: false });
  expect(await db.query('SELECT state, name FROM pads')).toEqual([{ state: null, name: '' }]);
});

async function fakeGoogle() {
  const claims = { aud: 'client', sub: '1001', email: 'Ana@example.com', email_verified: true as unknown };
  const seen: URLSearchParams[] = [];
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    seen.push(new URLSearchParams(body));
    const token = `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x`;
    response.end(JSON.stringify({ id_token: token }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => new Promise((resolve) => server.close(resolve)));
  const tokenUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/token`;
  return { claims, seen, config: { clientId: 'client', clientSecret: 'secret', publicUrl: 'https://pad.example', tokenUrl } };
}

it('logs in with Google', async () => {
  const google = await fakeGoogle();
  const { browser } = await start({ google: google.config });
  const call = browser();
  const go = async (next: string) => {
    const { headers } = await call('GET', `/api/google?next=${encodeURIComponent(next)}`);
    const url = new URL(headers.get('location')!);
    const back = await call('GET', `/api/google/callback?code=abc&state=${url.searchParams.get('state')}`);
    return { url, location: back.headers.get('location') };
  };

  const { url, location } = await go(`/p/${PAD}?save`);
  expect(location).toBe(`/p/${PAD}?save`);
  expect(url.origin).toBe('https://accounts.google.com');
  expect(url.searchParams.get('redirect_uri')).toBe('https://pad.example/api/google/callback');
  const verifier = google.seen[0]!.get('code_verifier')!;
  expect(url.searchParams.get('code_challenge')).toBe(createHash('sha256').update(verifier).digest('base64url'));
  expect((await call('GET', '/api/me')).json).toEqual({ email: 'ana@example.com', google: true });

  // The same person again, now with another address. It is still one account.
  google.claims.email = 'new@example.com';
  expect((await go('//evil.example')).location).toBe('/files');
  expect((await call('GET', '/api/me')).json.email).toBe('ana@example.com');
});

it('refuses a Google login that does not add up', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const google = await fakeGoogle();
  const { browser } = await start({ google: google.config });
  const attempt = async (changeState = (state: string) => state) => {
    const call = browser();
    const { headers } = await call('GET', '/api/google');
    const state = changeState(new URL(headers.get('location')!).searchParams.get('state')!);
    const back = await call('GET', `/api/google/callback?code=abc&state=${state}`);
    expect((await call('GET', '/api/me')).json.email).toBeNull();
    return back.headers.get('location');
  };
  expect(await attempt(() => 'forged')).toBe('/login?error=google');
  google.claims.email_verified = false;
  expect(await attempt()).toBe('/login?error=google');
  Object.assign(google.claims, { email_verified: true, aud: 'another app' });
  expect(await attempt()).toBe('/login?error=google');

  // Someone may have signed up with an address that isn't theirs.
  google.claims.aud = 'client';
  await browser()('POST', '/api/signup', ana);
  expect(await attempt()).toBe('/login?error=has-password');
});
