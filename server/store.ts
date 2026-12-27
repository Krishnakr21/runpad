import type { Database } from './database.ts';

export interface PadInfo {
  name: string;
  language: string;
}
/** What a room needs in order to load and save a pad. */
export interface Store {
  load(id: string): Promise<Uint8Array | null | 'deleted'>;
  save(id: string, state: Uint8Array, info: PadInfo): Promise<void>;
}
export interface FileEntry extends PadInfo {
  id: string;
  createdAt: Date;
}

export function padStore(db: Database): Store {
  return {
    async load(id) {
      const [pad] = await db.query<{ state: Uint8Array | null; deleted: boolean }>(
        'SELECT state, deleted FROM pads WHERE id = $1',
        [id],
      );
      return pad?.deleted ? 'deleted' : (pad?.state ?? null);
    },
    async save(id, state, { name, language }) {
      await db.query(
        `INSERT INTO pads (id, state, name, language) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE
         SET state = excluded.state, name = excluded.name,
             language = excluded.language, updated_at = now()
         WHERE NOT pads.deleted`,
        [id, Buffer.from(state), name, language],
      );
    },
  };
}

/** The pads people keep in their account. */
export function fileStore(db: Database) {
  return {
    list: (userId: string) =>
      db.query<FileEntry>(
        `SELECT id, name, language, created_at AS "createdAt" FROM pads
         WHERE owner_id = $1 AND NOT deleted ORDER BY created_at DESC, id`,
        [userId],
      ),
    /** Makes the user the owner, unless the pad already has one. */
    async claim(id: string, userId: string): Promise<boolean> {
      const [pad] = await db.query<{ owner_id: string }>(
        `INSERT INTO pads (id, owner_id) VALUES ($1, $2)
         ON CONFLICT (id) DO UPDATE SET owner_id = coalesce(pads.owner_id, excluded.owner_id)
         WHERE NOT pads.deleted
         RETURNING owner_id`,
        [id, userId],
      );
      return pad?.owner_id === userId;
    },
    /** Keeps the id, so that an old copy in someone's browser can't bring it back. */
    async remove(id: string, userId: string): Promise<boolean> {
      const removed = await db.query(
        `UPDATE pads SET deleted = true, state = NULL, name = '', updated_at = now()
         WHERE id = $1 AND owner_id = $2 AND NOT deleted RETURNING id`,
        [id, userId],
      );
      return removed.length > 0;
    },
  };
}
