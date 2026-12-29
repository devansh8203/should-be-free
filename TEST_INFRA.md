# E2E Test Infrastructure Specification (`TEST_INFRA.md`)

> **Owner:** E2E Testing Track Orchestrator (`e2e_orch_1`)
> **Methodology:** Strictly Opaque-Box, Requirement-Driven (derived solely from `.agents/teamwork/ORIGINAL_REQUEST.md` and `PROJECT.md` § Architecture, § Feature Inventory, and § Interface Contracts).
> **Real Runtime Mandate:** Every behavioral E2E test runs against real SQLite (`createNodeSqliteDriver` backed by Node 22 built-in `node:sqlite`) via `AppController` and the real `@should-be-free/local-action-engine` public exports. Zero mocking of SQLite, repositories, domain engines, GBNF compiler, or Tier 2 parser. Only native mobile hardware boundaries (`LLMProvider` for Apple FM / `llama.rn`, `SpeechAdapter` for OS STT / `whisper.rn`) use deterministic contract-compliant test doubles implementing the exported public TypeScript interfaces.

---

## 1. Runner, Prerequisites & Execution Commands

### 1.1 Runtime & Dependency Prerequisites
- **Node.js:** `v22+` (verified on `v22.23.5` with built-in `node:sqlite` in both CJS and ESM).
- **Jest & TypeScript:** `jest >= 29.7.0` (or `30.x` so `jest-resolve` checks `module.isBuiltin('node:sqlite') === true`), `ts-jest`, `@types/jest`, and `typescript` (`~6.0.3`).
- **Config Files:**
  - `tests/e2e/jest.config.js`: Self-contained Jest config anchored to repository root (`rootDir: path.resolve(__dirname, '../..')`), `testEnvironment: 'node'`, `ts-jest` transform using `tests/e2e/tsconfig.json`, and `moduleNameMapper` mapping `@should-be-free/local-action-engine` → `packages/local-action-engine/src` and `@expense-tracker/*` → `apps/expense-tracker/src/*` (never mapping `^node:`).
  - `tests/e2e/tsconfig.json`: Strict standalone TypeScript config (`module: CommonJS`, `moduleResolution: Node`, `strict: true`, `noEmit: true`) aligned with `jest.config.js`.
  - `tests/e2e/helpers/jest.setup.ts`: Global `afterEach` cleanup cancelling active `FakeLlmProvider` timers (`cancelAllFakeLlmTimers()`), closing all SQLite drivers, deleting owned temp directories, and restoring network egress spies.

### 1.2 Pure-Node Import & SQLite Operational Rules
1. **Pure-Node Import Guarantee:** `@should-be-free/local-action-engine`, `apps/expense-tracker/src/db` (`createNodeSqliteDriver`), `apps/expense-tracker/src/services/appController.ts` (`createAppController`), and `apps/expense-tracker/src/domain/expenseActions.ts` MUST import and execute cleanly in pure Node without React Native or Expo native runtime bindings.
2. **WAL & Persistence Tests:** `:memory:` SQLite databases report `PRAGMA journal_mode = 'memory'`. Therefore, WAL verification and cold-start restart durability tests MUST use file-backed temp databases (`createTestApp({ storage: 'temp-file' })`).
3. **Null-Prototype Rows:** `node:sqlite` returns `[Object: null prototype]` rows; raw SQLite assertions use `toMatchObject` or object spread `{ ...row }`.
4. **Zero Wall-Clock Flakiness:** All time-dependent behaviors (relative dates, recurring materialization, 5-second Undo window) use an injected deterministic `TestClock` via `nowProvider: () => clock.now()`.

### 1.3 Canonical Test Commands

```bash
# Run full opaque-box E2E suite (Tiers 1–4)
NODE_OPTIONS=--no-warnings=ExperimentalWarning npx jest --config tests/e2e/jest.config.js tests/e2e/tier1 tests/e2e/tier2 tests/e2e/tier3 tests/e2e/tier4

# Run Tiers 1 -> 2 -> 3 -> 4 sequentially (Final Milestone M6 Phase 1 gate)
NODE_OPTIONS=--no-warnings=ExperimentalWarning npx jest --config tests/e2e/jest.config.js tests/e2e/tier1
NODE_OPTIONS=--no-warnings=ExperimentalWarning npx jest --config tests/e2e/jest.config.js tests/e2e/tier2
NODE_OPTIONS=--no-warnings=ExperimentalWarning npx jest --config tests/e2e/jest.config.js tests/e2e/tier3
NODE_OPTIONS=--no-warnings=ExperimentalWarning npx jest --config tests/e2e/jest.config.js tests/e2e/tier4

# Type-check E2E suite against workspace contracts
npx tsc --noEmit -p tests/e2e/tsconfig.json

# Open-handle leak verification
NODE_OPTIONS=--no-warnings=ExperimentalWarning npx jest --config tests/e2e/jest.config.js tests/e2e/tier1 tests/e2e/tier2 tests/e2e/tier3 tests/e2e/tier4 --detectOpenHandles

# Tier 5 adversarial hardening tests (added in Final Milestone M6 Phase 2)
NODE_OPTIONS=--no-warnings=ExperimentalWarning npx jest --config tests/e2e/jest.config.js tests/e2e/tier5
```

---

## 2. Public Contract Conventions (Opaque-Box Boundary)

Tests interact strictly with public contracts defined in `PROJECT.md § Interface Contracts`:
1. **`@should-be-free/local-action-engine`**:
   - `compileActionRegistryToRootSchema`, `compileSchemaToGbnf`, `createLocalActionEngine`, `recommendDeviceProfile`, `MODEL_CATALOG`, plus speech coordinator (`createSpeechCoordinator` / `SpeechCoordinator`) and exported provider interfaces (`LLMProvider`, `SpeechAdapter`, `Tier2FallbackPlugin`, `ActionRegistry`, `DomainRuntimeContext`, `EngineParseResult`).
   - Canonical `DeviceProfileTier = 'tier2_only' | 'light' | 'smart'` (from `PROJECT.md § Interface Contracts`; `recommendDeviceProfile` and `settings.setAiProfile` MUST use `'tier2_only'`, never `'rule_only'`).
2. **`apps/expense-tracker/src/db`**:
   - `createNodeSqliteDriver(filename?: string): Promise<DatabaseDriver>`
3. **`apps/expense-tracker/src/services/appController.ts`**:
   - `createAppController({ driver, engineConfig?, nowProvider? })` exposing `initialize`, `captureText`, `commitDrafts`, `applyEditProposal`, `applyDeleteProposal`, `undoLastCommit`, `transactions`, `accounts`, `categories`, `budgets`, `recurring`, `settings`, `portability`, `deepLink`, `widget`. `settings.setAiProfile` MUST accept canonical `DeviceProfileTier` (`'tier2_only' | 'light' | 'smart'`).
   - Canonical DTO input fields align in `camelCase` with `PROJECT.md § 4` SQLite columns (`amountMinor`, `baseAmountMinor`, `currency`, `exchangeRate`, `type`, `description`, `merchant`, `note`, `categoryId`, `accountId`, `toAccountId`, `occurredDate`, `occurredAt`, `limitMinor`, `yearMonth`, `frequency`, `intervalCount`, `startDate`, `endDate`, `nextRunDate`).
   - All contract adaptation/normalization is centralized in `tests/e2e/helpers/contractAdapters.ts` so test assertions stay strictly behavioral while remaining resilient to harmless DTO wrapper/casing variations (`camelCase`/`snake_case`), while strictly enforcing required contract fields without fabricating missing outputs (e.g., `captureText` MUST return `tierUsed`, `trace`, and `totalLatencyMs`; `budgets.listForMonth` MUST return `status`, `remainingMinor`, `percentUsed`, and `safeToSpendMinor`; `getMonthlyAnalytics` MUST return `incomeMinor`, `expenseMinor`, `netMinor`, `categoryBreakdown[].percentage`, and non-empty `dailyTrends` when `expenseMinor > 0`; `getFilteredSummary` MUST return `count`, `totalIncomeMinor`, `totalExpenseMinor`, `netMinor`; `getWidgetSnapshot` MUST return `todaySpendMinor`, `monthSpendMinor`, `currency`; `settings.getAll` MUST return `defaultCurrency`, `theme`, `aiProfile`, `whisperEnabled` parsed strictly for booleans/strings; `normalizeLiveBalances` sorts by `accountId` for order-independent equality).
4. **Opaque-Box Structural & Artifact Checks (`tests/e2e/helpers/fsChecks.ts`)**:
   - Decoupling boundary (`packages/local-action-engine/src` MUST have zero imports or dependencies on `apps/`, UI/routing/state packages such as `react`, `react-native`, `react-native-svg`, `expo-router`, `zustand`, `expo-haptics`, or SQLite such as `expo-sqlite`, `node:sqlite`, `better-sqlite3`; optional native speech/LLM peer dependencies declared with `peerDependenciesMeta.<pkg>.optional = true` — e.g., `expo-speech-recognition`, `expo-audio`, `llama.rn`, `whisper.rn`, `@react-native-ai/apple` — and provider wrappers under `src/providers/` are permitted per `PROJECT.md § Architecture` and `§ Code Layout`).
   - v2 Q&A extensibility (`query_transactions` registered into `ActionRegistry` → GBNF compilation → `LocalActionEngine` execution).
   - Zero-telemetry static dependency scan + runtime zero-network guard (`globalThis.fetch`, `http`, `https`).
   - Deep-link URL parsing (`shouldbefree://capture?mode=voice|text`) & Widget snapshot contract.
   - HLD (`docs/HLD.md`), LLD (`docs/LLD.md`), `docs/BETA_TESTING.md`, `README.md`, Expo config plugins & R8 ProGuard keep rules (`app.config.ts`), `eas.json`, `.github/workflows/*.yml`, and `scripts/build-android-apk.sh`.

---

## 3. Feature-to-Tier Coverage Matrix (F1–F19)

**Coverage Thresholds (`N = 19` user-facing features):**
- **Tier 1 (Feature Coverage / Happy Path):** Target `>= 5 * 19 = 95` → **101 tests** across 8 files (`>= 5` per feature).
- **Tier 2 (Boundary, Edge, Error & Negative Cases):** Target `>= 5 * 19 = 95` → **100 tests** across 8 files (`>= 5` per feature).
- **Tier 3 (Cross-Feature Pairwise Combinations):** Target pairwise coverage → **30 tests** across 10 files.
- **Tier 4 (Real-World Application Scenarios):** Target `>= max(8, ceil(19/2)) = 10` → **12 rich multi-step scenarios** across 12 files.
- **Total Opaque-Box Suite:** **243 tests** across **38 test files**.

| Feature | Description | Tier 1 File (Count) | Tier 2 File (Count) | Tier 3 Tests | Tier 4 Scenarios |
|---|---|---|---:|---|---|
| **F1** | Monorepo & Expo SDK 58 Dev Build Foundation | `tier1/01_foundation_docs_and_build.e2e.test.ts` (6) | `tier2/01_foundation_docs_and_build_edges.e2e.test.ts` (5) | T3-29, T3-30 | S4-10 |
| **F2** | Full HLD & LLD Documentation | `tier1/01_foundation_docs_and_build.e2e.test.ts` (5) | `tier2/01_foundation_docs_and_build_edges.e2e.test.ts` (5) | — (verified in T1/T2 & S4-10) | S4-10 |
| **F3** | Decoupled Reusable Action Engine Contract | `tier1/02_engine_contract_and_gbnf.e2e.test.ts` (5) | `tier2/02_engine_contract_and_gbnf_edges.e2e.test.ts` (5) | T3-14, T3-28, T3-29 | S4-04, S4-10 |
| **F4** | Pure-TS JSON-Schema-to-GBNF Compiler & Validator | `tier1/02_engine_contract_and_gbnf.e2e.test.ts` (6) | `tier2/02_engine_contract_and_gbnf_edges.e2e.test.ts` (5) | T3-14, T3-17, T3-28, T3-29 | S4-04, S4-10 |
| **F5** | 3-Tier AI Pipeline Orchestrator | `tier1/03_pipeline_orchestrator_and_speech.e2e.test.ts` (6) | `tier2/03_pipeline_orchestrator_and_speech_edges.e2e.test.ts` (6) | T3-14, T3-15, T3-16, T3-17, T3-28, T3-30 | S4-04, S4-10 |
| **F6** | Speech Layer Coordinator & Verified Model Catalog | `tier1/03_pipeline_orchestrator_and_speech.e2e.test.ts` (5) | `tier2/03_pipeline_orchestrator_and_speech_edges.e2e.test.ts` (5) | T3-16, T3-18, T3-19 | S4-04, S4-06, S4-10 |
| **F7** | 100% Local SQLite Storage & Migrations | `tier1/04_sqlite_storage_and_wallets.e2e.test.ts` (5) | `tier2/04_sqlite_storage_and_wallets_edges.e2e.test.ts` (6) | T3-03, T3-05, T3-10, T3-20, T3-22, T3-25, T3-27, T3-30 | S4-01, S4-02, S4-05, S4-11, S4-12 |
| **F8** | Expense NL Action Registry & `<10 ms` Tier 2 Parser | `tier1/05_expense_nl_parser.e2e.test.ts` (7) | `tier2/05_expense_nl_parser_edges.e2e.test.ts` (6) | T3-01, T3-02, T3-03, T3-07, T3-08, T3-09, T3-11, T3-12, T3-15, T3-16 | S4-01, S4-04, S4-06, S4-07, S4-09, S4-12 |
| **F9** | Customizable Categories & Multi-Account Wallets | `tier1/04_sqlite_storage_and_wallets.e2e.test.ts` (5) | `tier2/04_sqlite_storage_and_wallets_edges.e2e.test.ts` (5) | T3-04, T3-06, T3-07, T3-08, T3-09, T3-11, T3-12, T3-13, T3-25 | S4-01, S4-03, S4-05, S4-07, S4-09, S4-12 |
| **F10** | Default Currency (INR) & Multi-Currency Tagging | `tier1/04_sqlite_storage_and_wallets.e2e.test.ts` (5) | `tier2/04_sqlite_storage_and_wallets_edges.e2e.test.ts` (5) | T3-01, T3-20, T3-21, T3-22 | S4-02, S4-05, S4-08, S4-12 |
| **F11** | Idempotent Recurring Transactions Engine | `tier1/06_recurring_budgets_and_portability.e2e.test.ts` (6) | `tier2/06_recurring_budgets_and_portability_edges.e2e.test.ts` (6) | T3-04, T3-05, T3-06, T3-25, T3-27 | S4-03, S4-05, S4-11, S4-12 |
| **F12** | Monthly Category Budgets & Deterministic Analytics | `tier1/06_recurring_budgets_and_portability.e2e.test.ts` (5) | `tier2/06_recurring_budgets_and_portability_edges.e2e.test.ts` (5) | T3-01, T3-03, T3-04, T3-05, T3-07, T3-08, T3-09, T3-13, T3-20, T3-21, T3-25 | S4-01, S4-02, S4-03, S4-07, S4-08, S4-12 |
| **F13** | Data Portability (CSV Export, JSON Backup & Validated Restore) | `tier1/06_recurring_budgets_and_portability.e2e.test.ts` (5) | `tier2/06_recurring_budgets_and_portability_edges.e2e.test.ts` (6) | T3-01, T3-20, T3-22, T3-25, T3-26, T3-27, T3-30 | S4-01, S4-02, S4-05, S4-07, S4-09, S4-12 |
| **F14** | One-Tap Voice/Text Capture & Confirm-and-Save UX | `tier1/07_capture_ledger_and_budgets_ux.e2e.test.ts` (5) | `tier2/07_capture_ledger_and_budgets_ux_edges.e2e.test.ts` (5) | T3-02, T3-08, T3-09, T3-10, T3-14, T3-19, T3-23, T3-24 | S4-01, S4-04, S4-06, S4-11 |
| **F15** | Ledger Search, Multi-Facet Filter & Detail Editor | `tier1/07_capture_ledger_and_budgets_ux.e2e.test.ts` (5) | `tier2/07_capture_ledger_and_budgets_ux_edges.e2e.test.ts` (5) | T3-02, T3-11, T3-12, T3-21, T3-26 | S4-02, S4-07, S4-09, S4-12 |
| **F16** | Budgets & Spending Charts UI | `tier1/07_capture_ledger_and_budgets_ux.e2e.test.ts` (5) | `tier2/07_capture_ledger_and_budgets_ux_edges.e2e.test.ts` (5) | T3-01, T3-03, T3-13, T3-20 | S4-01, S4-03, S4-08, S4-12 |
| **F17** | AI & Voice Settings, Model Manager & Live Test Parser Sandbox | `tier1/08_ai_settings_deeplinks_and_widgets.e2e.test.ts` (5) | `tier2/08_ai_settings_deeplinks_and_widgets_edges.e2e.test.ts` (5) | T3-16, T3-18, T3-30 | S4-04, S4-05 |
| **F18** | Quick-Capture Deep Links, Shortcuts & Widget Support | `tier1/08_ai_settings_deeplinks_and_widgets.e2e.test.ts` (5) | `tier2/08_ai_settings_deeplinks_and_widgets_edges.e2e.test.ts` (5) | T3-23, T3-24, T3-30 | S4-01, S4-06 |
| **F19** | Native Android APK Build, iOS Prebuild, CI Workflows & Beta Guide | `tier1/01_foundation_docs_and_build.e2e.test.ts` (5) | `tier2/01_foundation_docs_and_build_edges.e2e.test.ts` (5) | — (build/CI artifact suite) | S4-10 |

---

## 4. Directory Layout (`tests/e2e/`)

```text
tests/e2e/
├── jest.config.js                                              # Pure-Node ts-jest E2E config (supports per-tier filtering)
├── tsconfig.json                                               # Self-contained strict TS config aligned with jest.config.js
├── helpers/
│   ├── jest.setup.ts                                           # Automatic per-test SQLite/temp-dir/network-spy cleanup
│   ├── harness.ts                                              # createTestApp, TestClock, Fake LLMProvider/SpeechAdapter, NetworkSpy
│   ├── contractAdapters.ts                                     # DTO normalizers, canonical input builders, GBNF validator, CSV parser, accounting invariants
│   └── fsChecks.ts                                             # Decoupling, zero-telemetry, HLD/LLD/BETA docs, Expo/ProGuard/CI checkers
├── tier1/                                                      # 101 Feature Coverage tests (8 files, >=5 per feature F1–F19)
│   ├── 01_foundation_docs_and_build.e2e.test.ts
│   ├── 02_engine_contract_and_gbnf.e2e.test.ts
│   ├── 03_pipeline_orchestrator_and_speech.e2e.test.ts
│   ├── 04_sqlite_storage_and_wallets.e2e.test.ts
│   ├── 05_expense_nl_parser.e2e.test.ts
│   ├── 06_recurring_budgets_and_portability.e2e.test.ts
│   ├── 07_capture_ledger_and_budgets_ux.e2e.test.ts
│   └── 08_ai_settings_deeplinks_and_widgets.e2e.test.ts
├── tier2/                                                      # 100 Boundary & Corner Case tests (8 files, >=5 per feature F1–F19)
│   ├── 01_foundation_docs_and_build_edges.e2e.test.ts
│   ├── 02_engine_contract_and_gbnf_edges.e2e.test.ts
│   ├── 03_pipeline_orchestrator_and_speech_edges.e2e.test.ts
│   ├── 04_sqlite_storage_and_wallets_edges.e2e.test.ts
│   ├── 05_expense_nl_parser_edges.e2e.test.ts
│   ├── 06_recurring_budgets_and_portability_edges.e2e.test.ts
│   ├── 07_capture_ledger_and_budgets_ux_edges.e2e.test.ts
│   └── 08_ai_settings_deeplinks_and_widgets_edges.e2e.test.ts
├── tier3/                                                      # 30 Cross-Feature Pairwise tests (10 files)
│   ├── nl_capture_budget_export.e2e.test.ts
│   ├── recurring_balances_transfers.e2e.test.ts
│   ├── nl_mutations_undo_analytics.e2e.test.ts
│   ├── custom_categories_archiving_ledger.e2e.test.ts
│   ├── ai_pipeline_cascade_integration.e2e.test.ts
│   ├── speech_coordinator_engine_integration.e2e.test.ts
│   ├── multi_currency_and_switching.e2e.test.ts
│   ├── deeplink_widget_integration.e2e.test.ts
│   ├── portability_backup_atomicity.e2e.test.ts
│   └── extensibility_and_privacy_boundaries.e2e.test.ts
└── tier4/                                                      # 12 Real-World Application Scenarios (12 files)
    ├── scenario_01_indian_daily_commuter_month.e2e.test.ts
    ├── scenario_02_multi_currency_international_trip.e2e.test.ts
    ├── scenario_03_recurring_bills_and_cashflow_quarter.e2e.test.ts
    ├── scenario_04_hybrid_ai_speech_fallback_lifecycle.e2e.test.ts
    ├── scenario_05_device_migration_backup_corrupt_recovery.e2e.test.ts
    ├── scenario_06_widget_deeplink_quick_capture_marathon.e2e.test.ts
    ├── scenario_07_credit_card_billing_cycle_and_reconciliation.e2e.test.ts
    ├── scenario_08_budget_overrun_rebalancing_and_currency_switch.e2e.test.ts
    ├── scenario_09_custom_taxonomy_archiving_and_ledger_audit.e2e.test.ts
    ├── scenario_10_v2_qa_extensibility_and_engine_decoupling.e2e.test.ts
    ├── scenario_11_multi_session_crash_and_restart_durability.e2e.test.ts
    └── scenario_12_high_volume_annual_ledger_and_analytics_accuracy.e2e.test.ts
```

---

## 5. Pass Criteria & Final Milestone (M6) Gate

1. **Zero Skips / Zero Placeholders:** No `test.skip`, `it.skip`, `describe.skip`, `xit`, `xtest`, `todo`, empty tests, or tautological assertions anywhere in `tests/e2e/`.
2. **Sequential Tier Gate (M6 Phase 1):** Tiers 1 → 2 → 3 → 4 MUST pass at **100%** against the real compiled implementation (zero skipped tests, zero mocked SQLite/domain internals).
3. **Adversarial Hardening (M6 Phase 2):** Additional white-box Tier 5 tests (`tests/e2e/tier5/`) run under the identical `tests/e2e/jest.config.js` runner.
