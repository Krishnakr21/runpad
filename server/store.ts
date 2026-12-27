import pg from 'pg';

export interface Store {
  load(id: string): Promise<Uint8Array | null>;
  save(id: string, state: Uint8Array): Promise<void>;
}

/** Keeps pads until the server stops. Used when no database is configured. */
export function memoryStore(): Store {
  const pads = new Map<string, Uint8Array>();
  return {
    load: async (id) => pads.get(id) ?? null,
    save: async (id, state) => void pads.set(id, state),
  };
}

export async function postgresStore(connectionString: string): Promise<Store> {
  const pool = new pg.Pool({ connectionString });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS pads (
      id text PRIMARY KEY,
      state bytea NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
  return {
    async load(id) {
      const { rows } = await pool.query('SELECT state FROM pads WHERE id = $1', [id]);
      return rows[0]?.state ?? null;
    },
    async save(id, state) {
      await pool.query(
        `INSERT INTO pads (id, state) VALUES ($1, $2)
         ON CONFLICT (id) DO UPDATE SET state = excluded.state, updated_at = now()`,
        [id, Buffer.from(state)],
      );
    },
  };
}
