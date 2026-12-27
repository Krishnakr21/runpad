import pg from 'pg';

export interface Database {
  query<Row = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<Row[]>;
  close(): Promise<void>;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL UNIQUE,
    password text,
    google_id text UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pads (
    id text PRIMARY KEY,
    state bytea,
    name text NOT NULL DEFAULT 'Untitled',
    language text NOT NULL DEFAULT 'python',
    owner_id uuid REFERENCES users ON DELETE SET NULL,
    deleted boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS pads_owner ON pads (owner_id);`;

/** Connects to PostgreSQL, or starts a temporary one in memory if no URL is given. */
export async function openDatabase(url?: string): Promise<Database> {
  if (!url) {
    const { PGlite } = await import('@electric-sql/pglite');
    const lite = new PGlite();
    await lite.exec(SCHEMA);
    return {
      query: async <Row>(sql: string, values?: unknown[]) => (await lite.query<Row>(sql, values)).rows,
      close: () => lite.close(),
    };
  }
  const pool = new pg.Pool({ connectionString: url });
  pool.on('error', (error) => console.error('Lost a database connection:', error.message));
  await pool.query(SCHEMA);
  return {
    query: async <Row>(sql: string, values?: unknown[]) => (await pool.query(sql, values)).rows as Row[],
    close: () => pool.end(),
  };
}
