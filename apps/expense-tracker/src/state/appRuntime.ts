import type {
  AppleFMAvailability,
  LocalActionEngine,
  ModelManager,
} from '@should-be-free/local-action-engine';

import type { DatabaseDriver } from '../db/driver';
import { createExpoSqliteDriver } from '../db/expoSqliteDriver';
import {
  createModelRegistryRepository,
  type ModelRegistryRepository,
} from '../db/repositories/modelRegistryRepo';
import {
  createSettingsRepository,
  type SettingsRepository,
} from '../db/repositories/settingsRepo';
import {
  createAppController,
  type AppController,
} from '../services/appController';
import {
  createNativeAiRuntime,
  getSupportedOfflineSpeechLocales,
  loadExpoDevice,
  loadExpoLocalization,
} from '../ai';

export interface AppRuntime {
  driver: DatabaseDriver;
  controller: AppController;
  engine: LocalActionEngine;
  modelManager: ModelManager;
  settingsRepo: SettingsRepository;
  modelRegistryRepo: ModelRegistryRepository;
  appleFMAvailabilityProbe: () => Promise<AppleFMAvailability>;
  getOsSttLocales: () => Promise<string[]>;
  preloadActiveLlm?: () => Promise<void>;
}

export interface InitAppRuntimeOptions {
  driver?: DatabaseDriver;
  createDriver?: () => Promise<DatabaseDriver>;
  nowProvider?: () => Date;
  engine?: LocalActionEngine;
  modelManager?: ModelManager;
  appleFMAvailabilityProbe?: () => Promise<AppleFMAvailability>;
  getOsSttLocales?: () => Promise<string[]>;
  preloadActiveLlm?: () => Promise<void>;
}

let activeRuntime: AppRuntime | null = null;
let initPromise: Promise<AppRuntime> | null = null;

export function hasAppRuntime(): boolean {
  return activeRuntime !== null;
}

export function getAppRuntime(): AppRuntime {
  if (!activeRuntime) {
    throw new Error(
      'AppRuntime is not initialized; call initAppRuntime() first.',
    );
  }
  return activeRuntime;
}

export function setAppRuntimeForTesting(runtime: AppRuntime | null): void {
  activeRuntime = runtime;
  initPromise = null;
}

export async function initAppRuntime(
  options: InitAppRuntimeOptions = {},
): Promise<AppRuntime> {
  if (activeRuntime) {
    return activeRuntime;
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    const driver =
      options.driver ??
      (options.createDriver
        ? await options.createDriver()
        : await createExpoSqliteDriver('should_be_free.db'));

    const settingsRepo = createSettingsRepository(driver, options.nowProvider);
    const modelRegistryRepo = createModelRegistryRepository(
      driver,
      options.nowProvider,
    );

    const nativeAi = createNativeAiRuntime({
      modelRegistryRepo,
      settingsRepo,
      nowProvider: options.nowProvider,
    });

    const engine = options.engine ?? nativeAi.engine;
    const modelManager = options.modelManager ?? nativeAi.modelManager;
    const appleFMAvailabilityProbe =
      options.appleFMAvailabilityProbe ?? nativeAi.appleFMAvailabilityProbe;
    const getOsSttLocales =
      options.getOsSttLocales ?? getSupportedOfflineSpeechLocales;
    const preloadActiveLlm =
      options.preloadActiveLlm ??
      (options.engine ? undefined : nativeAi.preloadActiveLlm);

    const controller = createAppController({
      driver,
      engine,
      engineConfig: options.engine
        ? { modelManager }
        : {
            modelManager,
            tier0Provider: nativeAi.tier0Provider,
            tier1Provider: nativeAi.tier1Provider,
          },
      nowProvider: options.nowProvider,
    });

    await controller.initialize();
    void Promise.allSettled([loadExpoDevice(), loadExpoLocalization()]);

    const runtime: AppRuntime = {
      driver,
      controller,
      engine,
      modelManager,
      settingsRepo,
      modelRegistryRepo,
      appleFMAvailabilityProbe,
      getOsSttLocales,
      preloadActiveLlm,
    };
    activeRuntime = runtime;
    return runtime;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

export async function closeAppRuntime(): Promise<void> {
  const current = activeRuntime;
  activeRuntime = null;
  initPromise = null;
  if (!current) {
    return;
  }
  await current.engine.releaseResources().catch(() => undefined);
  await current.driver.closeAsync().catch(() => undefined);
}
