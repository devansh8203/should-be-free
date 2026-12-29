# Project: should-be-free

> **Mission:** Build an offline-first, privacy-respecting, Moneko-inspired voice/text personal expense tracker for iPhone (iOS) and Android (`apps/expense-tracker`), powered by a decoupled, reusable on-device 3-tier AI & speech action engine (`packages/local-action-engine`), complete with full HLD + LLD documentation and testable beta build outputs.

---

## Architecture

- **Monorepo (`npm` workspaces, `Node v22+`, `TypeScript ~6.0.3`):**
  - `packages/local-action-engine` (`@should-be-free/local-action-engine`): Standalone, domain-agnostic, zero-UI, zero-SQLite on-device Audio/Text → Structured Action SDK. Accepts arbitrary `ActionRegistry` tool schemas (supporting v1 logging/editing/deleting and zero-engine-change v2 `query_transactions` Q&A).
  - `apps/expense-tracker` (`@should-be-free/expense-tracker`): Expo SDK 58 (`expo@~58.1.5`, `react-native@0.88.2`, `react@19.3.0`, New Architecture + Hermes V1) React Native mobile app with `expo-sqlite` local persistence, `expo-router` navigation, calm Moneko-inspired capture-first UI, and native bindings into `@should-be-free/local-action-engine`.
  - `docs/`: Full `HLD.md`, `LLD.md`, and `BETA_TESTING.md` (plus root `README.md`).
  - `tests/e2e/`: Opaque-box requirement-driven E2E test suite (Tiers 1–4) + Tier 5 adversarial tests.

- **Data Flow (100% On-Device Offline):**
  1. **Capture:** One-tap/hold mic or plain-English text in Home Capture Dock or `shouldbefree://capture?mode=voice|text` deep link / Quick Action.
  2. **Speech Cascade:** OS offline STT (`expo-speech-recognition` with `requiresOnDeviceRecognition: true`, `en-IN` default + domain `contextualStrings`) → `whisper.rn` (`ggml-tiny.en-q5_1.bin` 32.2 MB / `ggml-tiny.en.bin` 77.7 MB via `expo-audio` 16 kHz capture) fallback when OS offline packs are unavailable.
  3. **3-Tier Structured Action Pipeline (`LocalActionEngine`):**
     - **Tier 0 (Zero Download, iOS 26+):** Apple Foundation Models (`@react-native-ai/apple@0.13.0`, `privateCloudCompute: false`) with 4.5s timeout and silent fallback on guardrail/refusal/locale/unavailable errors.
     - **Tier 1 (Universal Offline Default):** `llama.rn@0.13.1` (Metal / OpenCL / Hexagon NPU / CPU fallback) with pure-TS compiled GBNF grammar (`JsonSchemaToGbnfCompiler`), `enable_thinking: false`, `clearCache(true)`, `state_cache_budget_mb: 0`. Verified HuggingFace GGUF catalog: Light 4 GB default `Qwen3.5-0.8B-Q4_K_M.gguf` (533 MB; alts `Qwen3-0.6B` 397 MB, `FunctionGemma-270M` 253 MB); Smart 6 GB+ default `Qwen3.5-2B-Q4_K_M.gguf` (1.28 GB; alts `Qwen3-1.7B` 1.11 GB, `Qwen2.5-1.5B` 1.12 GB).
     - **Tier 2 (Instant Zero-LLM Fallback, <10 ms):** Deterministic 6-stage rule/regex parser handling single & multi-item utterances, expenses/income/transfers/ATM withdrawals, edits/deletes, Indian English/Hinglish merchants & currency shorthand (`₹`, `Rs`, `k`, `lakh`, `cr`), relative & `DD/MM` dates, and accounts.
  4. **Confirm & Save:** Compact editable Confirm-and-Save card (inline tappable chips, running total for multi-item parses, before/after diff for NL edits/deletes) → atomic SQLite write (integer minor units `*_minor`, dual UTC `occurred_at` + local `occurred_date`) → 5-second Undo toast.

---

## Code Layout

```text
should-be-free/
├── .gitignore                          # Ignores node_modules/, .agents/, android/, ios/, .expo/, dist/, coverage/
├── .github/workflows/
│   ├── ci.yml                          # Typecheck, lint, unit/component/E2E tests
│   ├── android-build.yml               # Ubuntu: expo prebuild + Gradle arm64-v8a APK artifact
│   └── ios-build.yml                   # macOS: expo prebuild + pod install + Xcode archive
├── package.json                        # npm workspaces: ["packages/*", "apps/*"] + root scripts
├── tsconfig.base.json                  # Strict shared TypeScript config (~6.0.3)
├── eslint.config.mjs                   # Flat ESLint config + boundary rule (engine cannot import apps/)
├── README.md                           # Overview, quickstart, iOS & Android beta testing summary
├── PROJECT.md                          # Living architecture, feature inventory, milestones & contracts
├── TEST_INFRA.md                       # E2E testing track specification (owned by E2E Orchestrator)
├── TEST_READY.md                       # E2E suite completion signal (owned by E2E Orchestrator)
├── docs/
│   ├── HLD.md                          # High-Level Design document
│   ├── LLD.md                          # Low-Level Design document
│   └── BETA_TESTING.md                 # Step-by-step iPhone & Android beta install & airplane-mode guide
├── scripts/
│   └── build-android-apk.sh            # Repeatable local Android arm64-v8a beta APK builder
├── packages/
│   └── local-action-engine/            # @should-be-free/local-action-engine (ZERO UI/SQLite imports)
│       ├── package.json
│       ├── tsconfig.json
│       ├── jest.config.js
│       └── src/
│           ├── index.ts                # Public barrel exports
│           ├── types.ts                # Core interfaces (ActionRegistry, ToolDefinition, Proposals, Trace, Providers)
│           ├── gbnf/                   # JsonSchemaToGbnfCompiler (bounded {m,n}, ISO date, unions, $ref)
│           ├── validation/             # Schema output validator & JSON repair/normalizer
│           ├── nlp/                    # Reusable pure-TS helpers (spoken numbers, relative dates, currency, clause splitter)
│           ├── models/                 # Verified HF GGUF/GGML catalog, RAM DeviceProfiler, ModelManager interfaces
│           ├── speech/                 # SpeechCoordinator & SpeechAdapter interfaces
│           ├── providers/              # Tier 0 AppleFM adapter, Tier 1 LlamaRn adapter, OS STT & Whisper adapter wrappers
│           ├── engine.ts               # LocalActionEngine 3-tier cascade orchestrator + timeout & telemetry-free trace
│           └── __tests__/              # Pure Node/Jest unit tests
├── apps/
│   └── expense-tracker/                # @should-be-free/expense-tracker (Expo SDK 58)
│       ├── package.json
│       ├── tsconfig.json
│       ├── jest.config.js
│       ├── app.config.ts               # Scheme `shouldbefree`, plugins (router, sqlite, speech-recognition, llama.rn, build-properties ProGuard, audio)
│       ├── eas.json                    # EAS Build profiles: development, preview (APK / iOS Ad Hoc), production
│       ├── metro.config.js             # Expo SDK 58 monorepo Metro config
│       ├── assets/                     # App icons, adaptive icon, splash icon
│       ├── app/                        # Expo Router screens
│       │   ├── _layout.tsx             # Root providers, DB init/migrations, recurring auto-run, Undo toast, deep link
│       │   ├── capture.tsx             # `shouldbefree://capture?mode=voice|text` quick-capture entry
│       │   ├── (tabs)/
│       │   │   ├── _layout.tsx         # 4 tabs: Home | Ledger | Budgets | Settings
│       │   │   ├── index.tsx           # Home: summary strip, recent items, pinned Capture Dock, Confirm-and-Save Sheet
│       │   │   ├── ledger.tsx          # Ledger: search, multi-facet filters, totals strip, date-grouped list
│       │   │   ├── budgets.tsx         # Budgets & Analytics: month switcher, cashflow, progress bars, SVG Donut & Trend charts
│       │   │   └── settings.tsx        # Settings hub
│       │   ├── settings/
│       │   │   ├── accounts.tsx        # Accounts/Wallets CRUD + live balances + Net Worth
│       │   │   ├── categories.tsx      # Categories CRUD + icon/color/NL keywords
│       │   │   ├── recurring.tsx       # Recurring schedules CRUD + Post Now / Pause / Skip
│       │   │   ├── ai.tsx              # Active tier, Light/Smart/Rule-only profile, Whisper toggle, downloader, Privacy panel, Live Test Parser Sandbox
│       │   │   ├── widgets.tsx         # Quick-capture widgets/shortcuts setup + deep-link tester
│       │   │   ├── preferences.tsx     # Default currency (INR), theme (System/Light/Dark), haptics
│       │   │   └── backup.tsx          # CSV export, JSON backup export, validated JSON restore
│       │   └── transaction/[id].tsx    # Transaction detail & full edit modal (with NL provenance)
│       └── src/
│           ├── db/                     # DatabaseDriver (expo-sqlite + node:sqlite for tests), schema/migrations, seeders, repositories
│           ├── domain/                 # Minor-unit currency math, expense ActionRegistry & Tier 2 parser, recurring engine, budget/analytics engine, draft mapper
│           ├── services/               # CSV & JSON backup/restore service, ModelDownloadService, AppController facade (clean test entry point)
│           ├── ai/                     # Native Expo providers wiring @should-be-free/local-action-engine (ExpoSpeech, Whisper, AppleFM, LlamaRn)
│           ├── state/                  # Zustand stores (ledger, capture, settings, ai)
│           ├── theme/                  # Light/dark tokens, typography, Indian/global currency formatters, haptics
│           ├── components/             # CaptureDock, ConfirmSaveSheet, EditableChip, TransactionRow, BudgetCard, DonutChart, TrendBarChart, UndoToast
│           └── __tests__/              # DB, domain, parser, service, and React Native component tests
└── tests/
    └── e2e/                            # Opaque-box 4-tier E2E test suite + Tier 5 adversarial tests
```

---

## Feature Inventory

Every feature from `ORIGINAL_REQUEST.md` and Step 0 Surveys is assigned to a milestone (zero unassigned features):

| # | Feature | Description | Milestone | Source |
|---|---|---|---|---|
| F1 | Monorepo & Expo SDK 58 Dev Build Foundation | `npm` workspaces, Expo SDK 58 (`RN 0.88.2`, Hermes V1 + New Arch), TS `~6.0.3`, ESLint boundary enforcement, Jest setup, Config Plugins (`expo-router`, `expo-sqlite`, `expo-speech-recognition`, `llama.rn`, `expo-build-properties` R8 ProGuard keep rules, `expo-audio`), `eas.json` | M1 | Survey 1 |
| F2 | Full HLD & LLD Documentation | Comprehensive `docs/HLD.md` & `docs/LLD.md` covering system architecture, 3-tier AI & speech pipeline, privacy model, SQLite DDL/migrations, GBNF compiler, algorithms, UI routing, widget design, and v2 Q&A extensibility | M1 (updated in M5) | ORIGINAL_REQUEST, Survey 3 |
| F3 | Decoupled Reusable Action Engine Contract | Zero-UI, zero-SQLite `@should-be-free/local-action-engine` with generic `ActionRegistry`, `ToolDefinition`, `DomainRuntimeContext`, `ActionProposal`, `ExecutionTrace`, supporting v1 logging/editing/deleting and zero-engine-change v2 `query_transactions` | M2 | ORIGINAL_REQUEST, Survey 2 |
| F4 | Pure-TS JSON-Schema-to-GBNF Compiler & Validator | Deterministic `compileSchemaToGbnf` emitting bounded `{m,n}` repetition, ISO date rules, enums, discriminated unions, `$defs`/`$ref`, plus Zod v4 runtime validation & JSON normalization | M2 | ORIGINAL_REQUEST, Survey 2 |
| F5 | 3-Tier AI Pipeline Orchestrator | Tier 0 (`AppleFMProvider` with 4.5s timeout & silent guardrail/refusal/locale/unavailable fallback) → Tier 1 (`LlamaRnProvider` with `enable_thinking: false`, `clearCache(true)`, `state_cache_budget_mb: 0`, GPU→CPU fallback) → Tier 2 (`Tier2FallbackPlugin`), with low-battery gating & trace | M2 | ORIGINAL_REQUEST, Survey 2 |
| F6 | Speech Layer Coordinator & Verified Model Catalog | Speech cascade (`expo-speech-recognition` offline-first with `en-IN` & `contextualStrings` → `whisper.rn` fallback), verified HF GGUF/GGML catalog (Light `Qwen3.5-0.8B` / `Qwen3-0.6B` / `FunctionGemma-270M`; Smart `Qwen3.5-2B` / `Qwen3-1.7B` / `Qwen2.5-1.5B`; Whisper `ggml-tiny.en-q5_1.bin` & `ggml-tiny.en.bin`), RAM `DeviceProfiler` | M2 | ORIGINAL_REQUEST, Survey 1, Survey 2 |
| F7 | 100% Local SQLite Storage & Migrations | 8-table WAL SQLite schema (`PRAGMA foreign_keys = ON`, `PRAGMA user_version` migrations, integer minor units `*_minor`, dual UTC `occurred_at` + local `occurred_date`), `DatabaseDriver` supporting both `expo-sqlite` and `node:sqlite` | M3 | ORIGINAL_REQUEST, Survey 3 |
| F8 | Expense NL Action Registry & `<10 ms` Tier 2 Parser | Expense domain `ActionRegistry` (`log_transactions`, `edit_transaction`, `delete_transaction`) + 6-stage deterministic parser handling single & multi-item sentences, expenses/income/transfers/ATM withdrawals, edits/deletes, Indian English/Hinglish merchants & currency (`₹`, `Rs`, `k`, `lakh`, `cr`), relative & `DD/MM` dates, payment accounts | M3 | ORIGINAL_REQUEST, Survey 2, Survey 3 |
| F9 | Customizable Categories & Multi-Account Wallets | 16 India-friendly default categories (with custom NL keywords, icon, color, create/edit/reorder/archive) + 5 default accounts (`UPI` default, `Cash`, `Bank Account`, `Credit Card`, `Savings`) with indexed live balance calculation & Net Worth | M3 (UI in M4) | ORIGINAL_REQUEST, Survey 3 |
| F10 | Default Currency (INR) & Multi-Currency Tagging | INR (`₹`) default with 1-tap switching (USD/EUR/GBP/AED/SGD/JPY/etc.), Indian `en-IN` formatting, per-transaction foreign currency tagging with optional offline exchange rate & `base_amount_minor` rollup | M3 (UI in M4) | ORIGINAL_REQUEST, Survey 3 |
| F11 | Idempotent Recurring Transactions Engine | Daily/weekly/monthly/yearly schedules with `interval_count`, month-end clamping, `UNIQUE(recurring_rule_id, recurring_occurrence_date)` idempotency, auto-materialization on launch/resume, Post Now, Pause/Resume, Skip Next | M3 (UI in M4) | ORIGINAL_REQUEST, Survey 3 |
| F12 | Monthly Category Budgets & Deterministic Analytics | Per-category & overall monthly limits with `'DEFAULT'` carry-forward template, Safe/Warning/Over states, daily safe-to-spend, monthly cashflow summary (income/expense/net/savings rate), category breakdown & daily/weekly spending trend data | M3 (UI in M4) | ORIGINAL_REQUEST, Survey 3 |
| F13 | Data Portability (CSV Export, JSON Backup & Validated Restore) | RFC-4180 UTF-8 CSV export (all or filtered), versioned JSON backup envelope with checksum, strict Zod-validated atomic JSON restore with preview & rollback | M3 (UI in M4) | ORIGINAL_REQUEST, Survey 3 |
| F14 | One-Tap Voice/Text Capture & Confirm-and-Save UX | Moneko-inspired Home screen with pinned Voice/Text Capture Dock (tap or press-and-hold mic, waveform, haptics), <1s Confirm-and-Save card with inline tappable chips, multi-item batch review with running total, NL edit/delete diff preview, 5s Undo toast | M4 | ORIGINAL_REQUEST, Survey 3 |
| F15 | Ledger Search, Multi-Facet Filter & Detail Editor | Date-grouped chronological `SectionList`, instant search (merchant, note, category, account, raw input, amount), composable multi-facet filters (date range, type, categories, accounts, currency, amount range), filtered totals strip, detail/edit/delete | M4 | ORIGINAL_REQUEST, Survey 3 |
| F16 | Budgets & Spending Charts UI | Month switcher, Cashflow card, category budget progress bars with create/edit limit sheet, pure `react-native-svg` Donut category breakdown & Daily/Weekly trend bar charts | M4 | ORIGINAL_REQUEST, Survey 3 |
| F17 | AI & Voice Settings, Model Manager & Live Test Parser Sandbox | Active tier badge, hardware capability readout, model profile selector (`Rule-Only` / `Light` / `Smart`), Whisper fallback toggle, resumable download/delete with progress & GGUF/GGML verification, Privacy Guarantee panel, Live Test Parser Sandbox | M4 | ORIGINAL_REQUEST, Survey 2, Survey 3 |
| F18 | Quick-Capture Deep Links, Shortcuts & Widget Support | `shouldbefree://capture?mode=voice|text` route, Home Screen Quick Actions / Shortcuts support, in-app Widgets & Shortcuts setup screen + deep-link tester, widget snapshot payload builder | M4 | ORIGINAL_REQUEST, Survey 3 |
| F19 | Native Android APK Build, iOS Prebuild, CI Workflows & Beta Guide | Local signed `arm64-v8a` Android beta APK built & verified on VM, `expo prebuild --platform ios` verified on Linux, GitHub Actions CI + Android + macOS iOS build workflows, `docs/BETA_TESTING.md` & `README.md` | M5 | ORIGINAL_REQUEST, Survey 1 |
| F20 | Opaque-Box E2E Test Suite (Tiers 1–4) & Tier 5 Hardening | Independent requirement-driven E2E suite covering all features (`TEST_INFRA.md` → `TEST_READY.md`), 100% pass across Tiers 1–4, plus white-box Tier 5 adversarial hardening | E2E Track + M6 | Project Pattern |

---

## Milestones

| # | Name | Scope | Dependencies | Status | Sub-Orchestrator / Outputs |
|---|---|---|---|---|---|
| M1 | Foundation, Monorepo Scaffold & HLD/LLD Docs | Workspace configs, Expo SDK 58 scaffold, `npm install`, ESLint/TS/Jest verification, `docs/HLD.md` & `docs/LLD.md` | none | DONE | `19e7813b74a3c8474f91982474a96e1d` (`sub_orch_m1_resumed_2`: `.agents/teamwork/sub_orch_m1_resumed_2/handoff.md`; `typecheck`, `lint`, `eslint --max-warnings=0`, `npm test` 4+3 pass) |
| M2 | Reusable On-Device AI Engine | `packages/local-action-engine`: types, GBNF compiler, validator, NLP helpers, 3-tier orchestrator, speech coordinator, model catalog & RAM profiler, provider adapters, unit tests | M1 | DONE | `8188de953476a8363e06c621d1118c09` (`sub_orch_m2_resumed`: `.agents/teamwork/sub_orch_m2_resumed/handoff.md`; `typecheck`, `eslint --max-warnings=0`, `test:engine` 6/6 suites / 40/40 tests, 0 open handles; Wave 3 Reviewer APPROVE, Challenger CONFIRMED, Auditor CLEAN) |
| M3 | Data Layer, Domain Engines & Expense NL Plugin | `apps/expense-tracker/src/{db,domain,services}`: 8-table SQLite + migrations + seeders, repos, live balance, expense ActionRegistry & Tier 2 `<10ms` parser, recurring engine, budgets/analytics, CSV/JSON backup & restore, model download service, `AppController` facade, unit/integration tests | M1 | DONE | `f6b1d32a6bd057bf62f9cee682882bc6` (`sub_orch_m3_resumed`: `.agents/teamwork/sub_orch_m3_resumed/handoff.md`; `typecheck`, `eslint --max-warnings=0`, `test:app` 6/6 suites / 32/32 tests, M3 E2E 8/8 suites / 102/102 tests; Iter 3 Reviewer APPROVE, 2 Challengers CONFIRMED, Auditor CLEAN) |
| M4 | Mobile UI, Capture UX, Charts & Native Bindings | `apps/expense-tracker/{app,src/{ai,state,theme,components}}`: Expo Router tabs & settings sub-screens, Moneko-inspired Capture Dock & Confirm-and-Save Card, Ledger search/filter, Budgets & SVG charts, AI Settings & Live Test Parser Sandbox, native AI/Speech adapters, quick-capture deep links & shortcuts, component tests | M2, M3 | IN_PROGRESS | `d5549eb811ff44c723b3c80c589625cc` (`sub_orch_m4`) |
| M5 | Native Builds (Android APK & iOS Prebuild), CI & Beta Docs | VM Android SDK setup, local signed `arm64-v8a` Android beta APK build, iOS prebuild verification, `.github/workflows/{ci,android-build,ios-build}.yml`, `docs/BETA_TESTING.md`, `README.md` | M4 | PLANNED | TBD |
| E2E | E2E Testing Track (Parallel) | `TEST_INFRA.md`, opaque-box 4-tier test suite (`tests/e2e/`), publishes `TEST_READY.md` | none (runs parallel) | DONE | `2d16b3034f96666895611018f0ad64bb` (`e2e_orch_3`: `TEST_READY.md` published; 44 files, 243 opaque-box tests across Tiers 1–4; 5/5 verifiers pass) |
| M6 | Final Milestone (E2E Tiers 1–4 + Tier 5 Hardening) | Phase 1: 100% pass on Tiers 1→2→3→4 E2E tests; Phase 2: white-box Tier 5 adversarial hardening loop | M5, E2E (`TEST_READY.md`) | PLANNED | TBD |

---

## Interface Contracts

### 1. `@should-be-free/local-action-engine` ↔ `apps/expense-tracker`

`packages/local-action-engine` MUST have ZERO imports from `apps/`. Its public exports in `packages/local-action-engine/src/index.ts`:

```ts
// Core Types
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

export interface ActionExample { input: string; output: Record<string, unknown>; }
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
  referenceDateIso: string;            // YYYY-MM-DD (local calendar date)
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
  confidence: number;                  // 0.0 - 1.0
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
export type DeviceProfileTier = 'tier2_only' | 'light' | 'smart';
export interface ModelCatalogEntry {
  id: string;
  displayName: string;
  kind: ModelKind;
  profile: 'light' | 'smart' | 'stt';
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

// Primary Engine Exports
export function compileActionRegistryToRootSchema(registry: ActionRegistry): JsonSchema;
export function compileSchemaToGbnf(schema: JsonSchema): string;
export function createLocalActionEngine(config: LocalActionEngineConfig): LocalActionEngine;
export function recommendDeviceProfile(totalRamBytes: number | null): DeviceProfileTier;
export const MODEL_CATALOG: readonly ModelCatalogEntry[];
```

### 2. Expense Domain Action Schemas (`apps/expense-tracker/src/domain/expenseActions.ts`)

Registered into `ActionRegistry`:
1. `log_transactions`: `{ items: Array<{ type: 'expense'|'income'|'transfer', amount: number, currency?: string, description: string, merchant?: string, category?: string, account?: string, toAccount?: string, date?: string /* YYYY-MM-DD */ }> }`
2. `edit_transaction`: `{ target: { selector: 'last' | 'by_description', query?: string }, patch: { amount?: number, currency?: string, category?: string, account?: string, toAccount?: string, date?: string, description?: string, merchant?: string, type?: 'expense'|'income'|'transfer' } }`
3. `delete_transaction`: `{ target: { selector: 'last' | 'by_description', query?: string } }`

*(v2 `query_transactions` is NOT registered in v1 runtime, but tests verify that registering a 4th tool compiles cleanly through `compileSchemaToGbnf` and `LocalActionEngine` with zero engine code changes.)*

### 3. `DatabaseDriver` & `AppController` Contract (`apps/expense-tracker/src/db` & `src/services`)

To guarantee 100% real SQLite testing (both unit tests and opaque-box E2E tests in Node without requiring an iOS/Android emulator):
- `DatabaseDriver`:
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
- Implementations:
  - `createExpoSqliteDriver(dbName?: string): Promise<DatabaseDriver>` (production mobile)
  - `createNodeSqliteDriver(filename?: string): Promise<DatabaseDriver>` (uses built-in Node 22 `node:sqlite` `DatabaseSync` — real SQLite engine for Jest/E2E tests!)
- `AppController` (`apps/expense-tracker/src/services/appController.ts`):
  - Clean headless application facade created via `createAppController({ driver, engineConfig?, nowProvider? })` exposing every end-user workflow:
    - `initialize()` (runs migrations, seeds defaults, materializes due recurring rules)
    - `captureText(text: string, referenceDateIso?: string)` → returns parsed drafts + edit/delete proposals + trace/tier/latency
    - `commitDrafts(drafts)` / `applyEditProposal(proposal)` / `applyDeleteProposal(proposal)` / `undoLastCommit(undoToken)`
    - `transactions`: `list(filters)`, `getById(id)`, `create(input)`, `update(id, patch)`, `delete(id)`, `getFilteredSummary(filters)`
    - `accounts`: `list(includeArchived?)`, `create(input)`, `update(id, patch)`, `archive(id)`, `getLiveBalances()`, `getNetWorth()`
    - `categories`: `list(type?, includeArchived?)`, `create(input)`, `update(id, patch)`, `archive(id)`, `reorder(ids)`
    - `budgets`: `listForMonth(yearMonth)`, `setBudget(input)`, `deleteBudget(id)`, `getMonthlyAnalytics(yearMonth)`
    - `recurring`: `list()`, `create(input)`, `update(id, patch)`, `pause(id, paused)`, `delete(id)`, `materializeDue(asOfDateIso?)`, `postNow(id, dateIso?)`, `skipNext(id)`
    - `settings`: `getAll()`, `setDefaultCurrency(code)`, `setTheme(theme)`, `setAiProfile(profile)`, `setWhisperEnabled(enabled)`
    - `portability`: `exportCsv(filters?)`, `exportJsonBackup()`, `validateBackup(jsonString)`, `restoreJsonBackup(jsonString)`
    - `deepLink`: `parseCaptureUrl(url: string)` (`shouldbefree://capture?mode=voice|text`)
    - `widget`: `getWidgetSnapshot(asOfDateIso?)`

### 4. SQLite Schema & Invariants (Canonical Reference)

- Integer minor units (`*_minor INTEGER`), default `INR` (exponent 2, paise: ₹120.50 = `12050`; zero-decimal currencies like `JPY` use exponent 0).
- Dual timestamps: `occurred_at` (ISO-8601 UTC) + `occurred_date` (`YYYY-MM-DD` local calendar day).
- 8 tables: `schema_migrations`, `app_settings`, `accounts`, `categories`, `recurring_rules`, `transactions`, `budgets`, `model_registry`.
- Enforced DB `CHECK` constraints:
  - `amount_minor > 0`, `base_amount_minor > 0`, `exchange_rate > 0`, `limit_minor > 0`.
  - Transfers MUST have `to_account_id IS NOT NULL AND to_account_id != account_id`; expenses/income MUST have `to_account_id IS NULL AND category_id IS NOT NULL`.
  - `UNIQUE(recurring_rule_id, recurring_occurrence_date) WHERE recurring_rule_id IS NOT NULL`.
  - `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`.
