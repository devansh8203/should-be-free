import type {
  ActionProposal,
  EngineParseResult,
  InferenceTier,
} from '@should-be-free/local-action-engine';

import type { TransactionsRepository } from '../db/repositories/transactionsRepo';
import type {
  AccountDto,
  CategoryDto,
  TransactionDto,
  TransactionType,
} from '../db/types';
import { isValidCalendarDate } from '../db/utils';
import {
  isValidCurrencyCode,
  majorToMinor,
  normalizeCurrencyCode,
} from './currency';
import type {
  DeleteTransactionArgs,
  EditTransactionArgs,
  LogTransactionItemArgs,
} from './expenseActions';

export interface TransactionDraft {
  id: string;
  type: TransactionType;
  amountMinor: number;
  currency: string;
  description: string;
  merchant: string | null;
  categoryId: string | null;
  categoryName: string | null;
  accountId: string;
  accountName: string;
  toAccountId: string | null;
  toAccountName: string | null;
  occurredDate: string;
  sourceTier: InferenceTier;
  confidence: number;
  rawInput: string;
}

export interface ResolvedEditPatch {
  type?: TransactionType;
  amountMinor?: number;
  currency?: string;
  categoryId?: string | null;
  accountId?: string;
  toAccountId?: string | null;
  occurredDate?: string;
  description?: string;
  merchant?: string | null;
}

export interface EditProposal {
  action: 'edit_transaction';
  arguments: EditTransactionArgs;
  confidence: number;
  sourceTier: InferenceTier;
  targetTransactionId: string | null;
  before: TransactionDto | null;
  patch: ResolvedEditPatch;
  after: TransactionDto | null;
}

export interface DeleteProposal {
  action: 'delete_transaction';
  arguments: DeleteTransactionArgs;
  confidence: number;
  sourceTier: InferenceTier;
  targetTransactionId: string | null;
  targetTransaction: TransactionDto | null;
}

export interface MappedCaptureResult {
  transcript: string;
  proposals: ActionProposal[];
  drafts: TransactionDraft[];
  editProposals: EditProposal[];
  deleteProposals: DeleteProposal[];
  tierUsed: InferenceTier;
  totalLatencyMs: number;
  trace: EngineParseResult['trace'];
}

export interface DraftMapperContext {
  accounts: AccountDto[];
  categories: CategoryDto[];
  defaultCurrency: string;
  referenceDateIso: string;
  transactionsRepo: TransactionsRepository;
}

const ACCOUNT_TYPE_SYNONYMS: readonly {
  type: AccountDto['type'];
  terms: readonly string[];
}[] = [
  {
    type: 'upi',
    terms: ['upi', 'gpay', 'google pay', 'phonepe', 'paytm', 'bhim'],
  },
  {
    type: 'cash',
    terms: ['cash', 'pocket', 'notes'],
  },
  {
    type: 'credit_card',
    terms: ['credit card', 'credit', 'cc', 'amex', 'visa', 'mastercard'],
  },
  {
    type: 'bank',
    terms: [
      'bank',
      'bank account',
      'hdfc',
      'icici',
      'sbi',
      'axis',
      'kotak',
      'netbanking',
      'debit card',
    ],
  },
  {
    type: 'savings',
    terms: ['savings'],
  },
];

function isWordBoundaryChar(ch: string | undefined): boolean {
  if (!ch) {
    return true;
  }
  const code = ch.charCodeAt(0);
  const isDigit = code >= 48 && code <= 57;
  const isUpper = code >= 65 && code <= 90;
  const isLower = code >= 97 && code <= 122;
  const isUnderscore = code === 95;
  return !isDigit && !isUpper && !isLower && !isUnderscore;
}

function hasWholeWordTerm(lowerText: string, termLower: string): boolean {
  if (termLower.length === 0) {
    return false;
  }
  let pos = lowerText.indexOf(termLower);
  while (pos !== -1) {
    const before = pos === 0 ? undefined : lowerText[pos - 1];
    const after =
      pos + termLower.length >= lowerText.length
        ? undefined
        : lowerText[pos + termLower.length];
    if (isWordBoundaryChar(before) && isWordBoundaryChar(after)) {
      return true;
    }
    pos = lowerText.indexOf(termLower, pos + 1);
  }
  return false;
}

export function resolveAccountMatch(
  rawName: string | undefined,
  accounts: AccountDto[],
  fallbackToDefault = true,
): AccountDto | null {
  const active = accounts.filter((a) => !a.isArchived);
  const pool = active.length > 0 ? active : accounts;
  if (pool.length === 0) {
    return null;
  }

  if (rawName && rawName.trim().length > 0) {
    const lower = rawName.trim().toLowerCase();
    const exact = pool.find((a) => a.name.toLowerCase() === lower);
    if (exact) {
      return exact;
    }
    const partial = pool.find((a) => {
      const accLower = a.name.toLowerCase();
      return (
        hasWholeWordTerm(accLower, lower) || hasWholeWordTerm(lower, accLower)
      );
    });
    if (partial) {
      return partial;
    }
    for (const syn of ACCOUNT_TYPE_SYNONYMS) {
      if (syn.terms.some((t) => hasWholeWordTerm(lower, t))) {
        const byType = pool.find((a) => a.type === syn.type);
        if (byType) {
          return byType;
        }
      }
    }
  }

  if (!fallbackToDefault) {
    return null;
  }
  return pool.find((a) => a.isDefault) ?? pool[0];
}

export function resolveCategoryMatch(
  rawCategory: string | undefined,
  description: string,
  txType: TransactionType,
  categories: CategoryDto[],
): CategoryDto | null {
  const active = categories.filter((c) => !c.isArchived);
  const pool = active.length > 0 ? active : categories;

  if (txType === 'transfer') {
    return (
      pool.find((c) => c.type === 'transfer') ??
      pool.find((c) => c.id === 'cat_transfer') ??
      null
    );
  }

  const typed = pool.filter((c) => c.type === txType);
  const searchPool = typed.length > 0 ? typed : pool;

  if (rawCategory && rawCategory.trim().length > 0) {
    const lower = rawCategory.trim().toLowerCase();
    const exact = searchPool.find((c) => c.name.toLowerCase() === lower);
    if (exact) {
      return exact;
    }
    const partial = searchPool.find(
      (c) =>
        c.name.toLowerCase().includes(lower) ||
        lower.includes(c.name.toLowerCase()),
    );
    if (partial) {
      return partial;
    }
  }

  const descLower = description.toLowerCase();
  let bestCat: CategoryDto | null = null;
  let bestScore = 0;
  for (const cat of searchPool) {
    const isCustom = !cat.isSystem && /^cat_[0-9a-f]{8}-[0-9a-f]{4}-/i.test(cat.id);
    const bonus = isCustom ? 1000 : 0;
    for (const kw of [cat.name.toLowerCase(), ...cat.keywords]) {
      const score = kw.length + bonus;
      if (kw.length > 0 && score > bestScore && descLower.includes(kw)) {
        bestScore = score;
        bestCat = cat;
      }
    }
  }
  if (bestCat) {
    return bestCat;
  }

  if (txType === 'income') {
    return (
      searchPool.find((c) => c.id === 'cat_other_income') ??
      searchPool.find((c) => c.id === 'cat_salary') ??
      searchPool[0] ??
      null
    );
  }

  return (
    searchPool.find((c) => c.id === 'cat_other_expense') ??
    searchPool.find((c) => c.name.toLowerCase() === 'other') ??
    searchPool[0] ??
    null
  );
}

async function resolveTargetTransaction(
  target: { selector: 'last' | 'by_description'; query?: string },
  repo: TransactionsRepository,
): Promise<TransactionDto | null> {
  if (target.selector === 'last') {
    return repo.findLast();
  }
  if (target.query && target.query.trim().length > 0) {
    return repo.findByDescription(target.query);
  }
  return null;
}

export async function mapProposalsToAppResult(
  engineResult: EngineParseResult,
  ctx: DraftMapperContext,
): Promise<MappedCaptureResult> {
  const drafts: TransactionDraft[] = [];
  const editProposals: EditProposal[] = [];
  const deleteProposals: DeleteProposal[] = [];

  let draftIndex = 0;
  const baseDefaultCurrency = isValidCurrencyCode(ctx.defaultCurrency)
    ? normalizeCurrencyCode(ctx.defaultCurrency)
    : 'INR';

  for (const proposal of engineResult.proposals) {
    if (proposal.action === 'log_transactions') {
      const rawItems = (proposal.arguments as { items?: unknown }).items;
      if (!Array.isArray(rawItems)) {
        continue;
      }
      for (const rawItem of rawItems) {
        if (!rawItem || typeof rawItem !== 'object') {
          continue;
        }
        const item = rawItem as Partial<LogTransactionItemArgs>;
        const txType: TransactionType =
          item.type === 'income' || item.type === 'transfer'
            ? item.type
            : 'expense';

        if (
          typeof item.amount !== 'number' ||
          !Number.isFinite(item.amount) ||
          item.amount <= 0
        ) {
          continue;
        }

        const currency =
          typeof item.currency === 'string' && isValidCurrencyCode(item.currency)
            ? normalizeCurrencyCode(item.currency)
            : baseDefaultCurrency;

        let amountMinor: number;
        try {
          amountMinor = majorToMinor(item.amount, currency);
        } catch {
          continue;
        }
        if (amountMinor <= 0) {
          continue;
        }

        const description =
          typeof item.description === 'string' &&
          item.description.trim().length > 0
            ? item.description.trim()
            : txType === 'transfer'
              ? 'Account transfer'
              : txType === 'income'
                ? 'Income'
                : 'Expense';

        const account = resolveAccountMatch(item.account, ctx.accounts, true);
        if (!account) {
          continue;
        }

        let toAccount: AccountDto | null = null;
        if (txType === 'transfer') {
          toAccount = resolveAccountMatch(item.toAccount, ctx.accounts, false);
          if (!toAccount || toAccount.id === account.id) {
            const alt = ctx.accounts.find(
              (a) => !a.isArchived && a.id !== account.id,
            );
            if (!alt) {
              continue;
            }
            toAccount = alt;
          }
        }

        const category = resolveCategoryMatch(
          item.category,
          description,
          txType,
          ctx.categories,
        );

        const occurredDate =
          typeof item.date === 'string' && isValidCalendarDate(item.date)
            ? item.date
            : ctx.referenceDateIso;

        draftIndex += 1;
        drafts.push({
          id: `draft_${draftIndex}`,
          type: txType,
          amountMinor,
          currency,
          description,
          merchant:
            typeof item.merchant === 'string' && item.merchant.trim().length > 0
              ? item.merchant.trim()
              : null,
          categoryId: txType === 'transfer' ? null : (category?.id ?? null),
          categoryName:
            txType === 'transfer'
              ? 'Transfer'
              : (category?.name ?? 'Other'),
          accountId: account.id,
          accountName: account.name,
          toAccountId: toAccount ? toAccount.id : null,
          toAccountName: toAccount ? toAccount.name : null,
          occurredDate,
          sourceTier: proposal.sourceTier,
          confidence: proposal.confidence,
          rawInput:
            rawItems.length > 1
              ? (engineResult.transcript
                  .split(/\s+(?:and|also|plus)\s+|,\s*and\s+|,\s+|\s*\+\s*|\s*;\s*/i)
                  .find((seg) =>
                    description
                      .toLowerCase()
                      .split(/\s+/)
                      .some((w) => w.length >= 3 && seg.toLowerCase().includes(w)),
                  )
                  ?.trim() ?? engineResult.transcript)
              : engineResult.transcript,
        });
      }
    } else if (proposal.action === 'edit_transaction') {
      const args = proposal.arguments as unknown as EditTransactionArgs;
      if (!args?.target || !args?.patch) {
        continue;
      }
      const targetTx = await resolveTargetTransaction(
        args.target,
        ctx.transactionsRepo,
      );
      const patch: ResolvedEditPatch = {};
      if (args.patch.type) {
        patch.type = args.patch.type;
      }
      if (
        typeof args.patch.currency === 'string' &&
        isValidCurrencyCode(args.patch.currency)
      ) {
        patch.currency = normalizeCurrencyCode(args.patch.currency);
      }
      if (
        typeof args.patch.amount === 'number' &&
        Number.isFinite(args.patch.amount) &&
        args.patch.amount > 0
      ) {
        const effectiveCur =
          patch.currency ?? targetTx?.currency ?? baseDefaultCurrency;
        patch.amountMinor = majorToMinor(args.patch.amount, effectiveCur);
      }
      if (args.patch.account) {
        const matchedAcc = resolveAccountMatch(
          args.patch.account,
          ctx.accounts,
          false,
        );
        if (matchedAcc) {
          patch.accountId = matchedAcc.id;
        }
      }
      if (args.patch.toAccount) {
        const matchedToAcc = resolveAccountMatch(
          args.patch.toAccount,
          ctx.accounts,
          false,
        );
        if (matchedToAcc) {
          patch.toAccountId = matchedToAcc.id;
        }
      }
      if (args.patch.category) {
        const effectiveType = patch.type ?? targetTx?.type ?? 'expense';
        const matchedCat = resolveCategoryMatch(
          args.patch.category,
          args.patch.category,
          effectiveType,
          ctx.categories,
        );
        if (matchedCat) {
          patch.categoryId = matchedCat.id;
        }
      }
      if (
        typeof args.patch.date === 'string' &&
        isValidCalendarDate(args.patch.date)
      ) {
        patch.occurredDate = args.patch.date;
      }
      if (args.patch.description !== undefined) {
        patch.description = args.patch.description;
      }
      if (args.patch.merchant !== undefined) {
        patch.merchant = args.patch.merchant;
      }

      const after: TransactionDto | null = targetTx
        ? {
            ...targetTx,
            type: patch.type ?? targetTx.type,
            amountMinor: patch.amountMinor ?? targetTx.amountMinor,
            currency: patch.currency ?? targetTx.currency,
            categoryId:
              patch.categoryId !== undefined
                ? patch.categoryId
                : targetTx.categoryId,
            accountId: patch.accountId ?? targetTx.accountId,
            toAccountId:
              patch.toAccountId !== undefined
                ? patch.toAccountId
                : targetTx.toAccountId,
            occurredDate: patch.occurredDate ?? targetTx.occurredDate,
            description: patch.description ?? targetTx.description,
            merchant:
              patch.merchant !== undefined ? patch.merchant : targetTx.merchant,
          }
        : null;

      editProposals.push({
        action: 'edit_transaction',
        arguments: args,
        confidence: proposal.confidence,
        sourceTier: proposal.sourceTier,
        targetTransactionId: targetTx?.id ?? null,
        before: targetTx,
        patch,
        after,
      });
    } else if (proposal.action === 'delete_transaction') {
      const args = proposal.arguments as unknown as DeleteTransactionArgs;
      if (!args?.target) {
        continue;
      }
      const targetTx = await resolveTargetTransaction(
        args.target,
        ctx.transactionsRepo,
      );
      deleteProposals.push({
        action: 'delete_transaction',
        arguments: args,
        confidence: proposal.confidence,
        sourceTier: proposal.sourceTier,
        targetTransactionId: targetTx?.id ?? null,
        targetTransaction: targetTx,
      });
    }
  }

  return {
    transcript: engineResult.transcript,
    proposals: engineResult.proposals,
    drafts,
    editProposals,
    deleteProposals,
    tierUsed: engineResult.tierUsed,
    totalLatencyMs: engineResult.totalLatencyMs,
    trace: engineResult.trace,
  };
}
