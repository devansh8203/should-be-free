import type {
  SpeechAdapter,
  SpeechCaptureResult,
  SpeechProviderKind,
  SpeechStartOptions,
} from '../types';

export class SpeechUnavailableError extends Error {
  public readonly attempts: string[];

  constructor(message: string, attempts: string[] = []) {
    super(message);
    this.name = 'SpeechUnavailableError';
    this.attempts = attempts;
  }
}

export interface SpeechCoordinatorOptions {
  fallbackLocales?: string[];
}

interface CandidateAdapter {
  adapter: SpeechAdapter;
  locale: string;
}

function isOsSttKind(kind: SpeechProviderKind): boolean {
  return (
    kind === 'expo_speech_recognition' || kind === 'ios_speech_analyzer'
  );
}

export class SpeechCoordinator {
  private readonly adapters: readonly SpeechAdapter[];
  private readonly fallbackLocales: readonly string[];
  private activeAdapter: SpeechAdapter | null = null;
  private remainingCandidates: CandidateAdapter[] = [];
  private lastStartOptions: SpeechStartOptions | null = null;

  constructor(
    adapters: readonly SpeechAdapter[],
    options?: SpeechCoordinatorOptions,
  ) {
    this.adapters = [...adapters];
    this.fallbackLocales = options?.fallbackLocales ?? ['en-US'];
  }

  public getActiveProvider(): SpeechProviderKind | null {
    return this.activeAdapter?.kind ?? null;
  }

  public async detectAvailableProvider(
    locale = 'en-IN',
  ): Promise<SpeechProviderKind | null> {
    const candidates = await this.resolveAvailableCandidates(locale);
    return candidates[0]?.adapter.kind ?? null;
  }

  public async start(options: SpeechStartOptions): Promise<void> {
    if (this.activeAdapter) {
      await this.abort();
    }

    const candidates = await this.resolveAvailableCandidates(options.locale);
    const attempts: string[] = [];

    if (candidates.length === 0) {
      throw new SpeechUnavailableError(
        `No offline speech recognition provider available for locale "${options.locale}".`,
        ['no_available_adapters'],
      );
    }

    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      const startOpts: SpeechStartOptions = {
        ...options,
        locale: candidate.locale,
        preferOffline: options.preferOffline ?? true,
      };
      try {
        await candidate.adapter.start(startOpts);
        this.activeAdapter = candidate.adapter;
        this.remainingCandidates = candidates.slice(i + 1);
        this.lastStartOptions = startOpts;
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        attempts.push(`${candidate.adapter.kind}(${candidate.locale}): ${msg}`);
        try {
          await candidate.adapter.abort();
        } catch {
          // Ignore cleanup errors from failed start
        }
      }
    }

    throw new SpeechUnavailableError(
      `All speech adapters failed to start for locale "${options.locale}".`,
      attempts,
    );
  }

  public async stop(): Promise<SpeechCaptureResult> {
    const current = this.activeAdapter;
    if (!current) {
      throw new SpeechUnavailableError('No active speech capture session.');
    }

    const remaining = this.remainingCandidates;
    const lastOpts = this.lastStartOptions;

    this.activeAdapter = null;
    this.remainingCandidates = [];
    this.lastStartOptions = null;

    const attempts: string[] = [];

    try {
      return await current.stop();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      attempts.push(`${current.kind}: ${msg}`);
      try {
        await current.abort();
      } catch {
        // Ignore cleanup errors after stop failure
      }
    }

    if (lastOpts) {
      for (const fallback of remaining) {
        try {
          await fallback.adapter.start({
            ...lastOpts,
            locale: fallback.locale,
            preferOffline: lastOpts.preferOffline ?? true,
          });
          return await fallback.adapter.stop();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          attempts.push(`${fallback.adapter.kind}(${fallback.locale}): ${msg}`);
          try {
            await fallback.adapter.abort();
          } catch {
            // Ignore cleanup errors
          }
        }
      }
    }

    throw new SpeechUnavailableError(
      'Speech capture failed while finalizing transcript.',
      attempts,
    );
  }

  public async abort(): Promise<void> {
    const current = this.activeAdapter;
    this.activeAdapter = null;
    this.remainingCandidates = [];
    this.lastStartOptions = null;
    if (current) {
      await current.abort();
    }
  }

  private async resolveAvailableCandidates(
    primaryLocale: string,
  ): Promise<CandidateAdapter[]> {
    const resolved: CandidateAdapter[] = [];

    for (const adapter of this.adapters) {
      const localesToProbe = [primaryLocale];
      if (
        isOsSttKind(adapter.kind) &&
        primaryLocale.toLowerCase().startsWith('en-')
      ) {
        for (const fb of this.fallbackLocales) {
          if (fb.toLowerCase() !== primaryLocale.toLowerCase()) {
            localesToProbe.push(fb);
          }
        }
      }

      for (const candidateLocale of localesToProbe) {
        try {
          const ok = await adapter.isAvailable(candidateLocale);
          if (ok) {
            resolved.push({ adapter, locale: candidateLocale });
            break;
          }
        } catch {
          // Probe failure treats this locale as unavailable and continues cascade
        }
      }
    }

    return resolved;
  }
}

export function createSpeechCoordinator(
  adapters: readonly SpeechAdapter[],
  options?: SpeechCoordinatorOptions,
): SpeechCoordinator {
  return new SpeechCoordinator(adapters, options);
}
