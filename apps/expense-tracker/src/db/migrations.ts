import type { DatabaseDriver } from './driver';
import { SCHEMA_V1_DDL } from './schema';
import { DEFAULT_CATEGORIES } from './seed';

export interface Migration {
  version: number;
  name: string;
  up(driver: DatabaseDriver): Promise<void>;
}

const MIGRATED_OUT_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  cat_transport_auto: [
    'train',
    'irctc',
    'flight',
    'indigo',
    'air india',
    'vistara',
    'akasa',
  ],
  cat_bills_utilities: ['emi', 'loan', 'insurance', 'lic'],
  cat_shopping: ['nykaa', 'ikea', 'gift', 'books', 'stationery'],
  cat_entertainment: [
    'hotel',
    'oyo',
    'airbnb',
    'makemytrip',
    'mmt',
    'goibibo',
    'trip',
    'resort',
  ],
  cat_other_expense: [
    'haircut',
    'salon',
    'barber',
    'urban company',
    'laundry',
    'maid',
    'cook',
    'plumber',
    'electrician',
    'repair',
    'course',
    'tuition',
    'fees',
    'donation',
  ],
};

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'initial_8_table_schema',
    async up(driver: DatabaseDriver): Promise<void> {
      await driver.execAsync(SCHEMA_V1_DDL);
    },
  },
  {
    version: 2,
    name: 'refined_default_categories',
    async up(driver: DatabaseDriver): Promise<void> {
      const countRow = await driver.getFirstAsync<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM categories',
      );
      if ((countRow?.cnt ?? 0) === 0) {
        return;
      }

      const nowIso = new Date().toISOString();
      for (const cat of DEFAULT_CATEGORIES) {
        await driver.runAsync(
          `INSERT OR IGNORE INTO categories (
            id, name, type, icon, color, keywords_json, is_system, is_archived, sort_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
          [
            cat.id,
            cat.name,
            cat.type,
            cat.icon,
            cat.color,
            JSON.stringify(cat.keywords),
            cat.is_system,
            cat.sort_order,
            nowIso,
            nowIso,
          ],
        );

        const existing = await driver.getFirstAsync<{
          keywords_json: string;
        }>('SELECT keywords_json FROM categories WHERE id = ?', [cat.id]);
        if (!existing) {
          continue;
        }

        let currentKeywords: string[] = [];
        try {
          const parsed = JSON.parse(existing.keywords_json) as unknown;
          if (Array.isArray(parsed)) {
            currentKeywords = parsed.filter(
              (k): k is string => typeof k === 'string',
            );
          }
        } catch {
          currentKeywords = [];
        }

        const removed = new Set(
          (MIGRATED_OUT_KEYWORDS[cat.id] ?? []).map((k) => k.toLowerCase()),
        );
        const merged: string[] = [];
        const seen = new Set<string>();
        for (const kw of [...currentKeywords, ...cat.keywords]) {
          const lower = kw.toLowerCase();
          if (removed.has(lower) || seen.has(lower)) {
            continue;
          }
          seen.add(lower);
          merged.push(kw);
        }

        await driver.runAsync(
          'UPDATE categories SET keywords_json = ?, sort_order = ?, updated_at = ? WHERE id = ?',
          [JSON.stringify(merged), cat.sort_order, nowIso, cat.id],
        );
      }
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
