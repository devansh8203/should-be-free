import {
  buildAccountInput,
  buildBudgetInput,
  buildCategoryInput,
  buildTransactionInput,
  findAccountByName,
  findCategoryByName,
  getBalanceForAccount,
  normalizeAccount,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeCsvString,
  normalizeLiveBalances,
  normalizeMonthlyAnalytics,
  normalizeNetWorth,
  normalizeSettings,
  normalizeTransaction,
  normalizeWidgetSnapshot,
  parseRfc4180Csv,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

const CANONICAL_TABLES = [
  'schema_migrations',
  'app_settings',
  'accounts',
  'categories',
  'recurring_rules',
  'transactions',
  'budgets',
  'model_registry',
];

describe('Tier 1 — F7: 100% Local SQLite Storage & Migrations', () => {
  it('T1-F07-01: initializes all 8 canonical SQLite tables and enables PRAGMA foreign_keys = ON', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const rows = await app.driver.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    );
    const tableNames = rows.map((r) => r.name);
    for (const expected of CANONICAL_TABLES) {
      expect(tableNames).toContain(expected);
    }

    const fkRow = await app.driver.getFirstAsync<{ foreign_keys: number }>(
      'PRAGMA foreign_keys',
    );
    expect(fkRow ? { ...fkRow } : null).toMatchObject({ foreign_keys: 1 });
  });

  it('T1-F07-02: file-backed SQLite enables WAL mode and persists records across cold-start reopen', async () => {
    const app = await createTestApp({ storage: 'temp-file' });
    const walRow = await app.driver.getFirstAsync<{ journal_mode: string }>(
      'PRAGMA journal_mode',
    );
    expect((walRow?.journal_mode ?? '').toLowerCase()).toBe('wal');

    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const categories = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const upi = findAccountByName(accounts, 'UPI');
    const food = findCategoryByName(categories, /food/i);

    await app.controller.accounts.create(
      buildAccountInput({ name: 'ICICI Coral', type: 'credit_card' }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 42500,
        description: 'Persist Coffee',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-18',
      }),
    );
    await app.controller.budgets.setBudget(
      buildBudgetInput({
        categoryId: food.id,
        yearMonth: '2026-03',
        limitMinor: 500000,
      }),
    );

    const reopened = await app.reopen();
    const reopenedTxs = (await reopened.controller.transactions.list()).map(
      normalizeTransaction,
    );
    const reopenedAccounts = (await reopened.controller.accounts.list()).map(
      normalizeAccount,
    );
    const reopenedBudgets = await reopened.controller.budgets.listForMonth('2026-03');

    expect(reopenedTxs.some((t) => t.description === 'Persist Coffee' && t.amountMinor === 42500)).toBe(true);
    expect(reopenedAccounts.some((a) => a.name === 'ICICI Coral')).toBe(true);
    expect(reopenedBudgets.length).toBeGreaterThanOrEqual(1);
  });

  it('T1-F07-03: repeated initialize() is idempotent with stable user_version and zero duplicate seeds', async () => {
    const app = await createTestApp({ storage: 'memory', autoInitialize: false });
    await app.controller.initialize();
    const v1 = await app.driver.getFirstAsync<{ user_version: number }>(
      'PRAGMA user_version',
    );
    const accCount1 = (await app.controller.accounts.list()).length;
    const catCount1 = (await app.controller.categories.list()).length;

    await app.controller.initialize();
    const v2 = await app.driver.getFirstAsync<{ user_version: number }>(
      'PRAGMA user_version',
    );
    const accCount2 = (await app.controller.accounts.list()).length;
    const catCount2 = (await app.controller.categories.list()).length;

    expect(v1?.user_version ?? 0).toBeGreaterThan(0);
    expect(v2?.user_version).toBe(v1?.user_version);
    expect(accCount1).toBe(5);
    expect(accCount2).toBe(5);
    expect(catCount1).toBe(23);
    expect(catCount2).toBe(23);
  });

  it('T1-F07-04: integer minor-unit arithmetic sums 100 x 0.10 + 120.50 to exact 13050 with zero float drift', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    for (let i = 0; i < 100; i += 1) {
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 10,
          description: `micro-${i}`,
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      );
    }
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 12050,
        description: 'exact-lunch',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-18',
      }),
    );

    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-03'),
    );
    expect(Number.isInteger(analytics.expenseMinor)).toBe(true);
    expect(analytics.expenseMinor).toBe(13050);
  });

  it('T1-F07-05: preserves dual UTC occurred_at and local calendar occurred_date across IST midnight', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    const created = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 15000,
          description: 'Midnight chai',
          accountId: upi.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
          occurredAt: '2026-03-17T19:00:00.000Z',
        }),
      ),
    );

    expect(created.occurredDate).toBe('2026-03-18');
    expect(created.occurredAt).toMatch(/^2026-03-17T19:00:00/);
  });
});

describe('Tier 1 — F9: Customizable Categories & Multi-Account Wallets', () => {
  it('T1-F09-01: seeds 23 refined India-friendly categories and 5 default accounts with UPI as default', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const categories = (await app.controller.categories.list()).map(
      normalizeCategory,
    );
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);

    expect(categories).toHaveLength(23);
    expect(categories.some((c) => c.type === 'expense')).toBe(true);
    expect(categories.some((c) => c.type === 'income')).toBe(true);

    expect(accounts).toHaveLength(5);
    const upi = findAccountByName(accounts, 'UPI');
    expect(upi.isDefault).toBe(true);
    expect(() => findAccountByName(accounts, 'Cash')).not.toThrow();
    expect(() => findAccountByName(accounts, /bank/i)).not.toThrow();
    expect(() => findAccountByName(accounts, /credit card/i)).not.toThrow();
    expect(() => findAccountByName(accounts, /savings/i)).not.toThrow();
  });

  it('T1-F09-02: custom category CRUD, reorder, and NL keyword boost maps "400 dog food" to Pet Care', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const created = normalizeCategory(
      await app.controller.categories.create(
        buildCategoryInput({
          name: 'Pet Care',
          type: 'expense',
          icon: 'paw',
          color: '#10B981',
          keywords: ['vet', 'dog food'],
        }),
      ),
    );

    await app.controller.categories.update(created.id, {
      color: '#059669',
      icon: 'dog',
    });

    const expenseCats = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    const reorderedIds = [
      created.id,
      ...expenseCats.filter((c) => c.id !== created.id).map((c) => c.id),
    ];
    await app.controller.categories.reorder(reorderedIds);

    const afterReorder = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    expect(afterReorder[0].id).toBe(created.id);
    expect(afterReorder[0].color).toBe('#059669');

    const captured = normalizeCaptureResult(
      await app.controller.captureText('400 dog food', '2026-03-18'),
    );
    expect(captured.drafts).toHaveLength(1);
    expect(captured.drafts[0].amountMinor).toBe(40000);
    const matchesPetCare =
      captured.drafts[0].categoryId === created.id ||
      (captured.drafts[0].categoryName ?? '').toLowerCase() === 'pet care';
    expect(matchesPetCare).toBe(true);
  });

  it('T1-F09-03: account CRUD, rename, and default wallet switching', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const hdfc = normalizeAccount(
      await app.controller.accounts.create(
        buildAccountInput({
          name: 'HDFC Millennia',
          type: 'credit_card',
          openingBalanceMinor: 2500000,
        }),
      ),
    );
    await app.controller.accounts.update(hdfc.id, { name: 'HDFC Infinia' });

    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const cash = findAccountByName(accounts, 'Cash');
    await app.controller.accounts.update(cash.id, { isDefault: true });

    const updatedAccounts = (await app.controller.accounts.list()).map(
      normalizeAccount,
    );
    expect(updatedAccounts.some((a) => a.id === hdfc.id && a.name === 'HDFC Infinia')).toBe(true);
    expect(findAccountByName(updatedAccounts, 'Cash').isDefault).toBe(true);
  });

  it('T1-F09-04: indexed live account balances reflect opening + income - expense +/- transfers', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const bank = findAccountByName(accounts, /bank/i);
    const upi = findAccountByName(accounts, 'UPI');
    const expCat = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );
    const incCat = (await app.controller.categories.list('income')).map(
      normalizeCategory,
    )[0];

    await app.controller.accounts.update(bank.id, { openingBalanceMinor: 1000000 });
    await app.controller.accounts.update(upi.id, { openingBalanceMinor: 200000 });

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'income',
        amountMinor: 5000000,
        description: 'Salary',
        accountId: bank.id,
        categoryId: incCat.id,
        occurredDate: '2026-03-01',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 125000,
        description: 'Dinner',
        accountId: upi.id,
        categoryId: expCat.id,
        occurredDate: '2026-03-02',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'transfer',
        amountMinor: 1000000,
        description: 'Top up UPI',
        accountId: bank.id,
        toAccountId: upi.id,
        occurredDate: '2026-03-03',
      }),
    );

    const balances = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    expect(getBalanceForAccount(balances, bank.id)).toBe(5000000);
    expect(getBalanceForAccount(balances, upi.id)).toBe(1075000);
  });

  it('T1-F09-05: Net Worth equals sum of live balances and is invariant across internal transfers', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const bank = findAccountByName(accounts, /bank/i);
    const upi = findAccountByName(accounts, 'UPI');
    const cash = findAccountByName(accounts, 'Cash');
    const expCat = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );
    const incCat = (await app.controller.categories.list('income')).map(
      normalizeCategory,
    )[0];

    await app.controller.accounts.update(bank.id, { openingBalanceMinor: 5000000 });
    expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(5000000);

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'income',
        amountMinor: 2000000,
        description: 'Freelance',
        accountId: bank.id,
        categoryId: incCat.id,
        occurredDate: '2026-03-05',
      }),
    );
    expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(7000000);

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 50000,
        description: 'Lunch',
        accountId: bank.id,
        categoryId: expCat.id,
        occurredDate: '2026-03-06',
      }),
    );
    expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(6950000);

    // Internal transfers must leave Net Worth strictly unchanged
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'transfer',
        amountMinor: 500000,
        description: 'Bank to UPI',
        accountId: bank.id,
        toAccountId: upi.id,
        occurredDate: '2026-03-07',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'transfer',
        amountMinor: 200000,
        description: 'ATM Withdrawal',
        accountId: bank.id,
        toAccountId: cash.id,
        occurredDate: '2026-03-08',
      }),
    );

    const balances = normalizeLiveBalances(
      await app.controller.accounts.getLiveBalances(),
    );
    const netWorth = normalizeNetWorth(await app.controller.accounts.getNetWorth());
    const sum = balances.reduce((acc, b) => acc + b.balanceMinor, 0);
    expect(netWorth).toBe(6950000);
    expect(netWorth).toBe(sum);
  });
});

describe('Tier 1 — F10: Default Currency (INR) & Multi-Currency Tagging', () => {
  it('T1-F10-01: defaults to INR and persists 1-tap switching across major currencies', async () => {
    const app = await createTestApp({ storage: 'memory' });
    expect(normalizeSettings(await app.controller.settings.getAll()).defaultCurrency).toBe('INR');

    for (const code of ['USD', 'EUR', 'GBP', 'AED', 'SGD', 'JPY', 'INR']) {
      await app.controller.settings.setDefaultCurrency(code);
      const settings = normalizeSettings(await app.controller.settings.getAll());
      expect(settings.defaultCurrency).toBe(code);
    }
  });

  it('T1-F10-02: parses, persists, and exports Indian-grouped INR (₹12,34,567.50) and Western-grouped USD ($1,250.75) with exact minor units', async () => {
    const app = await createTestApp({ storage: 'memory' });

    expect(
      normalizeWidgetSnapshot(
        await app.controller.widget.getWidgetSnapshot('2026-03-18'),
      ).currency,
    ).toBe('INR');

    const inrCap = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid ₹12,34,567.50 for home renovation via Bank',
        '2026-03-18',
      ),
    );
    expect(inrCap.drafts).toHaveLength(1);
    expect(inrCap.drafts[0].currency).toBe('INR');
    expect(inrCap.drafts[0].amountMinor).toBe(123456750);
    await app.controller.commitDrafts(inrCap.rawDrafts);

    await app.controller.settings.setDefaultCurrency('USD');
    expect(
      normalizeWidgetSnapshot(
        await app.controller.widget.getWidgetSnapshot('2026-03-18'),
      ).currency,
    ).toBe('USD');

    const usdCap = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid $1,250.75 for conference ticket',
        '2026-03-18',
      ),
    );
    expect(usdCap.drafts).toHaveLength(1);
    expect(usdCap.drafts[0].currency).toBe('USD');
    expect(usdCap.drafts[0].amountMinor).toBe(125075);
    await app.controller.commitDrafts(usdCap.rawDrafts);

    const persisted = (await app.controller.transactions.list()).map(
      normalizeTransaction,
    );
    expect(persisted).toHaveLength(2);
    const inrRow = persisted.find((t) => t.currency === 'INR');
    const usdRow = persisted.find((t) => t.currency === 'USD');
    expect(inrRow?.amountMinor).toBe(123456750);
    expect(Number.isInteger(inrRow?.amountMinor)).toBe(true);
    expect(usdRow?.amountMinor).toBe(125075);
    expect(Number.isInteger(usdRow?.amountMinor)).toBe(true);

    const csv = normalizeCsvString(await app.controller.portability.exportCsv());
    const parsed = parseRfc4180Csv(csv);
    expect(parsed.rows).toHaveLength(2);
    expect(csv).toContain('INR');
    expect(csv).toContain('USD');
    expect(csv).toMatch(/1234567\.5|12,34,567\.5|123456750/);
    expect(csv).toMatch(/1250\.75|1,250\.75|125075/);
  });

  it('T1-F10-03: stores zero-decimal JPY amounts with exponent 0 without inflating by 100x', async () => {
    const app = await createTestApp({ storage: 'memory' });
    await app.controller.settings.setDefaultCurrency('JPY');
    const cash = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'Cash',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    const tx = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 1500,
          currency: 'JPY',
          description: 'Ramen',
          accountId: cash.id,
          categoryId: food.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );

    expect(tx.currency).toBe('JPY');
    expect(tx.amountMinor).toBe(1500);
    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-03'),
    );
    expect(analytics.expenseMinor).toBe(1500);
  });

  it('T1-F10-04: rolls up foreign USD transaction with offline exchange rate into INR base_amount_minor', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const card = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /credit card/i,
    );
    const shopping = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    )[0];

    const tx = normalizeTransaction(
      await app.controller.transactions.create(
        buildTransactionInput({
          type: 'expense',
          amountMinor: 2000,
          currency: 'USD',
          exchangeRate: 84.5,
          baseAmountMinor: 169000,
          description: 'Cloud domain',
          accountId: card.id,
          categoryId: shopping.id,
          occurredDate: '2026-03-18',
        }),
      ),
    );

    expect(tx.currency).toBe('USD');
    expect(tx.amountMinor).toBe(2000);
    expect(tx.baseAmountMinor).toBe(169000);
    const analytics = normalizeMonthlyAnalytics(
      await app.controller.budgets.getMonthlyAnalytics('2026-03'),
    );
    expect(analytics.expenseMinor).toBe(169000);
  });

  it('T1-F10-05: multi-currency NL capture detects USD ($), EUR (€), and AED symbols/codes', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const usd = normalizeCaptureResult(
      await app.controller.captureText('paid $15 for domain', '2026-03-18'),
    );
    const eur = normalizeCaptureResult(
      await app.controller.captureText('€25 museum ticket', '2026-03-18'),
    );
    const aed = normalizeCaptureResult(
      await app.controller.captureText('50 AED taxi', '2026-03-18'),
    );

    expect(usd.drafts[0]?.currency).toBe('USD');
    expect(usd.drafts[0]?.amountMinor).toBe(1500);
    expect(eur.drafts[0]?.currency).toBe('EUR');
    expect(eur.drafts[0]?.amountMinor).toBe(2500);
    expect(aed.drafts[0]?.currency).toBe('AED');
    expect(aed.drafts[0]?.amountMinor).toBe(5000);
  });
});
