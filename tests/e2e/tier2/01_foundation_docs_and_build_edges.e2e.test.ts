import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { REPO_ROOT, normalizeCaptureResult } from '../helpers/contractAdapters';
import {
  checkDocumentationCompleteness,
  checkEngineDecouplingBoundary,
  checkExpoAndBuildConfig,
  checkGitIgnoreHygiene,
  checkMarkdownFencesAndLinks,
  checkWorkflowAndScriptHygiene,
} from '../helpers/fsChecks';
import { createTestApp, withOfflineNetworkGuard } from '../helpers/harness';

describe('Tier 2 — F1: Monorepo & Expo Foundation Boundary & Negative Cases', () => {
  it('T2-F01-01: packages/local-action-engine/src has zero imports from apps/, React, Expo, or SQLite', () => {
    const report = checkEngineDecouplingBoundary();
    expect(report.filesScanned).toBeGreaterThan(0);
    expect(report.violations).toEqual([]);
  });

  it('T2-F01-02: packages/local-action-engine/package.json declares zero UI/Expo/SQLite runtime dependencies', () => {
    const report = checkEngineDecouplingBoundary();
    expect(report.packageJsonViolations).toEqual([]);
  });

  it('T2-F01-03: Expo app.config requests mic/speech permissions while excluding invasive SMS/Contacts/Location/Camera/AD_ID', () => {
    const report = checkExpoAndBuildConfig();
    expect(report.appConfigPath).not.toBeNull();
    expect(report.hasMicAndSpeechPermissions).toBe(true);
    expect(report.invasivePermissionsFound).toEqual([]);
  });

  it('T2-F01-04: zero outbound network calls occur during full offline AppController lifecycle', async () => {
    await withOfflineNetworkGuard(async (spy) => {
      const app = await createTestApp({ storage: 'memory' });
      const cap = normalizeCaptureResult(
        await app.controller.captureText(
          'Paid 120 for chai and 350 for lunch via UPI',
          '2026-03-18',
        ),
      );
      await app.controller.commitDrafts(cap.rawDrafts);
      await app.controller.budgets.getMonthlyAnalytics('2026-03');
      await app.controller.portability.exportJsonBackup();
      spy.assertZeroNetworkCalls();
    });
  });

  it('T2-F01-05: expo-build-properties preserves native AI/JNI symbols via non-empty ProGuard/R8 keep rules', () => {
    const report = checkExpoAndBuildConfig();
    expect(report.hasProGuardKeepRules).toBe(true);
    expect(report.appConfigSource).toMatch(/-keep\s+/i);
    expect(report.appConfigSource).toMatch(/llama|whisper|rn|jni|keepclassmembers/i);
  });
});

describe('Tier 2 — F2: Full HLD & LLD Documentation Edge & Integrity Checks', () => {
  it('T2-F02-01: docs/HLD.md and docs/LLD.md contain zero unfinished placeholder markers', () => {
    const { placeholderHits } = checkMarkdownFencesAndLinks([
      'docs/HLD.md',
      'docs/LLD.md',
    ]);
    expect(placeholderHits).toEqual([]);
  });

  it('T2-F02-02: docs/LLD.md documents all 8 canonical SQLite table names verbatim', () => {
    const { lld } = checkDocumentationCompleteness();
    expect(lld.exists).toBe(true);
    const tables = [
      'schema_migrations',
      'app_settings',
      'accounts',
      'categories',
      'recurring_rules',
      'transactions',
      'budgets',
      'model_registry',
    ];
    for (const table of tables) {
      expect(lld.content).toContain(table);
    }
  });

  it('T2-F02-03: docs/LLD.md documents all 3 v1 action names and shouldbefree://capture scheme verbatim', () => {
    const { lld } = checkDocumentationCompleteness();
    expect(lld.content).toContain('log_transactions');
    expect(lld.content).toContain('edit_transaction');
    expect(lld.content).toContain('delete_transaction');
    expect(lld.content).toContain('shouldbefree://capture');
  });

  it('T2-F02-04: docs/HLD.md and docs/LLD.md have strictly balanced Markdown/Mermaid code fences', () => {
    const { unbalancedFences } = checkMarkdownFencesAndLinks([
      'docs/HLD.md',
      'docs/LLD.md',
    ]);
    expect(unbalancedFences).toEqual([]);
  });

  it('T2-F02-05: every relative markdown link in HLD, LLD, and README resolves to an existing file', () => {
    const { brokenLinks } = checkMarkdownFencesAndLinks([
      'docs/HLD.md',
      'docs/LLD.md',
      'README.md',
    ]);
    expect(brokenLinks).toEqual([]);
  });
});

describe('Tier 2 — F19: Native Build, CI Workflows & Beta Guide Negative & Hygiene Checks', () => {
  it('T2-F19-01: CI workflows and build-android-apk.sh contain zero hardcoded secrets or credentials', () => {
    const report = checkWorkflowAndScriptHygiene();
    expect(report.hardcodedSecretMatches).toEqual([]);
  });

  it('T2-F19-02: root .gitignore ignores node_modules, .agents, android, ios, .expo, dist, and coverage', () => {
    const report = checkGitIgnoreHygiene();
    expect(report.exists).toBe(true);
    expect(report.missingEntries).toEqual([]);
  });

  it('T2-F19-03: scripts/build-android-apk.sh passes bash -n syntax validation with exit code 0', () => {
    const scriptPath = path.join(REPO_ROOT, 'scripts/build-android-apk.sh');
    expect(fs.existsSync(scriptPath)).toBe(true);
    expect(() =>
      execFileSync('bash', ['-n', scriptPath], { stdio: 'pipe' }),
    ).not.toThrow();
  });

  it('T2-F19-04: docs/BETA_TESTING.md covers 4 GB Light fallback, whisper.rn offline fallback, and Airplane Mode troubleshooting', () => {
    const { beta } = checkDocumentationCompleteness();
    expect(beta.exists).toBe(true);
    expect(beta.content).toMatch(/4\s*gb|light/i);
    expect(beta.content).toMatch(/whisper/i);
    expect(beta.content).toMatch(/airplane mode/i);
  });

  it('T2-F19-05: every npm run <script> invoked by ci.yml exists in root package.json scripts', () => {
    const report = checkWorkflowAndScriptHygiene();
    expect(report.ciContent).not.toBeNull();
    expect(report.missingCiScriptsInRootPkg).toEqual([]);
  });
});
