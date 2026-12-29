import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';

import {
  type AppControllerContract,
  type DatabaseDriver,
  type LLMProvider,
  type LLMProviderRequest,
  type LLMProviderResponse,
  type SpeechAdapter,
  type SpeechProviderKind,
  type SpeechStartOptions,
  buildSchemaAwareFakeJson,
} from './contractAdapters';

// ---------------------------------------------------------------------------
// Deterministic Test Clock
// ---------------------------------------------------------------------------

export interface TestClock {
  now(): Date;
  toDateIso(): string;
  set(isoOrDate: string | Date): void;
  advanceDays(days: number): void;
  advanceMs(ms: number): void;
}

function parseClockMs(isoOrDate: string | Date, label: string): number {
  const ms =
    isoOrDate instanceof Date
      ? isoOrDate.getTime()
      : new Date(isoOrDate).getTime();
  if (!Number.isFinite(ms)) {
    throw new RangeError(
      `Invalid TestClock ${label}: ${String(isoOrDate)}`,
    );
  }
  return ms;
}

export function createTestClock(
  initialIso: string | Date = '2026-04-15T10:00:00.000Z',
): TestClock {
  let currentMs = parseClockMs(initialIso, 'initial date');

  return {
    now(): Date {
      return new Date(currentMs);
    },
    toDateIso(): string {
      return new Date(currentMs).toISOString().slice(0, 10);
    },
    set(isoOrDate: string | Date): void {
      currentMs = parseClockMs(isoOrDate, 'set() date');
    },
    advanceDays(days: number): void {
      if (!Number.isFinite(days)) {
        throw new RangeError(`Invalid TestClock advanceDays(): ${String(days)}`);
      }
      currentMs += days * 24 * 60 * 60 * 1000;
    },
    advanceMs(ms: number): void {
      if (!Number.isFinite(ms)) {
        throw new RangeError(`Invalid TestClock advanceMs(): ${String(ms)}`);
      }
      currentMs += ms;
    },
  };
}

// ---------------------------------------------------------------------------
// Offline Network Guard & Spy
// ---------------------------------------------------------------------------

export class OfflineNetworkViolationError extends Error {
  public readonly transport: 'fetch' | 'http' | 'https';
  public readonly url: string;

  constructor(transport: 'fetch' | 'http' | 'https', url: string) {
    super(`Offline network violation via ${transport}: ${url}`);
    this.name = 'OfflineNetworkViolationError';
    this.transport = transport;
    this.url = url;
  }
}

export interface NetworkRequestRecord {
  transport: 'fetch' | 'http' | 'https';
  url: string;
  method?: string;
}

export interface NetworkSpyOptions {
  block?: boolean;
  allowUrls?: RegExp[];
}

export interface NetworkSpyHandle {
  readonly requests: NetworkRequestRecord[];
  assertZeroNetworkCalls(): void;
  restore(): void;
}

interface NetworkSpyEntry {
  readonly handle: NetworkSpyHandle;
  readonly block: boolean;
  readonly allowUrls: RegExp[];
  readonly requests: NetworkRequestRecord[];
  restored: boolean;
}

interface OriginalNetworkTransports {
  fetch: typeof globalThis.fetch;
  httpRequest: typeof http.request;
  httpsRequest: typeof https.request;
  httpGet: typeof http.get;
  httpsGet: typeof https.get;
}

const activeNetworkSpyEntries: NetworkSpyEntry[] = [];
let originalTransports: OriginalNetworkTransports | null = null;
let httpGetDispatchDepth = 0;
let httpsGetDispatchDepth = 0;

function extractHttpUrl(
  protocol: 'http:' | 'https:',
  args: unknown[],
): { url: string; method?: string } {
  const first = args[0];
  const second = args[1];
  const secondMethod =
    second &&
    typeof second === 'object' &&
    typeof (second as Record<string, unknown>).method === 'string'
      ? ((second as Record<string, unknown>).method as string)
      : undefined;
  if (typeof first === 'string') {
    return { url: first, method: secondMethod };
  }
  if (first instanceof URL) {
    return { url: first.toString(), method: secondMethod };
  }
  if (first && typeof first === 'object') {
    const opts = first as Record<string, unknown>;
    const host = String(opts.hostname ?? opts.host ?? 'unknown-host');
    const port = opts.port ? `:${opts.port}` : '';
    const pathname = String(opts.path ?? '/');
    const method =
      typeof opts.method === 'string' ? opts.method : secondMethod;
    return { url: `${protocol}//${host}${port}${pathname}`, method };
  }
  return { url: `${protocol}//unknown`, method: secondMethod };
}

function dispatchNetworkInterception(
  transport: 'fetch' | 'http' | 'https',
  url: string,
  method?: string,
): void {
  let blockingViolation: OfflineNetworkViolationError | null = null;
  for (const entry of [...activeNetworkSpyEntries]) {
    if (entry.restored) continue;
    entry.requests.push({ transport, url, method });
    const allowed = entry.allowUrls.some((re) => re.test(url));
    if (entry.block && !allowed && blockingViolation === null) {
      blockingViolation = new OfflineNetworkViolationError(transport, url);
    }
  }
  if (blockingViolation !== null) {
    throw blockingViolation;
  }
}

function installGlobalNetworkHooksIfNeeded(): void {
  if (originalTransports !== null) {
    return;
  }
  originalTransports = {
    fetch: globalThis.fetch,
    httpRequest: http.request,
    httpsRequest: https.request,
    httpGet: http.get,
    httpsGet: https.get,
  };

  globalThis.fetch = (async (
    input: unknown,
    init?: Record<string, unknown>,
  ) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input && typeof input === 'object' && 'url' in input
            ? String((input as { url: unknown }).url)
            : String(input);
    const method =
      init && typeof init.method === 'string'
        ? init.method
        : input &&
            typeof input === 'object' &&
            'method' in input &&
            typeof (input as { method: unknown }).method === 'string'
          ? (input as { method: string }).method
          : 'GET';
    dispatchNetworkInterception('fetch', url, method);
    const origFetch = originalTransports?.fetch;
    if (typeof origFetch === 'function') {
      return origFetch(input as never, init as never);
    }
    throw new OfflineNetworkViolationError('fetch', url);
  }) as typeof globalThis.fetch;

  (http as unknown as Record<string, unknown>).request = (
    ...args: unknown[]
  ) => {
    if (httpGetDispatchDepth === 0) {
      const { url, method } = extractHttpUrl('http:', args);
      dispatchNetworkInterception('http', url, method);
    }
    return (
      originalTransports!.httpRequest as (...a: unknown[]) => unknown
    ).apply(http, args);
  };

  (https as unknown as Record<string, unknown>).request = (
    ...args: unknown[]
  ) => {
    if (httpsGetDispatchDepth === 0) {
      const { url, method } = extractHttpUrl('https:', args);
      dispatchNetworkInterception('https', url, method);
    }
    return (
      originalTransports!.httpsRequest as (...a: unknown[]) => unknown
    ).apply(https, args);
  };

  (http as unknown as Record<string, unknown>).get = (...args: unknown[]) => {
    const { url } = extractHttpUrl('http:', args);
    dispatchNetworkInterception('http', url, 'GET');
    httpGetDispatchDepth += 1;
    try {
      return (
        originalTransports!.httpGet as (...a: unknown[]) => unknown
      ).apply(http, args);
    } finally {
      httpGetDispatchDepth -= 1;
    }
  };

  (https as unknown as Record<string, unknown>).get = (...args: unknown[]) => {
    const { url } = extractHttpUrl('https:', args);
    dispatchNetworkInterception('https', url, 'GET');
    httpsGetDispatchDepth += 1;
    try {
      return (
        originalTransports!.httpsGet as (...a: unknown[]) => unknown
      ).apply(https, args);
    } finally {
      httpsGetDispatchDepth -= 1;
    }
  };
}

function uninstallGlobalNetworkHooksIfEmpty(): void {
  if (activeNetworkSpyEntries.length > 0 || originalTransports === null) {
    return;
  }
  const orig = originalTransports;
  originalTransports = null;
  globalThis.fetch = orig.fetch;
  (http as unknown as Record<string, unknown>).request = orig.httpRequest;
  (https as unknown as Record<string, unknown>).request = orig.httpsRequest;
  (http as unknown as Record<string, unknown>).get = orig.httpGet;
  (https as unknown as Record<string, unknown>).get = orig.httpsGet;
}

export function createNetworkSpy(
  options: NetworkSpyOptions = {},
): NetworkSpyHandle {
  const block = options.block ?? true;
  const allowUrls = options.allowUrls ?? [];
  const requests: NetworkRequestRecord[] = [];

  installGlobalNetworkHooksIfNeeded();

  let entry!: NetworkSpyEntry;
  const handle: NetworkSpyHandle = {
    requests,
    assertZeroNetworkCalls(): void {
      if (requests.length > 0) {
        throw new Error(
          `Expected 0 network calls, but observed ${requests.length}: ${requests.map((r) => `${r.transport} ${r.url}`).join('; ')}`,
        );
      }
    },
    restore(): void {
      if (entry.restored) {
        return;
      }
      entry.restored = true;
      const idx = activeNetworkSpyEntries.indexOf(entry);
      if (idx !== -1) {
        activeNetworkSpyEntries.splice(idx, 1);
      }
      uninstallGlobalNetworkHooksIfEmpty();
    },
  };

  entry = {
    handle,
    block,
    allowUrls,
    requests,
    restored: false,
  };

  activeNetworkSpyEntries.push(entry);
  return handle;
}

export function restoreAllNetworkGuards(): void {
  for (const entry of [...activeNetworkSpyEntries].reverse()) {
    entry.handle.restore();
  }
  activeNetworkSpyEntries.length = 0;
  uninstallGlobalNetworkHooksIfEmpty();
}

export async function withOfflineNetworkGuard<T>(
  fn: (spy: NetworkSpyHandle) => Promise<T>,
  options?: NetworkSpyOptions,
): Promise<T> {
  const spy = createNetworkSpy(options);
  try {
    const result = await fn(spy);
    spy.assertZeroNetworkCalls();
    return result;
  } finally {
    spy.restore();
  }
}

// ---------------------------------------------------------------------------
// Isolated SQLite App Harness
// ---------------------------------------------------------------------------

export interface CreateTestAppOptions {
  storage?: 'memory' | 'temp-file';
  dbPath?: string;
  now?: string | Date;
  engineConfig?: Record<string, unknown>;
  autoInitialize?: boolean;
  offlineGuard?: boolean;
}

export interface TestAppHandle {
  readonly controller: AppControllerContract;
  readonly driver: DatabaseDriver;
  readonly dbPath: string;
  readonly clock: TestClock;
  readonly networkSpy?: NetworkSpyHandle;
  reopen(overrides?: {
    now?: string | Date;
    engineConfig?: Record<string, unknown>;
    autoInitialize?: boolean;
    offlineGuard?: boolean;
  }): Promise<TestAppHandle>;
  cleanup(): Promise<void>;
}

const activeTestApps = new Set<TestAppHandle>();

function loadDbAndControllerModules(): {
  createNodeSqliteDriver: (filename?: string) => Promise<DatabaseDriver>;
  createAppController: (config: {
    driver: DatabaseDriver;
    engineConfig?: Record<string, unknown>;
    nowProvider?: () => Date;
  }) => AppControllerContract;
} {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const dbMod = require('@expense-tracker/db') as {
    createNodeSqliteDriver: (filename?: string) => Promise<DatabaseDriver>;
  };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ctrlMod = require('@expense-tracker/services/appController') as {
    createAppController: (config: {
      driver: DatabaseDriver;
      engineConfig?: Record<string, unknown>;
      nowProvider?: () => Date;
    }) => AppControllerContract;
  };
  return {
    createNodeSqliteDriver: dbMod.createNodeSqliteDriver,
    createAppController: ctrlMod.createAppController,
  };
}

interface TempDirOwnerRef {
  dir: string | null;
}

async function createTestAppInternal(
  options: CreateTestAppOptions,
  inheritedTempDirRef: TempDirOwnerRef | null,
): Promise<TestAppHandle> {
  const { createNodeSqliteDriver, createAppController } =
    loadDbAndControllerModules();

  const storage = options.dbPath
    ? 'temp-file'
    : (options.storage ?? 'memory');
  let tempDirRef: TempDirOwnerRef | null = inheritedTempDirRef;

  if (!options.dbPath && storage === 'temp-file' && tempDirRef === null) {
    tempDirRef = {
      dir: fs.mkdtempSync(path.join(os.tmpdir(), 'sbf-e2e-')),
    };
  }

  const dbPath =
    options.dbPath ??
    (tempDirRef?.dir ? path.join(tempDirRef.dir, 'app.db') : ':memory:');

  let driver: DatabaseDriver | null = null;
  let networkSpy: NetworkSpyHandle | undefined;
  try {
    const clock = createTestClock(options.now ?? '2026-03-18T06:00:00.000Z');
    networkSpy = options.offlineGuard ? createNetworkSpy() : undefined;
    driver = await createNodeSqliteDriver(dbPath);
    const controller = createAppController({
      driver,
      engineConfig: options.engineConfig,
      nowProvider: () => clock.now(),
    });

    if (options.autoInitialize ?? true) {
      await controller.initialize();
    }

    let closed = false;
    const activeDriver = driver;
    const activeNetworkSpy = networkSpy;

    const handle: TestAppHandle = {
      controller,
      driver: activeDriver,
      dbPath,
      clock,
      networkSpy: activeNetworkSpy,
      async reopen(overrides = {}): Promise<TestAppHandle> {
        if (dbPath === ':memory:') {
          throw new Error(
            'Cannot call reopen() on an :memory: SQLite database; use createTestApp({ storage: "temp-file" })',
          );
        }
        if (!closed) {
          closed = true;
          await activeDriver.closeAsync();
        }
        if (activeNetworkSpy) {
          activeNetworkSpy.restore();
        }
        activeTestApps.delete(handle);

        // Transfer temp-dir ownership cleanly through arbitrary reopen() chains
        const transferredRef = tempDirRef;
        tempDirRef = null;
        try {
          return await createTestAppInternal(
            {
              dbPath,
              now: overrides.now ?? clock.now(),
              engineConfig: overrides.engineConfig ?? options.engineConfig,
              autoInitialize: overrides.autoInitialize ?? true,
              offlineGuard: overrides.offlineGuard ?? options.offlineGuard,
            },
            transferredRef,
          );
        } catch (err) {
          if (transferredRef?.dir) {
            fs.rmSync(transferredRef.dir, { recursive: true, force: true });
            transferredRef.dir = null;
          }
          throw err;
        }
      },
      async cleanup(): Promise<void> {
        if (!closed) {
          closed = true;
          try {
            await activeDriver.closeAsync();
          } catch {
            // Ignore already-closed driver during cleanup
          }
        }
        if (activeNetworkSpy) {
          activeNetworkSpy.restore();
        }
        if (tempDirRef?.dir) {
          const dirToClean = tempDirRef.dir;
          tempDirRef.dir = null;
          tempDirRef = null;
          fs.rmSync(dirToClean, { recursive: true, force: true });
        }
        activeTestApps.delete(handle);
      },
    };

    activeTestApps.add(handle);
    return handle;
  } catch (err) {
    if (driver) {
      try {
        await driver.closeAsync();
      } catch {
        // Ignore close failure during rollback
      }
    }
    if (networkSpy) {
      networkSpy.restore();
    }
    if (tempDirRef?.dir) {
      const dirToClean = tempDirRef.dir;
      tempDirRef.dir = null;
      fs.rmSync(dirToClean, { recursive: true, force: true });
    }
    throw err;
  }
}

export async function createTestApp(
  options: CreateTestAppOptions = {},
): Promise<TestAppHandle> {
  return createTestAppInternal(options, null);
}

export async function cleanupAllTestApps(): Promise<void> {
  const handles = Array.from(activeTestApps).reverse();
  activeTestApps.clear();
  for (const handle of handles) {
    await handle.cleanup();
  }
}

// ---------------------------------------------------------------------------
// Contract-Compliant Fake LLMProvider (PROJECT.md § 1)
// ---------------------------------------------------------------------------

export type FakeLlmBehavior =
  | {
      mode: 'succeed';
      action: string;
      arguments: Record<string, unknown>;
      extraProposals?: Array<{
        action: string;
        arguments: Record<string, unknown>;
      }>;
      latencyMs?: number;
      tokensPerSec?: number;
    }
  | {
      mode: 'raw';
      rawText: string;
      latencyMs?: number;
      tokensPerSec?: number;
    }
  | {
      mode: 'fail';
      errorCode: string;
      errorMessage?: string;
      latencyMs?: number;
    }
  | {
      mode: 'delay_timeout';
      delayMs: number;
      afterDelay?: FakeLlmBehavior;
    }
  | {
      mode: 'throw';
      error: Error | string;
    };

export interface FakeLlmProviderOptions {
  tier: Exclude<'tier0_apple_fm' | 'tier1_llama_rn', never>;
  available?: boolean;
  unavailableReason?: string;
  behavior?: FakeLlmBehavior | { mode: 'sequence'; responses: FakeLlmBehavior[] };
}

export interface FakeLlmProviderHandle extends LLMProvider {
  readonly calls: LLMProviderRequest[];
  availabilityChecks: number;
  cancelCount: number;
  releaseCount: number;
  setAvailable(available: boolean, reason?: string): void;
  setBehavior(
    behavior: FakeLlmBehavior | { mode: 'sequence'; responses: FakeLlmBehavior[] },
  ): void;
}

interface FakeLlmTimerOwner {
  cancelTimersSilently(): void;
}

const activeFakeLlmTimerOwners = new Set<FakeLlmTimerOwner>();

export function cancelAllFakeLlmTimers(): void {
  for (const owner of Array.from(activeFakeLlmTimerOwners)) {
    owner.cancelTimersSilently();
  }
  activeFakeLlmTimerOwners.clear();
}

function cloneFakeLlmBehavior(
  behavior: FakeLlmBehavior | { mode: 'sequence'; responses: FakeLlmBehavior[] },
): FakeLlmBehavior | { mode: 'sequence'; responses: FakeLlmBehavior[] } {
  return behavior.mode === 'sequence'
    ? { mode: 'sequence', responses: [...behavior.responses] }
    : behavior;
}

export function createFakeLlmProvider(
  options: FakeLlmProviderOptions,
): FakeLlmProviderHandle {
  let available = options.available ?? true;
  let unavailableReason = options.unavailableReason;
  let currentBehavior = cloneFakeLlmBehavior(
    options.behavior ?? {
      mode: 'fail',
      errorCode: 'unconfigured',
      errorMessage: 'No scripted fake response configured',
    },
  );
  const calls: LLMProviderRequest[] = [];
  const activeTimers = new Set<ReturnType<typeof setTimeout>>();
  const cancelResolvers = new Set<() => void>();

  const timerOwner: FakeLlmTimerOwner = {
    cancelTimersSilently(): void {
      for (const timer of Array.from(activeTimers)) {
        clearTimeout(timer);
        activeTimers.delete(timer);
      }
      for (const resolveCancel of Array.from(cancelResolvers)) {
        resolveCancel();
      }
      activeFakeLlmTimerOwners.delete(timerOwner);
    },
  };

  const runBehavior = async (
    behavior: FakeLlmBehavior,
    req: LLMProviderRequest,
  ): Promise<LLMProviderResponse> => {
    if (behavior.mode === 'succeed') {
      const rawText = buildSchemaAwareFakeJson(
        req.jsonSchema,
        behavior.action,
        behavior.arguments,
        behavior.extraProposals,
      );
      return {
        ok: true,
        rawText,
        latencyMs: behavior.latencyMs ?? 42,
        tokensPerSec: behavior.tokensPerSec ?? 32.0,
      };
    }
    if (behavior.mode === 'raw') {
      return {
        ok: true,
        rawText: behavior.rawText,
        latencyMs: behavior.latencyMs ?? 35,
        tokensPerSec: behavior.tokensPerSec ?? 28.0,
      };
    }
    if (behavior.mode === 'fail') {
      return {
        ok: false,
        latencyMs: behavior.latencyMs ?? 15,
        errorCode: behavior.errorCode,
        errorMessage: behavior.errorMessage ?? behavior.errorCode,
      };
    }
    if (behavior.mode === 'throw') {
      throw typeof behavior.error === 'string'
        ? new Error(behavior.error)
        : behavior.error;
    }
    // delay_timeout
    return new Promise<LLMProviderResponse>((resolve, reject) => {
      let settled = false;
      const onCancel = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        activeTimers.delete(timer);
        cancelResolvers.delete(onCancel);
        if (activeTimers.size === 0) {
          activeFakeLlmTimerOwners.delete(timerOwner);
        }
        resolve({
          ok: false,
          latencyMs: behavior.delayMs,
          errorCode: 'cancelled',
          errorMessage: 'Cancelled due to timeout',
        });
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        activeTimers.delete(timer);
        cancelResolvers.delete(onCancel);
        if (activeTimers.size === 0) {
          activeFakeLlmTimerOwners.delete(timerOwner);
        }
        if (behavior.afterDelay) {
          runBehavior(behavior.afterDelay, req).then(resolve, reject);
        } else {
          resolve({
            ok: false,
            latencyMs: behavior.delayMs,
            errorCode: 'timeout',
            errorMessage: `Timed out after ${behavior.delayMs}ms`,
          });
        }
      }, behavior.delayMs);
      timer.unref?.();
      activeTimers.add(timer);
      cancelResolvers.add(onCancel);
      activeFakeLlmTimerOwners.add(timerOwner);
    });
  };

  const provider: FakeLlmProviderHandle = {
    tier: options.tier,
    calls,
    availabilityChecks: 0,
    cancelCount: 0,
    releaseCount: 0,
    setAvailable(nextAvailable: boolean, reason?: string): void {
      available = nextAvailable;
      unavailableReason = reason;
    },
    setBehavior(behavior): void {
      currentBehavior = cloneFakeLlmBehavior(behavior);
    },
    async isAvailable(): Promise<{ available: boolean; reason?: string }> {
      provider.availabilityChecks += 1;
      return available
        ? { available: true }
        : { available: false, reason: unavailableReason ?? 'unavailable' };
    },
    async generate(req: LLMProviderRequest): Promise<LLMProviderResponse> {
      calls.push(req);
      let nextBehavior: FakeLlmBehavior;
      if (currentBehavior.mode === 'sequence') {
        const popped = currentBehavior.responses.shift();
        nextBehavior = popped ?? {
          mode: 'fail',
          errorCode: 'sequence_exhausted',
          errorMessage: 'No more scripted responses',
        };
      } else {
        nextBehavior = currentBehavior;
      }
      return runBehavior(nextBehavior, req);
    },
    async cancel(): Promise<void> {
      provider.cancelCount += 1;
      timerOwner.cancelTimersSilently();
    },
    async release(): Promise<void> {
      provider.releaseCount += 1;
      await provider.cancel?.();
    },
  };

  return provider;
}

// ---------------------------------------------------------------------------
// Contract-Compliant Fake SpeechAdapter (PROJECT.md § 1)
// ---------------------------------------------------------------------------

export interface FakeSpeechAdapterOptions {
  kind: SpeechProviderKind;
  available?: boolean | ((locale: string) => boolean);
  transcript?: string;
  transcripts?: string[];
  partials?: string[];
  durationMs?: number;
  startError?: Error | string;
  stopError?: Error | string;
}

export interface FakeSpeechAdapterHandle extends SpeechAdapter {
  readonly isAvailableCalls: string[];
  readonly startCalls: SpeechStartOptions[];
  stopCount: number;
  abortCount: number;
  setAvailable(available: boolean | ((locale: string) => boolean)): void;
  setTranscript(transcript: string): void;
  setStartError(err?: Error | string): void;
}

export function createFakeSpeechAdapter(
  options: FakeSpeechAdapterOptions,
): FakeSpeechAdapterHandle {
  let available = options.available ?? true;
  let transcript = options.transcript ?? '';
  const transcriptQueue = [...(options.transcripts ?? [])];
  let startError = options.startError;
  const stopError = options.stopError;
  const partials = options.partials ?? [];
  const durationMs = options.durationMs ?? 1200;

  const isAvailableCalls: string[] = [];
  const startCalls: SpeechStartOptions[] = [];

  const adapter: FakeSpeechAdapterHandle = {
    kind: options.kind,
    isAvailableCalls,
    startCalls,
    stopCount: 0,
    abortCount: 0,
    setAvailable(next): void {
      available = next;
    },
    setTranscript(next): void {
      transcript = next;
    },
    setStartError(err): void {
      startError = err;
    },
    async isAvailable(locale: string): Promise<boolean> {
      isAvailableCalls.push(locale);
      return typeof available === 'function' ? available(locale) : available;
    },
    async start(startOptions: SpeechStartOptions): Promise<void> {
      startCalls.push(startOptions);
      if (startError) {
        throw typeof startError === 'string'
          ? new Error(startError)
          : startError;
      }
      for (const partial of partials) {
        startOptions.onPartialResult?.(partial);
      }
      startOptions.onVolumeChange?.(0.65);
    },
    async stop(): Promise<{
      transcript: string;
      provider: SpeechProviderKind;
      durationMs: number;
    }> {
      adapter.stopCount += 1;
      if (stopError) {
        throw typeof stopError === 'string' ? new Error(stopError) : stopError;
      }
      const nextText =
        transcriptQueue.length > 0 ? (transcriptQueue.shift() as string) : transcript;
      return {
        transcript: nextText,
        provider: options.kind,
        durationMs,
      };
    },
    async abort(): Promise<void> {
      adapter.abortCount += 1;
    },
  };

  return adapter;
}
