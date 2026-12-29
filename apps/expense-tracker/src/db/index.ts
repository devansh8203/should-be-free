export type { DatabaseDriver, DatabaseRunResult } from './driver';
export { createNodeSqliteDriver } from './nodeSqliteDriver';
export { createExpoSqliteDriver } from './expoSqliteDriver';
export { CANONICAL_TABLES, SCHEMA_V1_DDL } from './schema';
export {
  LATEST_SCHEMA_VERSION,
  MIGRATIONS,
  runMigrations,
  type Migration,
  type MigrationResult,
} from './migrations';
export {
  DEFAULT_ACCOUNTS,
  DEFAULT_APP_SETTINGS,
  DEFAULT_CATEGORIES,
  seedDefaults,
  type DefaultAccountSeed,
  type DefaultCategorySeed,
} from './seed';
export {
  createAccountsRepository,
  mapAccountRowToDto,
  type AccountsRepository,
} from './repositories/accountsRepo';
export {
  createCategoriesRepository,
  mapCategoryRowToDto,
  type CategoriesRepository,
} from './repositories/categoriesRepo';
export {
  createTransactionsRepository,
  type TransactionsRepository,
} from './repositories/transactionsRepo';
export {
  createBudgetsRepository,
  type BudgetsRepository,
} from './repositories/budgetsRepo';
export {
  createRecurringRepository,
  mapRecurringRowToDto,
  type RecurringRepository,
} from './repositories/recurringRepo';
export {
  createSettingsRepository,
  type SettingsRepository,
} from './repositories/settingsRepo';
export {
  createModelRegistryRepository,
  type ModelRegistryRepository,
  type UpdateModelStatusPatch,
  type UpsertModelRecordInput,
} from './repositories/modelRegistryRepo';
export * from './types';
export * from './utils';
