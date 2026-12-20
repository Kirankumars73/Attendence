import * as SQLite from 'expo-sqlite';
import type { QueuedSighting, SightingQueueStore } from '../sync/sightingQueue';

interface SqlRow {
  id: string;
  sessionShortId: string;
  slot: number;
  token: string | null;
  rssi: number | null;
  verified: number;
  source: 'ble_token' | 'ibeacon_region';
  appState: 'fg' | 'bg' | 'unknown';
  queuedAtMs: number;
}

/**
 * expo-sqlite persistence backing SightingQueue (C5, C6).
 */
export async function createSqliteQueueStore(): Promise<SightingQueueStore> {
  const db = await SQLite.openDatabaseAsync('presence_sightings.db');
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS sightings_queue (
      id TEXT PRIMARY KEY NOT NULL,
      sessionShortId TEXT NOT NULL,
      slot INTEGER NOT NULL,
      token TEXT,
      rssi INTEGER,
      verified INTEGER NOT NULL,
      source TEXT NOT NULL,
      appState TEXT NOT NULL,
      queuedAtMs INTEGER NOT NULL
    );
  `);

  const rowToItem = (r: SqlRow): QueuedSighting => ({
    id: r.id,
    sessionShortId: r.sessionShortId,
    slot: r.slot,
    ...(r.token ? { token: r.token } : {}),
    rssi: r.rssi,
    verified: r.verified === 1,
    source: r.source,
    appState: r.appState,
    queuedAtMs: r.queuedAtMs,
  });

  return {
    async listAll(): Promise<QueuedSighting[]> {
      const rows = await db.getAllAsync<SqlRow>(
        'SELECT id, sessionShortId, slot, token, rssi, verified, source, appState, queuedAtMs FROM sightings_queue ORDER BY slot ASC',
      );
      return rows.map(rowToItem);
    },

    async upsert(item: QueuedSighting): Promise<void> {
      await db.runAsync(
        `INSERT INTO sightings_queue (id, sessionShortId, slot, token, rssi, verified, source, appState, queuedAtMs)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           token = excluded.token,
           rssi = excluded.rssi,
           verified = excluded.verified,
           appState = excluded.appState,
           queuedAtMs = excluded.queuedAtMs`,
        item.id,
        item.sessionShortId,
        item.slot,
        item.token ?? null,
        item.rssi ?? null,
        item.verified ? 1 : 0,
        item.source,
        item.appState,
        item.queuedAtMs,
      );
    },

    async deleteByIds(ids: string[]): Promise<void> {
      if (ids.length === 0) return;
      const placeholders = ids.map(() => '?').join(', ');
      await db.runAsync(`DELETE FROM sightings_queue WHERE id IN (${placeholders})`, ...ids);
    },

    async replaceAll(items: QueuedSighting[]): Promise<void> {
      await db.withTransactionAsync(async () => {
        await db.execAsync('DELETE FROM sightings_queue');
        for (const item of items) {
          await db.runAsync(
            `INSERT INTO sightings_queue (id, sessionShortId, slot, token, rssi, verified, source, appState, queuedAtMs)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            item.id,
            item.sessionShortId,
            item.slot,
            item.token ?? null,
            item.rssi ?? null,
            item.verified ? 1 : 0,
            item.source,
            item.appState,
            item.queuedAtMs,
          );
        }
      });
    },
  };
}
