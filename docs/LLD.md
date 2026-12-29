# Low-Level Design (LLD) — Should-Be-Free Expense Tracker & On-Device Action Engine

**Version:** 1.0 (v1 Beta Implementation Specification)  
**Workspaces:** `packages/local-action-engine` (`@should-be-free/local-action-engine`), `apps/expense-tracker` (`@should-be-free/expense-tracker`)  
**Runtime Baseline:** Expo SDK 58 (`expo@~58.1.5`, `react@19.3.0`, `react-native@0.88.2`, Hermes V1 + New Architecture), `TypeScript ~6.0.3`, `Zod ^4.6.7`, `Node v22+`

---

## 1. SQLite Relational Schema, Migrations & Seed Data

### 1.1 Pragma Configuration & Design Invariants

Every SQLite connection (`createExpoSqliteDriver` in production and `createNodeSqliteDriver` in tests) executes immediately on open:

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
```

Canonical invariants enforced at both the database (`CHECK` / `UNIQUE` / `FOREIGN KEY`) and domain layers:
- **Integer minor units (`*_minor INTEGER`):** Default currency `INR` uses exponent `2` (paise: `₹120.50` → `12050`); zero-decimal currencies (`JPY`, `KRW`) use exponent `0`.
- **Dual timestamps:** `occurred_at` stores ISO-8601 UTC (`2026-12-27T08:15:00.000Z`); `occurred_date` stores the local calendar date (`2026-12-27`) used for ledger grouping, budgets, and trend charts.
- **Strict accounting constraints:** `amount_minor > 0`, `base_amount_minor > 0`, `exchange_rate > 0`, `limit_minor > 0`. Transfers require `to_account_id IS NOT NULL AND to_account_id != account_id`. Expenses and income require `to_account_id IS NULL AND category_id IS NOT NULL`.
- **Soft-archive referential safety:** Referenced `accounts` and `categories` are guarded by `ON DELETE RESTRICT`; users archive them (`is_archived = 1`) rather than losing historical transaction integrity.
- **Aligned enum constraints:** `transactions.parse_tier` and `model_registry.kind` match `@should-be-free/local-action-engine` union literals 1:1.

### 1.2 Complete 8-Table SQLite DDL & 9 Indexes (Migration v1)

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- 1. Schema migration audit (paired with PRAGMA user_version)
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  applied_at  TEXT NOT NULL
);

-- 2. Typed key-value settings (default_currency='INR', theme='system', ai_profile='light', etc.)
CREATE TABLE IF NOT EXISTS app_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- 3. Accounts / Wallets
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

-- 4. Categories (with NL keyword hints synced to local-action-engine)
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

-- 5. Recurring Schedules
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
  start_date             TEXT NOT NULL,          -- YYYY-MM-DD local calendar day
  end_date               TEXT,                   -- YYYY-MM-DD nullable
  next_due_date          TEXT NOT NULL,          -- YYYY-MM-DD
  last_materialized_date TEXT,                   -- YYYY-MM-DD nullable
  is_paused              INTEGER NOT NULL DEFAULT 0 CHECK (is_paused IN (0,1)),
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  CHECK (
    (type = 'transfer' AND to_account_id IS NOT NULL AND to_account_id != account_id) OR
    (type IN ('expense','income') AND to_account_id IS NULL AND category_id IS NOT NULL)
  )
);

-- 6. Ledger Transactions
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
  occurred_at               TEXT NOT NULL,       -- ISO-8601 UTC timestamp
  occurred_date             TEXT NOT NULL,       -- YYYY-MM-DD local calendar day
  merchant                  TEXT,
  note                      TEXT,
  raw_input                 TEXT,                -- Original spoken/typed utterance
  parse_tier                TEXT NOT NULL DEFAULT 'manual'
                            CHECK (parse_tier IN ('manual','tier0_apple_fm','tier1_llama_rn','tier2_deterministic','recurring','import')),
  parse_confidence          REAL CHECK (parse_confidence IS NULL OR (parse_confidence >= 0 AND parse_confidence <= 1)),
  recurring_rule_id         TEXT REFERENCES recurring_rules(id) ON DELETE SET NULL,
  recurring_occurrence_date TEXT,                -- YYYY-MM-DD for idempotency
  created_at                TEXT NOT NULL,
  updated_at                TEXT NOT NULL,
  CHECK (
    (type = 'transfer' AND to_account_id IS NOT NULL AND to_account_id != account_id) OR
    (type IN ('expense','income') AND to_account_id IS NULL AND category_id IS NOT NULL)
  )
);

-- 7. Monthly Category Budgets (year_month = 'YYYY-MM' or 'DEFAULT' template; category_id NULL = overall cap)
CREATE TABLE IF NOT EXISTS budgets (
  id                  TEXT PRIMARY KEY,
  category_id         TEXT REFERENCES categories(id) ON DELETE CASCADE,
  year_month          TEXT NOT NULL,             -- 'YYYY-MM' or 'DEFAULT'
  limit_minor         INTEGER NOT NULL CHECK (limit_minor > 0),
  currency            TEXT NOT NULL DEFAULT 'INR',
  alert_threshold_pct INTEGER NOT NULL DEFAULT 80 CHECK (alert_threshold_pct BETWEEN 1 AND 100),
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

-- 8. Local AI / STT Model Inventory (aligned 1:1 with engine ModelKind & ModelProfile)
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

-- Indexes (9 total)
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
```

### 1.3 Transactional Migration Protocol (`PRAGMA user_version`)

1. Open DB and apply `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`.
2. Query `const row = await driver.getFirstAsync<{ user_version: number }>('PRAGMA user_version');` (`currentVersion = row?.user_version ?? 0`).
3. Iterate ordered `MIGRATIONS` where `m.version > currentVersion`:
   ```ts
   await driver.withTransactionAsync(async () => {
     await m.up(driver);
     await driver.runAsync(
       'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
       [m.version, m.name, nowIso],
     );
     await driver.execAsync(`PRAGMA user_version = ${m.version};`);
   });
   ```
4. Any thrown error rolls back the entire transaction atomically, leaving `PRAGMA user_version` unchanged and the schema clean.

### 1.4 Live Account Balance & Net Worth Queries

Single indexed SQL aggregation (no stale cached balance column):

```sql
SELECT
  a.id,
  a.name,
  a.type,
  a.currency,
  a.icon,
  a.color,
  a.is_default,
  a.initial_balance_minor
    + COALESCE(SUM(CASE WHEN t.type = 'income'   AND t.account_id = a.id    THEN t.amount_minor ELSE 0 END), 0)
    - COALESCE(SUM(CASE WHEN t.type = 'expense'  AND t.account_id = a.id    THEN t.amount_minor ELSE 0 END), 0)
    - COALESCE(SUM(CASE WHEN t.type = 'transfer' AND t.account_id = a.id    THEN t.amount_minor ELSE 0 END), 0)
    + COALESCE(SUM(CASE WHEN t.type = 'transfer' AND t.to_account_id = a.id THEN t.amount_minor ELSE 0 END), 0)
    AS live_balance_minor
FROM accounts a
LEFT JOIN transactions t ON t.account_id = a.id OR t.to_account_id = a.id
WHERE a.is_archived = 0
GROUP BY a.id
ORDER BY a.sort_order ASC;
```

Net Worth sums `live_balance_minor` across non-archived accounts (converting foreign-currency accounts into `default_currency` when applicable; credit cards naturally reflect negative balances as liabilities).

### 1.5 India-First Seed Data Tables

Seeding runs idempotently (`INSERT OR IGNORE`) only when the tables are empty on fresh initialization.

#### 5 Seeded Accounts

| ID | Name | Type | Currency | Initial Balance (minor) | Icon | Color | `is_default` | `sort_order` |
|---|---|---|---|---|---|---|---|---|
| `acc_upi` | UPI | `upi` | `INR` | `0` | `smartphone` | `#0F766E` | `1` | `1` |
| `acc_cash` | Cash | `cash` | `INR` | `0` | `banknote` | `#16A34A` | `0` | `2` |
| `acc_bank` | Bank Account | `bank` | `INR` | `0` | `landmark` | `#2563EB` | `0` | `3` |
| `acc_credit_card` | Credit Card | `credit_card` | `INR` | `0` | `credit-card` | `#7C3AED` | `0` | `4` |
| `acc_savings` | Savings | `savings` | `INR` | `0` | `piggy-bank` | `#D97706` | `0` | `5` |

#### 16 Seeded Categories (12 Expense, 3 Income, 1 System Transfer)

| # | ID | Name | Type | Icon | Color | `is_system` | `sort_order` | Seeded NL Keywords (`keywords_json`) |
|---|---|---|---|---|---|---|---|---|
| 1 | `cat_food_dining` | Food & Dining | `expense` | `utensils` | `#EA580C` | `0` | `1` | `["lunch","dinner","breakfast","brunch","dosa","idli","biryani","pizza","burger","thali","paratha","restaurant","dhaba","canteen","mess","tiffin","swiggy","zomato","eatsure","dominos","mcdonalds","kfc","subway","haldiram","bar","drinks","beer","pub","food","meal"]` |
| 2 | `cat_chai_snacks` | Chai & Snacks | `expense` | `coffee` | `#B45309` | `0` | `2` | `["chai","tea","coffee","cafe","starbucks","blue tokai","third wave","ccd","snacks","samosa","maggi","ice cream","dessert","bakery","momos","chaat","vada pav","biscuit"]` |
| 3 | `cat_groceries` | Groceries | `expense` | `shopping-basket` | `#16A34A` | `0` | `3` | `["groceries","grocery","zepto","blinkit","instamart","bigbasket","bb","dmart","d-mart","jiomart","reliance fresh","more","spencers","supermarket","kirana","sabzi","vegetables","veggies","fruits","milk","dairy","bread","eggs","paneer","atta","rice","ration","meat","chicken","fish"]` |
| 4 | `cat_transport_auto` | Transport & Auto | `expense` | `car` | `#2563EB` | `0` | `4` | `["uber","ola","rapido","namma yatri","indrive","blusmart","blu smart","auto","rickshaw","cab","taxi","metro","dmrc","bus","bmtc","best","train","local","irctc","flight","indigo","air india","vistara","akasa","parking","toll","fastag","commute","ticket"]` |
| 5 | `cat_fuel` | Fuel | `expense` | `fuel` | `#DC2626` | `0` | `5` | `["petrol","diesel","cng","fuel","hpcl","bpcl","iocl","shell","indian oil","bharat petroleum","ev charging"]` |
| 6 | `cat_bills_utilities` | Bills & Utilities | `expense` | `zap` | `#0284C7` | `0` | `6` | `["electricity","power","bescom","tata power","adani electricity","water","gas","lpg","indane","bharat gas","hp gas","igl","mgl","wifi","broadband","jiofiber","airtel","jio","vi","bsnl","act fibernet","recharge","mobile bill","postpaid","prepaid","dth","tata play","emi","loan","insurance","lic","maintenance","utility","bill"]` |
| 7 | `cat_rent` | Rent | `expense` | `home` | `#7C3AED` | `0` | `7` | `["rent","house rent","flat rent","pg","hostel","landlord","brokerage"]` |
| 8 | `cat_shopping` | Shopping | `expense` | `shopping-bag` | `#DB2777` | `0` | `8` | `["amazon","flipkart","myntra","ajio","nykaa","meesho","tata cliq","croma","reliance digital","decathlon","ikea","zara","h&m","uniqlo","westside","zudio","clothes","shoes","shirt","jeans","electronics","gadgets","gift","books","shopping","mall","stationery"]` |
| 9 | `cat_health` | Health | `expense` | `heart-pulse` | `#E11D48` | `0` | `9` | `["medicine","medicines","pharmacy","apollo","1mg","tata 1mg","pharmeasy","netmeds","medplus","doctor","clinic","hospital","lab","blood test","checkup","dentist","gym","cult","cultfit","health","protein","supplements","medical"]` |
| 10 | `cat_entertainment` | Entertainment | `expense` | `film` | `#9333EA` | `0` | `10` | `["movie","movies","cinema","pvr","inox","bookmyshow","bms","concert","bowling","gaming","playstation","steam","outing","club","party","hotel","oyo","airbnb","makemytrip","mmt","goibibo","trip","resort"]` |
| 11 | `cat_subscriptions` | Subscriptions | `expense` | `repeat` | `#0D9488` | `0` | `11` | `["netflix","prime","amazon prime","hotstar","jiohotstar","spotify","youtube","youtube premium","apple","icloud","chatgpt","claude","ott","subscription","membership","saas","plan","renewal"]` |
| 12 | `cat_other_expense` | Other | `expense` | `circle-ellipsis` | `#64748B` | `1` | `12` | `["misc","other","haircut","salon","barber","urban company","laundry","maid","cook","plumber","electrician","repair","course","tuition","fees","donation","tip"]` |
| 13 | `cat_salary` | Salary | `income` | `briefcase` | `#15803D` | `0` | `13` | `["salary","paycheck","stipend","wages","bonus","appraisal","payroll"]` |
| 14 | `cat_freelance` | Freelance | `income` | `laptop` | `#059669` | `0` | `14` | `["freelance","consulting","client","project","gig","invoice","commission","dividend","interest","rental income","sold"]` |
| 15 | `cat_refund_cashback` | Refund / Cashback | `income` | `rotate-ccw` | `#10B981` | `0` | `15` | `["refund","cashback","reimbursement","reimbursed","reward","reversal","return","credit back"]` |
| 16 | `cat_transfer` | Transfer | `transfer` | `arrow-left-right` | `#4F46E5` | `1` | `16` | `["transfer","self transfer","atm","withdrawal","deposit","moved"]` |

#### Default `app_settings` Seed Keys

| Key | Default Value | Allowed Values / Notes |
|---|---|---|
| `default_currency` | `'INR'` | ISO-4217 code (`INR`, `USD`, `EUR`, `GBP`, `AED`, `SGD`, `CAD`, `AUD`, `JPY`, `KRW`, etc.) |
| `locale` | `'en-IN'` | BCP-47 locale tag |
| `theme` | `'system'` | `'system' \| 'light' \| 'dark'` |
| `haptics_enabled` | `'true'` | `'true' \| 'false'` |
| `ai_profile` | `'light'` | `'tier2_only' \| 'light' \| 'smart'` |
| `active_llm_model_id` | `''` | Empty until user downloads a GGUF model |
| `whisper_enabled` | `'false'` | `'true' \| 'false'` |
| `active_whisper_model_id` | `'whisper-tiny-en-q5_1'` | Default compact offline Whisper model ID |
| `wifi_only_downloads` | `'true'` | `'true' \| 'false'` |
| `gpu_disabled` | `'false'` | Automatically flipped to `'true'` if Android OpenCL fails |

---

## 2. `@should-be-free/local-action-engine` Package Specification

### 2.1 Hard Module Boundary & Public TypeScript Contracts

`packages/local-action-engine` has **only** `zod` in `dependencies` (optional peer bindings for `llama.rn`, `whisper.rn`, `expo-speech-recognition`, `@react-native-ai/apple`). ESLint enforces a 3-layer block (`no-restricted-imports`, `no-restricted-syntax` covering `require()` / `require.resolve()` / `.require()`, dynamic `import()`, `TSImportType`, `import = require()`, template literals, type assertions, and conditional expressions, and `import/no-restricted-paths`) rejecting any import from `apps/`, `@should-be-free/expense-tracker`, `react`, `react-dom`, `react-native` / `react-native-*`, `lucide-react-native`, Expo UI/app packages (`expo`, `expo-router`, `expo-status-bar`, `expo-haptics`, `expo-splash-screen`, `expo-system-ui`, `expo-font`, `expo-linking`, `expo-sharing`, `expo-document-picker`, `expo-constants`, `expo-dev-client`), `zustand`, or SQLite drivers (`expo-sqlite`, `node:sqlite`, `better-sqlite3`, `sqlite3`).

Canonical TypeScript interfaces in `packages/local-action-engine/src/types.ts`:

```ts
export type JsonSchemaType = 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';

export interface JsonSchema {
  type?: JsonSchemaType | JsonSchemaType[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: JsonSchema;
  minItems?: number;
  maxItems?: number;
  enum?: Array<string | number | boolean | null>;
  const?: string | number | boolean | null;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  format?: 'date' | 'date-time';
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  $defs?: Record<string, JsonSchema>;
  $ref?: string;
}

export interface ActionExample {
  input: string;
  output: Record<string, unknown>;
}

export interface ToolDefinition<TArgs extends Record<string, unknown> = Record<string, unknown>> {
  name: string;
  description: string;
  parameters: JsonSchema;
  examples?: ActionExample[];
  validate?: (args: unknown) => args is TArgs;
}

export interface ActionRegistry {
  domainName: string;
  systemPromptPreamble: string;
  tools: ToolDefinition[];
}

export interface DomainRuntimeContext {
  referenceDateIso: string;            // YYYY-MM-DD local calendar anchor
  timezone: string;                    // e.g. 'Asia/Kolkata'
  locale: string;                      // e.g. 'en-IN'
  vocabularyHints?: string[];
  promptContextLines?: string[];
  metadata?: Record<string, unknown>;
}

export type InferenceTier = 'tier0_apple_fm' | 'tier1_llama_rn' | 'tier2_deterministic';
export type SpeechProviderKind = 'ios_speech_analyzer' | 'expo_speech_recognition' | 'whisper_rn';

export interface ActionProposal<TArgs = Record<string, unknown>> {
  action: string;
  arguments: TArgs;
  confidence: number;                  // [0.0, 1.0]
  sourceTier: InferenceTier;
  rawTextSpan?: string;
}

export interface TierAttemptTrace {
  tier: InferenceTier;
  status: 'succeeded' | 'skipped' | 'failed';
  reason?: string;
  latencyMs: number;
  tokensPerSec?: number;
}

export interface EngineParseResult {
  transcript: string;
  proposals: ActionProposal[];
  tierUsed: InferenceTier;
  totalLatencyMs: number;
  trace: TierAttemptTrace[];
  warnings?: string[];
}

export interface Tier2FallbackPlugin {
  readonly id: string;
  parse(input: string, context: DomainRuntimeContext, registry: ActionRegistry): Promise<ActionProposal[]> | ActionProposal[];
}

export interface LLMProviderRequest {
  systemPrompt: string;
  userPrompt: string;
  jsonSchema: JsonSchema;
  gbnfGrammar: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

export interface LLMProviderResponse {
  ok: boolean;
  rawText?: string;
  latencyMs: number;
  tokensPerSec?: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface LLMProvider {
  readonly tier: Exclude<InferenceTier, 'tier2_deterministic'>;
  isAvailable(): Promise<{ available: boolean; reason?: string }>;
  generate(req: LLMProviderRequest): Promise<LLMProviderResponse>;
  cancel?(): Promise<void>;
  release?(): Promise<void>;
}

export interface SpeechStartOptions {
  locale: string;
  contextualStrings?: string[];
  preferOffline?: boolean;
  onPartialResult?: (transcript: string) => void;
  onVolumeChange?: (level: number) => void;
}

export interface SpeechAdapter {
  readonly kind: SpeechProviderKind;
  isAvailable(locale: string): Promise<boolean>;
  start(options: SpeechStartOptions): Promise<void>;
  stop(): Promise<{ transcript: string; provider: SpeechProviderKind; durationMs: number }>;
  abort(): Promise<void>;
}

export type ModelKind = 'llm_gguf' | 'whisper_ggml';
export type ModelProfile = 'light' | 'smart' | 'stt';
export type DeviceProfileTier = 'tier2_only' | 'light' | 'smart';

export interface ModelCatalogEntry {
  id: string;
  displayName: string;
  kind: ModelKind;
  profile: ModelProfile;
  repo: string;
  filename: string;
  downloadUrl: string;
  sizeBytes: number;
  minRamBytes: number;
  sha256?: string;
  supportsThinking?: boolean;
  isHybridRecurrent?: boolean;
  recommendedStopTokens?: string[];
}
```

Primary runtime exports implemented in Milestone M2:
- `compileActionRegistryToRootSchema(registry: ActionRegistry): JsonSchema`
- `compileSchemaToGbnf(schema: JsonSchema): string`
- `createLocalActionEngine(config: LocalActionEngineConfig): LocalActionEngine`
- `recommendDeviceProfile(totalRamBytes: number | null): DeviceProfileTier`
- `MODEL_CATALOG: readonly ModelCatalogEntry[]`

### 2.2 Root Action Envelope JSON Schema & v1/v2 Tool Definitions

`compileActionRegistryToRootSchema(registry)` wraps all registered tools in a uniform discriminated-union envelope:

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["actions"],
  "properties": {
    "actions": {
      "type": "array",
      "minItems": 1,
      "maxItems": 8,
      "items": {
        "oneOf": [
          {
            "type": "object",
            "additionalProperties": false,
            "required": ["action", "arguments"],
            "properties": {
              "action": { "const": "<tool.name>" },
              "arguments": "<tool.parameters>"
            }
          }
        ]
      }
    }
  }
}
```

#### v1 Expense Tools Registered in `apps/expense-tracker/src/domain/expenseActions.ts`

1. **`log_transactions`**:
   `{ items: Array<{ type: 'expense'|'income'|'transfer', amount: number (>0), currency?: string, description: string, merchant?: string, category?: string, account?: string, toAccount?: string, date?: string (format: 'date', YYYY-MM-DD) }> }` (`minItems: 1`, `maxItems: 8`).
2. **`edit_transaction`**:
   `{ target: { selector: 'last' | 'by_description', query?: string }, patch: { amount?: number (>0), currency?: string, category?: string, account?: string, toAccount?: string, date?: string (format: 'date'), description?: string, merchant?: string, type?: 'expense'|'income'|'transfer' } }`.
3. **`delete_transaction`**:
   `{ target: { selector: 'last' | 'by_description', query?: string } }`.
4. **v2 Extensibility Proof (`query_transactions`, NOT registered in v1 runtime):**
   `{ metric: 'sum'|'count'|'list'|'top_categories', dateRange?: { start: string, end: string }, filters?: { category?: string, account?: string, type?: 'expense'|'income'|'transfer', merchant?: string } }`.

### 2.3 Pure-TS JSON-Schema-to-GBNF Compiler Rules & Emitted Expense Grammar

| JSON Schema Construct | Emitted GBNF Rule Pattern | Rationale / Constraint |
|---|---|---|
| Whitespace | `ws ::= [ \t\n]{0,1}` | Bounded `{0,1}` prevents 0.6B–2B models from burning tokens on infinite whitespace |
| `string` | `string ::= "\"" ( [^"\\\x7F\x00-\x1F] \| "\\" (["\\/bfnrt] \| "u" [0-9a-fA-F]{4}) )* "\"" ws` | Strict RFC-8259 JSON string escaping |
| `string` (`format: "date"`) | `iso-date ::= "\"" [0-9]{4} "-" ("0"[1-9] \| "1"[0-2]) "-" ("0"[1-9] \| [12][0-9] \| "3"[01]) "\"" ws` | Guarantees valid `YYYY-MM-DD` date tokens |
| `string` (`const` / `enum`) | `"\"expense\"" ws` or `("\"expense\"" \| "\"income\"" \| "\"transfer\"") ws` | Zero hallucinated enum or tool names |
| `number` (`minimum >= 0`) | `pos-number ::= ([0] \| [1-9] [0-9]{0,11}) ("." [0-9]{1,4})? ws` | Caps decimal digits `{1,4}` to prevent repeating decimal loops |
| `integer` | `integer ::= ("-"? ([0] \| [1-9] [0-9]{0,11})) ws` | Safe integer range |
| `boolean` / `null` | `boolean ::= ("true" \| "false") ws`, `null ::= "null" ws` | Standard JSON literals |
| `array` (`minItems`, `maxItems`) | `"[" ws item ("," ws item){min-1,max-1} "]" ws` (when `min >= 1`) | Uses GBNF `{m,n}` repetition (never chains `x? x?` which cause exponential sampler slowdown) |
| `object` (required + optional) | Deterministic key order: required properties first with mandatory `"," ws`, optional properties appended as comma-prefixed optional groups `("," ws "\"opt\"" ws ":" ws opt-val)?` | Guarantees valid JSON commas regardless of which optional keys are omitted |
| `oneOf` / `anyOf` | `rule ::= variant-1 \| variant-2 \| variant-3` | Discriminated union across registered tools |
| `$defs` / `$ref` | Resolves `#/$defs/<name>` to named rule with active recursion stack | Throws `SchemaCompilationError` on unresolved or non-terminating circular `$ref` |

#### Complete Emitted GBNF Grammar for v1 Expense Tools

```gbnf
root ::= "{" ws "\"actions\"" ws ":" ws action-list "}" ws
action-list ::= "[" ws action-union ("," ws action-union){0,7} "]" ws
action-union ::= action-log-transactions | action-edit-transaction | action-delete-transaction

action-log-transactions ::= "{" ws "\"action\"" ws ":" ws "\"log_transactions\"" ws "," ws "\"arguments\"" ws ":" ws log-args "}" ws
log-args ::= "{" ws "\"items\"" ws ":" ws "[" ws tx-item ("," ws tx-item){0,7} "]" ws "}" ws
tx-item ::= "{" ws "\"type\"" ws ":" ws tx-type "," ws "\"amount\"" ws ":" ws pos-number "," ws "\"description\"" ws ":" ws string ("," ws "\"currency\"" ws ":" ws string)? ("," ws "\"merchant\"" ws ":" ws string)? ("," ws "\"category\"" ws ":" ws string)? ("," ws "\"account\"" ws ":" ws string)? ("," ws "\"toAccount\"" ws ":" ws string)? ("," ws "\"date\"" ws ":" ws iso-date)? "}" ws

action-edit-transaction ::= "{" ws "\"action\"" ws ":" ws "\"edit_transaction\"" ws "," ws "\"arguments\"" ws ":" ws edit-args "}" ws
edit-args ::= "{" ws "\"target\"" ws ":" ws tx-target "," ws "\"patch\"" ws ":" ws tx-patch "}" ws

action-delete-transaction ::= "{" ws "\"action\"" ws ":" ws "\"delete_transaction\"" ws "," ws "\"arguments\"" ws ":" ws delete-args "}" ws
delete-args ::= "{" ws "\"target\"" ws ":" ws tx-target "}" ws

tx-target ::= "{" ws "\"selector\"" ws ":" ws ("\"last\"" | "\"by_description\"") ws ("," ws "\"query\"" ws ":" ws string)? "}" ws
tx-patch ::= "{" ws (patch-kv ("," ws patch-kv){0,8})? "}" ws
patch-kv ::= ("\"amount\"" ws ":" ws pos-number) | ("\"currency\"" ws ":" ws string) | ("\"category\"" ws ":" ws string) | ("\"account\"" ws ":" ws string) | ("\"toAccount\"" ws ":" ws string) | ("\"date\"" ws ":" ws iso-date) | ("\"description\"" ws ":" ws string) | ("\"merchant\"" ws ":" ws string) | ("\"type\"" ws ":" ws tx-type)

tx-type ::= ("\"expense\"" | "\"income\"" | "\"transfer\"") ws
iso-date ::= "\"" [0-9]{4} "-" ("0"[1-9] | "1"[0-2]) "-" ("0"[1-9] | [12][0-9] | "3"[01]) "\"" ws
pos-number ::= ([0] | [1-9] [0-9]{0,11}) ("." [0-9]{1,4})? ws
string ::= "\"" ( [^"\\\x7F\x00-\x1F] | "\\" (["\\/bfnrt] | "u" [0-9a-fA-F]{4}) )* "\"" ws
ws ::= [ \t\n]{0,1}
```

### 2.4 Tier 0, Tier 1, Tier 2 & `SpeechCoordinator` Provider Designs

1. **Tier 0 (`AppleFMProvider` wrapping `@react-native-ai/apple@0.13.0`):**
   - Probes `isAvailable()` via `appleFMAvailabilityProbe` (returns `{ available, status, localeSupported }`).
   - Invokes on-device generation with `privateCloudCompute: false` and `Promise.race` `4500 ms` timeout.
   - Maps all Apple runtime errors (`guardrail_violation`, `refusal`, `unsupported_locale`, `model_not_ready`, `assets_unavailable`, `context_exceeded`, `rate_limited`, `timeout`) to `{ ok: false, errorCode }` so `LocalActionEngine` cascades silently.
2. **Tier 1 (`LlamaRnProvider` wrapping `llama.rn@0.13.1`):**
   - Lazy-initializes `LlamaContext` with `{ model: localUri, n_ctx: 2048, n_gpu_layers: gpuDisabled ? 0 : 99, cache_type_k: 'q8_0', cache_type_v: 'q8_0', use_mmap: true, use_mlock: false, state_cache_budget_mb: 0 }`.
   - On Android OpenCL initialization error, retries once with `n_gpu_layers: 0` and signals `onGpuFallback` to persist `gpu_disabled: 'true'`.
   - Before every `completion(...)`: calls `await ctx.clearCache(true)`, passes `grammar: req.gbnfGrammar`, `enable_thinking: false`, `temperature: 0.1`, `n_predict: req.maxTokens ?? 384`, wrapped in an `8000 ms` timeout.
3. **Tier 2 (`Tier2FallbackPlugin`):**
   - Always available, synchronous or microtask execution (`<10 ms`), zero allocations of native memory.
4. **`SpeechCoordinator`:**
   - Iterates configured `SpeechAdapter[]` in priority order (`expo_speech_recognition` → `whisper_rn`, preserving `'ios_speech_analyzer'` slot for future iOS 26+ Swift adapter).
   - Selects the first adapter where `await adapter.isAvailable(locale)` returns `true`. On runtime offline/locale failure during `start()`/`stop()`, automatically retries with the next available local adapter (`whisper_rn`) without surfacing a crash.

### 2.5 Verified HuggingFace Model Catalog (`MODEL_CATALOG`) & Download State Machine

| ID | Display Name | Kind | Profile | HuggingFace Repo | Filename | Size | Min RAM | `supportsThinking` | `isHybridRecurrent` | Notes |
|---|---|---|---|---|---|---|---|---|---|---|
| `qwen3.5-0.8b-q4km` | Qwen3.5 0.8B (Light Default) | `llm_gguf` | `light` | `unsloth/Qwen3.5-0.8B-GGUF` | `Qwen3.5-0.8B-Q4_K_M.gguf` | 533 MB | 3.5 GB | `true` | `true` | `enable_thinking: false`, `clearCache(true)`, `state_cache_budget_mb: 0` |
| `qwen3-0.6b-q4km` | Qwen3 0.6B (Compact Alt) | `llm_gguf` | `light` | `Qwen/Qwen3-0.6B-GGUF` | `Qwen3-0.6B-Q4_K_M.gguf` | 397 MB | 3.0 GB | `true` | `false` | Pure Transformer GQA; `enable_thinking: false` |
| `functiongemma-270m-q4km` | FunctionGemma 270M (Ultra-Light) | `llm_gguf` | `light` | `unsloth/functiongemma-270m-it-GGUF` | `functiongemma-270m-it-Q4_K_M.gguf` | 253 MB | 2.5 GB | `false` | `false` | Smallest tool-call specialist |
| `qwen3.5-2b-q4km` | Qwen3.5 2B (Smart Default) | `llm_gguf` | `smart` | `unsloth/Qwen3.5-2B-GGUF` | `Qwen3.5-2B-Q4_K_M.gguf` | 1.28 GB | 5.5 GB | `true` | `true` | Best multi-item & Indian English/Hinglish accuracy; `enable_thinking: false`, `clearCache(true)`, `state_cache_budget_mb: 0` |
| `qwen3-1.7b-q4km` | Qwen3 1.7B (Pure-Attn Alt) | `llm_gguf` | `smart` | `Qwen/Qwen3-1.7B-GGUF` | `Qwen3-1.7B-Q4_K_M.gguf` | 1.11 GB | 5.5 GB | `true` | `false` | Pure Transformer GQA; `enable_thinking: false` |
| `qwen2.5-1.5b-q4km` | Qwen2.5 1.5B (Legacy Proven) | `llm_gguf` | `smart` | `Qwen/Qwen2.5-1.5B-Instruct-GGUF` | `qwen2.5-1.5b-instruct-q4_k_m.gguf` | 1.12 GB | 5.5 GB | `false` | `false` | No thinking-mode quirks |
| `whisper-tiny-en-q5_1` | Whisper Tiny EN Q5_1 (Compact STT) | `whisper_ggml` | `stt` | `ggerganov/whisper.cpp` | `ggml-tiny.en-q5_1.bin` | 32.2 MB | 2.0 GB | `false` | `false` | Default offline Whisper fallback (CPU/Metal) |
| `whisper-tiny-en` | Whisper Tiny EN (Standard / NPU) | `whisper_ggml` | `stt` | `ggerganov/whisper.cpp` | `ggml-tiny.en.bin` | 77.7 MB | 3.5 GB | `false` | `false` | Hexagon NPU eligible on Snapdragon SM8450+ |
| `whisper-base-en-q5_1` | Whisper Base EN Q5_1 (High Accuracy) | `whisper_ggml` | `stt` | `ggerganov/whisper.cpp` | `ggml-base.en-q5_1.bin` | 59.7 MB | 3.5 GB | `false` | `false` | Optional higher accuracy on Indian English accents |

Download URL pattern: `https://huggingface.co/{repo}/resolve/main/{filename}`.

**Download State Machine (`ModelDownloadService`):**
`not_downloaded` → free-disk check (`>= 1.25 * sizeBytes`) → `downloading` (streams to `<filename>.part` with resumable offset & progress callbacks) → optional `paused` → `verifying` (checks magic bytes `GGUF` / `ggml`, size within `±5%`, optional SHA-256) → atomic `rename` → `ready` (or `corrupted`/`error` with `.part` cleanup).

---

## 3. Tier 2 Deterministic Parser Specification (`ExpenseTier2Parser`, `<10 ms`)

### 3.1 6-Stage Processing Pipeline Overview

`ExpenseTier2Parser` (`apps/expense-tracker/src/domain/tier2Parser.ts`, implementing `Tier2FallbackPlugin`) delegates domain-agnostic primitives (spoken numbers, relative dates, currency/shorthand, clause splitting) to `packages/local-action-engine/src/nlp/` and completes typical sentences in **`< 5 ms`** (budget: `< 10 ms`):

1. **Stage 1 — Normalization & Spoken Number Expansion**
2. **Stage 2 — Command Intent Classification (Delete / Edit vs. Log)**
3. **Stage 3 — Global Date & Shared Trailing Account Pre-Extraction**
4. **Stage 4 — Guarded Multi-Item Clause Splitting**
5. **Stage 5 — Per-Clause Extraction (Date → Type → Amount/Currency → Account → Description/Category)**
6. **Stage 6 — Confidence Scoring & Non-Throwing Fallback**

### 3.2 Stage-by-Stage Rules, Regexes, Disambiguation Guards & Confidence Formula

- **Stage 1 (Normalization & Spoken Numbers):**
  - Trim, collapse repeated whitespace, normalize smart quotes/dashes, strip conversational filler prefixes (`hey`, `ok`, `please`, `log`, `add`, `entry`, `note`, `record`, `i just`).
  - Expand English spoken number phrases prior to numeric regex matching: `"two hundred fifty"` → `"250"`, `"one and a half thousand"` → `"1500"`, `"five hundred"` → `"500"`, `"twenty"` → `"20"`, `"two lakh"` → `"200000"`.
- **Stage 2 (Command Intent — Highest Priority):**
  - **Delete last:** `/^(delete|remove|undo|cancel|erase)\s+(the\s+)?(last|previous|latest|recent)(\s+(entry|expense|transaction|item|one))?$/i` → `delete_transaction` (`selector: 'last'`).
  - **Delete by description:** `/^(delete|remove)\s+(the\s+)?(last\s+)?(?<target>.+?)\s*(entry|expense|transaction)?$/i` → `delete_transaction` (`selector: 'by_description', query: target`).
  - **Edit:** `/^(change|edit|update|fix|set|modify)\s+(the\s+)?(last|previous|latest)?\s*(?<target>.*?)\s+(?:(amount|category|account|date|merchant|note)\s+)?to\s+(?<value>.+)$/i` → infer `selector` (`'last'` when target is empty or generic `entry|expense|transaction|one`, else `'by_description'`), then classify `<value>` into `patch.amount` (numeric/currency), `patch.account`, `patch.category`, `patch.date`, or `patch.description`.
- **Stage 3 (Global Date & Shared Trailing Account):**
  - Capture sentence-level date phrase (`globalDate`) inherited by any split clause without its own date.
  - Capture trailing shared account phrase (e.g., `... via UPI`, `... from HDFC`, `... by credit card` at sentence end) so *"Paid 120 for chai and 350 for lunch via UPI"* propagates `account: 'UPI'` across both items.
- **Stage 4 (Guarded Multi-Item Clause Splitting):**
  - Candidate separators: `/\s*(?:,\s*and\s+|\s+and\s+|\s*,\s*|\s*\+\s*|\s*;\s*|\s+also\s+|\s+plus\s+)\s*/i`.
  - **Merge-Back Guard:** Split **only** when both left and right clauses contain a valid numeric amount token (evaluated after date/ordinal masking). If either side lacks an amount, merge them back immediately.
- **Stage 5 (Exact Per-Clause Extraction Order):**
  1. **5a. Date & Time Extraction + Span Stripping (MUST RUN BEFORE AMOUNT):**
     - Strip matched date/ordinal/time spans (`on 15th`, `2 days ago`, `15 Dec`, `01/12`, `at 5pm`, `8:30`) so day numbers are never misread as rupee amounts.
     - Anchor relative expressions to `context.referenceDateIso`:
       - `today` / `now` / `just now` / `this morning|afternoon|evening` / `tonight` → `ref + 0d`
       - `yesterday` / `kal` / `last night` → `ref - 1d`
       - `day before yesterday` / `parso` → `ref - 2d`
       - `(\d+|a|an|one..seven)\s+days?\s+ago` → `ref - N days`
       - `(\d+|a|one)\s+weeks?\s+ago` / `last week` → `ref - 7*N days`
       - `last <weekday>` → strictly-past occurrence (`1..7` days prior)
       - `(on )?(the )?(\d{1,2})(st|nd|rd|th)( of <month>)?` → current month if `D <= ref.day`, else previous month
       - `DD/MM(/YYYY)` → **DD/MM** order when `context.locale` starts with `en-IN` (`01/12` → Dec 1).
  2. **5b. Transaction Type Classification:**
     - **Transfer:** `/\b(transfer(?:red)?|moved?|sent\s+to\s+my|self\s+transfer|withdr(?:ew|awal)|atm\s+withdr(?:ew|awal)|deposit(?:ed)?|top(?:ped)?\s*up|loaded)\b/i` or `from <AccountA> to <AccountB>`. ATM withdrawal maps `account: mentionedBank || 'Bank Account'`, `toAccount: 'Cash'`. Cash deposit maps `account: 'Cash'`, `toAccount: mentionedBank || 'Bank Account'`.
     - **Income (`"got"` Disambiguation Guard):** Explicit income tokens (`received`, `earned`, `credited`, `salary`, `stipend`, `freelance`, `bonus`, `cashback`, `refund`, `reimbursed`, `reimbursement`, `dividend`, `interest`, `pocket money`, `won`, `sold`, `income`, `paid me`). **`"got"` is classified as `income` ONLY when paired with an income keyword or `"from <source>"` without a purchase `"for <item>"`**. Otherwise *"got coffee for 150"* classifies as **`expense`**.
     - **Expense (default):** `paid`, `spent`, `bought`, `ordered`, `booked`, `billed`, `charged`, `debited`, `gave`, `ate`, `drank`, `took`, `filled`, `recharged`, `renewed`, `subscribed`, or bare shorthand (`"450 uber"`, `"chai 20"`).
  3. **5c. Currency & Amount Extraction:**
     - Tokens: `INR` (`₹`, `Rs.?`, `INR`, `rupees?`, `bucks` when default is INR), `USD` (`$`, `USD`, `dollars?`), `EUR` (`€`, `EUR`, `euros?`), `GBP` (`£`, `GBP`, `pounds?`), `AED` (`AED`, `dirhams?`), `SGD` (`S$`, `SGD`), `JPY` (`¥`, `JPY`, `yen`).
     - Strip both Indian (`1,20,000.50`) and international (`120,000.50`) commas.
     - Number-prefixed multipliers: `k`/`thousand` (`× 1_000`), `l`/`lac`/`lacs`/`lakh`/`lakhs` (`× 100_000`), `cr`/`crore`/`crores` (`× 10_000_000`), word `hundred` (`× 100`, never bare `h`).
     - When multiple numbers remain (e.g., `"2 coffees 180"`), prefer the currency-tagged number, else the larger non-quantity number.
  4. **5d. Account Extraction:** Longest-match against user's custom account names first, then alias dictionary (`UPI`: `upi`, `gpay`, `google pay`, `phonepe`, `paytm`, `bhim`, `cred pay`, `bharatpe`; `Cash`: `cash`, `notes`, `change`, `pocket`; `Credit Card`: `credit card`, `cc`, `credit`, `amex`, `visa`, `mastercard`, `rupay credit`, `cred`; `Bank Account`: `bank`, `debit card`, `netbanking`, `neft`, `imps`, `rtgs`, `hdfc`, `icici`, `sbi`, `axis`, `kotak`, `idfc`, `yes bank`, `bob`, `pnb`, `canara`, `federal`; `Savings`: `savings`). Defaults to user's default account (`UPI`).
  5. **5e. Description Cleanup & Category Matching:** Strip extracted amount, currency, date, account, and leading verb/preposition words; match longest/exact word across user's active category `keywords_json`; fallback to `Other` (expense) or `Salary` / `Refund / Cashback` (income).
- **Stage 6 (Confidence Formula):**
  - Base `0.50` `+ 0.25` (valid positive amount) `+ 0.15` (clean non-empty description) `+ 0.05` (explicit category match) `+ 0.05` (explicit account or date match) `− 0.20` (if `> 4` leftover unrecognized content words), clamped to `[0.0, 1.0]`.
  - Never throws; returns `proposals: []` when unparseable so the UI pre-fills a quick-edit draft with the raw text.

### 3.3 Indian English / Hinglish Edge-Case Verification Table

| Input Utterance (Anchor `2026-12-27`) | Expected Action & Key Parsed Fields | Rule Exercised |
|---|---|---|
| `"Paid 120 for chai and 350 for lunch via UPI"` | `log_transactions` (2 items: `120` Chai & Snacks + `350` Food & Dining, both `UPI`) | Multi-item split + trailing shared account |
| `"Paid 250 for chai and samosa"` | `log_transactions` (1 item: `250`, `"chai and samosa"`, Chai & Snacks) | Merge-back guard (right side lacks amount) |
| `"got coffee for 150"` | `log_transactions` (`expense`, `150`, Chai & Snacks) | `"got"` disambiguation guard |
| `"got 500 cashback from cred"` | `log_transactions` (`income`, `500`, Refund / Cashback) | `"got"` + income keyword |
| `"450 uber"` | `log_transactions` (`expense`, `450`, Transport & Auto, default `UPI`) | Bare shorthand |
| `"Salary 1.2 lakh credited to HDFC"` | `log_transactions` (`income`, `120000`, Salary, Bank Account) | Indian `lakh` multiplier |
| `"Withdrew 2000 ATM from SBI"` | `log_transactions` (`transfer`, `2000`, Bank Account → Cash) | ATM withdrawal transfer rule |
| `"Paid 800 for dinner on 15th"` | `log_transactions` (`expense`, `800`, date `2026-12-15`) | Date-before-amount span stripping |
| `"kal 60 auto"` | `log_transactions` (`expense`, `60`, Transport & Auto, date `2026-12-26`) | Hinglish `kal` (yesterday) |
| `"2 days ago 150 auto"` | `log_transactions` (`expense`, `150`, Transport & Auto, date `2026-12-25`) | Relative `N days ago` |
| `"Paid $12 for ChatGPT on credit card"` | `log_transactions` (`expense`, `12`, `currency: 'USD'`, Subscriptions, Credit Card) | Multi-currency tagging |
| `"Change last expense to 200"` | `edit_transaction` (`target: { selector: 'last' }`, `patch: { amount: 200 }`) | NL edit command |
| `"Delete the last entry"` | `delete_transaction` (`target: { selector: 'last' }`) | NL delete command |

---

## 4. Domain Engine Algorithms (`apps/expense-tracker/src/domain` & `src/services`)

### 4.1 Integer Minor-Unit & Multi-Currency Math (`src/domain/currency.ts`)

- **`CURRENCY_META`:** `INR` (`₹`, exponent `2`, `en-IN`), `USD` (`$`, `2`), `EUR` (`€`, `2`), `GBP` (`£`, `2`), `AED` (`AED`, `2`), `SGD` (`S$`, `2`), `CAD` (`C$`, `2`), `AUD` (`A$`, `2`), `JPY` (`¥`, `0`), `KRW` (`₩`, `0`).
- **`majorToMinor(amount, currency)`:** Normalizes numeric/string inputs by decimal-string splitting (`whole * 10^exp + paddedFrac`) rather than naive float multiplication, preventing IEEE-754 drift (e.g., `19.99` → `1999`, never `1998.9999...`).
- **`computeBaseAmountMinor(amountMinor, currency, baseCurrency, exchangeRate)`:**
  - When `currency === baseCurrency`: returns `{ exchangeRate: 1.0, baseAmountMinor: amountMinor }`.
  - When foreign currency: `baseMajor = (amountMinor / 10^expSrc) * exchangeRate`; `baseAmountMinor = Math.max(1, Math.round(baseMajor * 10^expBase))`.
- **`formatMoney(minor, currency, locale?)`:** Uses `Intl.NumberFormat(currency === 'INR' ? 'en-IN' : (locale ?? 'en-US'), { style: 'currency', currency, minimumFractionDigits: exp, maximumFractionDigits: exp })` with a deterministic pure-JS Indian/Western grouping fallback if ICU locale data is minimal.

### 4.2 Idempotent Recurring Transaction Materialization (`src/domain/recurring.ts`)

- **`advanceDueDate(rule, currentDueDateIso)`:**
  - `daily`: add `interval_count` calendar days.
  - `weekly`: add `7 * interval_count` calendar days.
  - `monthly`: advance `interval_count` months, then clamp day via `Math.min(rule.day_of_month ?? startDay, daysInMonth(targetYear, targetMonth))` (**month-end clamping**: `2026-01-31` → `2026-02-28` → `2026-03-31`).
  - `yearly`: advance `interval_count` years, clamping Feb 29 → Feb 28 in non-leap years.
- **`materializeDue(asOfDateIso)`:**
  - Fetches `SELECT * FROM recurring_rules WHERE is_paused = 0 AND next_due_date <= ? ORDER BY next_due_date ASC`.
  - Inside `withTransactionAsync`: while `next_due_date <= asOfDateIso` and (`end_date IS NULL || next_due_date <= end_date`), executes `INSERT OR IGNORE INTO transactions (..., parse_tier = 'recurring', recurring_rule_id = rule.id, recurring_occurrence_date = dueDate)` (enforced by `idx_tx_recurring_idempotent`), then advances `last_materialized_date` and `next_due_date` (bounded by a 366-iteration safety guard per pass).
- **`postNow(ruleId, dateIso?)`:** Inserts one occurrence for `dateIso ?? rule.next_due_date` (idempotently) and advances `next_due_date` if `dateIso >= rule.next_due_date`.
- **`skipNext(ruleId)`:** Advances `next_due_date` by one interval without inserting a transaction.

### 4.3 Monthly Category Budgets (`'DEFAULT'` Carry-Forward, Alerts & Safe-to-Spend)

- **Carry-Forward Resolution (`listForMonth(yearMonth)`):**
  - Query `SELECT * FROM budgets WHERE year_month IN (?, 'DEFAULT')`.
  - Group by `category_id` (including `NULL` for overall monthly cap): exact `yearMonth` overrides `'DEFAULT'`; otherwise inherit `'DEFAULT'` with `isInherited: true`.
- **Spent Calculation:**
  - `SELECT category_id, SUM(base_amount_minor) AS spent_minor FROM transactions WHERE type = 'expense' AND occurred_date >= ? AND occurred_date <= ? GROUP BY category_id` over `[${yearMonth}-01, ${yearMonth}-${lastDay}]`.
- **Derived Metrics:**
  - `pct = Math.round((spentMinor / limitMinor) * 100)`
  - `status = spentMinor >= limitMinor ? 'over' : pct >= alertThresholdPct ? 'warning' : 'safe'`
  - `remainingMinor = limitMinor - spentMinor` (negative indicates overspend)
  - `dailySafeToSpendMinor = (isCurrentMonth && remainingMinor > 0) ? Math.floor(remainingMinor / daysRemainingInclusive) : 0`.

### 4.4 Deterministic Monthly Cashflow & Analytics Aggregations

For any `yearMonth` (`YYYY-MM`):
- `totalIncomeMinor`, `totalExpenseMinor`, `netMinor = totalIncomeMinor - totalExpenseMinor`, `savingsRatePct = totalIncomeMinor > 0 ? Math.round((netMinor / totalIncomeMinor) * 100) : 0`.
- `categoryBreakdown[]`: expenses grouped by `category_id`, sorted descending by `spentMinor` with `percentage`, `color`, and `icon` (consumed by `DonutChart`).
- `dailyTrend[]` (`1..daysInMonth`) and `weeklyTrend[]` (`W1..W5`) expense totals (consumed by `TrendBarChart`).

### 4.5 Data Portability: RFC-4180 CSV Export & Checksummed Atomic JSON Backup/Restore

- **RFC-4180 CSV (`exportCsv(filters?)`):**
  - Header: `id,occurred_date,occurred_at,type,amount,currency,base_amount,base_currency,exchange_rate,category,account,to_account,merchant,note,parse_tier,raw_input`.
  - Escapes fields containing `,`, `"`, `\n`, or `\r` by wrapping in `"` and doubling internal `"`; neutralizes leading `=`, `+`, `-`, `@` on text fields (`merchant`, `note`, `raw_input`) by prefixing `'`; uses `\r\n` line endings and UTF-8 encoding.
- **JSON Backup Envelope:**
  ```ts
  export interface BackupEnvelope {
    backup_version: 1;
    schema_version: number;
    app_version: string;
    exported_at: string;       // ISO-8601 UTC
    checksum_sha256: string;   // SHA-256 hex of canonical JSON of `data`
    data: {
      app_settings: AppSettingRow[];
      accounts: AccountRow[];
      categories: CategoryRow[];
      recurring_rules: RecurringRuleRow[];
      transactions: TransactionRow[];
      budgets: BudgetRow[];
    };
  }
  ```
- **Validated Atomic Restore Protocol (`validateBackup` → `restoreJsonBackup`):**
  1. Parse JSON and validate against strict Zod v4 schema (`backup_version === 1`, positive minor units, valid enums, referential integrity of all account/category/recurring foreign keys).
  2. Recompute SHA-256 over canonical `data` and require exact match with `checksum_sha256`.
  3. Return preview counts (`accounts`, `categories`, `transactions`, `budgets`, `recurringRules`) to the confirmation modal.
  4. Execute inside a single `driver.withTransactionAsync(...)`: delete in child-to-parent FK order (`transactions` → `budgets` → `recurring_rules` → `categories` → `accounts` → `app_settings`), insert in parent-to-child order, and assert `PRAGMA foreign_key_check` returns 0 rows. Any failure rolls back atomically.

---

## 5. Mobile UI, Navigation, State & Visual System (`apps/expense-tracker`)

### 5.1 Expo Router Screen Tree & Navigation Map

```text
apps/expense-tracker/app/
├── _layout.tsx                # Root providers, SQLite init/migrations, recurring auto-run, UndoToast, deep-link listener
├── capture.tsx                # `shouldbefree://capture?mode=voice|text` quick-capture entry route
├── (tabs)/
│   ├── _layout.tsx            # 4 bottom tabs: Home | Ledger | Budgets | Settings
│   ├── index.tsx              # Home: summary strip, recent 5-7 items, pinned CaptureDock, ConfirmSaveSheet
│   ├── ledger.tsx             # Ledger: instant search, multi-facet filters, totals strip, date-grouped SectionList
│   ├── budgets.tsx            # Budgets: month switcher, cashflow card, progress bars, SVG Donut & Trend charts
│   └── settings.tsx           # Grouped settings hub
├── settings/
│   ├── accounts.tsx           # Accounts CRUD + live balances + Net Worth
│   ├── categories.tsx         # Categories CRUD + icon/color/NL keywords + reorder/archive
│   ├── recurring.tsx          # Recurring CRUD + Post Now / Pause / Skip Next
│   ├── ai.tsx                 # Active tier, profile selector, Whisper toggle, downloader, Privacy panel, Live Test Parser Sandbox
│   ├── widgets.tsx            # Quick-capture widgets/shortcuts setup + deep-link tester
│   ├── preferences.tsx        # Default currency (INR), theme (System/Light/Dark), haptics
│   └── backup.tsx             # CSV export, JSON backup export, validated JSON restore with preview
└── transaction/
    └── [id].tsx               # Transaction detail & full editor modal (displays raw_input & parse_tier provenance)
```

### 5.2 Zustand State Stores (`apps/expense-tracker/src/state/`)

- **`useLedgerStore`:** `transactions`, `accountsWithBalances`, `categories`, `budgets`, `recurringRules`, `filters`, `activeMonth`, `undoToken`; actions: `refreshAll`, `setFilters`, `commitDrafts`, `undoLastCommit`, `applyEdit`, `applyDelete`.
- **`useCaptureStore`:** `mode` (`'idle' | 'listening' | 'parsing' | 'reviewing'`), `inputText`, `partialTranscript`, `audioLevel`, `parseResult`, `editableDrafts`, `activeEditProposal`, `activeDeleteProposal`; actions: `startVoice`, `stopVoice`, `submitText`, `updateDraft`, `removeDraft`, `reset`.
- **`useSettingsStore`:** `defaultCurrency`, `locale`, `theme`, `hapticsEnabled`, `wifiOnlyDownloads`; actions: `load`, `setDefaultCurrency`, `setTheme`, `toggleHaptics`.
- **`useAiStore`:** `activeTier`, `deviceProfile`, `appleFMAvailability`, `installedModels`, `downloadProgressById`, `whisperEnabled`, `lastSandboxTrace`; actions: `refreshCapabilities`, `downloadModel`, `cancelDownload`, `deleteModel`, `runSandboxTest`.

### 5.3 Core Component Contracts (`apps/expense-tracker/src/components/`)

| Component | Prop Contract | Responsibility |
|---|---|---|
| `CaptureDock` | `{ mode, text, partialTranscript, audioLevel, onChangeText, onSubmitText, onMicPressIn, onMicPressOut, onMicTap, onManualAdd }` | Pinned thumb-zone voice/text capture bar with animated amplitude waveform & quick-add trigger |
| `ConfirmSaveSheet` | `{ visible, parseResult, drafts, editProposal, deleteProposal, accounts, categories, defaultCurrency, onUpdateDraft, onRemoveDraft, onConfirmSave, onConfirmEdit, onConfirmDelete, onCancel }` | Compact review card with inline tappable chips, multi-item running total, NL edit/delete diff preview, and tier/latency pill |
| `EditableChip` | `{ label, value, icon?, accentColor?, onPress, testID? }` | Single-tap inline field editor pill for amount, category, account, currency, or date |
| `TransactionRow` | `{ transaction, category, account, toAccount?, onPress, onDelete? }` | Clean tabular-nums ledger row with category icon badge, merchant/note, account tag, and color-coded amount |
| `BudgetCard` | `{ budgetProgress, currency, onPressEdit }` | Progress bar card showing Safe/Warning/Over state, remaining amount, and daily safe-to-spend |
| `DonutChart` | `{ slices: Array<{ id, label, valueMinor, percentage, color }>, totalMinor, currency, size?, strokeWidth? }` | Pure `react-native-svg` ring chart with center total & legend |
| `TrendBarChart` | `{ buckets: Array<{ label, amountMinor, isCurrent? }>, currency, height?, accentColor? }` | Pure `react-native-svg` daily/weekly vertical bar chart |
| `UndoToast` | `{ visible, message, durationMs?: 5000, onUndo, onDismiss }` | Floating bottom 5-second undo bar after batch commits |

### 5.4 Moneko-Inspired Visual & Haptic Tokens (`apps/expense-tracker/src/theme/`)

| Token | Light Mode | Dark Mode | Usage |
|---|---|---|---|
| `bg.canvas` | `#FAF9F6` | `#111315` | Primary screen background |
| `bg.surface` | `#FFFFFF` | `#1B1E22` | Cards, `CaptureDock`, `ConfirmSaveSheet` |
| `bg.subtle` | `#F3F2EE` | `#24282E` | Chips, search inputs, muted pills |
| `border.hairline` | `#E6E4DD` | `#2E333B` | Card borders & list dividers |
| `text.primary` | `#18181B` | `#F4F4F5` | Headings, merchants, monetary amounts |
| `text.secondary` | `#64748B` | `#94A3B8` | Subtitles, timestamps, metadata |
| `accent.primary` | `#0F766E` | `#14B8A6` | Primary CTA, Mic button, active tab |
| `semantic.expense` | `#DC2626` | `#F87171` | Expense amounts & over-budget (`>=100%`) |
| `semantic.income` | `#16A34A` | `#4ADE80` | Income amounts & safe budget (`<80%`) |
| `semantic.transfer` | `#4F46E5` | `#818CF8` | Transfers & wallet-to-wallet moves |
| `semantic.warning` | `#D97706` | `#FBBF24` | Budget warning (`80–99%`) |

- **Typography:** Native system font (`SF Pro` / `Roboto`) with `fontVariant: ['tabular-nums']` on all amounts, totals, and percentages so columns align cleanly.
- **Haptics (`expo-haptics`):** Mic start `ImpactFeedbackStyle.Medium`; Mic stop / parse complete `ImpactFeedbackStyle.Light`; Chip tap `selectionAsync()`; Save confirm `NotificationFeedbackType.Success`; Delete confirm `NotificationFeedbackType.Warning`.

### 5.5 Deep-Link Contract (`shouldbefree://capture`), Quick Actions & `WidgetSnapshot` Schema

- **Deep-Link Parsing (`AppController.deepLink.parseCaptureUrl(url)`):**
  - `shouldbefree://capture` → `{ target: 'capture', mode: 'voice' }`
  - `shouldbefree://capture?mode=voice` → `{ target: 'capture', mode: 'voice' }`
  - `shouldbefree://capture?mode=text` → `{ target: 'capture', mode: 'text' }`
  - Unrecognized URLs return `null` safely without throwing.
- **`WidgetSnapshot` Contract (`AppController.widget.getWidgetSnapshot(asOfDateIso?)`):**
  ```ts
  export interface WidgetSnapshot {
    generatedAtIso: string;
    asOfDateIso: string;          // YYYY-MM-DD
    currency: string;             // e.g. 'INR'
    todaySpendMinor: number;
    monthSpendMinor: number;
    monthIncomeMinor: number;
    overallBudgetLimitMinor: number | null;
    overallBudgetPct: number | null;
    quickVoiceUri: 'shouldbefree://capture?mode=voice';
    quickTextUri: 'shouldbefree://capture?mode=text';
  }
  ```

---

## 6. Build Configuration & Verification / Testing Architecture

### 6.1 Expo SDK 58 `app.config.ts` Plugins, ProGuard Rules & `eas.json` Profiles

`apps/expense-tracker/app.config.ts` locks the following native config plugins:
1. `'expo-router'` (with `experiments: { typedRoutes: true }`)
2. `'expo-sqlite'`
3. `['expo-splash-screen', { backgroundColor: '#FAF9F6', image: './assets/splash-icon.png', imageWidth: 160, dark: { backgroundColor: '#111315', image: './assets/splash-icon.png' } }]`
4. `['expo-speech-recognition', { microphonePermission, speechRecognitionPermission, androidSpeechServicePackages: ['com.google.android.googlequicksearchbox', 'com.google.android.as'] }]`
5. `['llama.rn', { enableEntitlements: true, entitlementsProfile: ['development', 'preview', 'production'], forceCxx20: true, enableOpenCLAndHexagon: true }]`
6. `['expo-build-properties', { ios: { deploymentTarget: '16.4' }, android: { extraProguardRules: '-keep class com.rnllama.** { *; }\n-keep class com.rnwhisper.** { *; }\n' } }]`
7. `['expo-audio', { microphonePermission, recordAudioAndroid: true, enableBackgroundPlayback: false }]`
8. `['@react-native-ai/apple', { privateCloudCompute: false }]`

`apps/expense-tracker/eas.json` defines three profiles:
- **`development`:** `developmentClient: true`, `distribution: 'internal'`, Android APK, iOS physical device.
- **`preview`:** `distribution: 'internal'`, Android release APK (`:app:assembleRelease -PreactNativeArchitectures=arm64-v8a`), iOS internal Ad Hoc.
- **`production`:** `autoIncrement: true`, Android `app-bundle`.

### 6.2 `DatabaseDriver` & `AppController` Facade

```ts
export interface DatabaseDriver {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<{ changes: number; lastInsertRowId?: number }>;
  getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]>;
  withTransactionAsync<T>(fn: () => Promise<T>): Promise<T>;
  closeAsync(): Promise<void>;
}
```

- **`createExpoSqliteDriver(dbName = 'should_be_free.db')`:** Production mobile binding using `expo-sqlite` async APIs.
- **`createNodeSqliteDriver(filename = ':memory:')`:** Testing binding using Node 22 built-in `node:sqlite` `DatabaseSync` (mapping `lastInsertRowid` → `lastInsertRowId` and cloning null-prototype row objects with `{ ...row }` for Jest strict equality).
- **`AppController` (`apps/expense-tracker/src/services/appController.ts`):** Composes `DatabaseDriver`, repositories, domain engines, and `LocalActionEngine` into a single headless facade exposing `initialize`, `captureText`, `commitDrafts`, `applyEditProposal`, `applyDeleteProposal`, `undoLastCommit`, `transactions`, `accounts`, `categories`, `budgets`, `recurring`, `settings`, `portability`, `deepLink`, and `widget`.

### 6.3 Test Pyramid & Verification Gates

| Layer | Runner / Tooling | Scope & Guarantees |
|---|---|---|
| **Static Type & Boundary Gates** | `npm run typecheck` (`tsc --noEmit`, TS `~6.0.3`), `npm run lint` (ESLint 9 flat config) | Strict TypeScript across both workspaces; 3-layer ESLint boundary blocking `packages/local-action-engine` from importing `apps/` or UI/SQLite libraries |
| **Engine Unit Tests** | `npm run test:engine` (`jest@^30.5.2` + `ts-jest@^29.4.16`) | GBNF grammar compiler (bounded `{m,n}`, dates, optional commas, `$ref` cycle detection, v1+v2 4-tool compilation), Zod v4 output validator, NLP primitives, 3-tier orchestrator fallback/timeout/low-battery traces, RAM profiler, model catalog |
| **App Data, Domain & Component Tests** | `npm run test:app` (`jest-expo@~58.0.18` + `@testing-library/react-native@^14.1.1` + `node:sqlite`) | Real SQLite migrations, `CHECK` constraints, live balances, recurring idempotency & month-end clamping, budgets carry-forward, CSV/JSON backup/restore rollback, 50+ Indian-English/Hinglish Tier 2 parser corpus (`<10 ms`), and RN UI component tests |
| **Opaque-Box E2E & Adversarial Hardening** | `npm run test:e2e` (`tests/e2e/`) | Independent 4-tier requirement-driven E2E suite (Tiers 1–4) + Tier 5 white-box adversarial stress tests against `AppController` + real SQLite + `LocalActionEngine` |
| **Native Build Verification** | `npm run prebuild:ios`, `npm run prebuild:android`, `scripts/build-android-apk.sh`, GitHub Actions | Verifies iOS Xcode project generation on Linux and builds a signed installable `arm64-v8a` Android beta APK directly on the VM |
