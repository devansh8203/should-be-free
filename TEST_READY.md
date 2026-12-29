# E2E Test Suite Ready (`TEST_READY.md`)

> **Status:** `READY`
> **Track:** `F20` — Opaque-Box 4-Tier E2E Test Suite
> **Published By:** `e2e_orch_3` (after Iteration 2 Strict AND Gate **PASS** — 2 Reviewers `APPROVE`, 2 Challengers `PASS`, Forensic Auditor `CLEAN`)
> **Specification:** [`TEST_INFRA.md`](./TEST_INFRA.md), [`PROJECT.md`](./PROJECT.md), [`.agents/teamwork/ORIGINAL_REQUEST.md`](./.agents/teamwork/ORIGINAL_REQUEST.md)

---

## 1. Suite Inventory & Coverage Summary

- **Total Files in `tests/e2e/`:** **44** (`jest.config.js`, `tsconfig.json`, 4 helper modules in `tests/e2e/helpers/`, and **38** `.e2e.test.ts` files).
- **Total Unique Opaque-Box Tests:** **243** (`0` skips, `0` `.todo`, `0` `.only`, `0` internal runtime mocks, `0` empty `catch {}` blocks, `0` tautologies):
  - **Tier 1 (`tests/e2e/tier1/`):** **101** feature-coverage tests across **8** files (`>= 5` per feature `F1`–`F19`).
  - **Tier 2 (`tests/e2e/tier2/`):** **100** boundary, edge, error & negative tests across **8** files (`>= 5` per feature `F1`–`F19`).
  - **Tier 3 (`tests/e2e/tier3/`):** **30** cross-feature pairwise integration tests across **10** files (`T3-01`–`T3-30`).
  - **Tier 4 (`tests/e2e/tier4/`):** **12** real-world multi-step application scenarios across **12** files (`S4-01`–`S4-12`).
- **Real Runtime Mandate:** Tests execute directly against real SQLite (`createNodeSqliteDriver` via Node 22 built-in `node:sqlite`), `createAppController`, and `@should-be-free/local-action-engine` public exports. Only native mobile hardware boundaries (`LLMProvider`, `SpeechAdapter`) use deterministic contract-compliant test doubles.

---

## 2. Canonical Execution Commands (for Final Milestone M6)

```bash
# 1. Type-check E2E suite against workspace contracts (enforced via strict TS ~6.0.3)
npx tsc --noEmit -p tests/e2e/tsconfig.json

# 2. Discover all 38 E2E test files
npx jest --config tests/e2e/jest.config.js --listTests

# 3. Sequential Tier Gate (M6 Phase 1 — must pass 100% in order)
NODE_OPTIONS=--no-warnings=ExperimentalWarning npx jest --config tests/e2e/jest.config.js tests/e2e/tier1
NODE_OPTIONS=--no-warnings=ExperimentalWarning npx jest --config tests/e2e/jest.config.js tests/e2e/tier2
NODE_OPTIONS=--no-warnings=ExperimentalWarning npx jest --config tests/e2e/jest.config.js tests/e2e/tier3
NODE_OPTIONS=--no-warnings=ExperimentalWarning npx jest --config tests/e2e/jest.config.js tests/e2e/tier4

# 4. Full suite + open-handle leak verification
NODE_OPTIONS=--no-warnings=ExperimentalWarning npx jest --config tests/e2e/jest.config.js tests/e2e/tier1 tests/e2e/tier2 tests/e2e/tier3 tests/e2e/tier4 --detectOpenHandles

# 5. Tier 5 adversarial hardening tests (added during M6 Phase 2)
NODE_OPTIONS=--no-warnings=ExperimentalWarning npx jest --config tests/e2e/jest.config.js tests/e2e/tier5
```

---

## 3. Verification Gate Sign-Off (Iteration 2)

| Verifier | Role | Verdict | Report |
|---|---|---|---|
| `iter2_auditor` | Forensic Integrity Auditor | **`CLEAN`** | [`.agents/teamwork/e2e_orch_3/iter2_auditor/handoff.md`](./.agents/teamwork/e2e_orch_3/iter2_auditor/handoff.md) |
| `iter2_rev1` | Primary E2E Reviewer | **`APPROVE`** | [`.agents/teamwork/e2e_orch_3/iter2_rev1/handoff.md`](./.agents/teamwork/e2e_orch_3/iter2_rev1/handoff.md) |
| `iter2_rev2` | Secondary E2E Reviewer | **`APPROVE`** | [`.agents/teamwork/e2e_orch_3/iter2_rev2/handoff.md`](./.agents/teamwork/e2e_orch_3/iter2_rev2/handoff.md) |
| `iter2_chal1` | Adversarial Challenger 1 | **`PASS`** | [`.agents/teamwork/e2e_orch_3/iter2_chal1/handoff.md`](./.agents/teamwork/e2e_orch_3/iter2_chal1/handoff.md) |
| `iter2_chal2` | Adversarial Challenger 2 | **`PASS`** | [`.agents/teamwork/e2e_orch_3/iter2_chal2/handoff.md`](./.agents/teamwork/e2e_orch_3/iter2_chal2/handoff.md) |

### Key Verified Properties
- `npx --no-install tsc --noEmit -p tests/e2e/tsconfig.json`: Exit `0` (with `"isolatedModules"` removed so `ts-jest` enforces full diagnostics).
- `npx --no-install jest --config tests/e2e/jest.config.js --listTests`: Exit `0`, `38` test files (`tier1`: 8, `tier2`: 8, `tier3`: 10, `tier4`: 12).
- `T1-F01-01` pure-Node Jest smoke run: Exit `0` (`1 passed, 15 skipped, 16 total`, zero open handles).
- All Iteration 1 integrity violations (**V1–V4**), reviewer blockers, and challenger probes resolved and verified via isolated `--detectOpenHandles` probes in `/tmp`.
- Zero unauthorized mutations to concurrent M1-owned paths (`package.json`, `tsconfig.base.json`, `eslint.config.mjs`, `README.md`, `PROJECT.md`, `docs/**`, `packages/**`, `apps/**`, `scripts/**`, `.github/**`).
