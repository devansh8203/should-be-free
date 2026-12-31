import { create } from 'zustand';
import {
  SpeechUnavailableError,
  type DomainRuntimeContext,
} from '@should-be-free/local-action-engine';

import { getDeviceLocaleAndTimezone } from '../ai/deviceCapabilities';
import { generateId } from '../db/utils';
import {
  mapProposalsToAppResult,
  type DeleteProposal,
  type EditProposal,
  type MappedCaptureResult,
  type TransactionDraft,
} from '../domain/draftMapper';
import { getLocalDateIso } from '../theme/formatters';
import { getAppRuntime, type AppRuntime } from './appRuntime';

export type CaptureMode =
  | 'idle'
  | 'listening'
  | 'parsing'
  | 'reviewing'
  | 'error';

export type CaptureIntent = 'none' | 'log' | 'edit' | 'delete' | 'unparsed';

export interface CaptureState {
  mode: CaptureMode;
  intent: CaptureIntent;
  inputText: string;
  partialTranscript: string;
  audioLevel: number;
  needsWhisperPrompt: boolean;
  errorMessage: string | null;
  parseResult: MappedCaptureResult | null;
  editableDrafts: TransactionDraft[];
  activeEditProposal: EditProposal | null;
  activeDeleteProposal: DeleteProposal | null;

  setInputText: (text: string) => void;
  startVoice: (referenceDateIso?: string) => Promise<void>;
  stopVoice: (referenceDateIso?: string) => Promise<MappedCaptureResult | null>;
  cancelVoice: () => Promise<void>;
  submitText: (
    text?: string,
    referenceDateIso?: string,
  ) => Promise<MappedCaptureResult | null>;
  openManualDraft: (defaults?: Partial<TransactionDraft>) => void;
  updateDraft: (draftId: string, patch: Partial<TransactionDraft>) => void;
  removeDraft: (draftId: string) => void;
  reset: () => void;
}

async function buildVoiceRuntimeContext(
  runtime: AppRuntime,
  referenceDateIso?: string,
): Promise<{
  context: DomainRuntimeContext;
  accounts: Awaited<ReturnType<AppRuntime['controller']['accounts']['list']>>;
  categories: Awaited<
    ReturnType<AppRuntime['controller']['categories']['list']>
  >;
  defaultCurrency: string;
  aiProfile: 'tier2_only' | 'light' | 'smart';
  preferredEngine: 'auto' | 'apple_fm' | 'local_llm' | 'rule_only';
  whisperEnabled: boolean;
}> {
  const [accounts, categories, settings] = await Promise.all([
    runtime.controller.accounts.list(false),
    runtime.controller.categories.list(undefined, false),
    runtime.controller.settings.getAll(),
  ]);

  const refDate = referenceDateIso?.trim() || getLocalDateIso();
  const defaultAcc = accounts.find((a) => a.isDefault) ?? accounts[0];
  const { locale, timezone } = getDeviceLocaleAndTimezone();

  const vocabularyHints = Array.from(
    new Set([
      ...accounts.map((a) => a.name),
      ...categories.map((c) => c.name),
      ...categories.flatMap((c) => c.keywords.slice(0, 6)),
    ]),
  ).slice(0, 80);

  const promptContextLines = [
    `Default currency: ${settings.defaultCurrency}`,
    `Default account: ${defaultAcc?.name ?? 'UPI'}`,
    `Accounts: ${accounts.map((a) => a.name).join(', ')}`,
    `Categories: ${categories.map((c) => `${c.name} (${c.type})`).join(', ')}`,
  ];

  return {
    accounts,
    categories,
    defaultCurrency: settings.defaultCurrency,
    aiProfile: settings.aiProfile,
    preferredEngine: settings.preferredEngine,
    whisperEnabled: settings.whisperEnabled,
    context: {
      referenceDateIso: refDate,
      timezone,
      locale: settings.locale || locale || 'en-IN',
      vocabularyHints,
      promptContextLines,
      metadata: {
        defaultCurrency: settings.defaultCurrency,
        defaultAccountName: defaultAcc?.name ?? 'UPI',
        accounts: accounts.map((a) => ({
          id: a.id,
          name: a.name,
          type: a.type,
        })),
        categories: categories.map((c) => ({
          id: c.id,
          name: c.name,
          type: c.type,
          keywords: c.keywords,
        })),
      },
    },
  };
}

function formatTraceReason(
  result: MappedCaptureResult,
): string | null {
  const activeTierTrace = result.trace.find(
    (entry) =>
      entry.tier === result.tierUsed &&
      (entry.status === 'failed' || entry.status === 'skipped'),
  );
  const candidate =
    activeTierTrace ??
    result.trace.find(
      (entry) =>
        entry.tier !== 'tier2_deterministic' &&
        (entry.status === 'failed' || entry.status === 'skipped'),
    );
  if (!candidate) {
    return null;
  }

  const label =
    candidate.tier === 'tier0_apple_fm' ? 'Apple FM' : 'Local LLM';
  const reason = candidate.reason ?? 'unknown_error';

  if (reason === 'model_not_downloaded') {
    return `${label} isn't ready (${reason}). Download a model in Settings → AI & Voice Engine.`;
  }
  if (reason === 'low_battery') {
    return `${label} was skipped due to low battery. Charge your phone or switch engine in Settings.`;
  }
  if (reason === 'timeout') {
    return `${label} timed out. Retry, pick a smaller model, or switch engine in Settings.`;
  }
  if (reason === 'preferred_engine_apple_fm' || reason === 'preferred_engine_local_llm') {
    return null;
  }
  if (candidate.status === 'failed' || candidate.status === 'skipped') {
    return `${label} ${candidate.status} (${reason}). Retry or switch engine in Settings.`;
  }
  return null;
}

const createInitialCaptureState = () => ({
  mode: 'idle' as CaptureMode,
  intent: 'none' as CaptureIntent,
  inputText: '',
  partialTranscript: '',
  audioLevel: 0,
  needsWhisperPrompt: false,
  errorMessage: null as string | null,
  parseResult: null as MappedCaptureResult | null,
  editableDrafts: [] as TransactionDraft[],
  activeEditProposal: null as EditProposal | null,
  activeDeleteProposal: null as DeleteProposal | null,
});

export const useCaptureStore = create<CaptureState>()((set, get) => {
  const applyMappedResult = (result: MappedCaptureResult) => {
    const editableDrafts = result.drafts.map((d) => ({ ...d }));
    const activeEditProposal = result.editProposals[0] ?? null;
    const activeDeleteProposal = result.deleteProposals[0] ?? null;

    if (editableDrafts.length > 0) {
      set({
        mode: 'reviewing',
        intent: 'log',
        parseResult: result,
        editableDrafts,
        activeEditProposal: null,
        activeDeleteProposal: null,
        errorMessage: null,
        needsWhisperPrompt: false,
      });
      return;
    }

    if (activeEditProposal) {
      set({
        mode: 'reviewing',
        intent: 'edit',
        parseResult: result,
        editableDrafts: [],
        activeEditProposal,
        activeDeleteProposal: null,
        errorMessage: null,
        needsWhisperPrompt: false,
      });
      return;
    }

    if (activeDeleteProposal) {
      set({
        mode: 'reviewing',
        intent: 'delete',
        parseResult: result,
        editableDrafts: [],
        activeEditProposal: null,
        activeDeleteProposal,
        errorMessage: null,
        needsWhisperPrompt: false,
      });
      return;
    }

    const strictLlmError = formatTraceReason(result);
    set({
      mode: 'error',
      intent: 'unparsed',
      parseResult: result,
      editableDrafts: [],
      activeEditProposal: null,
      activeDeleteProposal: null,
      errorMessage:
        strictLlmError ??
        "Couldn't understand an expense, income, or transfer. Try e.g. '120 chai via UPI'.",
    });
  };

  return {
    ...createInitialCaptureState(),

    setInputText(text: string) {
      set({ inputText: text });
    },

    async startVoice(referenceDateIso?: string) {
      const runtime = getAppRuntime();
      set({
        mode: 'listening',
        partialTranscript: '',
        audioLevel: 0,
        errorMessage: null,
        needsWhisperPrompt: false,
      });

      // Warm up local GGUF context in parallel while the user is speaking.
      void runtime.preloadActiveLlm?.().catch(() => undefined);

      try {
        const { context } = await buildVoiceRuntimeContext(
          runtime,
          referenceDateIso,
        );
        await runtime.engine.startVoiceCapture(context, {
          onPartial: (transcript) => set({ partialTranscript: transcript }),
          onVolume: (level) => set({ audioLevel: level }),
        });
      } catch (err) {
        const settings = await runtime.controller.settings
          .getAll()
          .catch(() => null);
        const isSpeechUnavailable =
          err instanceof SpeechUnavailableError ||
          (err instanceof Error &&
            /offline|speech|unavailable|pack|locale/i.test(err.message));
        const message = err instanceof Error ? err.message : String(err);
        set({
          mode: 'error',
          errorMessage: message,
          needsWhisperPrompt:
            Boolean(isSpeechUnavailable) && !settings?.whisperEnabled,
        });
      }
    },

    async stopVoice(referenceDateIso?: string) {
      if (get().mode !== 'listening') {
        return null;
      }
      const runtime = getAppRuntime();
      set({ mode: 'parsing', errorMessage: null });

      try {
        const ctxBundle = await buildVoiceRuntimeContext(
          runtime,
          referenceDateIso,
        );
        const engineResult = await runtime.engine.stopVoiceCaptureAndParse(
          ctxBundle.context,
        );

        const transcript = engineResult.transcript.trim();
        if (transcript.length === 0) {
          set({
            mode: 'error',
            intent: 'none',
            errorMessage: 'No speech detected. Try again or type your entry.',
          });
          return null;
        }

        // Enforce explicit engine selection (Option A: no silent fallback to Rule Parser)
        // even if an external/mock engine ignored settingsRepo.
        const forceTier2 =
          ctxBundle.preferredEngine === 'rule_only' ||
          (ctxBundle.preferredEngine === 'auto' &&
            ctxBundle.aiProfile === 'tier2_only');
        const requiredLlmTier =
          ctxBundle.preferredEngine === 'apple_fm'
            ? 'tier0_apple_fm'
            : ctxBundle.preferredEngine === 'local_llm'
              ? 'tier1_llama_rn'
              : null;

        let mapped: MappedCaptureResult;
        if (
          forceTier2 &&
          engineResult.tierUsed !== 'tier2_deterministic'
        ) {
          mapped = await runtime.controller.captureText(
            transcript,
            ctxBundle.context.referenceDateIso,
          );
        } else if (
          requiredLlmTier &&
          engineResult.tierUsed !== requiredLlmTier
        ) {
          const alreadyAttempted = engineResult.trace.some(
            (entry) =>
              entry.tier === requiredLlmTier &&
              (entry.status === 'failed' || entry.status === 'skipped'),
          );
          if (alreadyAttempted) {
            mapped = await mapProposalsToAppResult(
              {
                ...engineResult,
                proposals: [],
                tierUsed: requiredLlmTier,
              },
              {
                accounts: ctxBundle.accounts,
                categories: ctxBundle.categories,
                defaultCurrency: ctxBundle.defaultCurrency,
                referenceDateIso: ctxBundle.context.referenceDateIso,
                transactionsRepo: runtime.controller.transactions,
              },
            );
          } else {
            mapped = await runtime.controller.captureText(
              transcript,
              ctxBundle.context.referenceDateIso,
            );
          }
        } else {
          mapped = await mapProposalsToAppResult(engineResult, {
            accounts: ctxBundle.accounts,
            categories: ctxBundle.categories,
            defaultCurrency: ctxBundle.defaultCurrency,
            referenceDateIso: ctxBundle.context.referenceDateIso,
            transactionsRepo: runtime.controller.transactions,
          });
        }

        set({ inputText: transcript });
        applyMappedResult(mapped);
        return mapped;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        set({ mode: 'error', errorMessage: message });
        return null;
      }
    },

    async cancelVoice() {
      try {
        await getAppRuntime().engine.cancel();
      } catch {
        // Ignore cancel errors
      }
      set({
        mode: 'idle',
        partialTranscript: '',
        audioLevel: 0,
        errorMessage: null,
      });
    },

    async submitText(text?: string, referenceDateIso?: string) {
      const candidate = (text ?? get().inputText).trim();
      if (candidate.length === 0) {
        set({
          mode: 'error',
          intent: 'none',
          errorMessage: 'Type or speak an expense, e.g. "120 chai via UPI".',
        });
        return null;
      }

      const runtime = getAppRuntime();
      set({
        mode: 'parsing',
        inputText: candidate,
        errorMessage: null,
        needsWhisperPrompt: false,
      });

      try {
        const refDate = referenceDateIso?.trim() || getLocalDateIso();
        const mapped = await runtime.controller.captureText(candidate, refDate);
        applyMappedResult(mapped);
        return mapped;
      } catch (err) {
        set({
          mode: 'error',
          errorMessage: err instanceof Error ? err.message : String(err),
        });
        return null;
      }
    },

    openManualDraft(defaults = {}) {
      const draft: TransactionDraft = {
        id: generateId('draft'),
        type: defaults.type ?? 'expense',
        amountMinor: defaults.amountMinor ?? 10000,
        currency: defaults.currency ?? 'INR',
        description: defaults.description ?? '',
        merchant: defaults.merchant ?? null,
        categoryId:
          defaults.type === 'transfer' ? null : (defaults.categoryId ?? null),
        categoryName:
          defaults.type === 'transfer'
            ? 'Transfer'
            : (defaults.categoryName ?? null),
        accountId: defaults.accountId ?? 'acc_upi',
        accountName: defaults.accountName ?? 'UPI',
        toAccountId: defaults.toAccountId ?? null,
        toAccountName: defaults.toAccountName ?? null,
        occurredDate: defaults.occurredDate ?? getLocalDateIso(),
        sourceTier: 'tier2_deterministic',
        confidence: 1,
        rawInput: defaults.rawInput ?? '',
      };

      set({
        mode: 'reviewing',
        intent: 'log',
        errorMessage: null,
        parseResult: null,
        editableDrafts: [draft],
        activeEditProposal: null,
        activeDeleteProposal: null,
      });
    },

    updateDraft(draftId: string, patch: Partial<TransactionDraft>) {
      set((state) => ({
        editableDrafts: state.editableDrafts.map((draft) => {
          if (draft.id !== draftId) {
            return draft;
          }
          const next: TransactionDraft = { ...draft, ...patch };
          if (patch.type === 'transfer') {
            next.categoryId = null;
            next.categoryName = 'Transfer';
          } else if (
            (patch.type === 'expense' || patch.type === 'income') &&
            draft.type === 'transfer'
          ) {
            next.toAccountId = null;
            next.toAccountName = null;
          }
          return next;
        }),
      }));
    },

    removeDraft(draftId: string) {
      set((state) => {
        const next = state.editableDrafts.filter((d) => d.id !== draftId);
        if (next.length === 0) {
          return {
            ...createInitialCaptureState(),
            inputText: state.inputText,
          };
        }
        return { editableDrafts: next };
      });
    },

    reset() {
      set(createInitialCaptureState());
    },
  };
});
