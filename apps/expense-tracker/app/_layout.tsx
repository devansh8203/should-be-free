import React, { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';

import { UndoToast } from '../src/components';
import { parseCaptureDeepLink } from '../src/services/appController';
import {
  getAppRuntime,
  hasAppRuntime,
  initAppRuntime,
  useAiStore,
  useLedgerStore,
  useSettingsStore,
} from '../src/state';
import { getLocalDateIso, ThemeProvider, useAppTheme } from '../src/theme';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

function RootShell(): React.JSX.Element {
  const theme = useAppTheme();
  const router = useRouter();
  const initialized = useLedgerStore((s) => s.initialized);
  const undoState = useLedgerStore((s) => s.undoState);
  const undoLastCommit = useLedgerStore((s) => s.undoLastCommit);
  const dismissUndo = useLedgerStore((s) => s.dismissUndo);
  const pendingDeepLinkRef = useRef<'voice' | 'text' | null>(null);
  const bgReleaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;
    const boot = async () => {
      try {
        const runtime = await initAppRuntime();
        if (!active) return;
        await useSettingsStore.getState().load();
        await useLedgerStore.getState().refreshAll();
        useLedgerStore.getState().setInitialized(true);
        void useAiStore.getState().refreshCapabilities();
        void runtime.engine.warmup().catch(() => undefined);
      } catch {
        // Error captured in stores if needed
      } finally {
        void SplashScreen.hideAsync().catch(() => undefined);
      }
    };
    void boot();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (initialized && pendingDeepLinkRef.current) {
      const mode = pendingDeepLinkRef.current;
      pendingDeepLinkRef.current = null;
      router.push(`/capture?mode=${mode}`);
    }
  }, [initialized, router]);

  useEffect(() => {
    const handleUrl = (url: string | null) => {
      if (!url) return;
      const parsed = parseCaptureDeepLink(url);
      if (!parsed) return;
      if (useLedgerStore.getState().initialized) {
        router.push(`/capture?mode=${parsed.mode}`);
      } else {
        pendingDeepLinkRef.current = parsed.mode;
      }
    };

    void Linking.getInitialURL()
      .then(handleUrl)
      .catch(() => undefined);

    const urlSub = Linking.addEventListener('url', (event) => {
      handleUrl(event.url);
    });

    return () => {
      urlSub.remove();
    };
  }, [router]);

  useEffect(() => {
    const onAppStateChange = (nextState: AppStateStatus) => {
      if (!hasAppRuntime()) {
        return;
      }
      if (nextState === 'active') {
        if (bgReleaseTimerRef.current) {
          clearTimeout(bgReleaseTimerRef.current);
          bgReleaseTimerRef.current = null;
        }
        void useLedgerStore
          .getState()
          .materializeDueRecurring(getLocalDateIso())
          .catch(() => undefined);
      } else if (nextState === 'background') {
        if (bgReleaseTimerRef.current) {
          clearTimeout(bgReleaseTimerRef.current);
        }
        bgReleaseTimerRef.current = setTimeout(() => {
          if (hasAppRuntime()) {
            void getAppRuntime()
              .engine.releaseResources()
              .catch(() => undefined);
          }
        }, 60_000);
      }
    };

    const appStateSub = AppState.addEventListener('change', onAppStateChange);
    const memSub = AppState.addEventListener('memoryWarning', () => {
      if (hasAppRuntime()) {
        void getAppRuntime()
          .engine.releaseResources()
          .catch(() => undefined);
      }
    });

    return () => {
      appStateSub.remove();
      memSub.remove();
      if (bgReleaseTimerRef.current) {
        clearTimeout(bgReleaseTimerRef.current);
        bgReleaseTimerRef.current = null;
      }
    };
  }, []);

  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="capture" options={{ presentation: 'modal' }} />
        <Stack.Screen
          name="transaction/[id]"
          options={{ presentation: 'modal' }}
        />
        <Stack.Screen name="settings/accounts" />
        <Stack.Screen name="settings/categories" />
        <Stack.Screen name="settings/recurring" />
        <Stack.Screen name="settings/ai" />
        <Stack.Screen name="settings/widgets" />
        <Stack.Screen name="settings/preferences" />
        <Stack.Screen name="settings/backup" />
      </Stack>

      <UndoToast
        visible={Boolean(undoState)}
        message={undoState?.message ?? ''}
        onUndo={() => {
          void undoLastCommit();
        }}
        onDismiss={dismissUndo}
      />

      <StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} />
    </>
  );
}

export default function RootLayout(): React.JSX.Element {
  const themeMode = useSettingsStore((s) => s.theme);

  return (
    <SafeAreaProvider>
      <ThemeProvider themeMode={themeMode}>
        <RootShell />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
