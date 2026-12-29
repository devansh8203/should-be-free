import { create } from 'zustand';

import type {
  AccountDto,
  AccountWithBalanceDto,
  CategoryDto,
  CreateAccountInput,
  CreateCategoryInput,
  CreateRecurringInput,
  CreateTransactionInput,
  FilteredSummaryDto,
  RecurringRuleDto,
  SetBudgetInput,
  TransactionDto,
  TransactionFilters,
  UpdateAccountPatch,
  UpdateCategoryPatch,
  UpdateRecurringPatch,
  UpdateTransactionPatch,
} from '../db/types';
import { isValidYearMonth } from '../db/utils';
import type { BudgetProgressDto, MonthlyAnalyticsDto } from '../domain/budgets';
import type {
  EditProposal,
  DeleteProposal,
  TransactionDraft,
} from '../domain/draftMapper';
import type {
  CommitResult,
  DeleteApplyResult,
  EditApplyResult,
  UndoResult,
} from '../services/appController';
import { getLocalDateIso, getLocalYearMonth } from '../theme/formatters';
import { getAppRuntime } from './appRuntime';

export interface UndoBannerState {
  undoToken: string;
  message: string;
  committedAtMs: number;
}

export interface LedgerState {
  initialized: boolean;
  isLoading: boolean;
  error: string | null;
  transactions: TransactionDto[];
  recentTransactions: TransactionDto[];
  filteredSummary: FilteredSummaryDto;
  accounts: AccountDto[];
  archivedAccounts: AccountDto[];
  accountsWithBalances: AccountWithBalanceDto[];
  netWorthMinor: number;
  categories: CategoryDto[];
  allCategories: CategoryDto[];
  budgets: BudgetProgressDto[];
  analytics: MonthlyAnalyticsDto | null;
  recurringRules: RecurringRuleDto[];
  filters: TransactionFilters;
  activeMonth: string;
  undoState: UndoBannerState | null;

  setInitialized: (initialized: boolean) => void;
  refreshAll: () => Promise<void>;
  refreshLedger: () => Promise<void>;
  refreshBudgets: (yearMonth?: string) => Promise<void>;
  refreshAccounts: () => Promise<void>;
  refreshCategories: () => Promise<void>;
  refreshRecurring: () => Promise<void>;
  setFilters: (
    patch: Partial<TransactionFilters> | TransactionFilters,
    replace?: boolean,
  ) => Promise<void>;
  clearFilters: () => Promise<void>;
  setActiveMonth: (yearMonth: string) => Promise<void>;
  commitDrafts: (drafts: TransactionDraft[]) => Promise<CommitResult>;
  commitManualTransaction: (
    input: CreateTransactionInput,
  ) => Promise<TransactionDto>;
  applyEdit: (proposal: EditProposal | unknown) => Promise<EditApplyResult>;
  applyDelete: (
    proposal: DeleteProposal | unknown,
  ) => Promise<DeleteApplyResult>;
  undoLastCommit: () => Promise<UndoResult | null>;
  dismissUndo: () => void;

  createTransaction: (input: CreateTransactionInput) => Promise<TransactionDto>;
  updateTransaction: (
    id: string,
    patch: UpdateTransactionPatch,
  ) => Promise<TransactionDto>;
  deleteTransaction: (id: string) => Promise<void>;

  createAccount: (input: CreateAccountInput) => Promise<AccountDto>;
  updateAccount: (id: string, patch: UpdateAccountPatch) => Promise<AccountDto>;
  archiveAccount: (id: string) => Promise<void>;

  createCategory: (input: CreateCategoryInput) => Promise<CategoryDto>;
  updateCategory: (
    id: string,
    patch: UpdateCategoryPatch,
  ) => Promise<CategoryDto>;
  archiveCategory: (id: string) => Promise<void>;
  reorderCategories: (orderedIds: string[]) => Promise<void>;

  setBudget: (input: SetBudgetInput) => Promise<void>;
  deleteBudget: (id: string) => Promise<void>;

  createRecurring: (input: CreateRecurringInput) => Promise<RecurringRuleDto>;
  updateRecurring: (
    id: string,
    patch: UpdateRecurringPatch,
  ) => Promise<RecurringRuleDto>;
  pauseRecurring: (id: string, paused: boolean) => Promise<RecurringRuleDto>;
  deleteRecurring: (id: string) => Promise<void>;
  postRecurringNow: (id: string, dateIso?: string) => Promise<void>;
  skipNextRecurring: (id: string) => Promise<void>;
  materializeDueRecurring: (asOfDateIso?: string) => Promise<number>;

  resetForTesting: () => void;
}

const EMPTY_SUMMARY: FilteredSummaryDto = {
  count: 0,
  totalIncomeMinor: 0,
  totalExpenseMinor: 0,
  netMinor: 0,
};

const createInitialState = () => ({
  initialized: false,
  isLoading: false,
  error: null as string | null,
  transactions: [] as TransactionDto[],
  recentTransactions: [] as TransactionDto[],
  filteredSummary: { ...EMPTY_SUMMARY },
  accounts: [] as AccountDto[],
  archivedAccounts: [] as AccountDto[],
  accountsWithBalances: [] as AccountWithBalanceDto[],
  netWorthMinor: 0,
  categories: [] as CategoryDto[],
  allCategories: [] as CategoryDto[],
  budgets: [] as BudgetProgressDto[],
  analytics: null as MonthlyAnalyticsDto | null,
  recurringRules: [] as RecurringRuleDto[],
  filters: {} as TransactionFilters,
  activeMonth: getLocalYearMonth(),
  undoState: null as UndoBannerState | null,
});

export const useLedgerStore = create<LedgerState>()((set, get) => ({
  ...createInitialState(),

  setInitialized(initialized: boolean) {
    set({ initialized });
  },

  async refreshLedger() {
    const { controller } = getAppRuntime();
    const filters = get().filters;
    const [transactions, filteredSummary, recentTransactions] =
      await Promise.all([
        controller.transactions.list(filters),
        controller.transactions.getFilteredSummary(filters),
        controller.transactions.list({ limit: 7 }),
      ]);
    set({ transactions, filteredSummary, recentTransactions });
  },

  async refreshBudgets(yearMonth?: string) {
    const { controller } = getAppRuntime();
    const targetMonth = yearMonth ?? get().activeMonth;
    const [budgets, analytics] = await Promise.all([
      controller.budgets.listForMonth(targetMonth),
      controller.budgets.getMonthlyAnalytics(targetMonth),
    ]);
    set({ budgets, analytics, activeMonth: targetMonth });
  },

  async refreshAccounts() {
    const { controller } = getAppRuntime();
    const [allAccs, accountsWithBalances, netWorthMinor] = await Promise.all([
      controller.accounts.list(true),
      controller.accounts.getLiveBalances(),
      controller.accounts.getNetWorth(),
    ]);
    set({
      accounts: allAccs.filter((a) => !a.isArchived),
      archivedAccounts: allAccs.filter((a) => a.isArchived),
      accountsWithBalances,
      netWorthMinor,
    });
  },

  async refreshCategories() {
    const { controller } = getAppRuntime();
    const allCategories = await controller.categories.list(undefined, true);
    set({
      allCategories,
      categories: allCategories.filter((c) => !c.isArchived),
    });
  },

  async refreshRecurring() {
    const { controller } = getAppRuntime();
    const recurringRules = await controller.recurring.list();
    set({ recurringRules });
  },

  async refreshAll() {
    set({ isLoading: true, error: null });
    try {
      const { controller } = getAppRuntime();
      const { filters, activeMonth } = get();
      const [
        transactions,
        filteredSummary,
        recentTransactions,
        allAccs,
        accountsWithBalances,
        netWorthMinor,
        allCategories,
        budgets,
        analytics,
        recurringRules,
      ] = await Promise.all([
        controller.transactions.list(filters),
        controller.transactions.getFilteredSummary(filters),
        controller.transactions.list({ limit: 7 }),
        controller.accounts.list(true),
        controller.accounts.getLiveBalances(),
        controller.accounts.getNetWorth(),
        controller.categories.list(undefined, true),
        controller.budgets.listForMonth(activeMonth),
        controller.budgets.getMonthlyAnalytics(activeMonth),
        controller.recurring.list(),
      ]);

      set({
        isLoading: false,
        transactions,
        filteredSummary,
        recentTransactions,
        accounts: allAccs.filter((a) => !a.isArchived),
        archivedAccounts: allAccs.filter((a) => a.isArchived),
        accountsWithBalances,
        netWorthMinor,
        allCategories,
        categories: allCategories.filter((c) => !c.isArchived),
        budgets,
        analytics,
        recurringRules,
      });
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  },

  async setFilters(patch, replace = false) {
    const nextFilters = replace ? { ...patch } : { ...get().filters, ...patch };
    set({ filters: nextFilters });
    await get().refreshLedger();
  },

  async clearFilters() {
    set({ filters: {} });
    await get().refreshLedger();
  },

  async setActiveMonth(yearMonth: string) {
    if (!isValidYearMonth(yearMonth)) {
      throw new Error(`Invalid yearMonth "${yearMonth}"`);
    }
    await get().refreshBudgets(yearMonth);
  },

  async commitDrafts(drafts: TransactionDraft[]) {
    const { controller } = getAppRuntime();
    const res = await controller.commitDrafts(drafts);
    const label =
      res.ids.length === 1
        ? `Saved ${res.transactions[0]?.description || 'entry'}`
        : `Saved ${res.ids.length} entries`;
    set({
      undoState: {
        undoToken: res.undoToken,
        message: label,
        committedAtMs: Date.now(),
      },
    });
    await get().refreshAll();
    return res;
  },

  async commitManualTransaction(input: CreateTransactionInput) {
    const { controller } = getAppRuntime();
    const tx = await controller.transactions.create({
      ...input,
      parseTier: 'manual',
    });
    await get().refreshAll();
    return tx;
  },

  async applyEdit(proposal: EditProposal | unknown) {
    const { controller } = getAppRuntime();
    const res = await controller.applyEditProposal(proposal);
    set({
      undoState: {
        undoToken: res.undoToken,
        message: `Updated ${res.transaction.description || 'entry'}`,
        committedAtMs: Date.now(),
      },
    });
    await get().refreshAll();
    return res;
  },

  async applyDelete(proposal: DeleteProposal | unknown) {
    const { controller } = getAppRuntime();
    const res = await controller.applyDeleteProposal(proposal);
    set({
      undoState: {
        undoToken: res.undoToken,
        message: 'Deleted entry',
        committedAtMs: Date.now(),
      },
    });
    await get().refreshAll();
    return res;
  },

  async undoLastCommit() {
    const current = get().undoState;
    if (!current) {
      return null;
    }
    set({ undoState: null });
    try {
      const { controller } = getAppRuntime();
      const res = await controller.undoLastCommit(current.undoToken);
      await get().refreshAll();
      return res;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  dismissUndo() {
    set({ undoState: null });
  },

  async createTransaction(input) {
    const { controller } = getAppRuntime();
    const tx = await controller.transactions.create(input);
    await get().refreshAll();
    return tx;
  },

  async updateTransaction(id, patch) {
    const { controller } = getAppRuntime();
    const tx = await controller.transactions.update(id, patch);
    await get().refreshAll();
    return tx;
  },

  async deleteTransaction(id) {
    const { controller } = getAppRuntime();
    await controller.transactions.delete(id);
    await get().refreshAll();
  },

  async createAccount(input) {
    const { controller } = getAppRuntime();
    const acc = await controller.accounts.create(input);
    await get().refreshAccounts();
    return acc;
  },

  async updateAccount(id, patch) {
    const { controller } = getAppRuntime();
    const acc = await controller.accounts.update(id, patch);
    await get().refreshAccounts();
    return acc;
  },

  async archiveAccount(id) {
    const { controller } = getAppRuntime();
    await controller.accounts.archive(id);
    await get().refreshAccounts();
  },

  async createCategory(input) {
    const { controller } = getAppRuntime();
    const cat = await controller.categories.create(input);
    await get().refreshCategories();
    return cat;
  },

  async updateCategory(id, patch) {
    const { controller } = getAppRuntime();
    const cat = await controller.categories.update(id, patch);
    await get().refreshCategories();
    return cat;
  },

  async archiveCategory(id) {
    const { controller } = getAppRuntime();
    await controller.categories.archive(id);
    await get().refreshCategories();
  },

  async reorderCategories(orderedIds) {
    const { controller } = getAppRuntime();
    const all = await controller.categories.reorder(orderedIds);
    set({
      allCategories: all,
      categories: all.filter((c) => !c.isArchived),
    });
  },

  async setBudget(input) {
    const { controller } = getAppRuntime();
    await controller.budgets.setBudget(input);
    await get().refreshBudgets();
  },

  async deleteBudget(id) {
    const { controller } = getAppRuntime();
    await controller.budgets.deleteBudget(id);
    await get().refreshBudgets();
  },

  async createRecurring(input) {
    const { controller } = getAppRuntime();
    const rule = await controller.recurring.create(input);
    await get().refreshRecurring();
    return rule;
  },

  async updateRecurring(id, patch) {
    const { controller } = getAppRuntime();
    const rule = await controller.recurring.update(id, patch);
    await get().refreshRecurring();
    return rule;
  },

  async pauseRecurring(id, paused) {
    const { controller } = getAppRuntime();
    const rule = await controller.recurring.pause(id, paused);
    await get().refreshRecurring();
    return rule;
  },

  async deleteRecurring(id) {
    const { controller } = getAppRuntime();
    await controller.recurring.delete(id);
    await get().refreshRecurring();
  },

  async postRecurringNow(id, dateIso) {
    const { controller } = getAppRuntime();
    await controller.recurring.postNow(id, dateIso ?? getLocalDateIso());
    await get().refreshAll();
  },

  async skipNextRecurring(id) {
    const { controller } = getAppRuntime();
    await controller.recurring.skipNext(id);
    await get().refreshRecurring();
  },

  async materializeDueRecurring(asOfDateIso) {
    const { controller } = getAppRuntime();
    const res = await controller.recurring.materializeDue(
      asOfDateIso ?? getLocalDateIso(),
    );
    if (res.materializedCount > 0) {
      await get().refreshAll();
    } else {
      await get().refreshRecurring();
    }
    return res.materializedCount;
  },

  resetForTesting() {
    set(createInitialState());
  },
}));
