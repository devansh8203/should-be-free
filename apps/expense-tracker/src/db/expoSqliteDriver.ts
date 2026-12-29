import type * as ExpoSQLiteModule from 'expo-sqlite';

import type { DatabaseDriver, DatabaseRunResult } from './driver';
import { cloneRow, sanitizeBindParams } from './utils';

export async function createExpoSqliteDriver(
  dbName = 'should_be_free.db',
): Promise<DatabaseDriver> {
  const SQLite = (await import('expo-sqlite')) as typeof ExpoSQLiteModule;
  const db = await SQLite.openDatabaseAsync(dbName);
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  let txQueue: Promise<void> = Promise.resolve();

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
      await db.execAsync(sql);
    },

    async runAsync(
      sql: string,
      params?: unknown[],
    ): Promise<DatabaseRunResult> {
      const bindParams = sanitizeBindParams(params);
      const res = await db.runAsync(sql, bindParams);
      return {
        changes: res.changes,
        lastInsertRowId: res.lastInsertRowId,
      };
    },

    async getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null> {
      const bindParams = sanitizeBindParams(params);
      const row = await db.getFirstAsync<T>(sql, bindParams);
      return cloneRow(row);
    },

    async getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]> {
      const bindParams = sanitizeBindParams(params);
      const rows = await db.getAllAsync<T>(sql, bindParams);
      return rows.map((row) => ({ ...row }));
    },

    async withTransactionAsync<T>(fn: () => Promise<T>): Promise<T> {
      return runInQueue(async () => {
        let result!: T;
        await db.withTransactionAsync(async () => {
          result = await fn();
        });
        return result;
      });
    },

    async closeAsync(): Promise<void> {
      await db.closeAsync();
    },
  };
}
