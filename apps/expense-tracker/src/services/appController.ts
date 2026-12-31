import {
  createLocalActionEngine,
  type DomainRuntimeContext,
  type EngineParseResult,
  type LLMProvider,
  type LocalActionEngine,
  type LocalActionEngineConfig,
  type ModelManager,
} from '@should-be-free/local-action-engine';

import type { DatabaseDriver } from '../db/driver';
import { runMigrations } from '../db/migrations';
import {
  createAccountsRepository,
  type AccountsRepository,
} from '../db/repositories/accountsRepo';
import {
  createBudgetsRepository,
  type BudgetsRepository,
} from '../db/repositories/budgetsRepo';
import {
  createCategoriesRepository,
  type CategoriesRepository,
} from '../db/repositories/categoriesRepo';
import { createModelRegistryRepository } from '../db/repositories/modelRegistryRepo';
import {
  createRecurringRepository,
  type RecurringRepository,
} from '../db/repositories/recurringRepo';
import { createSettingsRepository } from '../db/repositories/settingsRepo';
import {
  createTransactionsRepository,
  type TransactionsRepository,
} from '../db/repositories/transactionsRepo';
import { seedDefaults } from '../db/seed';
import type {
  AiProfileSetting,
  CreateTransactionInput,
  PreferredEngineSetting,
  PreferredSttEngineSetting,
  SettingsDto,
  ThemeMode,
  TransactionDto,
  TransactionFilters,
  UpdateTransactionPatch,
} from '../db/types';
import { formatDateIsoFromDate, generateId } from '../db/utils';
import {
  createBudgetsEngine,
  type BudgetProgressDto,
  type MonthlyAnalyticsDto,
} from '../domain/budgets';
import { majorToMinor, normalizeCurrencyCode } from '../domain/currency';
import {
  mapProposalsToAppResult,
  resolveAccountMatch,
  resolveCategoryMatch,
  type DeleteProposal,
  type EditProposal,
  type MappedCaptureResult,
  type TransactionDraft,
} from '../domain/draftMapper';
import {
  EXPENSE_ACTION_REGISTRY,
  type DeleteTransactionArgs,
  type EditTransactionArgs,
} from '../domain/expenseActions';
import {
  createRecurringEngine,
  type MaterializeResult,
} from '../domain/recurring';
import { expenseTier2Parser } from '../domain/tier2Parser';
import { createModelDownloadService } from './modelDownloadService';
import {
  createPortabilityService,
  type BackupValidationResult,
  type RestoreResult,
} from './portability';

const UNDO_WINDOW_MS = 5000;

const VALID_THEMES = new Set<ThemeMode>(['system', 'light', 'dark']);
const VALID_AI_PROFILES = new Set<AiProfileSetting>([
  'tier2_only',
  'light',
  'smart',
]);
const VALID_PREFERRED_ENGINES = new Set<PreferredEngineSetting>([
  'auto',
  'apple_fm',
  'local_llm',
  'rule_only',
]);
const VALID_PREFERRED_STT_ENGINES = new Set<PreferredSttEngineSetting>([
  'auto',
  'os_stt',
  'whisper',
]);

export interface AppEngineConfigInput extends Partial<LocalActionEngineConfig> {
  providers?: LLMProvider[];
  lowBattery?: boolean;
  ruleOnly?: boolean;
  profile?: AiProfileSetting;
}

export interface CreateAppControllerOptions {
  driver: DatabaseDriver;
  engine?: LocalActionEngine;
  engineConfig?: AppEngineConfigInput;
  nowProvider?: () => Date;
}

export interface ParsedDeepLink {
  valid: true;
  target: 'capture';
  route: 'capture';
  mode: 'voice' | 'text';
}

export interface WidgetSnapshot {
  generatedAtIso: string;
  asOfDateIso: string;
  currency: string;
  todaySpendMinor: number;
  monthSpendMinor: number;
  monthIncomeMinor: number;
  overallBudgetLimitMinor: number | null;
  overallBudgetPct: number | null;
  recentTransactions: TransactionDto[];
  deepLinks: {
    voice: 'shouldbefree://capture?mode=voice';
    text: 'shouldbefree://capture?mode=text';
  };
  quickVoiceUri: 'shouldbefree://capture?mode=voice';
  quickTextUri: 'shouldbefree://capture?mode=text';
}

export interface CommitResult {
  undoToken: string;
  ids: string[];
  transactions: TransactionDto[];
}

export interface EditApplyResult {
  undoToken: string;
  ids: string[];
  transaction: TransactionDto;
}

export interface DeleteApplyResult {
  undoToken: string;
  deletedId: string;
  ids: string[];
}

export interface UndoResult {
  undone: true;
  kind: 'batch_insert' | 'edit' | 'delete';
  ids: string[];
}

type UndoEntry =
  | {
      kind: 'batch_insert';
      ids: string[];
      committedAtMs: number;
    }
  | {
      kind: 'edit';
      targetId: string;
      before: TransactionDto;
      committedAtMs: number;
    }
  | {
      kind: 'delete';
      deletedRow: TransactionDto;
      committedAtMs: number;
    };

export interface AppController {
  initialize(): Promise<{
    initialized: true;
    schemaVersion: number;
    materializedCount: number;
  }>;
  captureText(
    text: string,
    referenceDateIso?: string,
  ): Promise<MappedCaptureResult>;
  commitDrafts(drafts: TransactionDraft[]): Promise<CommitResult>;
  applyEditProposal(proposal: unknown): Promise<EditApplyResult>;
  applyDeleteProposal(proposal: unknown): Promise<DeleteApplyResult>;
  undoLastCommit(undoToken: string): Promise<UndoResult>;
  transactions: TransactionsRepository;
  accounts: AccountsRepository;
  categories: CategoriesRepository;
  budgets: {
    listForMonth(yearMonth: string): Promise<BudgetProgressDto[]>;
    setBudget: BudgetsRepository['setBudget'];
    deleteBudget: BudgetsRepository['deleteBudget'];
    getMonthlyAnalytics(yearMonth: string): Promise<MonthlyAnalyticsDto>;
  };
  recurring: {
    list: RecurringRepository['list'];
    getById: RecurringRepository['getById'];
    create: RecurringRepository['create'];
    update: RecurringRepository['update'];
    pause(id: string, paused: boolean): ReturnType<RecurringRepository['pause']>;
    delete: RecurringRepository['delete'];
    materializeDue(asOfDateIso?: string): Promise<MaterializeResult>;
    postNow(
      id: string,
      dateIso?: string,
    ): ReturnType<ReturnType<typeof createRecurringEngine>['postNow']>;
    skipNext(
      id: string,
    ): ReturnType<ReturnType<typeof createRecurringEngine>['skipNext']>;
  };
  settings: {
    getAll(): Promise<SettingsDto>;
    setDefaultCurrency(code: string): Promise<SettingsDto>;
    setTheme(theme: ThemeMode | string): Promise<SettingsDto>;
    setAiProfile(profile: AiProfileSetting | string): Promise<SettingsDto>;
    setPreferredEngine(
      engine: PreferredEngineSetting | string,
    ): Promise<SettingsDto>;
    setWhisperEnabled(enabled: boolean): Promise<SettingsDto>;
    setPreferredSttEngine(
      engine: PreferredSttEngineSetting | string,
    ): Promise<SettingsDto>;
  };
  portability: {
    exportCsv(filters?: TransactionFilters): Promise<string>;
    exportJsonBackup(): Promise<string>;
    validateBackup(jsonString: string): Promise<BackupValidationResult>;
    restoreJsonBackup(jsonString: string): Promise<RestoreResult>;
  };
  deepLink: {
    parseCaptureUrl(url: string): ParsedDeepLink | null;
  };
  widget: {
    getWidgetSnapshot(asOfDateIso?: string): Promise<WidgetSnapshot>;
  };
  modelManager: ModelManager;
}

export function parseCaptureDeepLink(url: string): ParsedDeepLink | null {
  if (typeof url !== 'string') {
    return null;
  }
  const trimmed = url.trim();
  if (trimmed.length === 0) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol.toLowerCase() !== 'shouldbefree:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  const isCaptureTarget =
    (host === 'capture' && pathname === '') ||
    (host === '' && pathname === 'capture');

  if (!isCaptureTarget) {
    return null;
  }

  if (!parsed.searchParams.has('mode')) {
    return {
      valid: true,
      target: 'capture',
      route: 'capture',
      mode: 'voice',
    };
  }

  const mode = parsed.searchParams.get('mode')?.toLowerCase() ?? '';
  if (mode === 'voice' || mode === 'text') {
    return {
      valid: true,
      target: 'capture',
      route: 'capture',
      mode,
    };
  }

  return null;
}

function buildEngineSuite(
  engineConfig: AppEngineConfigInput | undefined,
  modelManager: ModelManager,
): {
  fullEngine: LocalActionEngine;
  tier2OnlyEngine: LocalActionEngine;
  appleFmOnlyEngine: LocalActionEngine | null;
  localLlmOnlyEngine: LocalActionEngine | null;
} {
  const providers = engineConfig?.providers ?? [];
  const tier0Provider =
    engineConfig?.tier0Provider ??
    providers.find((p) => p.tier === 'tier0_apple_fm');
  const tier1Provider =
    engineConfig?.tier1Provider ??
    providers.find((p) => p.tier === 'tier1_llama_rn');

  const batteryLevelProvider =
    engineConfig?.batteryLevelProvider ??
    (engineConfig?.lowBattery === true ? () => 0.05 : undefined);

  const baseConfig: LocalActionEngineConfig = {
    registry: engineConfig?.registry ?? EXPENSE_ACTION_REGISTRY,
    tier0Provider,
    tier1Provider,
    tier2Plugin: engineConfig?.tier2Plugin ?? expenseTier2Parser,
    speechAdapters: engineConfig?.speechAdapters,
    modelManager: engineConfig?.modelManager ?? modelManager,
    appleFMAvailabilityProbe: engineConfig?.appleFMAvailabilityProbe,
    batteryLevelProvider,
    preferredTierOrder: engineConfig?.preferredTierOrder,
    activeLlmModelId: engineConfig?.activeLlmModelId,
    activeWhisperModelId: engineConfig?.activeWhisperModelId,
    tier0TimeoutMs: engineConfig?.tier0TimeoutMs,
    tier1TimeoutMs: engineConfig?.tier1TimeoutMs,
    lowBatteryThreshold: engineConfig?.lowBatteryThreshold,
  };

  const fullEngine = createLocalActionEngine(baseConfig);
  const tier2OnlyEngine = createLocalActionEngine({
    ...baseConfig,
    tier0Provider: undefined,
    tier1Provider: undefined,
    preferredTierOrder: ['tier0_apple_fm', 'tier1_llama_rn', 'tier2_deterministic'],
  });
  const appleFmOnlyEngine = tier0Provider
    ? createLocalActionEngine({
        ...baseConfig,
        tier0Provider,
        tier1Provider: undefined,
        tier2Plugin: undefined,
        preferredTierOrder: ['tier0_apple_fm'],
      })
    : null;
  const localLlmOnlyEngine = tier1Provider
    ? createLocalActionEngine({
        ...baseConfig,
        tier0Provider: undefined,
        tier1Provider,
        tier2Plugin: undefined,
        preferredTierOrder: ['tier1_llama_rn'],
      })
    : null;

  return {
    fullEngine,
    tier2OnlyEngine,
    appleFmOnlyEngine,
    localLlmOnlyEngine,
  };
}

function enforceStrictTierResult(
  result: EngineParseResult,
  requiredTier: 'tier0_apple_fm' | 'tier1_llama_rn',
): EngineParseResult {
  if (result.tierUsed === requiredTier) {
    return result;
  }
  const hasTierTrace = result.trace.some((entry) => entry.tier === requiredTier);
  return {
    ...result,
    proposals: [],
    tierUsed: requiredTier,
    trace: hasTierTrace
      ? result.trace
      : [
          ...result.trace,
          {
            tier: requiredTier,
            status: 'skipped',
            reason: `fallback_blocked_from_${result.tierUsed}`,
            latencyMs: 0,
          },
        ],
  };
}

export function createAppController(
  options: CreateAppControllerOptions,
): AppController {
  const driver = options.driver;
  const nowProvider = options.nowProvider ?? (() => new Date());

  const accountsRepo = createAccountsRepository(driver, nowProvider);
  const categoriesRepo = createCategoriesRepository(driver, nowProvider);
  const transactionsRepo = createTransactionsRepository(driver, nowProvider);
  const budgetsRepo = createBudgetsRepository(driver, nowProvider);
  const recurringRepo = createRecurringRepository(driver, nowProvider);
  const settingsRepo = createSettingsRepository(driver, nowProvider);
  const modelRegistryRepo = createModelRegistryRepository(driver, nowProvider);

  const recurringEngine = createRecurringEngine(
    driver,
    recurringRepo,
    settingsRepo,
    nowProvider,
  );
  const budgetsEngine = createBudgetsEngine(driver, budgetsRepo, nowProvider);
  const portabilityService = createPortabilityService(
    driver,
    transactionsRepo,
    nowProvider,
  );
  const modelManager = createModelDownloadService({
    modelRegistryRepo,
    nowProvider,
  });

  const { fullEngine, tier2OnlyEngine, appleFmOnlyEngine, localLlmOnlyEngine } =
    buildEngineSuite(options.engineConfig, modelManager);

  const undoStore = new Map<string, UndoEntry>();

  const parseWithConfiguredEngine = async (
    text: string,
    context: DomainRuntimeContext,
    aiProfile: AiProfileSetting,
    preferredEngine: PreferredEngineSetting = 'auto',
  ): Promise<EngineParseResult> => {
    const forceTier2 =
      preferredEngine === 'rule_only' ||
      (preferredEngine === 'auto' && aiProfile === 'tier2_only') ||
      options.engineConfig?.ruleOnly === true ||
      options.engineConfig?.profile === 'tier2_only';

    if (forceTier2) {
      return tier2OnlyEngine.parseText(text, context);
    }
    if (preferredEngine === 'apple_fm') {
      if (appleFmOnlyEngine) {
        return appleFmOnlyEngine.parseText(text, context);
      }
      if (options.engine) {
        const res = await options.engine.parseText(text, context);
        return enforceStrictTierResult(res, 'tier0_apple_fm');
      }
      return {
        transcript: text,
        proposals: [],
        tierUsed: 'tier0_apple_fm',
        totalLatencyMs: 0,
        trace: [
          {
            tier: 'tier0_apple_fm',
            status: 'skipped',
            reason: 'not_configured',
            latencyMs: 0,
          },
        ],
      };
    }
    if (preferredEngine === 'local_llm') {
      if (localLlmOnlyEngine) {
        return localLlmOnlyEngine.parseText(text, context);
      }
      if (options.engine) {
        const res = await options.engine.parseText(text, context);
        return enforceStrictTierResult(res, 'tier1_llama_rn');
      }
      return {
        transcript: text,
        proposals: [],
        tierUsed: 'tier1_llama_rn',
        totalLatencyMs: 0,
        trace: [
          {
            tier: 'tier1_llama_rn',
            status: 'skipped',
            reason: 'not_configured',
            latencyMs: 0,
          },
        ],
      };
    }
    if (options.engine) {
      return options.engine.parseText(text, context);
    }
    return fullEngine.parseText(text, context);
  };

  return {
    async initialize() {
      const migRes = await runMigrations(driver, nowProvider);
      await seedDefaults(driver, nowProvider);
      const todayIso = formatDateIsoFromDate(nowProvider());
      const matRes = await recurringEngine.materializeDue(todayIso);
      return {
        initialized: true,
        schemaVersion: migRes.currentVersion,
        materializedCount: matRes.materializedCount,
      };
    },

    async captureText(
      text: string,
      referenceDateIso?: string,
    ): Promise<MappedCaptureResult> {
      const [accounts, categories, settings] = await Promise.all([
        accountsRepo.list(false),
        categoriesRepo.list(undefined, false),
        settingsRepo.getAll(),
      ]);

      const refDate =
        referenceDateIso?.trim() || formatDateIsoFromDate(nowProvider());
      const defaultAcc = accounts.find((a) => a.isDefault) ?? accounts[0];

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

      const context: DomainRuntimeContext = {
        referenceDateIso: refDate,
        timezone: 'Asia/Kolkata',
        locale: settings.locale || 'en-IN',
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
            isSystem: c.isSystem,
            isCustom: !c.isSystem && /^cat_[0-9a-f]{8}-[0-9a-f]{4}-/i.test(c.id),
          })),
        },
      };

      const engineResult = await parseWithConfiguredEngine(
        text,
        context,
        settings.aiProfile,
        settings.preferredEngine,
      );

      return mapProposalsToAppResult(engineResult, {
        accounts,
        categories,
        defaultCurrency: settings.defaultCurrency,
        referenceDateIso: refDate,
        transactionsRepo,
      });
    },

    async commitDrafts(drafts: TransactionDraft[]): Promise<CommitResult> {
      if (!Array.isArray(drafts) || drafts.length === 0) {
        throw new Error('Cannot commit empty drafts array');
      }

      for (const draft of drafts) {
        if (!Number.isInteger(draft.amountMinor) || draft.amountMinor <= 0) {
          throw new Error(
            `Draft amountMinor must be a positive integer, received ${String(draft.amountMinor)}`,
          );
        }
        if (draft.type === 'transfer') {
          if (!draft.toAccountId || draft.toAccountId === draft.accountId) {
            throw new Error(
              'Transfer draft requires distinct non-null destination account',
            );
          }
        }
      }

      const inputs: CreateTransactionInput[] = drafts.map((draft) => {
        const extra = draft as unknown as {
          exchangeRate?: number;
          baseAmountMinor?: number;
          note?: string | null;
        };
        return {
          type: draft.type,
          amountMinor: draft.amountMinor,
          currency: draft.currency,
          ...(typeof extra.exchangeRate === 'number'
            ? { exchangeRate: extra.exchangeRate }
            : {}),
          ...(typeof extra.baseAmountMinor === 'number'
            ? { baseAmountMinor: extra.baseAmountMinor }
            : {}),
          description: draft.description,
          merchant: draft.merchant ?? null,
          ...(extra.note !== undefined ? { note: extra.note } : {}),
          categoryId: draft.type === 'transfer' ? null : draft.categoryId,
          accountId: draft.accountId,
          toAccountId: draft.type === 'transfer' ? draft.toAccountId : null,
          occurredDate: draft.occurredDate,
          rawInput: draft.rawInput,
          parseTier: draft.sourceTier,
          parseConfidence: draft.confidence,
        };
      });

      const transactions = await transactionsRepo.createBatch(inputs);
      const ids = transactions.map((t) => t.id);
      const undoToken = generateId('undo');

      undoStore.set(undoToken, {
        kind: 'batch_insert',
        ids,
        committedAtMs: nowProvider().getTime(),
      });

      return { undoToken, ids, transactions };
    },

    async applyEditProposal(proposal: unknown): Promise<EditApplyResult> {
      if (!proposal || typeof proposal !== 'object') {
        throw new Error('Invalid edit proposal');
      }
      const p = proposal as Partial<EditProposal> & {
        arguments?: EditTransactionArgs;
      };

      let targetTx: TransactionDto | null = null;
      if (p.targetTransactionId) {
        targetTx = await transactionsRepo.getById(p.targetTransactionId);
      } else if (p.arguments?.target) {
        if (p.arguments.target.selector === 'last') {
          targetTx = await transactionsRepo.findLast();
        } else if (p.arguments.target.query) {
          targetTx = await transactionsRepo.findByDescription(
            p.arguments.target.query,
          );
        }
      }

      if (!targetTx) {
        throw new Error('Target transaction for edit proposal not found');
      }

      const updatePatch: UpdateTransactionPatch = {};
      if (p.patch && Object.keys(p.patch).length > 0) {
        Object.assign(updatePatch, p.patch);
      } else if (p.arguments?.patch) {
        const rawPatch = p.arguments.patch;
        const [accounts, categories] = await Promise.all([
          accountsRepo.list(false),
          categoriesRepo.list(undefined, false),
        ]);
        if (rawPatch.type) {
          updatePatch.type = rawPatch.type;
        }
        if (rawPatch.currency) {
          updatePatch.currency = normalizeCurrencyCode(rawPatch.currency);
        }
        if (
          typeof rawPatch.amount === 'number' &&
          Number.isFinite(rawPatch.amount) &&
          rawPatch.amount > 0
        ) {
          const cur = updatePatch.currency ?? targetTx.currency;
          updatePatch.amountMinor = majorToMinor(rawPatch.amount, cur);
        }
        if (rawPatch.account) {
          const acc = resolveAccountMatch(rawPatch.account, accounts, false);
          if (acc) updatePatch.accountId = acc.id;
        }
        if (rawPatch.toAccount) {
          const toAcc = resolveAccountMatch(rawPatch.toAccount, accounts, false);
          if (toAcc) updatePatch.toAccountId = toAcc.id;
        }
        if (rawPatch.category) {
          const cat = resolveCategoryMatch(
            rawPatch.category,
            rawPatch.category,
            updatePatch.type ?? targetTx.type,
            categories,
          );
          if (cat) updatePatch.categoryId = cat.id;
        }
        if (rawPatch.date) {
          updatePatch.occurredDate = rawPatch.date;
        }
        if (rawPatch.description !== undefined) {
          updatePatch.description = rawPatch.description;
        }
        if (rawPatch.merchant !== undefined) {
          updatePatch.merchant = rawPatch.merchant;
        }
      }

      if (Object.keys(updatePatch).length === 0) {
        throw new Error('Edit proposal contains no applicable changes');
      }

      const before = targetTx;
      const updated = await transactionsRepo.update(targetTx.id, updatePatch);
      const undoToken = generateId('undo');

      undoStore.set(undoToken, {
        kind: 'edit',
        targetId: updated.id,
        before,
        committedAtMs: nowProvider().getTime(),
      });

      return {
        undoToken,
        ids: [updated.id],
        transaction: updated,
      };
    },

    async applyDeleteProposal(proposal: unknown): Promise<DeleteApplyResult> {
      if (!proposal || typeof proposal !== 'object') {
        throw new Error('Invalid delete proposal');
      }
      const p = proposal as Partial<DeleteProposal> & {
        arguments?: DeleteTransactionArgs;
      };

      let targetTx: TransactionDto | null = null;
      if (p.targetTransactionId) {
        targetTx = await transactionsRepo.getById(p.targetTransactionId);
      } else if (p.arguments?.target) {
        if (p.arguments.target.selector === 'last') {
          targetTx = await transactionsRepo.findLast();
        } else if (p.arguments.target.query) {
          targetTx = await transactionsRepo.findByDescription(
            p.arguments.target.query,
          );
        }
      }

      if (!targetTx) {
        throw new Error('Target transaction for delete proposal not found');
      }

      await transactionsRepo.delete(targetTx.id);
      const undoToken = generateId('undo');

      undoStore.set(undoToken, {
        kind: 'delete',
        deletedRow: targetTx,
        committedAtMs: nowProvider().getTime(),
      });

      return {
        undoToken,
        deletedId: targetTx.id,
        ids: [targetTx.id],
      };
    },

    async undoLastCommit(undoToken: string): Promise<UndoResult> {
      if (typeof undoToken !== 'string' || undoToken.trim().length === 0) {
        throw new Error('Undo token is required');
      }
      const entry = undoStore.get(undoToken);
      if (!entry) {
        throw new Error('Invalid or already consumed undo token');
      }

      undoStore.delete(undoToken);

      const elapsedMs = nowProvider().getTime() - entry.committedAtMs;
      if (elapsedMs > UNDO_WINDOW_MS) {
        throw new Error(
          `Undo window expired (${elapsedMs}ms > ${UNDO_WINDOW_MS}ms)`,
        );
      }

      if (entry.kind === 'batch_insert') {
        await driver.withTransactionAsync(async () => {
          for (const id of entry.ids) {
            await transactionsRepo.deleteInTx(id);
          }
        });
        return { undone: true, kind: 'batch_insert', ids: entry.ids };
      }

      if (entry.kind === 'edit') {
        await transactionsRepo.update(entry.targetId, {
          type: entry.before.type,
          amountMinor: entry.before.amountMinor,
          currency: entry.before.currency,
          baseCurrency: entry.before.baseCurrency,
          exchangeRate: entry.before.exchangeRate,
          baseAmountMinor: entry.before.baseAmountMinor,
          categoryId: entry.before.categoryId,
          accountId: entry.before.accountId,
          toAccountId: entry.before.toAccountId,
          occurredAt: entry.before.occurredAt,
          occurredDate: entry.before.occurredDate,
          description: entry.before.description,
          merchant: entry.before.merchant,
          note: entry.before.note,
        });
        return { undone: true, kind: 'edit', ids: [entry.targetId] };
      }

      // Restore deleted transaction
      await transactionsRepo.create({
        id: entry.deletedRow.id,
        type: entry.deletedRow.type,
        amountMinor: entry.deletedRow.amountMinor,
        currency: entry.deletedRow.currency,
        baseCurrency: entry.deletedRow.baseCurrency,
        exchangeRate: entry.deletedRow.exchangeRate,
        baseAmountMinor: entry.deletedRow.baseAmountMinor,
        categoryId: entry.deletedRow.categoryId,
        accountId: entry.deletedRow.accountId,
        toAccountId: entry.deletedRow.toAccountId,
        occurredAt: entry.deletedRow.occurredAt,
        occurredDate: entry.deletedRow.occurredDate,
        description: entry.deletedRow.description,
        merchant: entry.deletedRow.merchant,
        note: entry.deletedRow.note,
        rawInput: entry.deletedRow.rawInput,
        parseTier: entry.deletedRow.parseTier,
        parseConfidence: entry.deletedRow.parseConfidence,
        recurringRuleId: entry.deletedRow.recurringRuleId,
        recurringOccurrenceDate: entry.deletedRow.recurringOccurrenceDate,
      });
      return { undone: true, kind: 'delete', ids: [entry.deletedRow.id] };
    },

    transactions: transactionsRepo,
    accounts: accountsRepo,
    categories: categoriesRepo,

    budgets: {
      listForMonth: (yearMonth) => budgetsEngine.listForMonth(yearMonth),
      setBudget: (input) => budgetsRepo.setBudget(input),
      deleteBudget: (id) => budgetsRepo.deleteBudget(id),
      getMonthlyAnalytics: (yearMonth) =>
        budgetsEngine.getMonthlyAnalytics(yearMonth),
    },

    recurring: {
      list: () => recurringRepo.list(),
      getById: (id) => recurringRepo.getById(id),
      create: (input) => recurringRepo.create(input),
      update: (id, patch) => recurringRepo.update(id, patch),
      pause: (id, paused) => recurringEngine.pause(id, paused),
      delete: (id) => recurringRepo.delete(id),
      materializeDue: (asOfDateIso) =>
        recurringEngine.materializeDue(asOfDateIso),
      postNow: (id, dateIso) => recurringEngine.postNow(id, dateIso),
      skipNext: (id) => recurringEngine.skipNext(id),
    },

    settings: {
      getAll: () => settingsRepo.getAll(),
      async setDefaultCurrency(code: string): Promise<SettingsDto> {
        const normalized = normalizeCurrencyCode(code);
        await settingsRepo.set('default_currency', normalized);
        return settingsRepo.getAll();
      },
      async setTheme(theme: ThemeMode | string): Promise<SettingsDto> {
        if (!VALID_THEMES.has(theme as ThemeMode)) {
          throw new Error(
            `Invalid theme "${String(theme)}"; expected system | light | dark`,
          );
        }
        await settingsRepo.set('theme', theme);
        return settingsRepo.getAll();
      },
      async setAiProfile(
        profile: AiProfileSetting | string,
      ): Promise<SettingsDto> {
        if (!VALID_AI_PROFILES.has(profile as AiProfileSetting)) {
          throw new Error(
            `Invalid aiProfile "${String(profile)}"; expected tier2_only | light | smart`,
          );
        }
        await settingsRepo.set('ai_profile', profile);
        return settingsRepo.getAll();
      },
      async setPreferredEngine(
        engine: PreferredEngineSetting | string,
      ): Promise<SettingsDto> {
        if (!VALID_PREFERRED_ENGINES.has(engine as PreferredEngineSetting)) {
          throw new Error(
            `Invalid preferredEngine "${String(engine)}"; expected auto | apple_fm | local_llm | rule_only`,
          );
        }
        await settingsRepo.set('preferred_engine', engine);
        return settingsRepo.getAll();
      },
      async setWhisperEnabled(enabled: boolean): Promise<SettingsDto> {
        if (typeof enabled !== 'boolean') {
          throw new Error(
            `whisperEnabled must be a boolean, received ${String(enabled)}`,
          );
        }
        await settingsRepo.set('whisper_enabled', enabled ? 'true' : 'false');
        return settingsRepo.getAll();
      },
      async setPreferredSttEngine(
        engine: PreferredSttEngineSetting | string,
      ): Promise<SettingsDto> {
        if (
          !VALID_PREFERRED_STT_ENGINES.has(
            engine as PreferredSttEngineSetting,
          )
        ) {
          throw new Error(
            `Invalid preferredSttEngine "${String(engine)}"; expected auto | os_stt | whisper`,
          );
        }
        await settingsRepo.set('preferred_stt_engine', engine);
        return settingsRepo.getAll();
      },
    },

    portability: portabilityService,

    deepLink: {
      parseCaptureUrl: parseCaptureDeepLink,
    },

    widget: {
      async getWidgetSnapshot(asOfDateIso?: string): Promise<WidgetSnapshot> {
        const nowDate = nowProvider();
        const asOfDate =
          asOfDateIso?.trim() || formatDateIsoFromDate(nowDate);
        const yearMonth = asOfDate.slice(0, 7);

        const [
          settings,
          todayRow,
          analytics,
          monthBudgets,
          recentTransactions,
        ] = await Promise.all([
          settingsRepo.getAll(),
          driver.getFirstAsync<{ today_spend_minor: number }>(
            `SELECT COALESCE(SUM(base_amount_minor), 0) AS today_spend_minor
             FROM transactions
             WHERE type = 'expense' AND occurred_date = ?`,
            [asOfDate],
          ),
          budgetsEngine.getMonthlyAnalytics(yearMonth),
          budgetsEngine.listForMonth(yearMonth),
          transactionsRepo.list({ limit: 5 }),
        ]);

        const overallBudget =
          monthBudgets.find((b) => b.categoryId === null) ?? null;

        return {
          generatedAtIso: nowDate.toISOString(),
          asOfDateIso: asOfDate,
          currency: settings.defaultCurrency,
          todaySpendMinor: Number(todayRow?.today_spend_minor ?? 0),
          monthSpendMinor: analytics.totalExpenseMinor,
          monthIncomeMinor: analytics.totalIncomeMinor,
          overallBudgetLimitMinor: overallBudget
            ? overallBudget.limitMinor
            : null,
          overallBudgetPct: overallBudget ? overallBudget.percentUsed : null,
          recentTransactions,
          deepLinks: {
            voice: 'shouldbefree://capture?mode=voice',
            text: 'shouldbefree://capture?mode=text',
          },
          quickVoiceUri: 'shouldbefree://capture?mode=voice',
          quickTextUri: 'shouldbefree://capture?mode=text',
        };
      },
    },

    modelManager,
  };
}
