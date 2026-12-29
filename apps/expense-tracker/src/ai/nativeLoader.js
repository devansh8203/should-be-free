export function requireExpoModulesCore() {
  try {
    return require('expo-modules-core');
  } catch {
    return null;
  }
}

export function requireExpoSpeechRecognition() {
  try {
    return require('expo-speech-recognition');
  } catch {
    return null;
  }
}

export function requireWhisperRn() {
  try {
    return require('whisper.rn/index');
  } catch {
    return null;
  }
}

export function requireExpoAudio() {
  try {
    return require('expo-audio');
  } catch {
    return null;
  }
}

export function requireAppleAi() {
  try {
    return require('@react-native-ai/apple');
  } catch {
    return null;
  }
}

export function requireLlamaRn() {
  try {
    return require('llama.rn');
  } catch {
    return null;
  }
}

export function requireExpoDevice() {
  try {
    return require('expo-device');
  } catch {
    return null;
  }
}

export function requireExpoFileSystem() {
  try {
    return require('expo-file-system');
  } catch {
    return null;
  }
}

export function requireExpoLocalization() {
  try {
    return require('expo-localization');
  } catch {
    return null;
  }
}

export function requireExpoSharing() {
  try {
    return require('expo-sharing');
  } catch {
    return null;
  }
}

export function requireExpoDocumentPicker() {
  try {
    return require('expo-document-picker');
  } catch {
    return null;
  }
}
