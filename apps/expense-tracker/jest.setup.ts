/* global jest */
import React from 'react';

jest.mock('expo-haptics', () => ({
  ImpactFeedbackStyle: {
    Light: 'light',
    Medium: 'medium',
    Heavy: 'heavy',
  },
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
  impactAsync: jest.fn(async () => undefined),
  selectionAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-router', () => {
  const routerMock = {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true),
  };
  function StackComponent({ children }: { children?: React.ReactNode }) {
    return children ?? null;
  }
  function StackScreen() {
    return null;
  }
  StackComponent.Screen = StackScreen;
  function TabsComponent({ children }: { children?: React.ReactNode }) {
    return children ?? null;
  }
  function TabsScreen() {
    return null;
  }
  TabsComponent.Screen = TabsScreen;

  return {
    useRouter: jest.fn(() => routerMock),
    useLocalSearchParams: jest.fn(() => ({})),
    useSegments: jest.fn(() => []),
    Stack: StackComponent,
    Tabs: TabsComponent,
    Link: ({ children }: { children?: React.ReactNode }) => children ?? null,
    Redirect: () => null,
  };
});

jest.mock('expo-linking', () => ({
  useLinkingURL: jest.fn(() => null),
  getInitialURL: jest.fn(async () => null),
  addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  openURL: jest.fn(async () => true),
  canOpenURL: jest.fn(async () => true),
  createURL: jest.fn((path: string) => `shouldbefree://${path}`),
}));

jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    isRecognitionAvailable: jest.fn(() => false),
    getSupportedLocales: jest.fn(async () => ({
      locales: [],
      installedLocales: [],
    })),
    getSpeechRecognitionServices: jest.fn(() => []),
    requestPermissionsAsync: jest.fn(async () => ({ granted: false })),
    getPermissionsAsync: jest.fn(async () => ({ granted: false })),
    start: jest.fn(),
    stop: jest.fn(),
    abort: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

jest.mock('expo-audio', () => {
  const MockAudioStream = jest.fn().mockImplementation(() => ({
    sampleRate: 16000,
    channels: 1,
    isStreaming: false,
    start: jest.fn(async () => undefined),
    stop: jest.fn(),
    startFileRecordingAsync: jest.fn(async () => ({
      uri: 'file:///tmp/mock-recording.wav',
    })),
    stopFileRecordingAsync: jest.fn(async () => ({
      uri: 'file:///tmp/mock-recording.wav',
      duration: 1.5,
      size: 48044,
      sampleRate: 16000,
      channels: 1,
      encoding: 'int16',
    })),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  }));

  return {
    AudioModule: {
      AudioStream: MockAudioStream,
    },
    requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: false })),
    getRecordingPermissionsAsync: jest.fn(async () => ({ granted: false })),
    setAudioModeAsync: jest.fn(async () => undefined),
  };
});

jest.mock('llama.rn', () => ({
  initLlama: jest.fn(async () => {
    throw new Error('llama.rn native module is unavailable in Jest');
  }),
  releaseAllLlama: jest.fn(async () => undefined),
}));

jest.mock('whisper.rn/index', () => ({
  initWhisper: jest.fn(async () => {
    throw new Error('whisper.rn native module is unavailable in Jest');
  }),
  releaseAllWhisper: jest.fn(async () => undefined),
}));

jest.mock('@react-native-ai/apple', () => ({
  AppleFoundationModels: {},
  apple: {
    getModelInfo: jest.fn(async () => ({
      model: 'system',
      availability: 'deviceNotEligible',
      supportsLocale: false,
      supportedLanguages: [],
      supportsTokenCounting: false,
      supportsImagePrompts: false,
      supportsDynamicProfiles: false,
      supportsVisionTools: false,
      supportsSpotlightTool: false,
      supportsReasoning: false,
    })),
  },
  createAppleProvider: jest.fn(),
  AppleLLMErrorCodes: {},
}));

jest.mock('expo-device', () => ({
  isDevice: false,
  totalMemory: 6 * 1024 * 1024 * 1024,
  modelName: 'TestDevice',
  osName: 'TestOS',
  osVersion: '1.0',
}));

jest.mock('expo-localization', () => ({
  getLocales: jest.fn(() => [
    {
      languageTag: 'en-IN',
      currencyCode: 'INR',
      regionCode: 'IN',
    },
  ]),
  getCalendars: jest.fn(() => [
    {
      timeZone: 'Asia/Kolkata',
    },
  ]),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({
    canceled: true,
    assets: null,
  })),
}));

jest.mock('expo-file-system', () => {
  class MockFileHandle {
    readBytes = jest.fn(() => new Uint8Array(0));
    close = jest.fn();
  }
  class MockFile {
    uri: string;
    exists = false;
    size = 0;
    constructor(...parts: unknown[]) {
      this.uri = parts
        .map((p) =>
          typeof p === 'string'
            ? p
            : p && typeof p === 'object' && 'uri' in p
              ? String((p as { uri: string }).uri)
              : '',
        )
        .filter(Boolean)
        .join('/');
    }
    open = jest.fn(() => new MockFileHandle());
    bytes = jest.fn(async () => new Uint8Array(0));
    text = jest.fn(async () => '');
    write = jest.fn();
    move = jest.fn();
    delete = jest.fn();
    static createDownloadTask = jest.fn();
  }
  class MockDirectory {
    uri: string;
    exists = true;
    constructor(...parts: unknown[]) {
      this.uri = parts
        .map((p) =>
          typeof p === 'string'
            ? p
            : p && typeof p === 'object' && 'uri' in p
              ? String((p as { uri: string }).uri)
              : '',
        )
        .filter(Boolean)
        .join('/');
    }
    create = jest.fn();
  }
  return {
    Paths: {
      document: new MockDirectory('file:///mock-document'),
      cache: new MockDirectory('file:///mock-cache'),
      availableDiskSpace: 10 * 1024 * 1024 * 1024,
    },
    Directory: MockDirectory,
    File: MockFile,
    FileMode: {
      ReadOnly: 'r',
      WriteOnly: 'w',
      ReadWrite: 'rw',
    },
    DownloadTask: {
      fromSavable: jest.fn(),
    },
  };
});

jest.mock('react-native-safe-area-context', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { View } =
    jest.requireActual<typeof import('react-native')>('react-native');
  function SafeAreaProviderMock({ children }: { children?: React.ReactNode }) {
    return ReactActual.createElement(View, null, children);
  }
  function SafeAreaViewMock({
    children,
    ...rest
  }: {
    children?: React.ReactNode;
    [key: string]: unknown;
  }) {
    return ReactActual.createElement(View, rest, children);
  }
  return {
    SafeAreaProvider: SafeAreaProviderMock,
    SafeAreaView: SafeAreaViewMock,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});

jest.mock('expo-system-ui', () => ({
  setBackgroundColorAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-status-bar', () => ({
  StatusBar: () => null,
}));

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => true),
  hideAsync: jest.fn(async () => true),
}));
