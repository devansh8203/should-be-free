"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.REPO_ROOT = void 0;
exports.asRecord = asRecord;
exports.readField = readField;
exports.readOptionalField = readOptionalField;
exports.parseBooleanFlag = parseBooleanFlag;
exports.normalizeCaptureResult = normalizeCaptureResult;
exports.normalizeTransaction = normalizeTransaction;
exports.normalizeCommitResult = normalizeCommitResult;
exports.normalizeAccount = normalizeAccount;
exports.normalizeCategory = normalizeCategory;
exports.normalizeBudget = normalizeBudget;
exports.normalizeRecurringRule = normalizeRecurringRule;
exports.normalizeLiveBalances = normalizeLiveBalances;
exports.normalizeNetWorth = normalizeNetWorth;
exports.normalizeMonthlyAnalytics = normalizeMonthlyAnalytics;
exports.normalizeFilteredSummary = normalizeFilteredSummary;
exports.normalizeJsonBackupString = normalizeJsonBackupString;
exports.normalizeCsvString = normalizeCsvString;
exports.normalizeBackupValidation = normalizeBackupValidation;
exports.normalizeDeepLink = normalizeDeepLink;
exports.normalizeWidgetSnapshot = normalizeWidgetSnapshot;
exports.normalizeSettings = normalizeSettings;
exports.findAccountByName = findAccountByName;
exports.findCategoryByName = findCategoryByName;
exports.getBalanceForAccount = getBalanceForAccount;
exports.isResultRejected = isResultRejected;
exports.expectRejectsOrFails = expectRejectsOrFails;
exports.buildTransactionInput = buildTransactionInput;
exports.buildAccountInput = buildAccountInput;
exports.buildCategoryInput = buildCategoryInput;
exports.buildBudgetInput = buildBudgetInput;
exports.buildRecurringInput = buildRecurringInput;
exports.buildTransactionFilters = buildTransactionFilters;
exports.loadLocalActionEngineModule = loadLocalActionEngineModule;
exports.createTestEngine = createTestEngine;
exports.parseWithEngine = parseWithEngine;
exports.createTestSpeechCoordinator = createTestSpeechCoordinator;
exports.loadExpenseActionRegistry = loadExpenseActionRegistry;
exports.buildSchemaAwareFakeJson = buildSchemaAwareFakeJson;
exports.validateGbnfGrammar = validateGbnfGrammar;
exports.parseRfc4180Csv = parseRfc4180Csv;
exports.assertAccountingInvariants = assertAccountingInvariants;
const node_path_1 = __importDefault(require("node:path"));
const HELPER_DIR = typeof __dirname !== 'undefined'
    ? __dirname
    : node_path_1.default.resolve(process.cwd(), 'tests/e2e/helpers');
exports.REPO_ROOT = node_path_1.default.resolve(HELPER_DIR, '../../..');
// ---------------------------------------------------------------------------
// Generic Resilient Field Accessors
// ---------------------------------------------------------------------------
function asRecord(value, label = 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`Contract error: expected ${label} to be a plain object, received ${value === null ? 'null' : typeof value}`);
    }
    return value;
}
function readField(obj, keys, label) {
    const rec = asRecord(obj, label);
    for (const key of keys) {
        if (key in rec && rec[key] !== undefined) {
            return rec[key];
        }
    }
    throw new Error(`Contract error: missing required field "${label}" (tried [${keys.join(', ')}]); available keys: [${Object.keys(rec).join(', ')}]`);
}
function readOptionalField(obj, keys) {
    if (obj === null || typeof obj !== 'object') {
        return undefined;
    }
    const rec = obj;
    for (const key of keys) {
        if (key in rec && rec[key] !== undefined) {
            return rec[key];
        }
    }
    return undefined;
}
function parseBooleanFlag(value, label = 'boolean') {
    if (typeof value === 'boolean') {
        return value;
    }
    if (typeof value === 'number') {
        if (value === 1)
            return true;
        if (value === 0)
            return false;
    }
    if (typeof value === 'string') {
        const norm = value.trim().toLowerCase();
        if (norm === 'true' || norm === '1' || norm === 'yes') {
            return true;
        }
        if (norm === 'false' || norm === '0' || norm === 'no') {
            return false;
        }
    }
    throw new Error(`Contract error: expected boolean flag for "${label}", received ${JSON.stringify(value)}`);
}
function normalizeRatioOrPercent(rawPct, numerator, denominator) {
    if (numerator > 0 && denominator > 0) {
        const expectedRatio = numerator / denominator;
        const expectedPct = expectedRatio * 100;
        if (Math.abs(rawPct - expectedRatio) < Math.abs(rawPct - expectedPct) &&
            Math.abs(rawPct - expectedRatio) <= Math.max(0.01, expectedRatio * 0.02)) {
            return rawPct * 100;
        }
    }
    return rawPct;
}
const VALID_INFERENCE_TIERS = new Set([
    'tier0_apple_fm',
    'tier1_llama_rn',
    'tier2_deterministic',
]);
function normalizeDraft(rawDraft) {
    const rec = asRecord(rawDraft, 'draft');
    const rawAmountMinor = readOptionalField(rec, [
        'amountMinor',
        'amount_minor',
    ]);
    const rawAmountMajor = readOptionalField(rec, ['amount']);
    const currency = readOptionalField(rec, ['currency', 'currencyCode']) ?? 'INR';
    const exp = currency.toUpperCase() === 'JPY' ? 0 : 2;
    const amountMinor = typeof rawAmountMinor === 'number'
        ? rawAmountMinor
        : typeof rawAmountMajor === 'number'
            ? Math.round(rawAmountMajor * Math.pow(10, exp))
            : 0;
    return {
        raw: rec,
        type: readOptionalField(rec, [
            'type',
            'transactionType',
        ]) ?? 'expense',
        amountMinor,
        currency,
        description: readOptionalField(rec, ['description', 'title', 'merchant']) ??
            '',
        merchant: readOptionalField(rec, ['merchant']),
        categoryId: readOptionalField(rec, [
            'categoryId',
            'category_id',
        ]),
        categoryName: readOptionalField(rec, [
            'categoryName',
            'category_name',
            'category',
        ]),
        accountId: readOptionalField(rec, [
            'accountId',
            'account_id',
        ]),
        accountName: readOptionalField(rec, [
            'accountName',
            'account_name',
            'account',
        ]),
        toAccountId: readOptionalField(rec, [
            'toAccountId',
            'to_account_id',
        ]),
        toAccountName: readOptionalField(rec, [
            'toAccountName',
            'to_account_name',
            'toAccount',
        ]),
        occurredDate: readOptionalField(rec, [
            'occurredDate',
            'occurred_date',
            'date',
        ]),
        exchangeRate: readOptionalField(rec, [
            'exchangeRate',
            'exchange_rate',
        ]),
        baseAmountMinor: readOptionalField(rec, [
            'baseAmountMinor',
            'base_amount_minor',
        ]),
        note: readOptionalField(rec, ['note', 'notes']),
        sourceTier: readOptionalField(rec, ['sourceTier', 'source_tier']),
        rawInput: readOptionalField(rec, ['rawInput', 'raw_input']),
    };
}
function normalizeCaptureResult(raw) {
    const rec = asRecord(raw, 'captureResult');
    const engineRes = readOptionalField(rec, [
        'engineResult',
        'engine',
        'parseResult',
    ]);
    const rawDraftList = readOptionalField(rec, ['drafts', 'items', 'transactionDrafts']) ??
        [];
    const rawDrafts = rawDraftList.map((d) => asRecord(d, 'draft'));
    const drafts = rawDrafts.map(normalizeDraft);
    const editList = [];
    const rawEditArray = readOptionalField(rec, ['editProposals']);
    if (Array.isArray(rawEditArray)) {
        for (const item of rawEditArray) {
            if (item && typeof item === 'object') {
                editList.push(item);
            }
        }
    }
    else {
        const singleEdit = readOptionalField(rec, ['editProposal']);
        if (singleEdit && typeof singleEdit === 'object') {
            editList.push(singleEdit);
        }
    }
    const deleteList = [];
    const rawDeleteArray = readOptionalField(rec, ['deleteProposals']);
    if (Array.isArray(rawDeleteArray)) {
        for (const item of rawDeleteArray) {
            if (item && typeof item === 'object') {
                deleteList.push(item);
            }
        }
    }
    else {
        const singleDelete = readOptionalField(rec, ['deleteProposal']);
        if (singleDelete && typeof singleDelete === 'object') {
            deleteList.push(singleDelete);
        }
    }
    const proposals = readOptionalField(rec, ['proposals']) ??
        readOptionalField(engineRes, ['proposals']) ??
        [];
    // Also lift edit/delete proposals from generic proposals array if controller did not separate them
    if (editList.length === 0) {
        for (const p of proposals) {
            if (p.action === 'edit_transaction') {
                editList.push(p);
            }
        }
    }
    if (deleteList.length === 0) {
        for (const p of proposals) {
            if (p.action === 'delete_transaction') {
                deleteList.push(p);
            }
        }
    }
    const tierUsed = readOptionalField(rec, ['tierUsed', 'tier_used', 'tier']) ??
        readOptionalField(engineRes, ['tierUsed', 'tier_used', 'tier']);
    if (!tierUsed || !VALID_INFERENCE_TIERS.has(tierUsed)) {
        throw new Error(`Contract error: captureResult missing valid tierUsed (received ${JSON.stringify(tierUsed)}); keys=[${Object.keys(rec).join(', ')}]`);
    }
    const trace = readOptionalField(rec, ['trace']) ??
        readOptionalField(engineRes, ['trace']);
    if (!Array.isArray(trace)) {
        throw new Error(`Contract error: captureResult missing trace array; keys=[${Object.keys(rec).join(', ')}]`);
    }
    const totalLatencyMs = readOptionalField(rec, [
        'totalLatencyMs',
        'total_latency_ms',
        'latencyMs',
        'latency_ms',
    ]) ??
        readOptionalField(engineRes, [
            'totalLatencyMs',
            'total_latency_ms',
            'latencyMs',
            'latency_ms',
        ]);
    if (typeof totalLatencyMs !== 'number' ||
        !Number.isFinite(totalLatencyMs) ||
        totalLatencyMs < 0) {
        throw new Error(`Contract error: captureResult missing valid non-negative totalLatencyMs (received ${JSON.stringify(totalLatencyMs)}); keys=[${Object.keys(rec).join(', ')}]`);
    }
    const transcript = readOptionalField(rec, ['transcript', 'rawInput', 'input']) ??
        readOptionalField(engineRes, ['transcript']) ??
        '';
    return {
        raw: rec,
        transcript,
        drafts,
        rawDrafts,
        editProposals: editList,
        rawEditProposals: editList,
        deleteProposals: deleteList,
        rawDeleteProposals: deleteList,
        proposals,
        tierUsed,
        trace,
        totalLatencyMs,
    };
}
function normalizeTransaction(raw) {
    const rec = asRecord(raw, 'transaction');
    const amountMinor = readField(rec, ['amountMinor', 'amount_minor'], 'transaction.amountMinor');
    const baseAmountMinor = readField(rec, ['baseAmountMinor', 'base_amount_minor'], 'transaction.baseAmountMinor');
    const currency = readField(rec, ['currency', 'currencyCode'], 'transaction.currency');
    const exchangeRate = readField(rec, ['exchangeRate', 'exchange_rate'], 'transaction.exchangeRate');
    const occurredAt = readField(rec, ['occurredAt', 'occurred_at'], 'transaction.occurredAt');
    return {
        raw: rec,
        id: String(readField(rec, ['id'], 'transaction.id')),
        type: readField(rec, ['type'], 'transaction.type'),
        amountMinor,
        baseAmountMinor,
        currency,
        exchangeRate,
        description: readOptionalField(rec, ['description', 'title']) ?? '',
        merchant: readOptionalField(rec, ['merchant']) ?? null,
        note: readOptionalField(rec, ['note', 'notes']) ?? null,
        categoryId: readOptionalField(rec, ['categoryId', 'category_id']) ??
            null,
        accountId: String(readField(rec, ['accountId', 'account_id'], 'transaction.accountId')),
        toAccountId: readOptionalField(rec, ['toAccountId', 'to_account_id']) ??
            null,
        occurredDate: readField(rec, ['occurredDate', 'occurred_date', 'date'], 'transaction.occurredDate'),
        occurredAt,
        recurringRuleId: readOptionalField(rec, [
            'recurringRuleId',
            'recurring_rule_id',
        ]) ?? null,
        recurringOccurrenceDate: readOptionalField(rec, [
            'recurringOccurrenceDate',
            'recurring_occurrence_date',
        ]) ?? null,
        sourceTier: readOptionalField(rec, ['sourceTier', 'source_tier']) ??
            null,
        rawInput: readOptionalField(rec, ['rawInput', 'raw_input']) ?? null,
    };
}
function normalizeCommitResult(raw) {
    if (Array.isArray(raw)) {
        const txs = raw.map(normalizeTransaction);
        return {
            raw: { transactions: raw },
            ids: txs.map((t) => t.id),
            transactions: txs,
        };
    }
    const rec = asRecord(raw, 'commitResult');
    const undoToken = readOptionalField(rec, [
        'undoToken',
        'undo_token',
        'token',
    ]);
    const list = readOptionalField(rec, [
        'transactions',
        'created',
        'saved',
        'items',
    ]);
    const single = readOptionalField(rec, ['transaction', 'updated', 'deleted']);
    const transactions = [];
    if (Array.isArray(list)) {
        for (const item of list) {
            if (item && typeof item === 'object') {
                transactions.push(normalizeTransaction(item));
            }
        }
    }
    else if (single && typeof single === 'object') {
        transactions.push(normalizeTransaction(single));
    }
    const explicitIds = readOptionalField(rec, [
        'ids',
        'transactionIds',
    ]);
    const ids = explicitIds ?? transactions.map((t) => t.id);
    return { raw: rec, undoToken, ids, transactions };
}
function normalizeAccount(raw) {
    const rec = asRecord(raw, 'account');
    return {
        raw: rec,
        id: String(readField(rec, ['id'], 'account.id')),
        name: readField(rec, ['name'], 'account.name'),
        type: readOptionalField(rec, ['type', 'kind']) ?? 'other',
        currency: readOptionalField(rec, ['currency', 'currencyCode']) ?? 'INR',
        openingBalanceMinor: readOptionalField(rec, [
            'openingBalanceMinor',
            'opening_balance_minor',
            'initialBalanceMinor',
        ]) ?? 0,
        isDefault: (() => {
            const rawDefault = readOptionalField(rec, [
                'isDefault',
                'is_default',
            ]);
            return rawDefault !== undefined
                ? parseBooleanFlag(rawDefault, 'account.isDefault')
                : false;
        })(),
        isArchived: (() => {
            const rawArchived = readOptionalField(rec, [
                'isArchived',
                'is_archived',
                'archived',
            ]);
            return rawArchived !== undefined
                ? parseBooleanFlag(rawArchived, 'account.isArchived')
                : false;
        })(),
    };
}
function normalizeCategory(raw) {
    const rec = asRecord(raw, 'category');
    const rawKeywords = readOptionalField(rec, [
        'keywords',
        'nlKeywords',
        'nl_keywords',
    ]);
    let keywords = [];
    if (Array.isArray(rawKeywords)) {
        keywords = rawKeywords.map(String);
    }
    else if (typeof rawKeywords === 'string' && rawKeywords.trim().length > 0) {
        try {
            const parsed = JSON.parse(rawKeywords);
            keywords = Array.isArray(parsed)
                ? parsed.map(String)
                : rawKeywords.split(',').map((s) => s.trim());
        }
        catch {
            keywords = rawKeywords
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
        }
    }
    return {
        raw: rec,
        id: String(readField(rec, ['id'], 'category.id')),
        name: readField(rec, ['name'], 'category.name'),
        type: readOptionalField(rec, ['type', 'kind']) ?? 'expense',
        icon: readOptionalField(rec, ['icon']) ?? '',
        color: readOptionalField(rec, ['color']) ?? '',
        keywords,
        sortOrder: readOptionalField(rec, ['sortOrder', 'sort_order', 'position']) ??
            0,
        isArchived: (() => {
            const rawArchived = readOptionalField(rec, [
                'isArchived',
                'is_archived',
                'archived',
            ]);
            return rawArchived !== undefined
                ? parseBooleanFlag(rawArchived, 'category.isArchived')
                : false;
        })(),
    };
}
function normalizeBudget(raw) {
    const rec = asRecord(raw, 'budget');
    const limitMinor = readField(rec, ['limitMinor', 'limit_minor'], 'budget.limitMinor');
    const spentMinor = readField(rec, ['spentMinor', 'spent_minor', 'spent'], 'budget.spentMinor');
    const remainingMinor = readField(rec, ['remainingMinor', 'remaining_minor', 'remaining'], 'budget.remainingMinor');
    const rawPct = readField(rec, ['percentUsed', 'percent_used', 'percentage', 'utilizationPct', 'utilization'], 'budget.percentUsed');
    if (typeof rawPct !== 'number' || !Number.isFinite(rawPct)) {
        throw new Error(`Contract error: budget.percentUsed must be a finite number, received ${JSON.stringify(rawPct)}`);
    }
    const percentUsed = normalizeRatioOrPercent(rawPct, spentMinor, limitMinor);
    const rawStatusVal = readField(rec, ['status', 'state'], 'budget.status');
    if (typeof rawStatusVal !== 'string') {
        throw new Error(`Contract error: budget.status must be a string, received ${JSON.stringify(rawStatusVal)}`);
    }
    const rawStatus = rawStatusVal.trim().toLowerCase();
    let status;
    if (rawStatus === 'over' || rawStatus === 'exceeded') {
        status = 'over';
    }
    else if (rawStatus === 'warning' || rawStatus === 'warn') {
        status = 'warning';
    }
    else if (rawStatus === 'safe' || rawStatus === 'ok') {
        status = 'safe';
    }
    else {
        throw new Error(`Contract error: unrecognized budget.status ${JSON.stringify(rawStatusVal)}; expected safe|warning|over`);
    }
    return {
        raw: rec,
        id: String(readOptionalField(rec, ['id', 'budgetId', 'budget_id']) ??
            ''),
        categoryId: readOptionalField(rec, ['categoryId', 'category_id']) ??
            null,
        yearMonth: readOptionalField(rec, ['yearMonth', 'year_month', 'month']) ??
            '',
        limitMinor,
        spentMinor,
        remainingMinor,
        percentUsed,
        status,
        safeToSpendMinor: readOptionalField(rec, [
            'safeToSpendMinor',
            'safe_to_spend_minor',
            'dailySafeToSpendMinor',
            'daily_safe_to_spend_minor',
        ]),
    };
}
function normalizeRecurringRule(raw) {
    const rec = asRecord(raw, 'recurringRule');
    return {
        raw: rec,
        id: String(readField(rec, ['id'], 'recurringRule.id')),
        type: readOptionalField(rec, ['type']) ?? 'expense',
        amountMinor: readField(rec, ['amountMinor', 'amount_minor'], 'recurringRule.amountMinor'),
        currency: readOptionalField(rec, ['currency']) ?? 'INR',
        description: readOptionalField(rec, ['description']) ?? '',
        categoryId: readOptionalField(rec, ['categoryId', 'category_id']) ??
            null,
        accountId: String(readField(rec, ['accountId', 'account_id'], 'recurringRule.accountId')),
        toAccountId: readOptionalField(rec, ['toAccountId', 'to_account_id']) ??
            null,
        frequency: readField(rec, ['frequency', 'cadence'], 'recurringRule.frequency'),
        intervalCount: readOptionalField(rec, ['intervalCount', 'interval_count']) ?? 1,
        startDate: readOptionalField(rec, ['startDate', 'start_date']) ?? '',
        endDate: readOptionalField(rec, ['endDate', 'end_date']) ?? null,
        nextRunDate: readField(rec, ['nextRunDate', 'next_run_date'], 'recurringRule.nextRunDate'),
        isPaused: (() => {
            const rawPaused = readOptionalField(rec, [
                'isPaused',
                'is_paused',
                'paused',
            ]);
            return rawPaused !== undefined
                ? parseBooleanFlag(rawPaused, 'recurringRule.isPaused')
                : false;
        })(),
    };
}
function normalizeLiveBalances(raw) {
    let balances;
    if (Array.isArray(raw)) {
        balances = raw.map((item) => {
            const rec = asRecord(item, 'liveBalance');
            return {
                accountId: String(readField(rec, ['accountId', 'account_id', 'id'], 'liveBalance.accountId')),
                name: readOptionalField(rec, ['name', 'accountName']),
                balanceMinor: readField(rec, [
                    'balanceMinor',
                    'balance_minor',
                    'currentBalanceMinor',
                    'current_balance_minor',
                    'liveBalanceMinor',
                ], 'liveBalance.balanceMinor'),
                currency: readOptionalField(rec, ['currency']),
            };
        });
    }
    else {
        const rec = asRecord(raw, 'liveBalances');
        const inner = readOptionalField(rec, ['balances', 'accounts']);
        if (Array.isArray(inner)) {
            return normalizeLiveBalances(inner);
        }
        balances = Object.entries(rec).map(([accountId, val]) => ({
            accountId,
            balanceMinor: typeof val === 'number'
                ? val
                : readField(val, ['balanceMinor', 'currentBalanceMinor', 'balance_minor'], `liveBalances[${accountId}]`),
        }));
    }
    return balances.sort((a, b) => a.accountId.localeCompare(b.accountId));
}
function normalizeNetWorth(raw) {
    if (typeof raw === 'number') {
        return raw;
    }
    return readField(raw, [
        'netWorthMinor',
        'net_worth_minor',
        'totalMinor',
        'total_minor',
        'netWorth',
    ], 'netWorth');
}
function normalizeMonthlyAnalytics(raw) {
    const rec = asRecord(raw, 'monthlyAnalytics');
    const cashflow = readOptionalField(rec, ['cashflow']);
    const incomeMinor = readOptionalField(rec, [
        'totalIncomeMinor',
        'incomeMinor',
        'total_income_minor',
        'income_minor',
    ]) ??
        readOptionalField(cashflow, [
            'totalIncomeMinor',
            'incomeMinor',
            'income',
        ]);
    if (typeof incomeMinor !== 'number' || !Number.isFinite(incomeMinor)) {
        throw new Error(`Contract error: monthlyAnalytics missing numeric incomeMinor; keys=[${Object.keys(rec).join(', ')}]`);
    }
    const expenseMinor = readOptionalField(rec, [
        'totalExpenseMinor',
        'expenseMinor',
        'total_expense_minor',
        'expense_minor',
    ]) ??
        readOptionalField(cashflow, [
            'totalExpenseMinor',
            'expenseMinor',
            'expense',
        ]);
    if (typeof expenseMinor !== 'number' || !Number.isFinite(expenseMinor)) {
        throw new Error(`Contract error: monthlyAnalytics missing numeric expenseMinor; keys=[${Object.keys(rec).join(', ')}]`);
    }
    const netMinor = readOptionalField(rec, ['netMinor', 'net_minor', 'netCashflowMinor']) ??
        readOptionalField(cashflow, ['netMinor', 'net']);
    if (typeof netMinor !== 'number' || !Number.isFinite(netMinor)) {
        throw new Error(`Contract error: monthlyAnalytics missing numeric netMinor; keys=[${Object.keys(rec).join(', ')}]`);
    }
    const rawSavings = readOptionalField(rec, ['savingsRate', 'savings_rate']) ??
        readOptionalField(cashflow, ['savingsRate', 'savings_rate']) ??
        null;
    const rawBreakdown = readOptionalField(rec, [
        'categoryBreakdown',
        'category_breakdown',
        'categories',
        'byCategory',
    ]) ?? [];
    const categoryBreakdown = rawBreakdown.map((entry) => {
        const e = asRecord(entry, 'categoryBreakdownItem');
        const spentMinor = readField(e, ['spentMinor', 'amountMinor', 'totalMinor', 'spent_minor', 'amount_minor'], 'categoryBreakdown.spentMinor');
        const rawPct = readField(e, ['percentage', 'percent', 'sharePct', 'share'], 'categoryBreakdown.percentage');
        if (typeof rawPct !== 'number' || !Number.isFinite(rawPct)) {
            throw new Error(`Contract error: categoryBreakdown.percentage must be a finite number, received ${JSON.stringify(rawPct)}`);
        }
        const percentage = normalizeRatioOrPercent(rawPct, spentMinor, expenseMinor);
        return {
            categoryId: readOptionalField(e, ['categoryId', 'category_id', 'id']) ??
                null,
            categoryName: readOptionalField(e, ['categoryName', 'category_name', 'name']) ??
                '',
            color: readOptionalField(e, ['color']),
            spentMinor,
            percentage,
        };
    });
    const rawDaily = readOptionalField(rec, [
        'dailyTrend',
        'dailyTrends',
        'daily_trend',
        'daily_trends',
        'trends',
    ]) ?? [];
    const dailyTrends = rawDaily.map((entry) => {
        const e = asRecord(entry, 'dailyTrendItem');
        return {
            date: readOptionalField(e, ['date', 'day', 'occurredDate', 'label']) ??
                '',
            expenseMinor: readOptionalField(e, [
                'expenseMinor',
                'totalExpenseMinor',
                'amountMinor',
                'spentMinor',
                'expense_minor',
            ]) ?? 0,
            incomeMinor: readOptionalField(e, [
                'incomeMinor',
                'totalIncomeMinor',
                'income_minor',
            ]),
        };
    });
    const rawWeekly = readOptionalField(rec, [
        'weeklyTrend',
        'weeklyTrends',
        'weekly_trend',
        'weekly_trends',
    ]) ?? [];
    const weeklyTrends = rawWeekly.map((entry) => {
        const e = asRecord(entry, 'weeklyTrendItem');
        return {
            label: readOptionalField(e, ['label', 'week', 'weekStart', 'startDate']) ??
                '',
            expenseMinor: readOptionalField(e, [
                'expenseMinor',
                'totalExpenseMinor',
                'amountMinor',
                'spentMinor',
            ]) ?? 0,
            incomeMinor: readOptionalField(e, [
                'incomeMinor',
                'totalIncomeMinor',
            ]),
        };
    });
    return {
        raw: rec,
        yearMonth: readOptionalField(rec, ['yearMonth', 'year_month']),
        incomeMinor,
        expenseMinor,
        netMinor,
        savingsRate: rawSavings,
        categoryBreakdown,
        dailyTrends,
        weeklyTrends,
    };
}
function normalizeFilteredSummary(raw) {
    const rec = asRecord(raw, 'filteredSummary');
    const totalIncomeMinor = readField(rec, ['totalIncomeMinor', 'incomeMinor', 'total_income_minor'], 'filteredSummary.totalIncomeMinor');
    const totalExpenseMinor = readField(rec, ['totalExpenseMinor', 'expenseMinor', 'total_expense_minor'], 'filteredSummary.totalExpenseMinor');
    const netMinor = readField(rec, ['netMinor', 'net_minor'], 'filteredSummary.netMinor');
    const count = readField(rec, ['count', 'totalCount', 'transactionCount'], 'filteredSummary.count');
    for (const [label, value] of [
        ['count', count],
        ['totalIncomeMinor', totalIncomeMinor],
        ['totalExpenseMinor', totalExpenseMinor],
        ['netMinor', netMinor],
    ]) {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            throw new Error(`Contract error: filteredSummary.${label} must be a finite number, received ${JSON.stringify(value)}`);
        }
    }
    return { raw: rec, count, totalIncomeMinor, totalExpenseMinor, netMinor };
}
function normalizeJsonBackupString(raw) {
    if (typeof raw === 'string') {
        return raw;
    }
    const rec = asRecord(raw, 'jsonBackup');
    const str = readOptionalField(rec, ['json', 'content', 'payload']);
    if (typeof str === 'string') {
        return str;
    }
    return JSON.stringify(rec);
}
function normalizeCsvString(raw) {
    if (typeof raw === 'string') {
        return raw;
    }
    const rec = asRecord(raw, 'csvExport');
    return readField(rec, ['csv', 'content', 'data'], 'csvExport.csv');
}
function normalizeBackupValidation(raw) {
    const rec = asRecord(raw, 'backupValidation');
    const rawValid = readField(rec, ['valid', 'ok', 'isValid'], 'backupValidation.valid');
    const valid = parseBooleanFlag(rawValid, 'backupValidation.valid');
    const rawErrors = readOptionalField(rec, ['errors', 'issues']);
    const singleError = readOptionalField(rec, ['error', 'message']);
    const errors = Array.isArray(rawErrors)
        ? rawErrors.map((e) => typeof e === 'string' ? e : JSON.stringify(e))
        : singleError
            ? [singleError]
            : [];
    const counts = readOptionalField(rec, [
        'counts',
        'preview',
        'summary',
    ]);
    return { raw: rec, valid, errors, counts };
}
function normalizeDeepLink(raw) {
    if (raw === null || raw === undefined) {
        return { raw, valid: false };
    }
    const rec = asRecord(raw, 'deepLink');
    const explicitValid = readOptionalField(rec, ['valid', 'ok', 'isValid']);
    const mode = readOptionalField(rec, ['mode', 'captureMode']);
    const route = readOptionalField(rec, ['route', 'screen', 'path']);
    const valid = typeof explicitValid === 'boolean'
        ? explicitValid
        : Boolean(mode || route);
    return { raw: rec, valid, route, mode };
}
function normalizeWidgetSnapshot(raw) {
    const rec = asRecord(raw, 'widgetSnapshot');
    const todaySpendMinor = readField(rec, [
        'todaySpendMinor',
        'todaySpentMinor',
        'todayExpenseMinor',
        'today_spend_minor',
    ], 'widgetSnapshot.todaySpendMinor');
    const monthSpendMinor = readField(rec, [
        'monthSpendMinor',
        'monthSpentMinor',
        'monthlySpendMinor',
        'monthExpenseMinor',
        'month_spend_minor',
    ], 'widgetSnapshot.monthSpendMinor');
    const currency = readField(rec, ['currency', 'defaultCurrency', 'default_currency'], 'widgetSnapshot.currency');
    if (typeof todaySpendMinor !== 'number' || !Number.isFinite(todaySpendMinor)) {
        throw new Error(`Contract error: widgetSnapshot.todaySpendMinor must be a finite number, received ${JSON.stringify(todaySpendMinor)}`);
    }
    if (typeof monthSpendMinor !== 'number' || !Number.isFinite(monthSpendMinor)) {
        throw new Error(`Contract error: widgetSnapshot.monthSpendMinor must be a finite number, received ${JSON.stringify(monthSpendMinor)}`);
    }
    if (typeof currency !== 'string' || currency.trim().length === 0) {
        throw new Error(`Contract error: widgetSnapshot.currency must be a non-empty string, received ${JSON.stringify(currency)}`);
    }
    const rawRecent = readOptionalField(rec, [
        'recentTransactions',
        'recentItems',
        'recent',
    ]) ?? [];
    const recentTransactions = rawRecent.map((item) => {
        const r = asRecord(item, 'widgetRecentTx');
        return {
            raw: r,
            id: String(readOptionalField(r, ['id']) ?? ''),
            type: readOptionalField(r, ['type']) ??
                'expense',
            amountMinor: readOptionalField(r, ['amountMinor', 'amount_minor']) ?? 0,
            baseAmountMinor: readOptionalField(r, [
                'baseAmountMinor',
                'base_amount_minor',
                'amountMinor',
                'amount_minor',
            ]) ?? 0,
            currency: readOptionalField(r, ['currency']) ?? currency,
            exchangeRate: readOptionalField(r, ['exchangeRate', 'exchange_rate']) ?? 1,
            description: readOptionalField(r, ['description', 'merchant', 'title']) ??
                '',
            merchant: readOptionalField(r, ['merchant']) ?? null,
            note: readOptionalField(r, ['note']) ?? null,
            categoryId: readOptionalField(r, ['categoryId', 'category_id']) ??
                null,
            accountId: String(readOptionalField(r, ['accountId', 'account_id']) ??
                ''),
            toAccountId: readOptionalField(r, ['toAccountId', 'to_account_id']) ??
                null,
            occurredDate: readOptionalField(r, ['occurredDate', 'occurred_date', 'date']) ??
                '',
            occurredAt: readOptionalField(r, ['occurredAt', 'occurred_at']) ?? '',
            recurringRuleId: null,
            recurringOccurrenceDate: null,
            sourceTier: null,
            rawInput: null,
        };
    });
    const deepLinksRec = readOptionalField(rec, [
        'deepLinks',
        'quickActions',
        'actions',
        'links',
    ]);
    const voice = readOptionalField(deepLinksRec, [
        'voice',
        'voiceUrl',
        'voiceCaptureUrl',
    ]) ?? readOptionalField(rec, ['voiceCaptureUrl', 'voiceDeepLink']);
    const text = readOptionalField(deepLinksRec, [
        'text',
        'textUrl',
        'textCaptureUrl',
    ]) ?? readOptionalField(rec, ['textCaptureUrl', 'textDeepLink']);
    return {
        raw: rec,
        todaySpendMinor,
        monthSpendMinor,
        currency,
        recentTransactions,
        deepLinks: { voice, text },
    };
}
function normalizeSettings(raw) {
    const rec = asRecord(raw, 'settings');
    const defaultCurrency = readField(rec, ['defaultCurrency', 'default_currency', 'currency'], 'settings.defaultCurrency');
    const theme = readField(rec, ['theme', 'appearance'], 'settings.theme');
    const aiProfile = readField(rec, ['aiProfile', 'ai_profile', 'profile'], 'settings.aiProfile');
    const rawWhisper = readField(rec, ['whisperEnabled', 'whisper_enabled', 'whisperFallbackEnabled'], 'settings.whisperEnabled');
    return {
        raw: rec,
        defaultCurrency,
        theme,
        aiProfile,
        whisperEnabled: parseBooleanFlag(rawWhisper, 'settings.whisperEnabled'),
    };
}
// ---------------------------------------------------------------------------
// Entity Lookup & Failure Helpers
// ---------------------------------------------------------------------------
function findAccountByName(accounts, nameOrPattern) {
    const match = accounts.find((a) => typeof nameOrPattern === 'string'
        ? a.name.toLowerCase().includes(nameOrPattern.toLowerCase())
        : nameOrPattern.test(a.name));
    if (!match) {
        throw new Error(`Account matching ${String(nameOrPattern)} not found in [${accounts.map((a) => a.name).join(', ')}]`);
    }
    return match;
}
function findCategoryByName(categories, nameOrPattern) {
    const match = categories.find((c) => typeof nameOrPattern === 'string'
        ? c.name.toLowerCase().includes(nameOrPattern.toLowerCase())
        : nameOrPattern.test(c.name));
    if (!match) {
        throw new Error(`Category matching ${String(nameOrPattern)} not found in [${categories.map((c) => c.name).join(', ')}]`);
    }
    return match;
}
function getBalanceForAccount(balances, accountId) {
    const entry = balances.find((b) => b.accountId === accountId);
    if (!entry) {
        throw new Error(`Balance for account "${accountId}" not found in [${balances.map((b) => b.accountId).join(', ')}]`);
    }
    return entry.balanceMinor;
}
function isResultRejected(raw) {
    if (raw === null || raw === false) {
        return true;
    }
    if (typeof raw === 'object') {
        const rec = raw;
        if (rec.ok === false ||
            rec.valid === false ||
            rec.success === false ||
            rec.applied === false ||
            rec.undone === false ||
            rec.expired === true) {
            return true;
        }
    }
    return false;
}
async function expectRejectsOrFails(fn) {
    let threw = false;
    let result;
    try {
        result = await fn();
    }
    catch (err) {
        if (err instanceof TypeError || err instanceof ReferenceError) {
            throw err;
        }
        threw = true;
    }
    if (!threw && !isResultRejected(result)) {
        throw new Error(`Expected operation to reject or return failure status, but succeeded with: ${JSON.stringify(result)}`);
    }
}
function buildTransactionInput(params) {
    const input = {
        type: params.type,
        amountMinor: params.amountMinor,
        currency: params.currency ?? 'INR',
        description: params.description,
        accountId: params.accountId,
        occurredDate: params.occurredDate,
    };
    if (params.occurredAt !== undefined) {
        input.occurredAt = params.occurredAt;
    }
    else {
        input.occurredAt = `${params.occurredDate}T06:30:00.000Z`;
    }
    if (params.exchangeRate !== undefined) {
        input.exchangeRate = params.exchangeRate;
    }
    if (params.baseAmountMinor !== undefined) {
        input.baseAmountMinor = params.baseAmountMinor;
    }
    if (params.merchant !== undefined) {
        input.merchant = params.merchant;
    }
    if (params.note !== undefined) {
        input.note = params.note;
    }
    if (params.categoryId !== undefined) {
        input.categoryId = params.categoryId;
    }
    if (params.toAccountId !== undefined) {
        input.toAccountId = params.toAccountId;
    }
    return input;
}
function buildAccountInput(params) {
    return {
        name: params.name,
        type: params.type ?? 'bank',
        currency: params.currency ?? 'INR',
        openingBalanceMinor: params.openingBalanceMinor ?? 0,
        ...(params.isDefault !== undefined ? { isDefault: params.isDefault } : {}),
    };
}
function buildCategoryInput(params) {
    return {
        name: params.name,
        type: params.type ?? 'expense',
        icon: params.icon ?? 'tag',
        color: params.color ?? '#4F46E5',
        keywords: params.keywords ?? [],
    };
}
function buildBudgetInput(params) {
    return {
        categoryId: params.categoryId,
        yearMonth: params.yearMonth,
        limitMinor: params.limitMinor,
    };
}
function buildRecurringInput(params) {
    return {
        type: params.type,
        amountMinor: params.amountMinor,
        currency: params.currency ?? 'INR',
        description: params.description,
        categoryId: params.categoryId ?? null,
        accountId: params.accountId,
        toAccountId: params.toAccountId ?? null,
        frequency: params.frequency,
        intervalCount: params.intervalCount ?? 1,
        startDate: params.startDate,
        nextRunDate: params.startDate,
        ...(params.endDate !== undefined ? { endDate: params.endDate } : {}),
    };
}
function buildTransactionFilters(params) {
    const filters = {};
    if (params.search !== undefined)
        filters.search = params.search;
    if (params.dateFrom !== undefined) {
        filters.dateFrom = params.dateFrom;
        filters.startDate = params.dateFrom;
    }
    if (params.dateTo !== undefined) {
        filters.dateTo = params.dateTo;
        filters.endDate = params.dateTo;
    }
    if (params.type !== undefined)
        filters.type = params.type;
    if (params.types !== undefined)
        filters.types = params.types;
    if (params.categoryIds !== undefined)
        filters.categoryIds = params.categoryIds;
    if (params.accountIds !== undefined)
        filters.accountIds = params.accountIds;
    if (params.currency !== undefined)
        filters.currency = params.currency;
    if (params.minAmountMinor !== undefined)
        filters.minAmountMinor = params.minAmountMinor;
    if (params.maxAmountMinor !== undefined)
        filters.maxAmountMinor = params.maxAmountMinor;
    return filters;
}
function loadLocalActionEngineModule() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@should-be-free/local-action-engine');
}
function createTestEngine(options) {
    const mod = loadLocalActionEngineModule();
    const providers = [];
    if (options.tier0)
        providers.push(options.tier0);
    if (options.tier1)
        providers.push(options.tier1);
    const config = {
        registry: options.registry,
        providers,
        tier0Provider: options.tier0,
        tier1Provider: options.tier1,
        tier2Fallback: options.tier2,
        tier2Plugin: options.tier2,
        ...(options.tier0TimeoutMs !== undefined
            ? { tier0TimeoutMs: options.tier0TimeoutMs }
            : {}),
        ...(options.tier1TimeoutMs !== undefined
            ? { tier1TimeoutMs: options.tier1TimeoutMs }
            : {}),
        ...(options.lowBattery !== undefined
            ? { lowBattery: options.lowBattery }
            : {}),
        ...(options.ruleOnly !== undefined
            ? {
                ruleOnly: options.ruleOnly,
                ...(options.ruleOnly === true ? { profile: 'tier2_only' } : {}),
            }
            : {}),
        ...(options.extraConfig ?? {}),
    };
    return mod.createLocalActionEngine(config);
}
async function parseWithEngine(engine, input, context, opts) {
    const fn = (engine.parseText ?? engine.parse);
    if (typeof fn !== 'function') {
        throw new Error(`Contract error: LocalActionEngine exposes neither parseText() nor parse(); keys=[${Object.keys(engine).join(', ')}]`);
    }
    return fn.call(engine, input, context, opts);
}
function createTestSpeechCoordinator(adapters, opts) {
    const mod = loadLocalActionEngineModule();
    const primary = adapters.find((a) => a.kind === 'ios_speech_analyzer' || a.kind === 'expo_speech_recognition');
    const fallback = adapters.find((a) => a.kind === 'whisper_rn');
    const cfg = {
        adapters,
        primary,
        fallback,
        osAdapter: primary,
        whisperAdapter: fallback,
        ...(opts ?? {}),
    };
    if (typeof mod.createSpeechCoordinator === 'function') {
        return mod.createSpeechCoordinator(cfg);
    }
    if (typeof mod.SpeechCoordinator === 'function') {
        return new mod.SpeechCoordinator(cfg);
    }
    throw new Error(`Contract error: @should-be-free/local-action-engine exports neither createSpeechCoordinator nor SpeechCoordinator; exports=[${Object.keys(mod).join(', ')}]`);
}
function loadExpenseActionRegistry() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@expense-tracker/domain/expenseActions');
    for (const value of Object.values(mod)) {
        if (value &&
            typeof value === 'object' &&
            'domainName' in value &&
            'tools' in value &&
            Array.isArray(value.tools)) {
            return value;
        }
    }
    for (const [key, value] of Object.entries(mod)) {
        if (typeof value === 'function' && /registry/i.test(key)) {
            const produced = value();
            if (produced &&
                typeof produced === 'object' &&
                'domainName' in produced &&
                'tools' in produced &&
                Array.isArray(produced.tools)) {
                return produced;
            }
        }
    }
    throw new Error(`Contract error: could not locate ActionRegistry export in @expense-tracker/domain/expenseActions; keys=[${Object.keys(mod).join(', ')}]`);
}
// ---------------------------------------------------------------------------
// Schema-Aware Fake JSON Generator (for Fake LLMProvider)
// ---------------------------------------------------------------------------
function resolveLocalRef(schema, rootSchema, visited = new Set()) {
    if (!schema || typeof schema !== 'object') {
        return schema;
    }
    if (typeof schema.$ref !== 'string' || !schema.$ref.startsWith('#/')) {
        return schema;
    }
    if (visited.has(schema.$ref)) {
        return schema;
    }
    visited.add(schema.$ref);
    const pointer = schema.$ref.slice(2).split('/');
    let current = rootSchema;
    for (const rawSeg of pointer) {
        const seg = rawSeg.replace(/~1/g, '/').replace(/~0/g, '~');
        if (current && typeof current === 'object' && seg in current) {
            current = current[seg];
        }
        else {
            return schema;
        }
    }
    if (current && typeof current === 'object') {
        return resolveLocalRef(current, rootSchema, visited);
    }
    return schema;
}
function extractCallKeys(candidateSchema, rootSchema, targetAction) {
    const resolved = resolveLocalRef(candidateSchema, rootSchema);
    let matched = resolved;
    const variants = resolved?.oneOf ?? resolved?.anyOf;
    if (Array.isArray(variants) && variants.length > 0) {
        const resolvedVariants = variants
            .map((v) => resolveLocalRef(v, rootSchema))
            .filter((v) => Boolean(v));
        const exactMatch = resolvedVariants.find((v) => {
            const p = v.properties ?? {};
            for (const k of ['action', 'tool', 'name']) {
                const field = resolveLocalRef(p[k], rootSchema);
                if (field?.const === targetAction) {
                    return true;
                }
                if (Array.isArray(field?.enum) && field.enum.includes(targetAction)) {
                    return true;
                }
            }
            return false;
        });
        matched =
            exactMatch ??
                resolvedVariants.find((v) => Boolean(v.properties)) ??
                resolvedVariants[0];
    }
    const props = matched?.properties ?? {};
    const actionKey = 'action' in props
        ? 'action'
        : 'tool' in props
            ? 'tool'
            : 'name' in props
                ? 'name'
                : 'action';
    const argsKey = 'arguments' in props
        ? 'arguments'
        : 'args' in props
            ? 'args'
            : 'parameters' in props
                ? 'parameters'
                : 'arguments';
    return { actionKey, argsKey };
}
function buildSchemaAwareFakeJson(rootSchema, action, args, extraProposals) {
    const allCalls = [{ action, arguments: args }, ...(extraProposals ?? [])];
    const resolvedRoot = resolveLocalRef(rootSchema, rootSchema) ?? rootSchema;
    // Case 1: Top-level array schema
    if (resolvedRoot.type === 'array') {
        return JSON.stringify(allCalls.map((c) => {
            const { actionKey, argsKey } = extractCallKeys(resolvedRoot.items, rootSchema, c.action);
            return { [actionKey]: c.action, [argsKey]: c.arguments };
        }));
    }
    const props = resolvedRoot.properties ?? {};
    // Case 2: Object wrapper with array field (e.g. { proposals: [...] }, { actions: [...] }, { calls: [...] })
    for (const arrayKey of [
        'proposals',
        'actions',
        'calls',
        'toolCalls',
        'tool_calls',
    ]) {
        const propSchema = resolveLocalRef(props[arrayKey], rootSchema);
        if (propSchema?.type === 'array') {
            return JSON.stringify({
                [arrayKey]: allCalls.map((c) => {
                    const { actionKey, argsKey } = extractCallKeys(propSchema.items, rootSchema, c.action);
                    return { [actionKey]: c.action, [argsKey]: c.arguments };
                }),
            });
        }
    }
    // Case 3: Top-level discriminated union (oneOf / anyOf)
    const variants = resolvedRoot.oneOf ?? resolvedRoot.anyOf;
    if (Array.isArray(variants) && variants.length > 0) {
        if (extraProposals && extraProposals.length > 0) {
            throw new Error('buildSchemaAwareFakeJson: single-call union rootSchema cannot represent extraProposals');
        }
        const { actionKey, argsKey } = extractCallKeys(resolvedRoot, rootSchema, action);
        return JSON.stringify({ [actionKey]: action, [argsKey]: args });
    }
    // Case 4: Flat single-call object envelope ({ action, arguments } or { tool, arguments })
    if (extraProposals && extraProposals.length > 0) {
        throw new Error('buildSchemaAwareFakeJson: single-call object rootSchema cannot represent extraProposals');
    }
    const { actionKey, argsKey } = extractCallKeys(resolvedRoot, rootSchema, action);
    return JSON.stringify({ [actionKey]: action, [argsKey]: args });
}
function stripGbnfInlineComment(line) {
    let inString = false;
    let inCharClass = false;
    for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (inString) {
            if (ch === '\\') {
                i += 1;
                continue;
            }
            if (ch === '"')
                inString = false;
            continue;
        }
        if (inCharClass) {
            if (ch === '\\') {
                i += 1;
                continue;
            }
            if (ch === ']')
                inCharClass = false;
            continue;
        }
        if (ch === '"') {
            inString = true;
        }
        else if (ch === '[') {
            inCharClass = true;
        }
        else if (ch === '#') {
            return line.slice(0, i);
        }
    }
    return line;
}
const VALID_GBNF_IDENT = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
function validateGbnfGrammar(gbnf) {
    const syntaxErrors = [];
    if (typeof gbnf !== 'string' || gbnf.trim().length === 0) {
        return {
            valid: false,
            hasRoot: false,
            definedRules: [],
            undefinedReferences: [],
            syntaxErrors: ['GBNF grammar is empty'],
        };
    }
    const defined = new Set();
    const rules = [];
    const lines = gbnf.split(/\r?\n/);
    let currentName = null;
    let currentRhs = [];
    for (const rawLine of lines) {
        const line = stripGbnfInlineComment(rawLine).trim();
        if (line.length === 0) {
            continue;
        }
        const defMatch = /^([^\s:]+)\s*::=(.*)$/.exec(line);
        if (defMatch) {
            if (currentName !== null) {
                rules.push({ name: currentName, rhs: currentRhs.join(' ') });
            }
            const ruleName = defMatch[1];
            if (!VALID_GBNF_IDENT.test(ruleName)) {
                syntaxErrors.push(`Invalid rule name "${ruleName}"`);
            }
            else if (defined.has(ruleName)) {
                syntaxErrors.push(`Duplicate rule definition "${ruleName}"`);
            }
            else {
                defined.add(ruleName);
            }
            currentName = ruleName;
            currentRhs = [defMatch[2]];
        }
        else if (currentName !== null) {
            currentRhs.push(line);
        }
        else {
            syntaxErrors.push(`Orphan line before first rule: ${line.slice(0, 60)}`);
        }
    }
    if (currentName !== null) {
        rules.push({ name: currentName, rhs: currentRhs.join(' ') });
    }
    const hasRoot = defined.has('root');
    if (!hasRoot) {
        syntaxErrors.push('Missing required "root ::=" production');
    }
    const referenced = new Set();
    for (const rule of rules) {
        const rhs = rule.rhs.trim();
        if (rhs.length === 0) {
            syntaxErrors.push(`Empty right-hand side in rule "${rule.name}"`);
            continue;
        }
        let inString = false;
        let inCharClass = false;
        let parenDepth = 0;
        let i = 0;
        while (i < rhs.length) {
            const ch = rhs[i];
            if (inString) {
                if (ch === '\\') {
                    if (i + 1 >= rhs.length) {
                        break;
                    }
                    i += 2;
                    continue;
                }
                if (ch === '"') {
                    inString = false;
                }
                i += 1;
                continue;
            }
            if (inCharClass) {
                if (ch === '\\') {
                    if (i + 1 >= rhs.length) {
                        break;
                    }
                    i += 2;
                    continue;
                }
                if (ch === ']') {
                    inCharClass = false;
                }
                i += 1;
                continue;
            }
            if (/\s/.test(ch)) {
                i += 1;
                continue;
            }
            if (ch === '|' || ch === '*' || ch === '+' || ch === '?') {
                i += 1;
                continue;
            }
            if (ch === '"') {
                inString = true;
                i += 1;
                continue;
            }
            if (ch === '[') {
                inCharClass = true;
                i += 1;
                continue;
            }
            if (ch === ']') {
                syntaxErrors.push(`Unmatched "]" in rule "${rule.name}"`);
                i += 1;
                continue;
            }
            if (ch === '(') {
                parenDepth += 1;
                i += 1;
                continue;
            }
            if (ch === ')') {
                parenDepth -= 1;
                if (parenDepth < 0) {
                    syntaxErrors.push(`Unmatched ")" in rule "${rule.name}"`);
                }
                i += 1;
                continue;
            }
            if (ch === '}') {
                syntaxErrors.push(`Unmatched "}" in rule "${rule.name}"`);
                i += 1;
                continue;
            }
            if (ch === '{') {
                const closeBrace = rhs.indexOf('}', i + 1);
                if (closeBrace === -1) {
                    syntaxErrors.push(`Unclosed "{" repetition in rule "${rule.name}"`);
                    break;
                }
                const quant = rhs.slice(i + 1, closeBrace);
                const qMatch = /^(\d+)(?:,(\d*))?$/.exec(quant);
                if (!qMatch) {
                    syntaxErrors.push(`Invalid repetition quantifier "{${quant}}" in rule "${rule.name}"`);
                }
                else if (qMatch[2] !== undefined && qMatch[2].length > 0) {
                    const min = Number(qMatch[1]);
                    const max = Number(qMatch[2]);
                    if (max < min) {
                        syntaxErrors.push(`Invalid repetition range "{${quant}}" (max < min) in rule "${rule.name}"`);
                    }
                }
                i = closeBrace + 1;
                continue;
            }
            if (/[a-zA-Z_]/.test(ch)) {
                let end = i + 1;
                while (end < rhs.length && /[a-zA-Z0-9_-]/.test(rhs[end])) {
                    end += 1;
                }
                referenced.add(rhs.slice(i, end));
                i = end;
                continue;
            }
            syntaxErrors.push(`Invalid token "${ch}" in rule "${rule.name}"`);
            i += 1;
        }
        if (inString) {
            syntaxErrors.push(`Unclosed string literal in rule "${rule.name}"`);
        }
        if (inCharClass) {
            syntaxErrors.push(`Unclosed character class "[...]" in rule "${rule.name}"`);
        }
        if (parenDepth !== 0) {
            syntaxErrors.push(`Unbalanced parentheses in rule "${rule.name}"`);
        }
    }
    const undefinedReferences = Array.from(referenced).filter((ref) => !defined.has(ref));
    if (undefinedReferences.length > 0) {
        syntaxErrors.push(`Undefined non-terminal references: ${undefinedReferences.join(', ')}`);
    }
    return {
        valid: syntaxErrors.length === 0 && hasRoot,
        hasRoot,
        definedRules: Array.from(defined),
        undefinedReferences,
        syntaxErrors,
    };
}
function parseRfc4180Csv(csvText) {
    const cleaned = csvText.replace(/^\uFEFF/, '');
    const records = [];
    let currentRecord = [];
    let currentField = '';
    let inQuotes = false;
    let fieldWasQuoted = false;
    let justClosedQuote = false;
    let recordHasQuoted = false;
    let i = 0;
    const pushRecord = () => {
        currentRecord.push(currentField);
        records.push({ cells: currentRecord, hasQuoted: recordHasQuoted });
        currentRecord = [];
        currentField = '';
        fieldWasQuoted = false;
        justClosedQuote = false;
        recordHasQuoted = false;
    };
    while (i < cleaned.length) {
        const ch = cleaned[i];
        if (inQuotes) {
            if (ch === '"') {
                if (cleaned[i + 1] === '"') {
                    currentField += '"';
                    i += 2;
                }
                else {
                    inQuotes = false;
                    justClosedQuote = true;
                    i += 1;
                }
            }
            else {
                currentField += ch;
                i += 1;
            }
            continue;
        }
        if (justClosedQuote) {
            if (ch === ',') {
                currentRecord.push(currentField);
                currentField = '';
                fieldWasQuoted = false;
                justClosedQuote = false;
                i += 1;
            }
            else if (ch === '\r') {
                pushRecord();
                i += cleaned[i + 1] === '\n' ? 2 : 1;
            }
            else if (ch === '\n') {
                pushRecord();
                i += 1;
            }
            else {
                throw new Error(`Malformed RFC-4180 CSV: unexpected character "${ch}" after closing quote at offset ${i}`);
            }
            continue;
        }
        if (ch === '"') {
            if (currentField.length > 0) {
                throw new Error(`Malformed RFC-4180 CSV: unescaped quote inside unquoted field at offset ${i}`);
            }
            inQuotes = true;
            fieldWasQuoted = true;
            recordHasQuoted = true;
            i += 1;
        }
        else if (ch === ',') {
            currentRecord.push(currentField);
            currentField = '';
            fieldWasQuoted = false;
            i += 1;
        }
        else if (ch === '\r') {
            pushRecord();
            i += cleaned[i + 1] === '\n' ? 2 : 1;
        }
        else if (ch === '\n') {
            pushRecord();
            i += 1;
        }
        else {
            currentField += ch;
            i += 1;
        }
    }
    if (inQuotes) {
        throw new Error('Malformed RFC-4180 CSV: unclosed quoted field');
    }
    if (currentField.length > 0 || currentRecord.length > 0 || fieldWasQuoted) {
        pushRecord();
    }
    // Drop trailing unquoted blank lines only (preserve quoted empty rows like h1\n""\n)
    while (records.length > 0 &&
        !records[records.length - 1].hasQuoted &&
        records[records.length - 1].cells.length === 1 &&
        records[records.length - 1].cells[0] === '') {
        records.pop();
    }
    if (records.length === 0) {
        return { headers: [], rows: [], rawRows: [] };
    }
    const headers = records[0].cells;
    const rawRows = records.slice(1).map((r) => r.cells);
    const rows = rawRows.map((cells, rowIdx) => {
        if (cells.length !== headers.length) {
            throw new Error(`Malformed RFC-4180 CSV: row ${rowIdx + 1} has ${cells.length} columns, expected ${headers.length}`);
        }
        const obj = {};
        for (let idx = 0; idx < headers.length; idx += 1) {
            obj[headers[idx]] = cells[idx];
        }
        return obj;
    });
    return { headers, rows, rawRows };
}
// ---------------------------------------------------------------------------
// Global Accounting Invariants Verifier (Tier 3 & Tier 4)
// ---------------------------------------------------------------------------
async function assertAccountingInvariants(controller, yearMonth) {
    const rawTxs = await controller.transactions.list();
    const txs = rawTxs.map(normalizeTransaction);
    for (const tx of txs) {
        if (!Number.isInteger(tx.amountMinor) || tx.amountMinor <= 0) {
            throw new Error(`Invariant violation on tx ${tx.id}: amountMinor must be positive integer, got ${tx.amountMinor}`);
        }
        if (!Number.isInteger(tx.baseAmountMinor) || tx.baseAmountMinor <= 0) {
            throw new Error(`Invariant violation on tx ${tx.id}: baseAmountMinor must be positive integer, got ${tx.baseAmountMinor}`);
        }
        if (!Number.isFinite(tx.exchangeRate) || tx.exchangeRate <= 0) {
            throw new Error(`Invariant violation on tx ${tx.id}: exchangeRate must be > 0, got ${tx.exchangeRate}`);
        }
        if (tx.type === 'transfer') {
            if (!tx.toAccountId || tx.toAccountId === tx.accountId) {
                throw new Error(`Invariant violation on transfer tx ${tx.id}: toAccountId must be non-null and distinct from accountId`);
            }
        }
        else {
            if (tx.toAccountId !== null) {
                throw new Error(`Invariant violation on ${tx.type} tx ${tx.id}: toAccountId must be null`);
            }
            if (!tx.categoryId) {
                throw new Error(`Invariant violation on ${tx.type} tx ${tx.id}: categoryId must be non-null`);
            }
        }
    }
    const balances = normalizeLiveBalances(await controller.accounts.getLiveBalances());
    const netWorth = normalizeNetWorth(await controller.accounts.getNetWorth());
    const sumBalances = balances.reduce((acc, b) => acc + b.balanceMinor, 0);
    if (netWorth !== sumBalances) {
        throw new Error(`Invariant violation: netWorth (${netWorth}) !== sum(liveBalances) (${sumBalances})`);
    }
    const analytics = normalizeMonthlyAnalytics(await controller.budgets.getMonthlyAnalytics(yearMonth));
    if (analytics.netMinor !== analytics.incomeMinor - analytics.expenseMinor) {
        throw new Error(`Invariant violation for ${yearMonth}: netMinor (${analytics.netMinor}) !== income (${analytics.incomeMinor}) - expense (${analytics.expenseMinor})`);
    }
    const breakdownSum = analytics.categoryBreakdown.reduce((acc, item) => acc + item.spentMinor, 0);
    if (breakdownSum !== analytics.expenseMinor) {
        throw new Error(`Invariant violation for ${yearMonth}: sum(categoryBreakdown) (${breakdownSum}) !== expenseMinor (${analytics.expenseMinor})`);
    }
    if (analytics.expenseMinor > 0 && analytics.dailyTrends.length === 0) {
        throw new Error(`Invariant violation for ${yearMonth}: dailyTrends must be non-empty when expenseMinor (${analytics.expenseMinor}) > 0`);
    }
    if (analytics.dailyTrends.length > 0) {
        const dailySum = analytics.dailyTrends.reduce((acc, d) => acc + d.expenseMinor, 0);
        if (dailySum !== analytics.expenseMinor) {
            throw new Error(`Invariant violation for ${yearMonth}: sum(dailyTrends) (${dailySum}) !== expenseMinor (${analytics.expenseMinor})`);
        }
    }
    // Verify transfers contribute 0 to monthly income & expense
    const monthPrefix = `${yearMonth}-`;
    const monthTxs = txs.filter((t) => t.occurredDate.startsWith(monthPrefix));
    const expectedExpense = monthTxs
        .filter((t) => t.type === 'expense')
        .reduce((acc, t) => acc + t.baseAmountMinor, 0);
    const expectedIncome = monthTxs
        .filter((t) => t.type === 'income')
        .reduce((acc, t) => acc + t.baseAmountMinor, 0);
    if (analytics.expenseMinor !== expectedExpense) {
        throw new Error(`Invariant violation for ${yearMonth}: analytics.expenseMinor (${analytics.expenseMinor}) !== sum(month expenses) (${expectedExpense})`);
    }
    if (analytics.incomeMinor !== expectedIncome) {
        throw new Error(`Invariant violation for ${yearMonth}: analytics.incomeMinor (${analytics.incomeMinor}) !== sum(month income) (${expectedIncome})`);
    }
}
