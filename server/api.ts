import type { IncomingMessage, ServerResponse } from 'node:http';
import { AccountError, Accounts, type User } from './accounts.ts';
import type { Database } from './database.ts';
import { finishGoogleLogin, startGoogleLogin, type GoogleConfig } from './google.ts';
import type { Rooms } from './rooms.ts';
import { fileStore } from './store.ts';

const FILE_PATH = /^\/api\/files\/([a-z0-9]{16})$/;

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  let body = '';
  request.setEncoding('utf8');
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 10_000) throw new HttpError(413, 'That is too much data.');
  }
  try {
    const value: unknown = JSON.parse(body);
    if (value && typeof value === 'object') return value as Record<string, unknown>;
  } catch {}
  throw new HttpError(400, 'Expected JSON.');
}

function readCookie(request: IncomingMessage, name: string) {
  const cookies = (request.headers.cookie ?? '').split('; ');
  return cookies.find((cookie) => cookie.startsWith(`${name}=`))?.slice(name.length + 1);
}

/** Only allows addresses on this site, so a login link can't lead elsewhere. */
export const localPath = (path: string | null | undefined) =>
  path && /^\/(?![/\\])[^\s\\]*$/.test(path) ? path : '/files';

export function createApi(db: Database, rooms: Rooms, google?: GoogleConfig) {
  const accounts = new Accounts(db);
  const files = fileStore(db);

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const route = `${request.method} ${url.pathname}`;
    const secure = request.headers['x-forwarded-proto']?.toString().startsWith('https');

    const send = (value: unknown, status = 200) => {
      response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(JSON.stringify(value));
    };
    const redirect = (to: string) => void response.writeHead(302, { location: to }).end();
    const setCookie = (name: string, value: string, maxAge: number) =>
      response.appendHeader(
        'set-cookie',
        `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`,
      );
    const logIn = async (user: User) => {
      const { token, maxAge } = await accounts.startSession(user.id);
      setCookie('session', token, maxAge);
    };
    const requireUser = async () => {
      const user = await accounts.sessionUser(readCookie(request, 'session'));
      if (!user) throw new HttpError(401, 'Log in first.');
      return user;
    };

    // Refuse changes requested by another website.
    const { origin, host } = request.headers;
    if (request.method !== 'GET' && origin && origin.replace(/^https?:\/\//, '') !== host) {
      throw new HttpError(403, 'This request came from another site.');
    }

    if (route === 'GET /api/me') {
      const user = await accounts.sessionUser(readCookie(request, 'session'));
      return send({ email: user?.email ?? null, google: Boolean(google) });
    }
    if (route === 'POST /api/signup' || route === 'POST /api/login') {
      const { email, password } = await readJson(request);
      const user = route.endsWith('signup')
        ? await accounts.signUp(email, password)
        : await accounts.logIn(email, password);
      await logIn(user);
      return send({ email: user.email });
    }
    if (route === 'POST /api/logout') {
      await accounts.endSession(readCookie(request, 'session'));
      setCookie('session', '', 0);
      return send({});
    }

    if (google && route === 'GET /api/google') {
      const { url: googleUrl, state, verifier } = startGoogleLogin(google);
      const next = encodeURIComponent(localPath(url.searchParams.get('next')));
      setCookie('google', `${state}.${verifier}.${next}`, 600);
      return redirect(googleUrl);
    }
    if (google && route === 'GET /api/google/callback') {
      const [state, verifier = '', ...next] = (readCookie(request, 'google') ?? '').split('.');
      setCookie('google', '', 0);
      const code = url.searchParams.get('code');
      if (!code || !state || state !== url.searchParams.get('state')) return redirect('/login?error=google');
      try {
        const { googleId, email } = await finishGoogleLogin(google, code, verifier);
        await logIn(await accounts.googleUser(googleId, email));
      } catch (error) {
        if (error instanceof AccountError) return redirect('/login?error=has-password');
        console.error('Google login failed:', error);
        return redirect('/login?error=google');
      }
      return redirect(localPath(decodeURIComponent(next.join('.'))));
    }

    if (route === 'GET /api/files') return send(await files.list((await requireUser()).id));
    const id = FILE_PATH.exec(url.pathname)?.[1];
    if (id && request.method === 'PUT') {
      const yours = await files.claim(id, (await requireUser()).id);
      await rooms.save(id); // So that its name is right in the list at once.
      return send({ yours });
    }
    if (id && request.method === 'DELETE') {
      if (!(await files.remove(id, (await requireUser()).id))) throw new HttpError(404, 'File not found.');
      await rooms.discard(id);
      return send({});
    }
    throw new HttpError(404, 'Not found.');
  }

  return (request: IncomingMessage, response: ServerResponse) => {
    handle(request, response).catch((error: unknown) => {
      let status = 500;
      if (error instanceof AccountError) status = 400;
      else if (error instanceof HttpError) status = error.status;
      else console.error(`${request.method} ${request.url?.split('?')[0]} failed:`, error);
      if (response.headersSent) return void response.destroy();
      const message = status === 500 ? 'Something went wrong. Please try again.' : (error as Error).message;
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: message }));
    });
  };
}
