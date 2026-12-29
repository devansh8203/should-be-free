export const CANONICAL_TABLES = [
  'schema_migrations',
  'app_settings',
  'accounts',
  'categories',
  'recurring_rules',
  'transactions',
  'budgets',
  'model_registry',
] as const;

export const SCHEMA_V1_DDL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  applied_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id                    TEXT PRIMARY KEY,
  name                  TEXT NOT NULL,
  type                  TEXT NOT NULL CHECK (type IN ('cash','upi','bank','credit_card','savings','other')),
  currency              TEXT NOT NULL DEFAULT 'INR',
  initial_balance_minor INTEGER NOT NULL DEFAULT 0,
  icon                  TEXT NOT NULL,
  color                 TEXT NOT NULL,
  is_default            INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  is_archived           INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0,1)),
  sort_order            INTEGER NOT NULL DEFAULT 0,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  type          TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
  icon          TEXT NOT NULL,
  color         TEXT NOT NULL,
  keywords_json TEXT NOT NULL DEFAULT '[]',
  is_system     INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0,1)),
  is_archived   INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0,1)),
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recurring_rules (
  id                     TEXT PRIMARY KEY,
  title                  TEXT NOT NULL,
  type                   TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
  amount_minor           INTEGER NOT NULL CHECK (amount_minor > 0),
  currency               TEXT NOT NULL DEFAULT 'INR',
  category_id            TEXT REFERENCES categories(id) ON DELETE RESTRICT,
  account_id             TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  to_account_id          TEXT REFERENCES accounts(id) ON DELETE RESTRICT,
  note                   TEXT,
  frequency              TEXT NOT NULL CHECK (frequency IN ('daily','weekly','monthly','yearly')),
  interval_count         INTEGER NOT NULL DEFAULT 1 CHECK (interval_count >= 1),
  day_of_month           INTEGER CHECK (day_of_month BETWEEN 1 AND 31),
  day_of_week            INTEGER CHECK (day_of_week BETWEEN 0 AND 6),
  start_date             TEXT NOT NULL,
  end_date               TEXT,
  next_due_date          TEXT NOT NULL,
  last_materialized_date TEXT,
  is_paused              INTEGER NOT NULL DEFAULT 0 CHECK (is_paused IN (0,1)),
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  CHECK (
    (type = 'transfer' AND to_account_id IS NOT NULL AND to_account_id != account_id) OR
    (type IN ('expense','income') AND to_account_id IS NULL AND category_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS transactions (
  id                        TEXT PRIMARY KEY,
  type                      TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
  amount_minor              INTEGER NOT NULL CHECK (amount_minor > 0),
  currency                  TEXT NOT NULL DEFAULT 'INR',
  base_currency             TEXT NOT NULL DEFAULT 'INR',
  exchange_rate             REAL NOT NULL DEFAULT 1.0 CHECK (exchange_rate > 0),
  base_amount_minor         INTEGER NOT NULL CHECK (base_amount_minor > 0),
  category_id               TEXT REFERENCES categories(id) ON DELETE RESTRICT,
  account_id                TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  to_account_id             TEXT REFERENCES accounts(id) ON DELETE RESTRICT,
  occurred_at               TEXT NOT NULL,
  occurred_date             TEXT NOT NULL,
  description               TEXT,
  merchant                  TEXT,
  note                      TEXT,
  raw_input                 TEXT,
  parse_tier                TEXT NOT NULL DEFAULT 'manual'
                            CHECK (parse_tier IN ('manual','tier0_apple_fm','tier1_llama_rn','tier2_deterministic','recurring','import')),
  parse_confidence          REAL CHECK (parse_confidence IS NULL OR (parse_confidence >= 0 AND parse_confidence <= 1)),
  recurring_rule_id         TEXT REFERENCES recurring_rules(id) ON DELETE SET NULL,
  recurring_occurrence_date TEXT,
  created_at                TEXT NOT NULL,
  updated_at                TEXT NOT NULL,
  CHECK (
    (type = 'transfer' AND to_account_id IS NOT NULL AND to_account_id != account_id) OR
    (type IN ('expense','income') AND to_account_id IS NULL AND category_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS budgets (
  id                  TEXT PRIMARY KEY,
  category_id         TEXT REFERENCES categories(id) ON DELETE CASCADE,
  year_month          TEXT NOT NULL,
  limit_minor         INTEGER NOT NULL CHECK (limit_minor > 0),
  currency            TEXT NOT NULL DEFAULT 'INR',
  alert_threshold_pct INTEGER NOT NULL DEFAULT 80 CHECK (alert_threshold_pct BETWEEN 1 AND 100),
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS model_registry (
  model_id      TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('llm_gguf','whisper_ggml')),
  profile       TEXT NOT NULL CHECK (profile IN ('light','smart','stt')),
  display_name  TEXT NOT NULL,
  local_path    TEXT,
  size_bytes    INTEGER NOT NULL DEFAULT 0,
  sha256        TEXT,
  status        TEXT NOT NULL CHECK (status IN ('not_downloaded','downloading','ready','corrupted','error')),
  downloaded_at TEXT,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tx_occurred_date     ON transactions(occurred_date DESC, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_tx_category_date     ON transactions(category_id, occurred_date);
CREATE INDEX IF NOT EXISTS idx_tx_account_date      ON transactions(account_id, occurred_date);
CREATE INDEX IF NOT EXISTS idx_tx_to_account_date   ON transactions(to_account_id, occurred_date) WHERE to_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tx_type_date         ON transactions(type, occurred_date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_recurring_idempotent
  ON transactions(recurring_rule_id, recurring_occurrence_date)
  WHERE recurring_rule_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_recurring_due        ON recurring_rules(is_paused, next_due_date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_cat_month
  ON budgets(category_id, year_month) WHERE category_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_overall_month
  ON budgets(year_month) WHERE category_id IS NULL;
`;
