import fs from 'node:fs';
import path from 'node:path';

import { REPO_ROOT } from '../helpers/contractAdapters';
import {
  checkDocumentationCompleteness,
  checkExpoAndBuildConfig,
  checkWorkflowAndScriptHygiene,
  checkZeroTelemetrySdks,
} from '../helpers/fsChecks';

function readJson<T = Record<string, unknown>>(relPath: string): T {
  const full = path.join(REPO_ROOT, relPath);
  expect(fs.existsSync(full)).toBe(true);
  return JSON.parse(fs.readFileSync(full, 'utf8')) as T;
}

describe('Tier 1 — F1: Monorepo & Expo SDK 58 Dev Build Foundation', () => {
  it('T1-F01-01: root package.json declares npm workspaces and TypeScript ~6.0.x', () => {
    const pkg = readJson<{
      workspaces?: string[] | { packages?: string[] };
      devDependencies?: Record<string, string>;
      dependencies?: Record<string, string>;
    }>('package.json');

    const workspaces = Array.isArray(pkg.workspaces)
      ? pkg.workspaces
      : (pkg.workspaces?.packages ?? []);
    expect(workspaces).toContain('packages/*');
    expect(workspaces).toContain('apps/*');

    const tsVersion =
      pkg.devDependencies?.typescript ?? pkg.dependencies?.typescript ?? '';
    expect(tsVersion).toMatch(/[~^]?6\.0\./);
  });

  it('T1-F01-02: apps/expense-tracker declares Expo SDK 58 and required native/AI dependencies', () => {
    const pkg = readJson<{
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    }>('apps/expense-tracker/package.json');
    const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };

    expect(deps.expo).toMatch(/[~^]?58\./);
    expect(deps['react-native']).toMatch(/[~^]?0\.88\./);
    expect(deps.react).toMatch(/[~^]?19\.3\./);
    expect(deps['expo-sqlite']).toBeDefined();
    expect(deps['expo-router']).toBeDefined();
    expect(deps['expo-speech-recognition']).toBeDefined();
    expect(deps['llama.rn']).toBeDefined();
    expect(deps['expo-audio']).toBeDefined();
    expect(deps['react-native-svg']).toBeDefined();
    expect(deps['@should-be-free/local-action-engine']).toBeDefined();
  });

  it('T1-F01-03: Expo app.config defines shouldbefree scheme and all 6 contracted plugins', () => {
    const report = checkExpoAndBuildConfig();
    expect(report.appConfigPath).not.toBeNull();
    expect(report.hasScheme).toBe(true);
    expect(report.missingPlugins).toEqual([]);
    expect(report.hasProGuardKeepRules).toBe(true);
  });

  it('T1-F01-04: eas.json configures development, preview (Android APK), and production profiles', () => {
    const report = checkExpoAndBuildConfig();
    expect(report.easJsonExists).toBe(true);
    expect(report.easProfiles).toEqual(
      expect.arrayContaining(['development', 'preview', 'production']),
    );
    expect(report.easPreviewAndroidApk).toBe(true);
  });

  it('T1-F01-05: tsconfig.base.json enables strict mode and eslint.config.mjs enforces engine boundary', () => {
    const tsBase = readJson<{ compilerOptions?: { strict?: boolean } }>(
      'tsconfig.base.json',
    );
    expect(tsBase.compilerOptions?.strict).toBe(true);

    const eslintPath = path.join(REPO_ROOT, 'eslint.config.mjs');
    expect(fs.existsSync(eslintPath)).toBe(true);
    const eslintSource = fs.readFileSync(eslintPath, 'utf8');
    expect(eslintSource).toMatch(/local-action-engine/);
    expect(eslintSource).toMatch(/apps\//);
  });

  it('T1-F01-06: zero telemetry, analytics, crash-reporting, or ad SDKs across all manifests and sources', () => {
    const report = checkZeroTelemetrySdks();
    expect(report.scannedFiles.length).toBeGreaterThanOrEqual(3);
    expect(report.violations).toEqual([]);
  });
});

describe('Tier 1 — F2: Full HLD & LLD Documentation', () => {
  it('T1-F02-01: docs/HLD.md is substantive and documents monorepo decoupling, speech cascade, and 3-tier AI', () => {
    const { hld } = checkDocumentationCompleteness();
    expect(hld.exists).toBe(true);
    expect(hld.byteLength).toBeGreaterThan(3000);
    expect(hld.missingKeywords).toEqual([]);
  });

  it('T1-F02-02: docs/HLD.md documents 100% offline privacy model and 4 GB Light vs 6 GB+ Smart RAM profiles', () => {
    const { hld } = checkDocumentationCompleteness();
    expect(hld.exists).toBe(true);
    expect(hld.content).toMatch(/offline|zero[- ]telemetry|privacy/i);
    expect(hld.content).toMatch(/light/i);
    expect(hld.content).toMatch(/smart/i);
    expect(hld.content).toMatch(/4\s*gb/i);
    expect(hld.content).toMatch(/6\s*gb/i);
  });

  it('T1-F02-03: docs/LLD.md is substantive and specifies 8-table SQLite DDL, minor units, dual timestamps, WAL, and constraints', () => {
    const { lld } = checkDocumentationCompleteness();
    expect(lld.exists).toBe(true);
    expect(lld.byteLength).toBeGreaterThan(5000);
    expect(lld.missingKeywords).toEqual([]);
  });

  it('T1-F02-04: docs/LLD.md documents GBNF compiler, 6-stage Tier 2 parser, Expo Router tree, and widget deep-link design', () => {
    const { lld } = checkDocumentationCompleteness();
    expect(lld.content).toMatch(/gbnf/i);
    expect(lld.content).toMatch(/tier\s*2|deterministic/i);
    expect(lld.content).toMatch(/expo[- ]router|app\/\(tabs\)/i);
    expect(lld.content).toMatch(/shouldbefree:\/\/capture/i);
    expect(lld.content).toMatch(/widget/i);
  });

  it('T1-F02-05: HLD or LLD documents v2 query_transactions Q&A extensibility with zero engine modifications', () => {
    const { hld, lld } = checkDocumentationCompleteness();
    const combined = `${hld.content}\n${lld.content}`;
    expect(combined).toMatch(/query_transactions/);
    expect(combined).toMatch(/ActionRegistry/);
  });
});

describe('Tier 1 — F19: Native Android APK Build, iOS Prebuild, CI Workflows & Beta Guide', () => {
  it('T1-F19-01: ci.yml triggers on push/pull_request and runs typecheck, lint, and tests', () => {
    const { ciContent } = checkWorkflowAndScriptHygiene();
    expect(ciContent).not.toBeNull();
    const text = ciContent ?? '';
    expect(text).toMatch(/\bpush\b/);
    expect(text).toMatch(/\bpull_request\b/);
    expect(text).toMatch(/typecheck|tsc/i);
    expect(text).toMatch(/lint/i);
    expect(text).toMatch(/test/i);
  });

  it('T1-F19-02: android-build.yml runs on ubuntu-latest, prebuilds Android, builds arm64-v8a APK, and uploads artifact', () => {
    const { androidWorkflowContent } = checkWorkflowAndScriptHygiene();
    expect(androidWorkflowContent).not.toBeNull();
    const text = androidWorkflowContent ?? '';
    expect(text).toMatch(/ubuntu-latest/i);
    expect(text).toMatch(/expo\s+prebuild/i);
    expect(text).toMatch(/arm64-v8a|assemble/i);
    expect(text).toMatch(/upload-artifact/i);
    expect(text).toMatch(/\.apk/i);
  });

  it('T1-F19-03: ios-build.yml runs on macos, executes expo prebuild --platform ios, pod install, and xcodebuild', () => {
    const { iosWorkflowContent } = checkWorkflowAndScriptHygiene();
    expect(iosWorkflowContent).not.toBeNull();
    const text = iosWorkflowContent ?? '';
    expect(text).toMatch(/macos/i);
    expect(text).toMatch(/expo\s+prebuild/i);
    expect(text).toMatch(/pod\s+install/i);
    expect(text).toMatch(/xcodebuild/i);
  });

  it('T1-F19-04: scripts/build-android-apk.sh has bash shebang, strict mode, and arm64-v8a APK build steps', () => {
    const { apkScriptContent } = checkWorkflowAndScriptHygiene();
    expect(apkScriptContent).not.toBeNull();
    const text = apkScriptContent ?? '';
    expect(text.startsWith('#!/usr/bin/env bash') || text.startsWith('#!/bin/bash')).toBe(true);
    expect(text).toMatch(/set\s+-[a-z]*e/);
    expect(text).toMatch(/arm64-v8a/i);
    expect(text).toMatch(/gradle|gradlew/i);
  });

  it('T1-F19-05: docs/BETA_TESTING.md and README.md cover Android APK, iPhone beta install, models, and Airplane Mode testing', () => {
    const { beta, readme } = checkDocumentationCompleteness();
    expect(beta.exists).toBe(true);
    expect(beta.missingKeywords).toEqual([]);
    expect(readme.exists).toBe(true);
    expect(readme.missingKeywords).toEqual([]);
  });
});
