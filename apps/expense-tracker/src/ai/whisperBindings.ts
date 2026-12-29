import type {
  WhisperAudioRecorder,
  WhisperContextLike,
  WhisperRnBindings,
  WhisperTranscribeOptions,
} from '@should-be-free/local-action-engine';

import { loadExpoAudio, loadWhisperRn } from './nativeGuards';

export interface WhisperBindingsOptions {
  getModelUri: () => Promise<string | null> | string | null;
}

export function computeRmsLevelFromInt16(pcmBuffer: ArrayBuffer): number {
  if (!pcmBuffer || typeof pcmBuffer.byteLength !== 'number' || pcmBuffer.byteLength < 2) {
    return -2;
  }
  const samples = new Int16Array(pcmBuffer);
  if (samples.length === 0) {
    return -2;
  }
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const normalized = samples[i] / 32768;
    sumSq += normalized * normalized;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  if (rms <= 1e-4) {
    return -2;
  }
  const db = 20 * Math.log10(rms); // ~ [-80, 0]
  const clamped = Math.max(-60, Math.min(0, db));
  return -2 + ((clamped + 60) / 60) * 12; // map to [-2, 10] matching OS STT
}

interface ActiveStreamSession {
  stream: InstanceType<
    Awaited<ReturnType<typeof loadExpoAudio>> extends infer P
      ? P extends { AudioModule: { AudioStream: infer C } }
        ? C extends new (...args: never[]) => infer R
          ? new (...args: never[]) => R
          : never
        : never
      : never
  >;
  subscription: { remove(): void } | null;
}

export function createExpoWhisperAudioRecorder(): WhisperAudioRecorder {
  let activeSession: ActiveStreamSession | null = null;

  return {
    async isAvailable(): Promise<boolean> {
      const audio = await loadExpoAudio();
      return Boolean(audio?.AudioModule?.AudioStream);
    },

    async startRecording({
      sampleRateHz,
      channels,
      onVolumeChange,
    }): Promise<void> {
      const audio = await loadExpoAudio();
      if (!audio?.AudioModule?.AudioStream) {
        throw new Error('expo-audio AudioStream is unavailable.');
      }

      const perm = await audio.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        throw new Error('Microphone permission denied.');
      }

      await audio.setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        interruptionMode: 'doNotMix',
      });

      const stream = new audio.AudioModule.AudioStream({
        sampleRate: sampleRateHz,
        channels,
        encoding: 'int16',
      });

      const subscription = onVolumeChange
        ? stream.addListener('audioStreamBuffer', (buf) => {
            onVolumeChange(computeRmsLevelFromInt16(buf.data));
          })
        : null;

      activeSession = {
        stream: stream as ActiveStreamSession['stream'],
        subscription,
      };

      await stream.start();
      await stream.startFileRecordingAsync({
        directory: 'cache',
        format: 'wav',
      });
    },

    async stopRecording(): Promise<{ audioPath: string; durationMs: number }> {
      if (!activeSession) {
        throw new Error('No active Whisper audio recording session.');
      }
      const { stream, subscription } = activeSession;
      activeSession = null;
      try {
        subscription?.remove();
        const fileResult = await stream.stopFileRecordingAsync();
        return {
          audioPath: fileResult.uri,
          durationMs: Math.max(0, Math.round(fileResult.duration * 1000)),
        };
      } finally {
        try {
          stream.stop();
        } catch {
          // Ignore stop cleanup error
        }
      }
    },

    async abortRecording(): Promise<void> {
      if (!activeSession) {
        return;
      }
      const { stream, subscription } = activeSession;
      activeSession = null;
      subscription?.remove();
      try {
        await stream.stopFileRecordingAsync();
      } catch {
        // Ignore abort errors
      }
      try {
        stream.stop();
      } catch {
        // Ignore
      }
    },
  };
}

export function createNativeWhisperBindings(
  options: WhisperBindingsOptions,
): WhisperRnBindings {
  const recorder = createExpoWhisperAudioRecorder();

  return {
    getModelUri: options.getModelUri,
    recorder,

    async initWhisper({ filePath, useGpu }): Promise<WhisperContextLike> {
      const whisper = await loadWhisperRn();
      if (!whisper || typeof whisper.initWhisper !== 'function') {
        throw new Error('whisper.rn native module is unavailable.');
      }

      const ctx = await whisper.initWhisper({
        filePath,
        useGpu,
        useCoreMLIos: false,
      });

      return {
        transcribe(audioPath: string, opts: WhisperTranscribeOptions) {
          const handle = ctx.transcribe(audioPath, {
            language: opts.language,
            ...(opts.prompt ? { prompt: opts.prompt } : {}),
          });
          return {
            promise: handle.promise.then((res) => ({
              result: res.result,
            })),
            stop: handle.stop,
          };
        },
        async release(): Promise<void> {
          await ctx.release();
        },
      };
    },
  };
}
