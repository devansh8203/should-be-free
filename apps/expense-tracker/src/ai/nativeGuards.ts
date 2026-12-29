import { Platform } from 'react-native';
import {
  requireAppleAi,
  requireExpoAudio,
  requireExpoDevice,
  requireExpoDocumentPicker,
  requireExpoFileSystem,
  requireExpoLocalization,
  requireExpoModulesCore,
  requireExpoSharing,
  requireExpoSpeechRecognition,
  requireLlamaRn,
  requireWhisperRn,
  type WhisperRnModule,
} from './nativeLoader';

export type ExpoModulesCoreModule = typeof import('expo-modules-core');
export type ExpoSpeechRecognitionPkg = typeof import('expo-speech-recognition');
export type WhisperRnPkg = WhisperRnModule;
export type ExpoAudioPkg = typeof import('expo-audio');
export type AppleAiPkg = typeof import('@react-native-ai/apple');
export type LlamaRnPkg = typeof import('llama.rn');
export type ExpoDevicePkg = typeof import('expo-device');
export type ExpoFileSystemPkg = typeof import('expo-file-system');
export type ExpoLocalizationPkg = typeof import('expo-localization');
export type ExpoSharingPkg = typeof import('expo-sharing');
export type ExpoDocumentPickerPkg = typeof import('expo-document-picker');

let cachedSpeechRecognition: ExpoSpeechRecognitionPkg | null = null;
let cachedDevice: ExpoDevicePkg | null = null;
let cachedLocalization: ExpoLocalizationPkg | null = null;

export async function loadExpoModulesCore(): Promise<ExpoModulesCoreModule | null> {
  return requireExpoModulesCore();
}

export async function safeRequireOptionalNativeModule<
  T = Record<string, unknown>,
>(moduleName: string): Promise<T | null> {
  try {
    const core = requireExpoModulesCore();
    if (!core || typeof core.requireOptionalNativeModule !== 'function') {
      return null;
    }
    return core.requireOptionalNativeModule<T>(moduleName) ?? null;
  } catch {
    return null;
  }
}

export async function loadExpoSpeechRecognition(): Promise<ExpoSpeechRecognitionPkg | null> {
  const mod = requireExpoSpeechRecognition();
  if (mod) {
    cachedSpeechRecognition = mod;
  }
  return mod;
}

export function getCachedExpoSpeechRecognition(): ExpoSpeechRecognitionPkg | null {
  return cachedSpeechRecognition;
}

export async function loadWhisperRn(): Promise<WhisperRnPkg | null> {
  return requireWhisperRn();
}

export async function loadExpoAudio(): Promise<ExpoAudioPkg | null> {
  return requireExpoAudio();
}

export async function loadAppleAi(): Promise<AppleAiPkg | null> {
  if (Platform.OS !== 'ios') {
    return null;
  }
  return requireAppleAi();
}

export async function loadLlamaRn(): Promise<LlamaRnPkg | null> {
  return requireLlamaRn();
}

export async function loadExpoDevice(): Promise<ExpoDevicePkg | null> {
  const mod = requireExpoDevice();
  if (mod) {
    cachedDevice = mod;
  }
  return mod;
}

export function getCachedExpoDevice(): ExpoDevicePkg | null {
  return cachedDevice;
}

export async function loadExpoFileSystem(): Promise<ExpoFileSystemPkg | null> {
  return requireExpoFileSystem();
}

export async function loadExpoLocalization(): Promise<ExpoLocalizationPkg | null> {
  const mod = requireExpoLocalization();
  if (mod) {
    cachedLocalization = mod;
  }
  return mod;
}

export function getCachedExpoLocalization(): ExpoLocalizationPkg | null {
  return cachedLocalization;
}

export async function loadExpoSharing(): Promise<ExpoSharingPkg | null> {
  return requireExpoSharing();
}

export async function loadExpoDocumentPicker(): Promise<ExpoDocumentPickerPkg | null> {
  return requireExpoDocumentPicker();
}

export function resetNativeGuardsCacheForTesting(): void {
  cachedSpeechRecognition = null;
  cachedDevice = null;
  cachedLocalization = null;
}
