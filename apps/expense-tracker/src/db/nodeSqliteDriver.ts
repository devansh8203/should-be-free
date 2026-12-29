import type * as NodeSqlite from 'node:sqlite';

import type { DatabaseDriver, DatabaseRunResult } from './driver';
import { cloneRow, sanitizeBindParams } from './utils';

export async function createNodeSqliteDriver(
  filename = ':memory:',
): Promise<DatabaseDriver> {
  // Use Node 22 process.getBuiltinModule so Metro never statically bundles node:sqlite
  // and Jest VM works without --experimental-vm-modules or require() lint warnings.
  const proc = globalThis.process as
    | { getBuiltinModule?: (id: string) => unknown }
    | undefined;
  const spec = 'node:' + 'sqlite';
  const builtin = proc?.getBuiltinModule?.(spec) as
    | typeof NodeSqlite
    | undefined;
  const sqliteMod =
    builtin ?? ((await import(spec)) as typeof NodeSqlite);
  const db = new sqliteMod.DatabaseSync(filename);

  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  let txQueue: Promise<void> = Promise.resolve();
  let activeTxDepth = 0;

  const runInQueue = async <T>(fn: () => Promise<T>): Promise<T> => {
    const prev = txQueue;
    let release!: () => void;
    txQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  };

  return {
    async execAsync(sql: string): Promise<void> {
      db.exec(sql);
    },

    async runAsync(
      sql: string,
      params?: unknown[],
    ): Promise<DatabaseRunResult> {
      const stmt = db.prepare(sql);
      const bindParams = sanitizeBindParams(params);
      const res = stmt.run(...bindParams);
      return {
        changes: Number(res.changes ?? 0),
        lastInsertRowId:
          res.lastInsertRowid !== undefined
            ? Number(res.lastInsertRowid)
            : undefined,
      };
    },

    async getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null> {
      const stmt = db.prepare(sql);
      const bindParams = sanitizeBindParams(params);
      const row = stmt.get(...bindParams) as T | undefined;
      return cloneRow(row);
    },

    async getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]> {
      const stmt = db.prepare(sql);
      const bindParams = sanitizeBindParams(params);
      const rows = stmt.all(...bindParams) as T[];
      return rows.map((row) => ({ ...row }));
    },

    async withTransactionAsync<T>(fn: () => Promise<T>): Promise<T> {
      return runInQueue(async () => {
        if (activeTxDepth > 0) {
          return fn();
        }
        activeTxDepth += 1;
        db.exec('BEGIN IMMEDIATE;');
        try {
          const result = await fn();
          db.exec('COMMIT;');
          return result;
        } catch (err) {
          try {
            db.exec('ROLLBACK;');
          } catch {
            // Ignore rollback error if transaction already aborted.
          }
          throw err;
        } finally {
          activeTxDepth -= 1;
        }
      });
    },

    async closeAsync(): Promise<void> {
      db.close();
    },
  };
}
