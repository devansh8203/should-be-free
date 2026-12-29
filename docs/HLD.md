# High-Level Design (HLD) — Should-Be-Free Expense Tracker & On-Device Action Engine

**Version:** 1.0 (v1 Beta Architecture)  
**Repository:** `should-be-free` (`@should-be-free/local-action-engine` + `@should-be-free/expense-tracker`)  
**Platforms:** iOS (`>= 16.4`, Tier 0 Apple Foundation Models on iOS 26+) & Android (`minSdk 24`, `arm64-v8a`)  
**Status:** Authoritative System Architecture

---

## 1. Executive Summary & Product Vision

### 1.1 The "Should Be Free" Manifesto & Problem Statement

Modern natural-language expense trackers (such as Moneko) deliver a genuinely joyful user experience: tap a microphone, say *"Paid 120 for chai and 350 for lunch via UPI"*, glance at a clean confirmation card, and save in under two seconds. Yet almost every app in this category locks natural-language capture behind a recurring cloud subscription because parsing runs on remote LLM and speech APIs. That model creates two compounding problems for personal finance users:

1. **Ongoing rent for basic utility:** Logging one's own expenses should not require paying a perpetual monthly API subscription.
2. **Unnecessary privacy exposure:** Every meal, medical bill, salary credit, and habit is transmitted to third-party servers.

**Should-Be-Free** solves both problems by moving the entire `Audio / Plain-English Text → Structured Financial Action` pipeline natively onto the user's iPhone or Android device with **zero cloud APIs, zero accounts, zero analytics/telemetry, and 100% airplane-mode operability** after an optional one-time model download.

### 1.2 Product Design Pillars

1. **Capture-First Calm UX (Moneko-Inspired):** Open the app straight to a calm, warm off-white/slate canvas with a pinned thumb-zone Voice/Text Capture Dock. No mandatory multi-field form—users speak or type naturally, review a compact Confirm-and-Save card with inline tappable chips, and commit with one tap (backed by a 5-second Undo toast).
2. **Local-First 3-Tier Resilience:** The app works out of the box at `<10 ms` latency even before any AI weights are downloaded (via a 6-stage deterministic Tier 2 parser), automatically upgrades to zero-download Apple Foundation Models on eligible iPhones (Tier 0), and runs quantized `llama.cpp` models with GBNF grammar-constrained JSON decoding universally across iOS and Android (Tier 1).
3. **India-First, Globally Portable Defaults:** Ships with INR (`₹`), `en-IN` Indian number grouping (`1,23,456.78`), UPI as the default wallet alongside Cash/Bank/Credit Card/Savings, and 16 India-aware categories recognizing Swiggy, Zomato, Zepto, Blinkit, Uber, Ola, Rapido, chai, kirana, auto, and Hinglish shorthand (`k`, `lakh`, `cr`)—while supporting 1-tap switching to any major global currency and per-transaction multi-currency tagging.
4. **Decoupled, Reusable Open-Source AI Engine:** The on-device voice/text-to-action pipeline lives in a standalone, domain-agnostic workspace package (`@should-be-free/local-action-engine`) with **zero UI and zero SQLite dependencies**, strictly enforced via ESLint so future *Should-Be-Free* apps can reuse both the engine and downloaded model weights.

### 1.3 Scope Boundary (v1 In-Scope vs. v2 Deferred)

| Dimension | v1 Beta (In-Scope) | v2 Roadmap (Deferred, Architecturally Prepared) |
|---|---|---|
| **Natural-Language Capture** | One-tap/hold voice or plain-English text; single & multi-item sentences; expenses, income, transfers, ATM withdrawals; NL edit & delete of recent entries; relative & `DD/MM` dates | Conversational analytics Q&A (`query_transactions` tool—e.g., *"How much did I spend on Swiggy last month?"*) |
| **Ledger & Budgets** | Customizable categories (16 seeded), multi-account wallets (5 seeded) with live balances & Net Worth, default currency + multi-currency tagging, idempotent recurring schedules, instant search & multi-facet filters, monthly category & overall budgets with SVG Donut & Trend charts | Bank SMS / email auto-ingestion, receipt OCR camera capture, multi-user split expenses |
| **Data Ownership & Offline** | 100% on-device WAL SQLite, zero accounts, zero telemetry, RFC-4180 CSV export, checksummed atomic JSON backup & validated restore | Optional user-owned encrypted cloud sync (iCloud / Google Drive / WebDAV) |
| **Surfaces & Distribution** | `shouldbefree://capture?mode=voice\|text` deep links, Home Screen Quick Actions / Shortcuts, `WidgetSnapshot` payload contract, signed Android `arm64-v8a` beta APK, iOS prebuild + EAS/Xcode distribution | Native interactive WidgetKit / Android Glance AppWidgets consuming `WidgetSnapshot`; cross-app weight sharing via iOS App Groups / Android `FileProvider` |

---

## 2. System Context & Privacy Boundary

### 2.1 System Context Diagram

```mermaid
flowchart TB
    User["User (Voice / Plain English Text / Tap)"]

    subgraph Device["100% On-Device Offline Boundary (iPhone / Android Phone)"]
        direction TB
        UI["Capture-First Mobile UI\n(Expo SDK 58 / RN 0.88.2 / Hermes V1)"]
        DeepLink["OS Surfaces\n(Deep Links, Quick Actions, Widgets)"]
        Controller["AppController Headless Facade\n(Domain Engines + Backup/Restore)"]
        SQLite[("Local SQLite DB\n(expo-sqlite WAL, 8 Tables)")]

        subgraph Engine["@should-be-free/local-action-engine (Zero UI / Zero DB)"]
            STT["Speech Coordinator\n(OS Offline STT -> whisper.rn)"]
            T0["Tier 0: Apple Foundation Models\n(iOS 26+, privateCloudCompute=false)"]
            T1["Tier 1: llama.rn + GBNF Grammar\n(Metal / OpenCL / Hexagon / CPU)"]
            T2["Tier 2: Deterministic Plugin\n(<10 ms Zero-LLM Fallback)"]
        end

        Weights[("Local Model Storage\n(GGUF & GGML Weights,\nNo-Cloud-Backup Dir)")]
    end

    subgraph ExplicitOptIn["Explicit User-Triggered Network Only (Airplane Mode Safe After Setup)"]
        HF["HuggingFace Model Hub\n(One-Time GGUF / GGML Download\nSize + Magic Header + Optional SHA-256)"]
    end

    subgraph ExportSurface["User-Controlled Local Export"]
        Share["OS Share Sheet / Files\n(CSV Export & JSON Backup)"]
    end

    User --> UI
    User --> DeepLink
    DeepLink --> UI
    UI --> Controller
    UI --> STT
    STT --> T0
    T0 -. "Unavailable / Guardrail / 4.5s Timeout" .-> T1
    T1 -. "No Model / Low Battery / Error" .-> T2
    T1 --> Weights
    STT --> Weights
    Controller --> SQLite
    Controller --> Share
    Weights -. "Explicit User Download Only" .-> HF
```

### 2.2 Strict Offline & Zero-Telemetry Architecture

Every runtime capture, speech transcription, LLM inference, SQLite query, budget computation, and chart render executes inside the device sandbox with **zero outbound network requests**:

- **Zero accounts or auth servers:** Launching the app immediately initializes the local SQLite database and lands on the Capture Dock—no sign-up, onboarding paywall, or license check.
- **Zero telemetry or crash SDKs:** No Firebase, Segment, Mixpanel, Sentry, PostHog, or ad-attribution packages exist anywhere in the dependency tree.
- **Single structurally isolated network client:** The only outbound HTTPS capability in the entire application is `ModelDownloadService`, invoked strictly by an explicit user tap in `Settings → AI & Voice` to fetch verified GGUF/GGML binaries from pinned HuggingFace URLs (`https://huggingface.co/{repo}/resolve/main/{filename}`).
- **Strict on-device speech & Apple Intelligence flags:** `expo-speech-recognition` enforces `requiresOnDeviceRecognition: true`, and `@react-native-ai/apple` enforces `privateCloudCompute: false`. Neither API may silently route audio or financial text to cloud servers.

### 2.3 Security & Privacy Threat Model

| Asset / Trust Boundary | Threat Vector | Concrete Architectural Mitigation |
|---|---|---|
| **Personal Financial Ledger** (amounts, merchants, raw voice transcripts) | Accidental cloud exfiltration via analytics, crash reporters, or cloud LLM/STT APIs | Zero analytics SDKs, zero backend servers, zero login. Network calls are structurally restricted to `ModelDownloadService` on explicit user tap. |
| **Apple Foundation Models (Tier 0)** | Silent routing of financial prompts to Apple Private Cloud Compute (PCC) | `@react-native-ai/apple@0.13.0` configured with `privateCloudCompute: false`; strictly on-device Apple Silicon Neural Engine execution. |
| **OS Speech-to-Text** | Silent fallback to Apple/Google cloud speech servers when offline pack is missing | `expo-speech-recognition@^58.2.0` sets `requiresOnDeviceRecognition: true` and Android `EXTRA_PREFER_OFFLINE = true`. Missing offline packs trigger local `whisper.rn` fallback instead of cloud STT. |
| **Downloaded GGUF / GGML Weights** | Tampered or truncated binary weights causing native C++ crashes | HTTPS-only downloads to `.part` temporary files; mandatory **magic header verification** (`0x47 0x47 0x55 0x46` `"GGUF"` or `0x67 0x67 0x6D 0x6C` `"ggml"`), file-size tolerance check, optional streaming SHA-256 verification, and atomic rename only after passing all checks. |
| **Cloud Device Backups (iCloud / Google Auto Backup)** | 533 MB–1.28 GB model weights inflating iCloud quota or syncing model cache | Model weights are stored in a cache/no-backup app directory (`NSURLIsExcludedFromBackupKey` on iOS). The financial SQLite DB stays strictly in the private app sandbox; user initiates explicit CSV/JSON exports. |
| **JSON Backup Restore** | Malformed or malicious JSON corrupting ledger data or violating invariants | Strict Zod v4 schema validation + SHA-256 payload checksum verification + user preview before executing a single atomic SQLite `withTransactionAsync` replace (automatic rollback on any FK or `CHECK` error). |
| **Android Release Minification (R8)** | Stripping JNI bridge classes in `llama.rn` or `whisper.rn` causing release crash | Mandatory ProGuard keep rules injected via `expo-build-properties`: `-keep class com.rnllama.** { *; }` and `-keep class com.rnwhisper.** { *; }`. |
| **CSV Formula Injection** | Malicious merchant/note strings (`=CMD(...)`) executing in Excel/Sheets on export | RFC-4180 CSV exporter prefixes leading `=`, `+`, `-`, `@` on string columns (`merchant`, `note`, `raw_input`) with a single quote `'`. |

---

## 3. Monorepo & Component Architecture

### 3.1 Workspace Topology & Hard Dependency Boundary

The repository uses `npm` workspaces (`Node v22+`, `TypeScript ~6.0.3`, flat ESLint 9) with a strict one-way dependency boundary: `apps/expense-tracker` depends on `@should-be-free/local-action-engine`, whereas `packages/local-action-engine` is forbidden by three independent ESLint rules (`no-restricted-imports`, `no-restricted-syntax` covering `require()` / `require.resolve()` / `.require()`, dynamic `import()`, `TSImportType`, `import = require()`, template literals, type assertions, and conditional expressions, and `import/no-restricted-paths`) from ever importing `apps/`, `@should-be-free/expense-tracker`, `react`, `react-dom`, `react-native` / `react-native-*`, `lucide-react-native`, Expo UI/app packages (`expo`, `expo-router`, `expo-status-bar`, `expo-haptics`, `expo-splash-screen`, `expo-system-ui`, `expo-font`, `expo-linking`, `expo-sharing`, `expo-document-picker`, `expo-constants`, `expo-dev-client`), `zustand`, or SQLite drivers (`expo-sqlite`, `node:sqlite`, `better-sqlite3`, `sqlite3`).

```mermaid
flowchart LR
    subgraph EnginePkg["packages/local-action-engine\n(@should-be-free/local-action-engine)"]
        Types["types.ts\n(ActionRegistry, ToolDefinition,\nLLMProvider, SpeechAdapter)"]
        GBNF["gbnf/\n(JsonSchemaToGbnfCompiler)"]
        Val["validation/\n(Zod v4 + JSON Normalizer)"]
        NLP["nlp/\n(Spoken Numbers, Relative Dates,\nCurrency, Clause Splitter)"]
        Models["models/\n(HF Catalog + RAM Profiler)"]
        Speech["speech/\n(SpeechCoordinator)"]
        Providers["providers/\n(AppleFM, LlamaRn,\nOS STT, Whisper Adapters)"]
        Orch["engine.ts\n(LocalActionEngine 3-Tier Router)"]

        Orch --> Types
        Orch --> GBNF
        Orch --> Val
        Orch --> Speech
        Orch --> Providers
        Providers --> Models
    end

    subgraph AppPkg["apps/expense-tracker\n(@should-be-free/expense-tracker)"]
        Domain["src/domain/\n(Expense ActionRegistry,\nExpenseTier2Parser, Recurring,\nBudgets, Minor-Unit Math)"]
        DB["src/db/\n(DatabaseDriver: expo-sqlite\n& node:sqlite, Migrations, Repos)"]
        Services["src/services/\n(AppController, CSV/JSON,\nModelDownloadService)"]
        AIWire["src/ai/\n(Native Expo Providers)"]
        State["src/state/\n(Zustand Stores)"]
        Screens["app/ & src/components/\n(Expo Router 4 Tabs,\nCaptureDock, SVG Charts)"]

        Screens --> State
        State --> Services
        Services --> DB
        Services --> Domain
        Services --> AIWire
        Domain --> Types
        Domain --> NLP
        AIWire --> Orch
        AIWire --> Providers
    end

    subgraph E2E["tests/e2e/ (Opaque-Box Suites)"]
        Tests["Tiers 1-5 Tests\n(node:sqlite + AppController)"]
        Tests --> Services
        Tests --> DB
    end

    EnginePkg -. "FORBIDDEN BY ESLINT:\nZero Imports from apps/*" .-> AppPkg
```

### 3.2 Reusable Engine Package (`@should-be-free/local-action-engine`)

- **Purpose:** Domain-agnostic SDK converting voice or plain-English text into schema-validated `ActionProposal[]` given any `ActionRegistry` + `DomainRuntimeContext`.
- **Zero-build workspace resolution:** Exports `./src/index.ts` directly so Metro (Expo SDK 58), `tsc --noEmit`, `ts-jest`, and `jest-expo` resolve edits instantaneously without a separate build pipeline.
- **Internal modules:**
  - `src/types.ts`: Canonical contract interfaces for schemas, registries, tiers, providers, speech adapters, model catalog, and engine lifecycle.
  - `src/gbnf/`: Pure-TS `JsonSchemaToGbnfCompiler` translating arbitrary JSON Schema subsets into valid `llama.cpp` GBNF grammars with bounded repetition `{m,n}`, ISO date rules, and `$ref` cycle detection.
  - `src/validation/`: Zod v4 output validator and JSON normalizer/repair layer enforcing strict tool-argument compliance regardless of which tier generated the output.
  - `src/nlp/`: Reusable, domain-agnostic NLP primitives (spoken-number expansion, relative & `DD/MM` date parsing, currency/shorthand extraction, and guarded clause splitting).
  - `src/models/`: Verified HuggingFace GGUF/GGML model catalog (`MODEL_CATALOG`), RAM `DeviceProfiler` (`recommendDeviceProfile`), and `ModelManager` contracts.
  - `src/speech/` & `src/providers/`: `SpeechCoordinator` cascade and thin adapter wrappers for Apple FM, `llama.rn`, OS STT, and `whisper.rn`.
  - `src/engine.ts`: `LocalActionEngine` 3-tier orchestrator with timeout guards, low-battery gating, and zero-telemetry `TierAttemptTrace` diagnostics.

### 3.3 Mobile Application (`@should-be-free/expense-tracker`)

- **Expo SDK 58 Foundation:** `expo@~58.1.5`, `react@19.3.0`, `react-native@0.88.2` (New Architecture + Hermes V1 unconditionally enabled), `expo-router@~58.1.2` with typed routes, `expo-sqlite@~58.0.20`, `zustand@^5.1.1`, `react-native-svg@15.16.0`, and `lucide-react-native@^1.96.0`.
- **Clean Layered Internals:**
  - `src/db/`: `DatabaseDriver` abstraction, 8-table schema & transactional `PRAGMA user_version` migrations, India-first seeders, and repositories.
  - `src/domain/`: Expense-domain `ActionRegistry` (`log_transactions`, `edit_transaction`, `delete_transaction`), `<10 ms` `ExpenseTier2Parser`, integer minor-unit & multi-currency math, idempotent recurring scheduler, and monthly budget/analytics calculators.
  - `src/services/`: `AppController` headless facade, RFC-4180 CSV & checksummed JSON backup/restore service, and `ModelDownloadService`.
  - `src/ai/`: Concrete native Expo bindings wiring `expo-speech-recognition`, `expo-audio` + `whisper.rn`, `@react-native-ai/apple`, and `llama.rn` into `@should-be-free/local-action-engine`.
  - `src/state/`, `src/theme/`, `src/components/`, `app/`: Zustand stores, Moneko-inspired light/dark visual system, capture/review/chart components, and Expo Router screens.

### 3.4 Headless Testability Boundary (`DatabaseDriver` & `AppController`)

To guarantee authentic, deterministic verification of SQLite `CHECK` constraints, partial unique indexes, WAL transactions, recurring idempotency, budgets, backup/restore, and natural-language parsing in Node without requiring an iOS Simulator or Android Emulator:

- **`DatabaseDriver`** provides a minimal async SQLite interface implemented by both `createExpoSqliteDriver` (mobile production via `expo-sqlite`) and `createNodeSqliteDriver` (testing via Node 22 built-in `node:sqlite` `DatabaseSync`—genuine SQLite engine).
- **`AppController`** (`createAppController({ driver, engineConfig?, nowProvider? })`) exposes every end-user workflow headlessly (`initialize`, `captureText`, `commitDrafts`, `applyEditProposal`, `applyDeleteProposal`, `undoLastCommit`, `transactions`, `accounts`, `categories`, `budgets`, `recurring`, `settings`, `portability`, `deepLink`, `widget`), enabling both fast unit/integration tests and independent opaque-box E2E tests (`tests/e2e/`).

---

## 4. Hybrid 3-Tier On-Device AI & Speech Pipeline

### 4.1 Speech Cascade Architecture

Voice capture never touches cloud STT servers. `SpeechCoordinator` runs a deterministic two-stage offline cascade:

1. **Primary — OS Offline STT (`expo-speech-recognition@^58.2.0`):**
   - Configured with `requiresOnDeviceRecognition: true`, default locale `en-IN` (with automatic `en-US` fallback if `en-IN` offline pack is absent), `iosTaskHint: 'confirmation'`, Android `EXTRA_LANGUAGE_MODEL: 'web_search'`, and `androidSpeechServicePackages: ['com.google.android.googlequicksearchbox', 'com.google.android.as']`.
   - Passes domain `contextualStrings` dynamically assembled from the user's active accounts, category keywords, and Indian merchant names (`Swiggy`, `Zomato`, `Zepto`, `Blinkit`, `UPI`, `GPay`, `PhonePe`, `Paytm`, `chai`, `kirana`, `auto`) to dramatically improve recognition accuracy.
   - Streams live `onPartialResult` transcripts and `onVolumeChange` amplitude into the `CaptureDock` waveform.
2. **Fallback — Local Whisper (`whisper.rn@0.7.4` + `expo-audio@~58.0.12`):**
   - Triggered automatically whenever OS offline STT is unavailable, unsupported for the active locale, or returns an offline/network error (or when the user explicitly toggles Whisper in Settings).
   - Captures 16 kHz mono WAV audio via `expo-audio`, then transcribes locally using `ggml-tiny.en-q5_1.bin` (32.2 MB default) or `ggml-tiny.en.bin` (77.7 MB Hexagon-NPU-eligible alternative) with `audioCtx: 'auto'` (avoiding fixed 30-second padding for crisp 2–8s expense utterances).
   - If neither OS offline STT nor a downloaded Whisper binary is available, the UI never crashes—it smoothly switches the dock to text input and offers a 1-tap prompt to download Whisper (`32.2 MB`).

### 4.2 3-Tier Action Inference Cascade

```mermaid
flowchart TD
    Input{"Capture Mode"}
    Input -- "Voice (Tap / Hold Mic)" --> OSCheck{"OS Offline STT Available?\n(expo-speech-recognition\nrequiresOnDeviceRecognition=true)"}
    Input -- "Plain English Text" --> Transcript

    OSCheck -- "Yes (en-IN / en-US installed)" --> OSSTT["Run OS Offline STT\n+ Domain contextualStrings"]
    OSCheck -- "No / Offline Error" --> WhisperCheck{"Whisper GGML Downloaded?"}
    OSSTT -- "Success" --> Transcript["Normalized Transcript"]
    OSSTT -- "Error (network/lang-not-supported)" --> WhisperCheck

    WhisperCheck -- "Yes" --> Whisper["Record 16 kHz Mono WAV (expo-audio)\n-> whisper.rn transcribe(audioCtx='auto')"]
    WhisperCheck -- "No" --> PromptText["Graceful Prompt:\nSwitch to Text or Download Whisper (32.2 MB)"]
    Whisper --> Transcript

    Transcript --> T0Check{"Tier 0 Eligible?\n(iOS 26+, Apple Intelligence On,\nModel Ready, Enabled)"}
    T0Check -- "Yes" --> T0Run["@react-native-ai/apple\nprivateCloudCompute=false\n4.5s Timeout"]
    T0Check -- "No" --> T1Check

    T0Run -- "Valid Schema JSON" --> Validate["Zod v4 Schema Validation\n& ActionProposal Normalization"]
    T0Run -- "Guardrail / Refusal / Locale /\nTimeout / Error (Silent)" --> T1Check{"Tier 1 Eligible?\n(GGUF Ready, Battery >= 15%,\nProfile != Rule-Only)"}

    T1Check -- "Yes" --> T1Run["llama.rn@0.13.1\nclearCache(true), enable_thinking=false,\nstate_cache_budget_mb=0,\nCompiled GBNF Grammar, 8s Timeout"]
    T1Check -- "No" --> T2Run

    T1Run -- "Valid Schema JSON" --> Validate
    T1Run -- "OOM / Timeout / Error" --> T2Run["Tier 2: ExpenseTier2Parser\n6-Stage Deterministic Rules (<10 ms)"]

    T2Run --> Validate
    Validate --> Confirm["Confirm-and-Save Editable Card\n(Inline Chips + Tier Badge + Latency Trace)"]
```

### 4.3 Tier 0: Apple Foundation Models (`@react-native-ai/apple@0.13.0`)

- **Role:** Zero-download, zero-app-RAM-footprint structured action inference on Apple Intelligence-capable iPhones (iOS 26+ / A17 Pro+).
- **Offline Lock:** Configured with `privateCloudCompute: false`; never routes prompts off-device.
- **Resilience Guarantees:**
  - Enforces a strict **`4500 ms` JS timeout** to protect against Apple Guided Generation stalls (FB25591600).
  - Handles both iOS 26 `GenerationError` and iOS 27 `LanguageModelError` error taxonomies (`guardrail_violation`, `refusal`, `unsupported_locale`, `model_not_ready`, `assets_unavailable`, `context_exceeded`, `rate_limited`).
  - Everyday expense words like *"wine"*, *"beer"*, *"painkillers"*, *"tax penalty"*, or Hinglish phrasing can trigger Apple's conservative safety guardrails or locale checks—any such error triggers a **completely silent cascade** to Tier 1 or Tier 2 with zero disruptive alert dialogs.

### 4.4 Tier 1: `llama.rn@0.13.1` + Compiled GBNF Grammar

- **Role:** Universal, 100% offline structured-output LLM across both iOS and Android using `llama.cpp` with Metal / OpenCL / Hexagon / ARM NEON acceleration.
- **Grammar-Constrained Decoding:** `JsonSchemaToGbnfCompiler` compiles `ActionRegistry` into a strict GBNF grammar passed directly to `llama.rn`'s sampler, guaranteeing 98–100% syntactically valid JSON matching registered tools, enums, positive amounts, and `YYYY-MM-DD` dates.
- **Mandatory Stability Invariants (Empirically Verified):**
  - `enable_thinking: false` (prevents Qwen3 / Qwen3.5 models from emitting chain-of-thought `<think>` tokens that violate the JSON grammar).
  - `state_cache_budget_mb: 0` (mandatory for Qwen3.5 hybrid DeltaNet recurrent layers; non-zero budgets crash `llama.rn@0.13.1` after structured completions).
  - `await context.clearCache(true)` before every single utterance (ensures stateless, leak-free completions).
  - `n_ctx: 2048`, `cache_type_k: 'q8_0'`, `cache_type_v: 'q8_0'`, `use_mmap: true`, `use_mlock: false`, and an **`8000 ms` timeout** guard.

### 4.5 Tier 2: Instant `<10 ms` Deterministic Parser Plugin

- **Role:** Zero-download, zero-RAM, `<10 ms` baseline parser that guarantees instant first-launch usability, low-battery continuity, and fail-safe fallback whenever Tier 0 and Tier 1 are unavailable or fail.
- **Architecture:** Implemented as `ExpenseTier2Parser implements Tier2FallbackPlugin` inside `apps/expense-tracker/src/domain/`, reusing pure-TS NLP primitives from `packages/local-action-engine/src/nlp/`.
- **Capabilities:** Handles single & multi-item clauses with merge-back protection (*"Paid 250 for chai and samosa"* → 1 item; *"Paid 120 for chai and 350 for lunch via UPI"* → 2 items), `"got"` income/expense disambiguation, date-before-amount span stripping, Indian English/Hinglish shorthand (`₹`, `Rs`, `k`, `lakh`, `cr`, `kal`, `parso`, `DD/MM`), transfers/ATM withdrawals, and natural-language edit/delete commands.

### 4.6 End-to-End Capture-to-Save Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant Dock as CaptureDock (Home / DeepLink)
    participant STT as SpeechCoordinator
    participant Eng as LocalActionEngine
    participant T01 as Tier 0 / Tier 1 Provider
    participant T2 as ExpenseTier2Parser (Tier 2)
    participant Ctrl as AppController
    participant DB as SQLite (WAL)
    participant Toast as UndoToast & WidgetSnapshot

    U->>Dock: Tap/Hold Mic & say "Paid 120 for chai and 350 for lunch via UPI"
    Dock->>Dock: Haptic impact + live amplitude waveform
    Dock->>STT: start({ locale: "en-IN", contextualStrings, preferOffline: true })
    STT-->>Dock: onPartialResult("Paid 120 for chai...")
    U->>Dock: Release / Tap Stop (or silence timeout)
    Dock->>STT: stop()
    STT-->>Dock: { transcript, provider, durationMs }

    Dock->>Eng: parseText(transcript, DomainRuntimeContext)
    alt Tier 0 or Tier 1 Ready
        Eng->>T01: generate({ systemPrompt, userPrompt, jsonSchema, gbnfGrammar })
        alt Succeeded & Schema Valid
            T01-->>Eng: { ok: true, rawText: JSON, latencyMs }
        else Guardrail / Refusal / Timeout / Unavailable
            T01-->>Eng: { ok: false, errorCode }
            Eng->>T2: parse(transcript, context, registry)
            T2-->>Eng: ActionProposal[] (<10 ms)
        end
    else Rule-Only / No Model / Low Battery
        Eng->>T2: parse(transcript, context, registry)
        T2-->>Eng: ActionProposal[] (<10 ms)
    end

    Eng-->>Dock: EngineParseResult { proposals, tierUsed, totalLatencyMs, trace }
    Dock->>U: Slide up ConfirmSaveSheet (2 rows, Running Total ₹470, UPI, Today)
    opt Inline Tweak
        U->>Dock: Tap Category / Account / Amount chip
    end
    U->>Dock: Tap "Save All (2)"
    Dock->>Ctrl: commitDrafts(drafts)
    Ctrl->>DB: BEGIN TRANSACTION -> INSERT 2 rows (minor units) -> COMMIT
    DB-->>Ctrl: Committed IDs + undoToken
    Ctrl->>Toast: Refresh live balances, budgets & WidgetSnapshot
    Toast-->>U: Show 5-second Undo toast ("Saved 2 expenses · ₹470 [Undo]")
```

---

## 5. Hardware Acceleration, RAM Profiling & Thermal/Battery Management

### 5.1 Device RAM Profile Tiers & Model Recommendations

`recommendDeviceProfile(totalRamBytes)` inspects physical RAM (via `expo-device`) to recommend a safe profile that never triggers OS OOM/jetsam termination:

| Total Device RAM | `DeviceProfileTier` | Default Tier 1 LLM | Weight Size | Est. Peak RAM (`n_ctx=2048`, `q8_0` KV) | Default Whisper Fallback |
|---|---|---|---|---|---|
| `< 3.5 GB` (or unknown) | `tier2_only` | None (Tier 2 `<10 ms` default; optional `FunctionGemma-270M` 253 MB / `Qwen3-0.6B` 397 MB with warning) | 0 MB | `< 50 MB` | `ggml-tiny.en-q5_1.bin` (32.2 MB) |
| `3.5 GB – 5.4 GB` (4 GB phones) | `light` | **`Qwen3.5-0.8B-Q4_K_M.gguf`** (alts: `Qwen3-0.6B` 397 MB, `FunctionGemma-270M` 253 MB) | 533 MB | ~750–950 MB | `ggml-tiny.en-q5_1.bin` (32.2 MB) |
| `>= 5.5 GB` (6 GB+ phones) | `smart` | **`Qwen3.5-2B-Q4_K_M.gguf`** (alts: `Qwen3-1.7B` 1.11 GB, `Qwen2.5-1.5B` 1.12 GB) | 1.28 GB | ~1.65–1.95 GB | `ggml-tiny.en.bin` (77.7 MB) |

### 5.2 Hardware Acceleration Matrix

| Platform / SoC | Tier 0 (Apple FM) | Tier 1 (`llama.rn@0.13.1`) | Whisper (`whisper.rn@0.7.4`) | Critical Runtime Notes |
|---|---|---|---|---|
| **iOS 26+ (iPhone 15 Pro+ / A17 Pro+)** | **Active** (Apple Silicon ANE/GPU, 0 MB download) | **Metal GPU** (`n_gpu_layers: 99`, `use_mmap: true`, `use_mlock: false`) | **Metal GPU** (`useGpu: true`, `audioCtx: 'auto'`) | Requires `increased-memory-limit` & `extended-virtual-addressing` entitlements on `['development', 'preview', 'production']`. |
| **iOS 16.4–25 (Older iPhones)** | Unavailable (`os_unsupported`) | **Metal GPU** (`n_gpu_layers: 99`) | **Metal GPU** (`useGpu: true`, `audioCtx: 'auto'`) | Metal + `audioCtx: 'auto'` avoids Core ML's fixed 30s encoder overhead, running 3–5× faster on 2–8s expense utterances with zero extra download. |
| **Android — Qualcomm Snapdragon (Adreno 700+ / SM8450+)** | Unavailable | **OpenCL GPU** (`libOpenCL.so`) + optional **Hexagon NPU** (`devices: ['HTP0']`, `libcdsprpc.so`) | **Hexagon NPU** (`ggml-tiny.en.bin`) or **CPU NEON** (`q5_1`) | `enableOpenCLAndHexagon: true` in `app.config.ts`. `ggml-hexagon` falls back to CPU on `q5_0`/`q5_1` Whisper models. Auto-retries `n_gpu_layers: 0` if buggy OEM OpenCL driver throws. |
| **Android — Non-Qualcomm (Tensor, Exynos, MediaTek)** | Unavailable | **ARM64 Multi-ISA CPU** (NEON / dot-prod / i8mm, `n_gpu_layers: 0`, `n_threads: min(4, cores)`) | **ARM64 CPU NEON** | `llama.rn@0.13.1` excludes `ggml-vulkan`; CPU fallback is seamless with `libOpenCL.so` declared `android:required="false"`. |

### 5.3 Memory Lifecycle, iOS Entitlements & Low-Battery Policy

- **KV Cache Quantization & Memory Mapping:** `cache_type_k: 'q8_0'`, `cache_type_v: 'q8_0'` halves KV cache RAM; `use_mmap: true` + `use_mlock: false` lets the OS page read-only weights cleanly under memory pressure.
- **iOS Large-Memory Entitlements:** Configured on all profiles (`['development', 'preview', 'production']`) via `llama.rn` config plugin so iOS permits loading 1.28 GB `Qwen3.5-2B` weights without jetsam termination.
- **Background Idle Unload & Memory Warning Release:** `LlamaContext` and `WhisperContext` automatically call `release()` after **60 seconds in background** (`AppState === 'background'`) or immediately upon OS `memoryWarning`, then lazy-reload on the next capture.
- **Low-Battery Gate:** When device battery is `< 15%` (`lowBatteryThreshold: 0.15`), `LocalActionEngine` skips Tier 1 LLM inference and executes Tier 0 (if available) or Tier 2 (`<10 ms`), recording `{ tier: 'tier1_llama_rn', status: 'skipped', reason: 'low_battery' }` in `ExecutionTrace`.

---

## 6. Data Architecture & Portability Overview

### 6.1 Local-First SQLite Storage Principles

All financial records persist in a single on-device SQLite database (`should_be_free.db`) configured with `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;` across **8 tables** (`schema_migrations`, `app_settings`, `accounts`, `categories`, `recurring_rules`, `transactions`, `budgets`, `model_registry`) and **9 indexes**:

1. **Zero Floating-Point Financial Drift:** Every monetary value is stored as an integer in currency minor units (`amount_minor`, `base_amount_minor`, `initial_balance_minor`, `limit_minor`)—for example, `₹120.50` is stored as `12050` paise (exponent `2`), while zero-decimal currencies like `JPY` use exponent `0`.
2. **Dual Timestamps for Timezone-Proof Grouping:** Every transaction stores both `occurred_at` (ISO-8601 UTC instant) and `occurred_date` (`YYYY-MM-DD` local calendar day). Monthly budgets, daily trends, and ledger date headers group strictly by `occurred_date` so traveling across timezones never shifts an expense into the wrong day or month.
3. **Database-Enforced Accounting Invariants:** SQLite `CHECK` constraints forbid non-positive amounts (`amount_minor > 0`, `base_amount_minor > 0`, `exchange_rate > 0`, `limit_minor > 0`), forbid self-transfers (`to_account_id != account_id`), require transfers to carry a destination account, require expenses/income to carry a category and `to_account_id IS NULL`, and enforce `ON DELETE RESTRICT` on referenced accounts/categories (archived rather than hard-deleted).
4. **Full NL Provenance:** Each transaction preserves optional `raw_input`, `parse_tier` (`manual`, `tier0_apple_fm`, `tier1_llama_rn`, `tier2_deterministic`, `recurring`, `import`), and `parse_confidence` so users can inspect how an entry was parsed or audit parser accuracy.

### 6.2 Live Account Balances, Recurring Materialization & Deterministic Analytics

- **Derived Live Balances:** Account balances are computed via a single indexed SQLite aggregation over `initial_balance_minor` + inflows − outflows ± transfers—eliminating cached balance drift bugs completely.
- **Idempotent Recurring Materialization:** On app launch and foreground resume, due non-paused recurring rules are materialized inside a transaction using `INSERT OR IGNORE` protected by a partial unique index on `(recurring_rule_id, recurring_occurrence_date) WHERE recurring_rule_id IS NOT NULL`, with deterministic month-end clamping (e.g., Jan 31 → Feb 28/29 → Mar 31).
- **100% Deterministic Analytics & Budgets:** Monthly cashflow, category breakdowns, daily/weekly trends, and `'DEFAULT'` carry-forward monthly budget progress bars (Safe `<80%`, Warning `80–99%`, Over `>=100%`, plus daily safe-to-spend) are calculated deterministically from SQLite—never approximated by an LLM.

### 6.3 Data Portability

- **RFC-4180 CSV Export:** Exports all or currently filtered transactions as UTF-8 CSV with `\r\n` line endings, proper quote escaping, formula-injection neutralization, and human-readable category/account names via the OS Share Sheet.
- **Checksummed Atomic JSON Backup & Restore:** Exports a versioned JSON envelope (`backup_version: 1`, `schema_version`, `checksum_sha256`, and all 6 user tables) and restores via a 3-step protocol: Zod v4 schema + SHA-256 verification → preview counts → atomic `withTransactionAsync` replace with `PRAGMA foreign_key_check` and automatic rollback on failure.

---

## 7. Cross-Platform Mobile Surfaces & UX Architecture

### 7.1 Platform Targets & Expo SDK 58 Foundation

- **Runtime:** Expo SDK 58 (`expo@~58.1.5`), React `19.3.0`, React Native `0.88.2` (New Architecture + Hermes V1), TypeScript `~6.0.3`.
- **iOS Target:** `deploymentTarget: '16.4'`, `bundleIdentifier: 'com.shouldbefree.expensetracker'`, `supportsTablet: false`.
- **Android Target:** `package: 'com.shouldbefree.expensetracker'`, `minSdkVersion: 24`, `targetSdkVersion: 36`, `compileSdkVersion: 37`, Gradle `9.4.1`, `arm64-v8a` beta APK builds, R8 minification enabled with JNI ProGuard keep rules.

### 7.2 4-Tab Capture-First Information Architecture

1. **Home (`/`):** Calm monthly spend/income/budget summary strip, recent 5–7 transactions, pinned thumb-zone `CaptureDock` (tap or press-and-hold mic with live waveform + plain-English text input + manual `+` fallback), and slide-up `ConfirmSaveSheet` (inline tappable amount/category/account/date chips, multi-item running total, NL edit/delete diff preview).
2. **Ledger (`/ledger`):** Instant search across merchant, note, category, account, raw input, and amount; composable multi-facet filters (date range, type, categories, accounts, currency, amount range); filtered inflow/outflow/net totals strip; date-grouped chronological `SectionList`; tap any row for detail & full editing (`/transaction/[id]`).
3. **Budgets (`/budgets`):** Month switcher, Cashflow card (income, expense, net, savings rate), category & overall monthly budget progress bars with quick limit editor, and pure `react-native-svg` `DonutChart` (category breakdown) & `TrendBarChart` (daily/weekly spending).
4. **Settings (`/settings`):** Clean grouped hub leading to Accounts & Net Worth, Categories & NL Keywords, Recurring Schedules, AI & Voice (active tier badge, hardware profile, model downloader, Whisper toggle, Privacy Guarantee panel, Live Test Parser Sandbox), Widgets & Shortcuts, Preferences (currency, theme, haptics), and Backup & Export.

### 7.3 Deep Links, Quick Actions & Widget Snapshot Architecture

- **Custom URL Scheme (`shouldbefree://`):**
  - `shouldbefree://capture?mode=voice` opens `app/capture.tsx` and activates offline voice capture immediately.
  - `shouldbefree://capture?mode=text` opens `app/capture.tsx` with the text input focused immediately.
- **OS Surfaces:** Home Screen Quick Actions / Shortcuts and iOS Shortcuts / Android App Shortcuts route directly into `shouldbefree://capture?mode=voice|text`.
- **Deterministic `WidgetSnapshot` Contract:** `AppController.widget.getWidgetSnapshot(asOfDateIso?)` produces a compact JSON summary (`todaySpendMinor`, `monthSpendMinor`, `monthIncomeMinor`, `overallBudgetLimitMinor`, `overallBudgetPct`, plus quick-capture URIs) ready for consumption by Home Screen widgets and verified via the in-app `Settings → Widgets & Shortcuts` screen and deep-link tester.

### 7.4 Build & Distribution Pipeline

- **Local Android Beta APK:** Repeatable `scripts/build-android-apk.sh` runs `expo prebuild --platform android --clean` + `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` producing an installable signed release APK directly testable on physical Android phones.
- **iOS Prebuild & Distribution:** `npm run prebuild:ios` generates the native Xcode project (`ios/`) verified on Linux; `eas.json` defines `development`, `preview` (Android `arm64-v8a` APK + iOS `internal` Ad Hoc), and `production` (`app-bundle` + `autoIncrement`) profiles alongside GitHub Actions workflows (`.github/workflows/ci.yml`, `android-build.yml`, `ios-build.yml`).

---

## 8. Failure Modes & Graceful Degradation Matrix

| # | Failure Mode | Detection Mechanism | Automatic Mitigation / User Experience |
|---|---|---|---|
| 1 | **Airplane Mode / Zero Internet** | Always-offline design | 100% functional (voice via OS offline STT or Whisper, parsing via Tier 0/1/2, SQLite ledger, charts, CSV/JSON export). Only model download controls display an offline banner. |
| 2 | **OS Offline STT Language Pack Missing (`en-IN`)** | `getSupportedLocales()` / `error: 'language-not-supported'` or `'network'` | Auto-tries `en-US` if installed; otherwise silently routes to `whisper.rn` (if downloaded) or switches smoothly to text input with a 1-tap Whisper (`32.2 MB`) download prompt. |
| 3 | **Apple FM Guardrail False Positive / Refusal** (*"wine"*, *"painkillers"*, *"tax penalty"*) | `AppleFMGenerateResult.ok === false` (`guardrail_violation` / `refusal`) | Zero error dialog shown; silently cascades to Tier 1 (`llama.rn`) or Tier 2 (`<10 ms`); records reason in `ExecutionTrace`. |
| 4 | **Apple FM Unsupported Locale on Hinglish** | `unsupported_locale` runtime error | Silent cascade to Tier 1 (`Qwen3.5` supports 201 languages) or Tier 2 Indian/Hinglish parser. |
| 5 | **Apple FM Guided Generation Stall (FB25591600)** | `4500 ms` JS timeout wrapper | Aborts wait at 4.5s and cascades immediately to Tier 1/2 so capture stays snappy. |
| 6 | **Apple FM `.modelNotReady` (OS Downloading)** | Availability probe returns `model_not_ready` | Never blocks UI; cascades immediately to Tier 1/2 and re-probes on next foreground resume. |
| 7 | **Android OEM OpenCL Driver Crash** | `initLlama` throws with `n_gpu_layers > 0` | Single automatic retry with `n_gpu_layers: 0` (ARM64 CPU) and persists `gpu_disabled: 'true'` in `app_settings`. |
| 8 | **Qwen3 / Qwen3.5 Thinking Mode or DeltaNet State Corruption** | Enforced by provider invariants | Always passes `enable_thinking: false`, `state_cache_budget_mb: 0`, and executes `await context.clearCache(true)` before every utterance. |
| 9 | **Tier 1 OOM / Timeout (`>8000 ms`) / No Model Downloaded** | Catch / timeout / missing local model URI | Releases native context on OOM, falls back seamlessly to Tier 2 (`<10 ms`), preserving raw transcript so the user never loses an entry. |
| 10 | **Low Battery (`< 15%`)** | Battery threshold check before Tier 1 | Skips Tier 1 LLM to preserve battery; runs Tier 0 or Tier 2 (`<10 ms`). |
| 11 | **Interrupted or Corrupt Model Download** | Size mismatch, invalid `GGUF`/`ggml` magic header, or SHA-256 mismatch | Rejects `.part` file, retains resumable state on pause or cleans corrupt temp artifact, marks `corrupted`/`error`, keeps Tier 2 active. |
| 12 | **Concurrent Recurring Auto-Materialization** | App launch + foreground resume race | `UNIQUE(recurring_rule_id, recurring_occurrence_date) WHERE recurring_rule_id IS NOT NULL` + `INSERT OR IGNORE` inside transaction guarantees strict idempotency. |
| 13 | **Corrupt / Incompatible JSON Backup Restore** | Zod v4 validation or SHA-256 checksum mismatch | Aborts prior to opening write transaction; any mid-restore SQLite constraint error rolls back atomically, leaving existing ledger untouched. |

---

## 9. v2 Extensibility Roadmap

### 9.1 Natural-Language Q&A (`query_transactions` Zero-Engine-Change Plug-In)

Because `@should-be-free/local-action-engine` compiles arbitrary `ActionRegistry.tools[]` dynamically into both `llama.cpp` GBNF grammars (`compileSchemaToGbnf`) and Apple `DynamicGenerationSchema`, adding conversational Q&A in v2 requires **zero changes to `packages/local-action-engine`**:

1. The expense app registers a 4th `ToolDefinition` named `query_transactions` with parameters `{ metric: 'sum'|'count'|'list'|'top_categories', dateRange?: { start, end }, filters?: { category?, account?, type?, merchant? } }`.
2. The engine emits a structured `query_transactions` proposal from utterances like *"How much did I spend on Swiggy last month?"*.
3. The app executes the query deterministically against SQLite (zero LLM arithmetic hallucination) and renders an inline insight card.

### 9.2 Cross-App On-Device Model Weight Sharing

Future *Should-Be-Free* local-AI apps (Habit Tracker, Workout Logger, Quick Notes) simply import `@should-be-free/local-action-engine` and provide their own `ActionRegistry` + `Tier2FallbackPlugin`:

- **iOS:** Apps signed under the same Apple Developer Team ID can store and read a single downloaded `Qwen3.5-2B-Q4_K_M.gguf` (1.28 GB) inside a shared App Group container (`group.dev.shouldbefree.sharedmodels`).
- **Android:** Companion apps signed with the same release keystore can read weights via a permission-scoped `ContentProvider` / `FileProvider` URI so users never store duplicate multi-hundred-megabyte GGUF models on their phone.

---

## 10. Requirements Traceability Matrix

| Requirement (`ORIGINAL_REQUEST.md`) | Feature IDs (`PROJECT.md`) | Architectural Components | Verification Gate |
|---|---|---|---|
| Free, native iOS & Android offline app (no cloud subscription) | F1, F19 | Expo SDK 58 (`apps/expense-tracker`), `app.config.ts`, `eas.json`, `scripts/build-android-apk.sh`, GitHub Actions | `npm run typecheck`, `npm run lint`, Android APK build, iOS prebuild |
| Full HLD + LLD documentation | F2 | `docs/HLD.md`, `docs/LLD.md` | Architecture & contract review against `PROJECT.md` |
| Decoupled, reusable AI engine package independent of expense UI | F3 | `packages/local-action-engine` (`@should-be-free/local-action-engine`), 3-layer ESLint boundary | ESLint boundary probes, engine unit tests, v2 4-tool compilation test |
| Best native on-device models (Apple FM Tier 0 + `llama.rn` GBNF Tier 1 + `<10 ms` Tier 2 + offline OS STT / `whisper.rn`) | F4, F5, F6, F8, F17 | `JsonSchemaToGbnfCompiler`, `LocalActionEngine`, `SpeechCoordinator`, `MODEL_CATALOG`, `ExpenseTier2Parser`, `app/settings/ai.tsx` | Engine unit tests, 50+ Indian-English/Hinglish parser tests, Live Test Parser Sandbox |
| One-tap voice/text capture (single & multi-item, expenses/income/transfers, relative dates) & fast Confirm-and-Save card | F8, F14, F18 | `CaptureDock`, `ConfirmSaveSheet`, `EditableChip`, `UndoToast`, `app/capture.tsx`, `shouldbefree://capture` | Component tests, AppController E2E tests |
| Customizable categories, multi-account wallets, default + multi-currency, recurring transactions, search/filter, monthly budgets & spending charts | F7, F9, F10, F11, F12, F15, F16 | 8-table SQLite schema & repos, `currency.ts`, `recurring.ts`, `budgets.ts`, `ledger.tsx`, `budgets.tsx`, `DonutChart`, `TrendBarChart`, settings CRUD screens | Real `node:sqlite` DB/domain tests, component tests, E2E Tiers 1–4 |
| 100% local SQLite, zero accounts, zero telemetry, CSV & JSON export/backup | F7, F13 | WAL SQLite (`DatabaseDriver`), `portability.ts` (RFC-4180 CSV + checksummed atomic JSON restore), `app/settings/backup.tsx` | Round-trip backup/restore & rollback tests, E2E Tiers 1–5 |
| Independent opaque-box E2E & adversarial hardening | F20 | `DatabaseDriver` (`node:sqlite`), `AppController`, `tests/e2e/` | 100% pass across E2E Tiers 1–4 + Tier 5 adversarial suite |
