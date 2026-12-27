import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Database } from './database.ts';

export interface User {
  id: string;
  email: string;
}
/** A problem the person can fix. Its message is shown to them. */
export class AccountError extends Error {}

const SESSION_DAYS = 30;
const MAX_FAILED_LOGINS = 10;
const FAILED_LOGIN_WINDOW_MS = 15 * 60_000;

const scryptAsync = promisify<string, Buffer, number, object, Buffer>(scrypt);
const derive = (password: string, salt: Buffer) =>
  scryptAsync(password.normalize('NFKC'), salt, 32, { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}.${(await derive(password, salt)).toString('hex')}`;
}
async function checkPassword(password: string, stored: string) {
  const [salt = '', hash = ''] = stored.split('.');
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'hex')), Buffer.from(hash, 'hex'));
}
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

function checkCredentials(email: unknown, password: unknown) {
  if (typeof email !== 'string' || typeof password !== 'string') {
    throw new AccountError('Enter your email and password.');
  }
  const address = email.trim().toLowerCase();
  if (address.length > 254 || !/^[^\s@\0]+@[^\s@\0]+\.[^\s@\0]+$/.test(address)) {
    throw new AccountError('Enter a valid email address.');
  }
  if (password.length > 200) throw new AccountError('That password is too long.');
  return { address, password };
}

export class Accounts {
  readonly #db: Database;
  readonly #failures = new Map<string, { count: number; until: number }>();
  // Checked when the email is unknown, so the answer takes equally long.
  readonly #decoy = hashPassword(randomBytes(16).toString('hex'));

  constructor(db: Database) {
    this.#db = db;
  }

  async signUp(rawEmail: unknown, rawPassword: unknown): Promise<User> {
    const { address, password } = checkCredentials(rawEmail, rawPassword);
    if (password.length < 8) throw new AccountError('Use a password with at least 8 characters.');
    const [user] = await this.#db.query<User>(
      `INSERT INTO users (email, password) VALUES ($1, $2)
       ON CONFLICT (email) DO NOTHING RETURNING id, email`,
      [address, await hashPassword(password)],
    );
    if (!user) throw new AccountError('This email already has an account. Log in instead.');
    return user;
  }

  async logIn(rawEmail: unknown, rawPassword: unknown): Promise<User> {
    const { address, password } = checkCredentials(rawEmail, rawPassword);
    const now = Date.now();
    for (const [email, { until }] of this.#failures) if (until < now) this.#failures.delete(email);
    const failures = this.#failures.get(address) ?? { count: 0, until: now + FAILED_LOGIN_WINDOW_MS };
    if (failures.count >= MAX_FAILED_LOGINS) {
      throw new AccountError('Too many failed attempts. Try again in 15 minutes.');
    }
    // Counted before the slow check, so parallel guesses can't slip through.
    failures.count++;
    this.#failures.set(address, failures);

    const [user] = await this.#db.query<User & { password: string | null }>(
      'SELECT id, email, password FROM users WHERE email = $1',
      [address],
    );
    const correct = await checkPassword(password, user?.password ?? (await this.#decoy));
    if (!user?.password || !correct) throw new AccountError('Wrong email or password.');
    this.#failures.delete(address);
    return { id: user.id, email: user.email };
  }

  async googleUser(googleId: string, email: string): Promise<User> {
    const [known] = await this.#db.query<User>('SELECT id, email FROM users WHERE google_id = $1', [googleId]);
    if (known) return known;
    // Not linked to an existing password account: nobody has proved that the
    // person who made that account owns the email address.
    const [created] = await this.#db.query<User>(
      `INSERT INTO users (email, google_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING RETURNING id, email`,
      [email.toLowerCase(), googleId],
    );
    if (!created) throw new AccountError('This email already has an account. Log in with its password.');
    return created;
  }

  async startSession(userId: string): Promise<{ token: string; maxAge: number }> {
    const token = randomBytes(32).toString('base64url');
    await this.#db.query('DELETE FROM sessions WHERE expires_at < now()');
    await this.#db.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at)
       VALUES ($1, $2, now() + make_interval(days => $3))`,
      [hashToken(token), userId, SESSION_DAYS],
    );
    return { token, maxAge: SESSION_DAYS * 24 * 60 * 60 };
  }

  async sessionUser(token: string | undefined): Promise<User | null> {
    if (!token) return null;
    const [user] = await this.#db.query<User>(
      `SELECT users.id, users.email FROM sessions JOIN users ON users.id = user_id
       WHERE token_hash = $1 AND expires_at > now()`,
      [hashToken(token)],
    );
    return user ?? null;
  }

  async endSession(token: string | undefined) {
    if (token) await this.#db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
  }
}
