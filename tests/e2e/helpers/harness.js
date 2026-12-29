"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OfflineNetworkViolationError = void 0;
exports.createTestClock = createTestClock;
exports.createNetworkSpy = createNetworkSpy;
exports.restoreAllNetworkGuards = restoreAllNetworkGuards;
exports.withOfflineNetworkGuard = withOfflineNetworkGuard;
exports.createTestApp = createTestApp;
exports.cleanupAllTestApps = cleanupAllTestApps;
exports.cancelAllFakeLlmTimers = cancelAllFakeLlmTimers;
exports.createFakeLlmProvider = createFakeLlmProvider;
exports.createFakeSpeechAdapter = createFakeSpeechAdapter;
const node_fs_1 = __importDefault(require("node:fs"));
const node_http_1 = __importDefault(require("node:http"));
const node_https_1 = __importDefault(require("node:https"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const contractAdapters_1 = require("./contractAdapters");
function parseClockMs(isoOrDate, label) {
    const ms = isoOrDate instanceof Date
        ? isoOrDate.getTime()
        : new Date(isoOrDate).getTime();
    if (!Number.isFinite(ms)) {
        throw new RangeError(`Invalid TestClock ${label}: ${String(isoOrDate)}`);
    }
    return ms;
}
function createTestClock(initialIso = '2026-04-15T10:00:00.000Z') {
    let currentMs = parseClockMs(initialIso, 'initial date');
    return {
        now() {
            return new Date(currentMs);
        },
        toDateIso() {
            return new Date(currentMs).toISOString().slice(0, 10);
        },
        set(isoOrDate) {
            currentMs = parseClockMs(isoOrDate, 'set() date');
        },
        advanceDays(days) {
            if (!Number.isFinite(days)) {
                throw new RangeError(`Invalid TestClock advanceDays(): ${String(days)}`);
            }
            currentMs += days * 24 * 60 * 60 * 1000;
        },
        advanceMs(ms) {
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
class OfflineNetworkViolationError extends Error {
    transport;
    url;
    constructor(transport, url) {
        super(`Offline network violation via ${transport}: ${url}`);
        this.name = 'OfflineNetworkViolationError';
        this.transport = transport;
        this.url = url;
    }
}
exports.OfflineNetworkViolationError = OfflineNetworkViolationError;
const activeNetworkSpyEntries = [];
let originalTransports = null;
let httpGetDispatchDepth = 0;
let httpsGetDispatchDepth = 0;
function extractHttpUrl(protocol, args) {
    const first = args[0];
    const second = args[1];
    const secondMethod = second &&
        typeof second === 'object' &&
        typeof second.method === 'string'
        ? second.method
        : undefined;
    if (typeof first === 'string') {
        return { url: first, method: secondMethod };
    }
    if (first instanceof URL) {
        return { url: first.toString(), method: secondMethod };
    }
    if (first && typeof first === 'object') {
        const opts = first;
        const host = String(opts.hostname ?? opts.host ?? 'unknown-host');
        const port = opts.port ? `:${opts.port}` : '';
        const pathname = String(opts.path ?? '/');
        const method = typeof opts.method === 'string' ? opts.method : secondMethod;
        return { url: `${protocol}//${host}${port}${pathname}`, method };
    }
    return { url: `${protocol}//unknown`, method: secondMethod };
}
function dispatchNetworkInterception(transport, url, method) {
    let blockingViolation = null;
    for (const entry of [...activeNetworkSpyEntries]) {
        if (entry.restored)
            continue;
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
function installGlobalNetworkHooksIfNeeded() {
    if (originalTransports !== null) {
        return;
    }
    originalTransports = {
        fetch: globalThis.fetch,
        httpRequest: node_http_1.default.request,
        httpsRequest: node_https_1.default.request,
        httpGet: node_http_1.default.get,
        httpsGet: node_https_1.default.get,
    };
    globalThis.fetch = (async (input, init) => {
        const url = typeof input === 'string'
            ? input
            : input instanceof URL
                ? input.toString()
                : input && typeof input === 'object' && 'url' in input
                    ? String(input.url)
                    : String(input);
        const method = init && typeof init.method === 'string'
            ? init.method
            : input &&
                typeof input === 'object' &&
                'method' in input &&
                typeof input.method === 'string'
                ? input.method
                : 'GET';
        dispatchNetworkInterception('fetch', url, method);
        const origFetch = originalTransports?.fetch;
        if (typeof origFetch === 'function') {
            return origFetch(input, init);
        }
        throw new OfflineNetworkViolationError('fetch', url);
    });
    node_http_1.default.request = (...args) => {
        if (httpGetDispatchDepth === 0) {
            const { url, method } = extractHttpUrl('http:', args);
            dispatchNetworkInterception('http', url, method);
        }
        return originalTransports.httpRequest.apply(node_http_1.default, args);
    };
    node_https_1.default.request = (...args) => {
        if (httpsGetDispatchDepth === 0) {
            const { url, method } = extractHttpUrl('https:', args);
            dispatchNetworkInterception('https', url, method);
        }
        return originalTransports.httpsRequest.apply(node_https_1.default, args);
    };
    node_http_1.default.get = (...args) => {
        const { url } = extractHttpUrl('http:', args);
        dispatchNetworkInterception('http', url, 'GET');
        httpGetDispatchDepth += 1;
        try {
            return originalTransports.httpGet.apply(node_http_1.default, args);
        }
        finally {
            httpGetDispatchDepth -= 1;
        }
    };
    node_https_1.default.get = (...args) => {
        const { url } = extractHttpUrl('https:', args);
        dispatchNetworkInterception('https', url, 'GET');
        httpsGetDispatchDepth += 1;
        try {
            return originalTransports.httpsGet.apply(node_https_1.default, args);
        }
        finally {
            httpsGetDispatchDepth -= 1;
        }
    };
}
function uninstallGlobalNetworkHooksIfEmpty() {
    if (activeNetworkSpyEntries.length > 0 || originalTransports === null) {
        return;
    }
    const orig = originalTransports;
    originalTransports = null;
    globalThis.fetch = orig.fetch;
    node_http_1.default.request = orig.httpRequest;
    node_https_1.default.request = orig.httpsRequest;
    node_http_1.default.get = orig.httpGet;
    node_https_1.default.get = orig.httpsGet;
}
function createNetworkSpy(options = {}) {
    const block = options.block ?? true;
    const allowUrls = options.allowUrls ?? [];
    const requests = [];
    installGlobalNetworkHooksIfNeeded();
    let entry;
    const handle = {
        requests,
        assertZeroNetworkCalls() {
            if (requests.length > 0) {
                throw new Error(`Expected 0 network calls, but observed ${requests.length}: ${requests.map((r) => `${r.transport} ${r.url}`).join('; ')}`);
            }
        },
        restore() {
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
function restoreAllNetworkGuards() {
    for (const entry of [...activeNetworkSpyEntries].reverse()) {
        entry.handle.restore();
    }
    activeNetworkSpyEntries.length = 0;
    uninstallGlobalNetworkHooksIfEmpty();
}
async function withOfflineNetworkGuard(fn, options) {
    const spy = createNetworkSpy(options);
    try {
        const result = await fn(spy);
        spy.assertZeroNetworkCalls();
        return result;
    }
    finally {
        spy.restore();
    }
}
const activeTestApps = new Set();
function loadDbAndControllerModules() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const dbMod = require('@expense-tracker/db');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ctrlMod = require('@expense-tracker/services/appController');
    return {
        createNodeSqliteDriver: dbMod.createNodeSqliteDriver,
        createAppController: ctrlMod.createAppController,
    };
}
async function createTestAppInternal(options, inheritedTempDirRef) {
    const { createNodeSqliteDriver, createAppController } = loadDbAndControllerModules();
    const storage = options.dbPath
        ? 'temp-file'
        : (options.storage ?? 'memory');
    let tempDirRef = inheritedTempDirRef;
    if (!options.dbPath && storage === 'temp-file' && tempDirRef === null) {
        tempDirRef = {
            dir: node_fs_1.default.mkdtempSync(node_path_1.default.join(node_os_1.default.tmpdir(), 'sbf-e2e-')),
        };
    }
    const dbPath = options.dbPath ??
        (tempDirRef?.dir ? node_path_1.default.join(tempDirRef.dir, 'app.db') : ':memory:');
    let driver = null;
    let networkSpy;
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
        const handle = {
            controller,
            driver: activeDriver,
            dbPath,
            clock,
            networkSpy: activeNetworkSpy,
            async reopen(overrides = {}) {
                if (dbPath === ':memory:') {
                    throw new Error('Cannot call reopen() on an :memory: SQLite database; use createTestApp({ storage: "temp-file" })');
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
                    return await createTestAppInternal({
                        dbPath,
                        now: overrides.now ?? clock.now(),
                        engineConfig: overrides.engineConfig ?? options.engineConfig,
                        autoInitialize: overrides.autoInitialize ?? true,
                        offlineGuard: overrides.offlineGuard ?? options.offlineGuard,
                    }, transferredRef);
                }
                catch (err) {
                    if (transferredRef?.dir) {
                        node_fs_1.default.rmSync(transferredRef.dir, { recursive: true, force: true });
                        transferredRef.dir = null;
                    }
                    throw err;
                }
            },
            async cleanup() {
                if (!closed) {
                    closed = true;
                    try {
                        await activeDriver.closeAsync();
                    }
                    catch {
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
                    node_fs_1.default.rmSync(dirToClean, { recursive: true, force: true });
                }
                activeTestApps.delete(handle);
            },
        };
        activeTestApps.add(handle);
        return handle;
    }
    catch (err) {
        if (driver) {
            try {
                await driver.closeAsync();
            }
            catch {
                // Ignore close failure during rollback
            }
        }
        if (networkSpy) {
            networkSpy.restore();
        }
        if (tempDirRef?.dir) {
            const dirToClean = tempDirRef.dir;
            tempDirRef.dir = null;
            node_fs_1.default.rmSync(dirToClean, { recursive: true, force: true });
        }
        throw err;
    }
}
async function createTestApp(options = {}) {
    return createTestAppInternal(options, null);
}
async function cleanupAllTestApps() {
    const handles = Array.from(activeTestApps).reverse();
    activeTestApps.clear();
    for (const handle of handles) {
        await handle.cleanup();
    }
}
const activeFakeLlmTimerOwners = new Set();
function cancelAllFakeLlmTimers() {
    for (const owner of Array.from(activeFakeLlmTimerOwners)) {
        owner.cancelTimersSilently();
    }
    activeFakeLlmTimerOwners.clear();
}
function cloneFakeLlmBehavior(behavior) {
    return behavior.mode === 'sequence'
        ? { mode: 'sequence', responses: [...behavior.responses] }
        : behavior;
}
function createFakeLlmProvider(options) {
    let available = options.available ?? true;
    let unavailableReason = options.unavailableReason;
    let currentBehavior = cloneFakeLlmBehavior(options.behavior ?? {
        mode: 'fail',
        errorCode: 'unconfigured',
        errorMessage: 'No scripted fake response configured',
    });
    const calls = [];
    const activeTimers = new Set();
    const cancelResolvers = new Set();
    const timerOwner = {
        cancelTimersSilently() {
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
    const runBehavior = async (behavior, req) => {
        if (behavior.mode === 'succeed') {
            const rawText = (0, contractAdapters_1.buildSchemaAwareFakeJson)(req.jsonSchema, behavior.action, behavior.arguments, behavior.extraProposals);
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
        return new Promise((resolve, reject) => {
            let settled = false;
            const onCancel = () => {
                if (settled)
                    return;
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
                if (settled)
                    return;
                settled = true;
                activeTimers.delete(timer);
                cancelResolvers.delete(onCancel);
                if (activeTimers.size === 0) {
                    activeFakeLlmTimerOwners.delete(timerOwner);
                }
                if (behavior.afterDelay) {
                    runBehavior(behavior.afterDelay, req).then(resolve, reject);
                }
                else {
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
    const provider = {
        tier: options.tier,
        calls,
        availabilityChecks: 0,
        cancelCount: 0,
        releaseCount: 0,
        setAvailable(nextAvailable, reason) {
            available = nextAvailable;
            unavailableReason = reason;
        },
        setBehavior(behavior) {
            currentBehavior = cloneFakeLlmBehavior(behavior);
        },
        async isAvailable() {
            provider.availabilityChecks += 1;
            return available
                ? { available: true }
                : { available: false, reason: unavailableReason ?? 'unavailable' };
        },
        async generate(req) {
            calls.push(req);
            let nextBehavior;
            if (currentBehavior.mode === 'sequence') {
                const popped = currentBehavior.responses.shift();
                nextBehavior = popped ?? {
                    mode: 'fail',
                    errorCode: 'sequence_exhausted',
                    errorMessage: 'No more scripted responses',
                };
            }
            else {
                nextBehavior = currentBehavior;
            }
            return runBehavior(nextBehavior, req);
        },
        async cancel() {
            provider.cancelCount += 1;
            timerOwner.cancelTimersSilently();
        },
        async release() {
            provider.releaseCount += 1;
            await provider.cancel?.();
        },
    };
    return provider;
}
function createFakeSpeechAdapter(options) {
    let available = options.available ?? true;
    let transcript = options.transcript ?? '';
    const transcriptQueue = [...(options.transcripts ?? [])];
    let startError = options.startError;
    const stopError = options.stopError;
    const partials = options.partials ?? [];
    const durationMs = options.durationMs ?? 1200;
    const isAvailableCalls = [];
    const startCalls = [];
    const adapter = {
        kind: options.kind,
        isAvailableCalls,
        startCalls,
        stopCount: 0,
        abortCount: 0,
        setAvailable(next) {
            available = next;
        },
        setTranscript(next) {
            transcript = next;
        },
        setStartError(err) {
            startError = err;
        },
        async isAvailable(locale) {
            isAvailableCalls.push(locale);
            return typeof available === 'function' ? available(locale) : available;
        },
        async start(startOptions) {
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
        async stop() {
            adapter.stopCount += 1;
            if (stopError) {
                throw typeof stopError === 'string' ? new Error(stopError) : stopError;
            }
            const nextText = transcriptQueue.length > 0 ? transcriptQueue.shift() : transcript;
            return {
                transcript: nextText,
                provider: options.kind,
                durationMs,
            };
        },
        async abort() {
            adapter.abortCount += 1;
        },
    };
    return adapter;
}
