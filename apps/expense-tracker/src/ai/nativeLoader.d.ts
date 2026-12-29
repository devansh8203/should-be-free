export interface WhisperContextNative {
  transcribe(
    filePathOrBase64: string | number,
    options?: {
      language?: string;
      prompt?: string;
    },
  ): {
    stop: () => Promise<void>;
    promise: Promise<{ result: string }>;
  };
  release(): Promise<void>;
}

export interface WhisperRnModule {
  initWhisper(options: {
    filePath: string | number;
    useGpu?: boolean;
    useCoreMLIos?: boolean;
  }): Promise<WhisperContextNative>;
  releaseAllWhisper(): Promise<void>;
}

export function requireExpoModulesCore(): typeof import('expo-modules-core') | null;
export function requireExpoSpeechRecognition(): typeof import('expo-speech-recognition') | null;
export function requireWhisperRn(): WhisperRnModule | null;
export function requireExpoAudio(): typeof import('expo-audio') | null;
export function requireAppleAi(): typeof import('@react-native-ai/apple') | null;
export function requireLlamaRn(): typeof import('llama.rn') | null;
export function requireExpoDevice(): typeof import('expo-device') | null;
export function requireExpoFileSystem(): typeof import('expo-file-system') | null;
export function requireExpoLocalization(): typeof import('expo-localization') | null;
export function requireExpoSharing(): typeof import('expo-sharing') | null;
export function requireExpoDocumentPicker(): typeof import('expo-document-picker') | null;
