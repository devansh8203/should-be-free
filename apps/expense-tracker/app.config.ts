import type { ConfigContext, ExpoConfig } from 'expo/config';

const MICROPHONE_PERMISSION_COPY =
  'Allow Should-Be-Free to use the microphone for 100% offline voice expense entry.';
const SPEECH_PERMISSION_COPY =
  'Allow Should-Be-Free to transcribe your voice privately on-device.';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Should-Be-Free',
  slug: 'should-be-free',
  version: '0.1.0',
  scheme: 'shouldbefree',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  ios: {
    bundleIdentifier: 'com.shouldbefree.expensetracker',
    deploymentTarget: '16.4',
    supportsTablet: false,
  },
  android: {
    package: 'com.shouldbefree.expensetracker',
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#0F766E',
    },
  },
  web: {
    favicon: './assets/favicon.png',
  },
  experiments: {
    typedRoutes: true,
  },
  plugins: [
    'expo-router',
    'expo-sqlite',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#FAF9F6',
        image: './assets/splash-icon.png',
        imageWidth: 160,
        dark: {
          backgroundColor: '#111315',
          image: './assets/splash-icon.png',
        },
      },
    ],
    [
      'expo-speech-recognition',
      {
        microphonePermission: MICROPHONE_PERMISSION_COPY,
        speechRecognitionPermission: SPEECH_PERMISSION_COPY,
        androidSpeechServicePackages: [
          'com.google.android.googlequicksearchbox',
          'com.google.android.as',
        ],
      },
    ],
    [
      'llama.rn',
      {
        enableEntitlements: true,
        entitlementsProfile: ['development', 'preview', 'production'],
        forceCxx20: true,
        enableOpenCLAndHexagon: true,
      },
    ],
    [
      'expo-build-properties',
      {
        ios: {
          deploymentTarget: '16.4',
        },
        android: {
          extraProguardRules: [
            '-keep class com.rnllama.** { *; }',
            '-keep class com.rnwhisper.** { *; }',
            '',
          ].join('\n'),
        },
      },
    ],
    [
      'expo-audio',
      {
        microphonePermission: MICROPHONE_PERMISSION_COPY,
        recordAudioAndroid: true,
        enableBackgroundPlayback: false,
      },
    ],
    [
      '@react-native-ai/apple',
      {
        privateCloudCompute: false,
      },
    ],
  ],
});
