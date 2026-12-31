import {
  MODEL_CATALOG,
  OsSttSpeechAdapter,
  SpeechUnavailableError,
  createSpeechCoordinator,
  getDefaultModelForProfile,
  getModelById,
  recommendDeviceProfile,
  type SpeechAdapter,
  type SpeechStartOptions,
} from '../index';

describe('Model catalog, RAM profiler, and SpeechCoordinator', () => {
  it('contains all 13 verified HuggingFace GGUF and Whisper GGML catalog entries', () => {
    expect(MODEL_CATALOG).toHaveLength(13);
    const ids = MODEL_CATALOG.map((m) => m.id);
    expect(ids).toEqual([
      'qwen3.5-0.8b-q4km',
      'qwen3-0.6b-q4km',
      'functiongemma-270m-q4km',
      'qwen3.5-2b-q4km',
      'qwen3-1.7b-q4km',
      'qwen2.5-1.5b-q4km',
      'whisper-tiny-en-q5_1',
      'whisper-tiny-en',
      'whisper-base-en-q5_1',
      'whisper-base-q5_1',
      'whisper-small-q5_1',
      'whisper-small-en-q5_1',
      'whisper-large-v3-turbo-q5_0',
    ]);

    for (const model of MODEL_CATALOG) {
      expect(model.downloadUrl).toBe(
        `https://huggingface.co/${model.repo}/resolve/main/${model.filename}`,
      );
    }

    expect(getModelById('qwen3.5-0.8b-q4km')?.isHybridRecurrent).toBe(true);
    expect(getDefaultModelForProfile('light').id).toBe('qwen3.5-0.8b-q4km');
    expect(getDefaultModelForProfile('smart').id).toBe('qwen3.5-2b-q4km');
    expect(getDefaultModelForProfile('stt').id).toBe('whisper-tiny-en-q5_1');
  });

  it('recommends canonical DeviceProfileTier based on total RAM bytes', () => {
    expect(recommendDeviceProfile(null)).toBe('tier2_only');
    expect(recommendDeviceProfile(Number.NaN)).toBe('tier2_only');
    expect(recommendDeviceProfile(-1)).toBe('tier2_only');
    expect(recommendDeviceProfile(3_499_999_999)).toBe('tier2_only');
    expect(recommendDeviceProfile(3_500_000_000)).toBe('light');
    expect(recommendDeviceProfile(5_499_999_999)).toBe('light');
    expect(recommendDeviceProfile(5_500_000_000)).toBe('smart');
    expect(recommendDeviceProfile(8_000_000_000)).toBe('smart');
  });

  it('falls back en-IN -> en-US on OS STT before cascading to whisper_rn', async () => {
    const startCalls: { kind: string; opts: SpeechStartOptions }[] = [];

    const osStt: SpeechAdapter = {
      kind: 'expo_speech_recognition',
      isAvailable: async (locale) => locale === 'en-US',
      start: async (opts) => {
        startCalls.push({ kind: 'expo_speech_recognition', opts });
        opts.onPartialResult?.('paid 120');
        opts.onVolumeChange?.(0.75);
      },
      stop: async () => ({
        transcript: 'paid 120 for chai',
        provider: 'expo_speech_recognition',
        durationMs: 1200,
      }),
      abort: async () => undefined,
    };

    const whisper: SpeechAdapter = {
      kind: 'whisper_rn',
      isAvailable: async () => true,
      start: async (opts) => {
        startCalls.push({ kind: 'whisper_rn', opts });
      },
      stop: async () => ({
        transcript: 'whisper transcript',
        provider: 'whisper_rn',
        durationMs: 1000,
      }),
      abort: async () => undefined,
    };

    const coordinator = createSpeechCoordinator([osStt, whisper]);
    expect(await coordinator.detectAvailableProvider('en-IN')).toBe(
      'expo_speech_recognition',
    );

    const partials: string[] = [];
    const volumes: number[] = [];
    await coordinator.start({
      locale: 'en-IN',
      contextualStrings: ['Swiggy', 'Chai'],
      onPartialResult: (t) => partials.push(t),
      onVolumeChange: (v) => volumes.push(v),
    });

    expect(coordinator.getActiveProvider()).toBe('expo_speech_recognition');
    expect(startCalls[0].opts.locale).toBe('en-US');
    expect(startCalls[0].opts.preferOffline).toBe(true);
    expect(startCalls[0].opts.contextualStrings).toEqual(['Swiggy', 'Chai']);
    expect(partials).toEqual(['paid 120']);
    expect(volumes).toEqual([0.75]);

    const res = await coordinator.stop();
    expect(res.transcript).toBe('paid 120 for chai');
    expect(coordinator.getActiveProvider()).toBeNull();
  });

  it('cascades to whisper_rn when OS STT start or stop fails, and throws SpeechUnavailableError when all fail', async () => {
    let osAborted = false;
    const failingOsStt: SpeechAdapter = {
      kind: 'expo_speech_recognition',
      isAvailable: async () => true,
      start: async () => {
        throw new Error('Offline recognizer failed');
      },
      stop: async () => {
        throw new Error('Not started');
      },
      abort: async () => {
        osAborted = true;
      },
    };

    const whisper: SpeechAdapter = {
      kind: 'whisper_rn',
      isAvailable: async () => true,
      start: async () => undefined,
      stop: async () => ({
        transcript: '250 coffee',
        provider: 'whisper_rn',
        durationMs: 800,
      }),
      abort: async () => undefined,
    };

    const coord = createSpeechCoordinator([failingOsStt, whisper]);
    await coord.start({ locale: 'en-IN' });
    expect(osAborted).toBe(true);
    expect(coord.getActiveProvider()).toBe('whisper_rn');
    const result = await coord.stop();
    expect(result.provider).toBe('whisper_rn');
    expect(result.transcript).toBe('250 coffee');

    const unavailableCoord = createSpeechCoordinator([failingOsStt]);
    await expect(
      unavailableCoord.start({ locale: 'en-IN' }),
    ).rejects.toBeInstanceOf(SpeechUnavailableError);
  });

  it('treats empty installedLocales [] as offline-unavailable and cascades to whisper_rn', async () => {
    const osAdapter = new OsSttSpeechAdapter({
      bindings: {
        isRecognitionAvailable: () => true,
        getSupportedLocales: () => ({
          locales: ['en-IN', 'en-US'],
          installedLocales: [],
        }),
        start: () => undefined,
        stop: () => undefined,
        abort: () => undefined,
        addListener: () => ({ remove: () => undefined }),
      },
    });

    expect(await osAdapter.isAvailable('en-IN')).toBe(false);
    expect(await osAdapter.isAvailable('en-US')).toBe(false);

    const whisper: SpeechAdapter = {
      kind: 'whisper_rn',
      isAvailable: async () => true,
      start: async () => undefined,
      stop: async () => ({
        transcript: '100 tea',
        provider: 'whisper_rn',
        durationMs: 500,
      }),
      abort: async () => undefined,
    };

    const coord = createSpeechCoordinator([osAdapter, whisper]);
    expect(await coord.detectAvailableProvider('en-IN')).toBe('whisper_rn');
  });
});
