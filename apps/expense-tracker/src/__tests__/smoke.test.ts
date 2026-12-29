import {
  DEFAULT_TIER0_TIMEOUT_MS,
  DEFAULT_TIER1_TIMEOUT_MS,
  DEFAULT_TIER_ORDER,
  ENGINE_CONTRACT_VERSION,
  ENGINE_PACKAGE_NAME,
  type ActionRegistry,
  type DomainRuntimeContext,
  type EngineParseResult,
  type LocalActionEngineConfig,
} from '@should-be-free/local-action-engine';
import appConfigFactory from '../../app.config';

describe('@should-be-free/expense-tracker M1 scaffold smoke tests', () => {
  it('resolves @should-be-free/local-action-engine across workspaces at runtime and compile time', () => {
    expect(ENGINE_PACKAGE_NAME).toBe('@should-be-free/local-action-engine');
    expect(ENGINE_CONTRACT_VERSION).toBe('1.0.0');
    expect(DEFAULT_TIER_ORDER).toEqual([
      'tier0_apple_fm',
      'tier1_llama_rn',
      'tier2_deterministic',
    ]);

    const registry: ActionRegistry = {
      domainName: 'expense-tracker',
      systemPromptPreamble: 'Extract structured expense actions.',
      tools: [],
    };
    const context: DomainRuntimeContext = {
      referenceDateIso: '2026-12-27',
      timezone: 'Asia/Kolkata',
      locale: 'en-IN',
    };
    const result: EngineParseResult = {
      transcript: 'Paid 120 for chai via UPI',
      proposals: [],
      tierUsed: 'tier2_deterministic',
      totalLatencyMs: 2,
      trace: [],
    };
    const config: LocalActionEngineConfig = {
      registry,
      tier0TimeoutMs: DEFAULT_TIER0_TIMEOUT_MS,
      tier1TimeoutMs: DEFAULT_TIER1_TIMEOUT_MS,
    };

    expect(config.registry.domainName).toBe('expense-tracker');
    expect(context.timezone).toBe('Asia/Kolkata');
    expect(result.tierUsed).toBe('tier2_deterministic');
  });

  it('defines valid Expo SDK 58 app.config.ts with scheme, offline plugins, entitlements, and R8 ProGuard keep rules', () => {
    const resolved = appConfigFactory({
      config: {},
      projectRoot: process.cwd(),
      staticConfigPath: null,
      packageJsonPath: null,
    });

    expect(resolved.name).toBe('Should-Be-Free');
    expect(resolved.slug).toBe('should-be-free');
    expect(resolved.scheme).toBe('shouldbefree');
    expect(resolved.experiments?.typedRoutes).toBe(true);

    expect(resolved.ios?.bundleIdentifier).toBe('com.shouldbefree.expensetracker');
    expect(resolved.ios?.deploymentTarget).toBe('16.4');
    expect(resolved.android?.package).toBe('com.shouldbefree.expensetracker');

    const plugins = resolved.plugins ?? [];
    const findPlugin = (name: string) =>
      plugins.find((entry) => (Array.isArray(entry) ? entry[0] === name : entry === name));

    expect(findPlugin('expo-router')).toBe('expo-router');
    expect(findPlugin('expo-sqlite')).toBe('expo-sqlite');

    const speechPlugin = findPlugin('expo-speech-recognition');
    expect(Array.isArray(speechPlugin)).toBe(true);
    if (Array.isArray(speechPlugin)) {
      const opts = speechPlugin[1] as {
        microphonePermission?: string;
        speechRecognitionPermission?: string;
        androidSpeechServicePackages?: string[];
      };
      expect(opts.microphonePermission).toBeTruthy();
      expect(opts.speechRecognitionPermission).toBeTruthy();
      expect(opts.androidSpeechServicePackages).toEqual(
        expect.arrayContaining([
          'com.google.android.googlequicksearchbox',
          'com.google.android.as',
        ]),
      );
    }

    const llamaPlugin = findPlugin('llama.rn');
    expect(Array.isArray(llamaPlugin)).toBe(true);
    if (Array.isArray(llamaPlugin)) {
      const opts = llamaPlugin[1] as {
        enableEntitlements?: boolean;
        entitlementsProfile?: string[];
        forceCxx20?: boolean;
        enableOpenCLAndHexagon?: boolean;
      };
      expect(opts.enableEntitlements).toBe(true);
      expect(opts.entitlementsProfile).toEqual(
        expect.arrayContaining(['development', 'preview', 'production']),
      );
      expect(opts.forceCxx20).toBe(true);
      expect(opts.enableOpenCLAndHexagon).toBe(true);
    }

    const buildPropsPlugin = findPlugin('expo-build-properties');
    expect(Array.isArray(buildPropsPlugin)).toBe(true);
    if (Array.isArray(buildPropsPlugin)) {
      const opts = buildPropsPlugin[1] as {
        ios?: { deploymentTarget?: string };
        android?: { extraProguardRules?: string };
      };
      expect(opts.ios?.deploymentTarget).toBe('16.4');
      expect(opts.android?.extraProguardRules).toContain('-keep class com.rnllama.** { *; }');
      expect(opts.android?.extraProguardRules).toContain('-keep class com.rnwhisper.** { *; }');
    }

    const audioPlugin = findPlugin('expo-audio');
    expect(Array.isArray(audioPlugin)).toBe(true);
    if (Array.isArray(audioPlugin)) {
      const opts = audioPlugin[1] as {
        microphonePermission?: string;
        recordAudioAndroid?: boolean;
        enableBackgroundPlayback?: boolean;
      };
      expect(opts.microphonePermission).toBeTruthy();
      expect(opts.recordAudioAndroid).toBe(true);
      expect(opts.enableBackgroundPlayback).toBe(false);
    }

    const appleAiPlugin = findPlugin('@react-native-ai/apple');
    expect(Array.isArray(appleAiPlugin)).toBe(true);
    if (Array.isArray(appleAiPlugin)) {
      const opts = appleAiPlugin[1] as { privateCloudCompute?: boolean };
      expect(opts.privateCloudCompute).toBe(false);
    }
  });

  it('can load Node 22 built-in node:sqlite DatabaseSync for real SQLite testing', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sqlite = require('node:sqlite') as typeof import('node:sqlite');
    const db = new sqlite.DatabaseSync(':memory:');
    try {
      db.exec('PRAGMA foreign_keys = ON;');
      db.exec('CREATE TABLE ping (id INTEGER PRIMARY KEY, label TEXT NOT NULL);');
      db.prepare('INSERT INTO ping (label) VALUES (?)').run('offline-ready');
      const row = db.prepare('SELECT id, label FROM ping WHERE id = 1').get() as
        | { id: number; label: string }
        | undefined;
      expect(row ? { ...row } : null).toEqual({ id: 1, label: 'offline-ready' });
    } finally {
      db.close();
    }
  });
});
