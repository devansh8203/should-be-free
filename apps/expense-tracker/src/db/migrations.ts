import type { DatabaseDriver } from './driver';
import { SCHEMA_V1_DDL } from './schema';

export interface Migration {
  version: number;
  name: string;
  up(driver: DatabaseDriver): Promise<void>;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'initial_8_table_schema',
    async up(driver: DatabaseDriver): Promise<void> {
      await driver.execAsync(SCHEMA_V1_DDL);
    },
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

export interface MigrationResult {
  previousVersion: number;
  currentVersion: number;
  appliedVersions: number[];
}

export async function runMigrations(
  driver: DatabaseDriver,
  nowProvider: () => Date = () => new Date(),
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<MigrationResult> {
  await driver.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  const versionRow = await driver.getFirstAsync<{ user_version: number }>(
    'PRAGMA user_version',
  );
  const previousVersion = Number(versionRow?.user_version ?? 0);
  let currentVersion = previousVersion;
  const appliedVersions: number[] = [];

  const sortedMigrations = [...migrations].sort((a, b) => a.version - b.version);

  for (const migration of sortedMigrations) {
    if (migration.version <= currentVersion) {
      continue;
    }
    const appliedAt = nowProvider().toISOString();
    await driver.withTransactionAsync(async () => {
      await migration.up(driver);
      await driver.runAsync(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
        [migration.version, migration.name, appliedAt],
      );
      await driver.execAsync(`PRAGMA user_version = ${migration.version};`);
    });
    currentVersion = migration.version;
    appliedVersions.push(migration.version);
  }

  return {
    previousVersion,
    currentVersion,
    appliedVersions,
  };
}
