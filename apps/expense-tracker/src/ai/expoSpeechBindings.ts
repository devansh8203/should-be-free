import { Platform } from 'react-native';
import type {
  OsSttBindings,
  OsSttErrorEvent,
  OsSttResultEvent,
  OsSttStartParams,
  OsSttSubscription,
  OsSttVolumeEvent,
} from '@should-be-free/local-action-engine';

import {
  getCachedExpoSpeechRecognition,
  loadExpoSpeechRecognition,
} from './nativeGuards';

export async function ensureOsSpeechPermissionsAsync(): Promise<boolean> {
  const pkg = await loadExpoSpeechRecognition();
  const mod = pkg?.ExpoSpeechRecognitionModule;
  if (!mod) {
    return false;
  }
  try {
    const current = await mod.getPermissionsAsync();
    if (current.granted) {
      return true;
    }
    const requested = await mod.requestPermissionsAsync();
    return Boolean(requested.granted);
  } catch {
    return false;
  }
}

export async function getSupportedOfflineSpeechLocales(): Promise<string[]> {
  const pkg = await loadExpoSpeechRecognition();
  const mod = pkg?.ExpoSpeechRecognitionModule;
  if (!mod) {
    return [];
  }
  try {
    if (!mod.isRecognitionAvailable()) {
      return [];
    }
    const primary = await mod.getSupportedLocales({});
    if (primary.installedLocales && primary.installedLocales.length > 0) {
      return primary.installedLocales;
    }
    if (Platform.OS === 'android') {
      const services = mod.getSpeechRecognitionServices?.() ?? [];
      if (services.includes('com.google.android.as')) {
        const googleSvc = await mod.getSupportedLocales({
          androidRecognitionServicePackage: 'com.google.android.as',
        });
        if (
          googleSvc.installedLocales &&
          googleSvc.installedLocales.length > 0
        ) {
          return googleSvc.installedLocales;
        }
        return googleSvc.locales ?? [];
      }
    }
    return primary.locales ?? [];
  } catch {
    return [];
  }
}

type ListenerEvent = 'result' | 'volumechange' | 'error' | 'end';

interface PendingListener {
  event: ListenerEvent;
  listener: (ev: unknown) => void;
  removed: boolean;
  nativeSub: OsSttSubscription | null;
}

export function createNativeOsSttBindings(): OsSttBindings {
  const pendingListeners: PendingListener[] = [];

  const attachListenerToModule = (
    mod: NonNullable<ReturnType<typeof getCachedExpoSpeechRecognition>>['ExpoSpeechRecognitionModule'],
    entry: PendingListener,
  ) => {
    if (entry.removed || entry.nativeSub) {
      return;
    }
    if (entry.event === 'result') {
      entry.nativeSub = mod.addListener(
        'result',
        entry.listener as (ev: OsSttResultEvent) => void,
      );
    } else if (entry.event === 'volumechange') {
      entry.nativeSub = mod.addListener(
        'volumechange',
        entry.listener as (ev: OsSttVolumeEvent) => void,
      );
    } else if (entry.event === 'error') {
      entry.nativeSub = mod.addListener(
        'error',
        entry.listener as (ev: OsSttErrorEvent) => void,
      );
    } else {
      entry.nativeSub = mod.addListener(
        'end',
        entry.listener as () => void,
      );
    }
  };

  function addListener(
    event: 'result',
    listener: (ev: OsSttResultEvent) => void,
  ): OsSttSubscription;
  function addListener(
    event: 'volumechange',
    listener: (ev: OsSttVolumeEvent) => void,
  ): OsSttSubscription;
  function addListener(
    event: 'error',
    listener: (ev: OsSttErrorEvent) => void,
  ): OsSttSubscription;
  function addListener(event: 'end', listener: () => void): OsSttSubscription;
  function addListener(
    event: ListenerEvent,
    listener:
      | ((ev: OsSttResultEvent) => void)
      | ((ev: OsSttVolumeEvent) => void)
      | ((ev: OsSttErrorEvent) => void)
      | (() => void),
  ): OsSttSubscription {
    const entry: PendingListener = {
      event,
      listener: listener as (ev: unknown) => void,
      removed: false,
      nativeSub: null,
    };
    const cached = getCachedExpoSpeechRecognition();
    if (cached?.ExpoSpeechRecognitionModule) {
      attachListenerToModule(cached.ExpoSpeechRecognitionModule, entry);
    } else {
      pendingListeners.push(entry);
    }
    return {
      remove() {
        entry.removed = true;
        entry.nativeSub?.remove();
        entry.nativeSub = null;
      },
    };
  }

  return {
    async isRecognitionAvailable(): Promise<boolean> {
      const pkg = await loadExpoSpeechRecognition();
      const mod = pkg?.ExpoSpeechRecognitionModule;
      if (!mod) {
        return false;
      }
      try {
        return Boolean(mod.isRecognitionAvailable());
      } catch {
        return false;
      }
    },

    async getSupportedLocales(): Promise<{
      locales: string[];
      installedLocales?: string[];
    }> {
      const pkg = await loadExpoSpeechRecognition();
      const mod = pkg?.ExpoSpeechRecognitionModule;
      if (!mod) {
        return { locales: [], installedLocales: [] };
      }
      const primary = await mod.getSupportedLocales({});
      if (
        Platform.OS === 'android' &&
        (!primary.installedLocales || primary.installedLocales.length === 0)
      ) {
        const services = mod.getSpeechRecognitionServices?.() ?? [];
        if (services.includes('com.google.android.as')) {
          const fallback = await mod.getSupportedLocales({
            androidRecognitionServicePackage: 'com.google.android.as',
          });
          if (
            fallback.installedLocales &&
            fallback.installedLocales.length > 0
          ) {
            return fallback;
          }
        }
      }
      return primary;
    },

    async start(params: OsSttStartParams): Promise<void> {
      const pkg = await loadExpoSpeechRecognition();
      const mod = pkg?.ExpoSpeechRecognitionModule;
      if (!mod) {
        throw new Error('OS speech recognition module is unavailable.');
      }

      const granted = await ensureOsSpeechPermissionsAsync();
      if (!granted) {
        throw new Error(
          'Microphone or speech recognition permission was denied.',
        );
      }

      while (pendingListeners.length > 0) {
        const entry = pendingListeners.shift();
        if (entry) {
          attachListenerToModule(mod, entry);
        }
      }

      mod.start({
        lang: params.lang,
        requiresOnDeviceRecognition: params.requiresOnDeviceRecognition,
        interimResults: params.interimResults,
        iosTaskHint: 'confirmation',
        androidIntentOptions: {
          EXTRA_LANGUAGE_MODEL: 'web_search',
          EXTRA_PREFER_OFFLINE: params.requiresOnDeviceRecognition,
        },
        contextualStrings: params.contextualStrings,
        volumeChangeEventOptions: {
          enabled: true,
          intervalMillis: 100,
        },
      });
    },

    async stop(): Promise<void> {
      const pkg = await loadExpoSpeechRecognition();
      pkg?.ExpoSpeechRecognitionModule?.stop();
    },

    async abort(): Promise<void> {
      const pkg = await loadExpoSpeechRecognition();
      pkg?.ExpoSpeechRecognitionModule?.abort();
    },

    addListener,
  };
}
