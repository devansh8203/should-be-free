# should-be-free

Free, privacy-first, **100% offline** voice & text expense tracker powered by on-device AI — built as an Expo/React Native monorepo with a decoupled, reusable local AI action engine.

## Architecture

- **`packages/local-action-engine`** — Reusable, zero-telemetry, UI-independent TypeScript package (`Audio/Text → Schema-Validated JSON Actions`) with a 3-tier offline pipeline:
  1. **Tier 0:** Apple Foundation Models (zero-download on supported iPhones)
  2. **Tier 1:** `llama.rn` (`llama.cpp` Metal / OpenCL / Hexagon NPU) with GBNF grammar-constrained JSON
  3. **Tier 2:** Instant (<10 ms) deterministic rule/regex fallback parser
  - **Speech:** OS offline STT (`SpeechAnalyzer` / `SpeechRecognizer`) with automatic **`whisper.rn`** (`whisper-tiny.en`) offline fallback.
- **`apps/expense-tracker`** — Personal expense tracker (Expo SDK 58 / React Native 0.88, SQLite integer minor units, Indian `en-IN` INR defaults, multi-currency tagging, recurring rules, budgets, pure SVG charts, CSV/JSON backup & restore, deep-link quick capture `shouldbefree://capture?mode=voice|text`).

## Documentation

- [High-Level Design (HLD)](docs/HLD.md)
- [Low-Level Design (LLD)](docs/LLD.md)
- [Beta Testing & Install Guide (Android APK & iOS)](docs/BETA_TESTING.md)

## Quickstart & Setup

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run test:e2e
```

## Building Mobile Beta Builds

- **Android APK (`arm64-v8a`):** `./scripts/build-android-apk.sh release` (or via [Android Beta APK Build](.github/workflows/android-build.yml))
- **iOS Prebuild & Archive:** See [docs/BETA_TESTING.md](docs/BETA_TESTING.md) and [iOS Beta Build](.github/workflows/ios-build.yml)
- **CI:** [ci.yml](.github/workflows/ci.yml) runs `typecheck`, `lint`, unit/integration tests, and E2E tests on every push & PR.

## Privacy Guarantee

All transactions, budgets, voice transcription, and AI parsing stay on your device in SQLite. Zero accounts, zero analytics/telemetry, zero cloud APIs, and zero network calls after optional one-time model downloads.