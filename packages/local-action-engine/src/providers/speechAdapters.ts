import type {
  SpeechAdapter,
  SpeechCaptureResult,
  SpeechProviderKind,
  SpeechStartOptions,
} from '../types';

export interface OsSttSubscription {
  remove(): void;
}

export interface OsSttResultEvent {
  results: { transcript: string }[];
  isFinal?: boolean;
}

export interface OsSttVolumeEvent {
  value: number;
}

export interface OsSttErrorEvent {
  error: string;
  message?: string;
}

export interface OsSttStartParams {
  lang: string;
  requiresOnDeviceRecognition: boolean;
  interimResults: boolean;
  iosTaskHint?: string;
  androidIntentOptions?: Record<string, string>;
  contextualStrings?: string[];
}

export interface OsSttBindings {
  isRecognitionAvailable(): boolean | Promise<boolean>;
  getSupportedLocales():
    | { locales: string[]; installedLocales?: string[] }
    | Promise<{ locales: string[]; installedLocales?: string[] }>;
  start(params: OsSttStartParams): void | Promise<void>;
  stop(): void | Promise<void>;
  abort(): void | Promise<void>;
  addListener(
    event: 'result',
    listener: (ev: OsSttResultEvent) => void,
  ): OsSttSubscription;
  addListener(
    event: 'volumechange',
    listener: (ev: OsSttVolumeEvent) => void,
  ): OsSttSubscription;
  addListener(
    event: 'error',
    listener: (ev: OsSttErrorEvent) => void,
  ): OsSttSubscription;
  addListener(event: 'end', listener: () => void): OsSttSubscription;
}

export interface OsSttSpeechAdapterConfig {
  kind?: Extract<
    SpeechProviderKind,
    'expo_speech_recognition' | 'ios_speech_analyzer'
  >;
  bindings?: OsSttBindings;
}

function localeMatches(target: string, candidates: readonly string[]): boolean {
  const normTarget = target.toLowerCase().replace('_', '-');
  return candidates.some((c) => c.toLowerCase().replace('_', '-') === normTarget);
}

export class OsSttSpeechAdapter implements SpeechAdapter {
  public readonly kind: Extract<
    SpeechProviderKind,
    'expo_speech_recognition' | 'ios_speech_analyzer'
  >;
  private readonly bindings?: OsSttBindings;
  private subscriptions: OsSttSubscription[] = [];
  private latestTranscript = '';
  private startedAtMs = 0;
  private pendingError: string | null = null;
  private endResolve: (() => void) | null = null;

  constructor(config: OsSttSpeechAdapterConfig = {}) {
    this.kind = config.kind ?? 'expo_speech_recognition';
    this.bindings = config.bindings;
  }

  public async isAvailable(locale: string): Promise<boolean> {
    if (!this.bindings) {
      return false;
    }
    try {
      const available = await this.bindings.isRecognitionAvailable();
      if (!available) {
        return false;
      }
      const supported = await this.bindings.getSupportedLocales();
      const offlineList = supported.installedLocales ?? supported.locales;
      return localeMatches(locale, offlineList);
    } catch {
      return false;
    }
  }

  public async start(options: SpeechStartOptions): Promise<void> {
    if (!this.bindings) {
      throw new Error('OS STT bindings are not configured.');
    }

    this.cleanupListeners();
    this.latestTranscript = '';
    this.pendingError = null;
    this.startedAtMs = Date.now();

    this.subscriptions.push(
      this.bindings.addListener('result', (ev) => {
        const text = ev.results?.[0]?.transcript ?? '';
        if (text.length > 0) {
          this.latestTranscript = text;
          if (!ev.isFinal) {
            options.onPartialResult?.(text);
          }
        }
      }),
      this.bindings.addListener('volumechange', (ev) => {
        options.onVolumeChange?.(ev.value);
      }),
      this.bindings.addListener('error', (ev) => {
        this.pendingError = ev.message ?? ev.error;
        this.endResolve?.();
      }),
      this.bindings.addListener('end', () => {
        this.endResolve?.();
      }),
    );

    await this.bindings.start({
      lang: options.locale,
      requiresOnDeviceRecognition: options.preferOffline ?? true,
      interimResults: true,
      iosTaskHint: 'confirmation',
      androidIntentOptions: { EXTRA_LANGUAGE_MODEL: 'web_search' },
      contextualStrings: options.contextualStrings,
    });
  }

  public async stop(): Promise<SpeechCaptureResult> {
    if (!this.bindings) {
      throw new Error('OS STT bindings are not configured.');
    }

    let endTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const endPromise = new Promise<void>((resolve) => {
        this.endResolve = resolve;
      });
      await this.bindings.stop();
      // Allow immediate resolution if stop() already finalized transcript or emitted 'end'
      await Promise.race([
        endPromise,
        new Promise<void>((resolve) => {
          endTimer = setTimeout(resolve, 25);
        }),
      ]);

      if (this.pendingError && this.latestTranscript.length === 0) {
        throw new Error(this.pendingError);
      }

      return {
        transcript: this.latestTranscript.trim(),
        provider: this.kind,
        durationMs: Math.max(0, Date.now() - this.startedAtMs),
      };
    } finally {
      if (endTimer !== undefined) {
        clearTimeout(endTimer);
      }
      this.endResolve = null;
      this.cleanupListeners();
    }
  }

  public async abort(): Promise<void> {
    try {
      await this.bindings?.abort();
    } finally {
      this.endResolve = null;
      this.cleanupListeners();
    }
  }

  private cleanupListeners(): void {
    for (const sub of this.subscriptions) {
      try {
        sub.remove();
      } catch {
        // Ignore listener removal errors
      }
    }
    this.subscriptions = [];
  }
}

export function createOsSttSpeechAdapter(
  config: OsSttSpeechAdapterConfig = {},
): OsSttSpeechAdapter {
  return new OsSttSpeechAdapter(config);
}

export interface WhisperTranscribeOptions {
  language: string;
  audioCtx: 'auto' | number;
  prompt?: string;
}

export interface WhisperContextLike {
  transcribe(
    filePath: string,
    options: WhisperTranscribeOptions,
  ):
    | Promise<{ result: string }>
    | { promise: Promise<{ result: string }>; stop?: () => Promise<void> };
  release?(): Promise<void>;
}

export interface WhisperAudioRecorder {
  isAvailable?(): Promise<boolean> | boolean;
  startRecording(options: {
    sampleRateHz: 16000;
    channels: 1;
    onVolumeChange?: (level: number) => void;
  }): Promise<void>;
  stopRecording(): Promise<{ audioPath: string; durationMs: number }>;
  abortRecording?(): Promise<void>;
}

export interface WhisperRnBindings {
  getModelUri(): Promise<string | null> | string | null;
  initWhisper(options: {
    filePath: string;
    useGpu: boolean;
  }): Promise<WhisperContextLike>;
  recorder: WhisperAudioRecorder;
}

export interface WhisperRnSpeechAdapterConfig {
  bindings?: WhisperRnBindings;
  useGpu?: boolean;
}

export class WhisperRnSpeechAdapter implements SpeechAdapter {
  public readonly kind = 'whisper_rn' as const;
  private readonly bindings?: WhisperRnBindings;
  private readonly useGpu: boolean;
  private whisperCtx: WhisperContextLike | null = null;
  private loadedModelUri: string | null = null;
  private activeOptions: SpeechStartOptions | null = null;

  constructor(config: WhisperRnSpeechAdapterConfig = {}) {
    this.bindings = config.bindings;
    this.useGpu = config.useGpu ?? true;
  }

  public async isAvailable(locale: string): Promise<boolean> {
    if (!this.bindings) {
      return false;
    }
    if (!locale.toLowerCase().startsWith('en')) {
      return false;
    }
    try {
      const modelUri = await this.bindings.getModelUri();
      if (!modelUri) {
        return false;
      }
      if (this.bindings.recorder.isAvailable) {
        return await this.bindings.recorder.isAvailable();
      }
      return true;
    } catch {
      return false;
    }
  }

  public async start(options: SpeechStartOptions): Promise<void> {
    if (!this.bindings) {
      throw new Error('whisper.rn bindings are not configured.');
    }
    const modelUri = await this.bindings.getModelUri();
    if (!modelUri) {
      throw new Error('Whisper GGML model is not downloaded.');
    }

    if (!this.whisperCtx || this.loadedModelUri !== modelUri) {
      if (this.whisperCtx?.release) {
        await this.whisperCtx.release().catch(() => undefined);
      }
      this.whisperCtx = await this.bindings.initWhisper({
        filePath: modelUri,
        useGpu: this.useGpu,
      });
      this.loadedModelUri = modelUri;
    }

    this.activeOptions = options;
    await this.bindings.recorder.startRecording({
      sampleRateHz: 16000,
      channels: 1,
      onVolumeChange: options.onVolumeChange,
    });
  }

  public async stop(): Promise<SpeechCaptureResult> {
    if (!this.bindings || !this.whisperCtx) {
      throw new Error('Whisper recording session is not active.');
    }

    const opts = this.activeOptions;
    this.activeOptions = null;

    const { audioPath, durationMs } =
      await this.bindings.recorder.stopRecording();
    const prompt = opts?.contextualStrings?.join(', ');
    const transcribeRes = this.whisperCtx.transcribe(audioPath, {
      language: 'en',
      audioCtx: 'auto',
      ...(prompt ? { prompt } : {}),
    });

    const finalResult =
      'promise' in transcribeRes
        ? await transcribeRes.promise
        : await transcribeRes;

    return {
      transcript: finalResult.result.trim(),
      provider: 'whisper_rn',
      durationMs,
    };
  }

  public async abort(): Promise<void> {
    this.activeOptions = null;
    await this.bindings?.recorder.abortRecording?.();
  }

  public async release(): Promise<void> {
    await this.abort();
    if (this.whisperCtx?.release) {
      await this.whisperCtx.release();
    }
    this.whisperCtx = null;
    this.loadedModelUri = null;
  }
}

export function createWhisperRnSpeechAdapter(
  config: WhisperRnSpeechAdapterConfig = {},
): WhisperRnSpeechAdapter {
  return new WhisperRnSpeechAdapter(config);
}
