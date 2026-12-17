import * as SQLite from 'expo-sqlite';

/**
 * App-private durable storage for drafts and the offline submission queue.
 * Every row is scoped to the signed-in user id so one account's entries are never sent as another.
 */
let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('rjps-local.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS queue (
          id TEXT PRIMARY KEY NOT NULL,
          user_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          payload TEXT NOT NULL,
          files TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'queued',
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS queue_user ON queue (user_id, status);
        CREATE TABLE IF NOT EXISTS drafts (
          key TEXT NOT NULL,
          user_id TEXT NOT NULL,
          payload TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (key, user_id)
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function saveDraft(userId: string, key: string, value: unknown) {
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO drafts (key, user_id, payload, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key, user_id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at',
    key, userId, JSON.stringify(value), Date.now(),
  );
}

export async function loadDraft<T>(userId: string, key: string): Promise<T | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM drafts WHERE key = ? AND user_id = ?', key, userId);
  if (!row) return null;
  try { return JSON.parse(row.payload) as T; } catch { return null; }
}

export async function clearDraft(userId: string, key: string) {
  const db = await getDb();
  await db.runAsync('DELETE FROM drafts WHERE key = ? AND user_id = ?', key, userId);
}

export async function purgeUser(userId: string) {
  const db = await getDb();
  await db.runAsync('DELETE FROM queue WHERE user_id = ?', userId);
  await db.runAsync('DELETE FROM drafts WHERE user_id = ?', userId);
}

export async function countUnsynced(userId: string): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM queue WHERE user_id = ?', userId);
  return row?.n ?? 0;
}
