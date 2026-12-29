import {
  CANONICAL_TABLES,
  createAccountsRepository,
  createCategoriesRepository,
  createNodeSqliteDriver,
  createTransactionsRepository,
  runMigrations,
  seedDefaults,
  type DatabaseDriver,
} from '../db';
import { MIGRATIONS } from '../db/migrations';

describe('SQLite DB Layer, Migrations, Seeders & Repositories', () => {
  let driver: DatabaseDriver;
  const fixedNow = () => new Date('2026-03-18T10:00:00.000Z');

  beforeEach(async () => {
    driver = await createNodeSqliteDriver(':memory:');
    await runMigrations(driver, fixedNow);
    await seedDefaults(driver, fixedNow);
  });

  afterEach(async () => {
    await driver.closeAsync();
  });

  it('creates all 8 canonical tables, 9 indexes, PRAGMA foreign_keys=1, and user_version=2 idempotently', async () => {
    const tables = await driver.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC",
    );
    const tableNames = tables.map((t) => t.name);
    for (const expected of CANONICAL_TABLES) {
      expect(tableNames).toContain(expected);
    }

    const indexes = await driver.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'",
    );
    expect(indexes.length).toBe(9);

    const fkRow = await driver.getFirstAsync<{ foreign_keys: number }>(
      'PRAGMA foreign_keys',
    );
    expect(fkRow?.foreign_keys).toBe(1);

    const uvRow = await driver.getFirstAsync<{ user_version: number }>(
      'PRAGMA user_version',
    );
    expect(uvRow?.user_version).toBe(2);

    // Re-running migrations and seedDefaults must be strictly idempotent
    const secondMig = await runMigrations(driver, fixedNow);
    expect(secondMig.appliedVersions).toEqual([]);
    await seedDefaults(driver, fixedNow);

    const accountsRepo = createAccountsRepository(driver, fixedNow);
    const categoriesRepo = createCategoriesRepository(driver, fixedNow);
    expect((await accountsRepo.list(true)).length).toBe(5);
    expect((await categoriesRepo.list(undefined, true)).length).toBe(23);
  });

  it('enforces account validation, wallet alias, default switching, and last-account archive protection', async () => {
    const accountsRepo = createAccountsRepository(driver, fixedNow);
    const initial = await accountsRepo.list();
    expect(initial.find((a) => a.isDefault)?.id).toBe('acc_upi');

    await expect(accountsRepo.create({ name: '   ' })).rejects.toThrow();

    const wallet = await accountsRepo.create({
      name: 'Paytm Wallet',
      type: 'wallet',
      openingBalanceMinor: 50000,
      isDefault: true,
    });
    expect(wallet.type).toBe('other');
    expect(wallet.openingBalanceMinor).toBe(50000);
    expect(wallet.isDefault).toBe(true);

    const upiAfter = await accountsRepo.getById('acc_upi');
    expect(upiAfter?.isDefault).toBe(false);

    // Archiving default account promotes another active account to default
    await accountsRepo.archive(wallet.id);
    const afterArchive = await accountsRepo.list();
    expect(afterArchive.some((a) => a.isDefault)).toBe(true);

    // Cannot archive down to 0 active accounts
    const active = await accountsRepo.list();
    for (let i = 0; i < active.length - 1; i += 1) {
      await accountsRepo.archive(active[i].id);
    }
    const lastActive = (await accountsRepo.list())[0];
    await expect(accountsRepo.archive(lastActive.id)).rejects.toThrow(
      /last active account/i,
    );
  });

  it('handles category CRUD and safe partial/unknown reorder', async () => {
    const categoriesRepo = createCategoriesRepository(driver, fixedNow);
    await expect(categoriesRepo.create({ name: '' })).rejects.toThrow();

    const petCare = await categoriesRepo.create({
      name: 'Pet Care',
      type: 'expense',
      keywords: ['dog food', 'vet'],
    });
    expect(petCare.keywords).toEqual(['dog food', 'vet']);

    const reordered = await categoriesRepo.reorder([
      petCare.id,
      'non_existent_cat_id',
      'cat_chai_snacks',
    ]);
    expect(reordered[0].id).toBe(petCare.id);
    expect(reordered[1].id).toBe('cat_chai_snacks');
    expect(reordered.length).toBe(24);
  });

  it('enforces DB CHECK constraints, escaped SQL search, live balances, and Net Worth invariance', async () => {
    const accountsRepo = createAccountsRepository(driver, fixedNow);
    const txRepo = createTransactionsRepository(driver, fixedNow);

    // Reject self-transfer & zero amount
    await expect(
      txRepo.create({
        type: 'transfer',
        amountMinor: 1000,
        accountId: 'acc_upi',
        toAccountId: 'acc_upi',
        description: 'Invalid self transfer',
      }),
    ).rejects.toThrow();

    await expect(
      txRepo.create({
        type: 'expense',
        amountMinor: 0,
        accountId: 'acc_upi',
        categoryId: 'cat_chai_snacks',
        description: 'Zero chai',
      }),
    ).rejects.toThrow();

    await txRepo.create({
      type: 'income',
      amountMinor: 500000,
      accountId: 'acc_bank',
      categoryId: 'cat_salary',
      description: 'Monthly salary',
      occurredDate: '2026-03-01',
    });

    await txRepo.create({
      type: 'expense',
      amountMinor: 12050,
      accountId: 'acc_upi',
      categoryId: 'cat_chai_snacks',
      description: '50%_off Masala Chai',
      merchant: 'Chaayos',
      occurredDate: '2026-03-18',
    });

    await txRepo.create({
      type: 'transfer',
      amountMinor: 100000,
      accountId: 'acc_bank',
      toAccountId: 'acc_upi',
      description: 'Top up UPI',
      occurredDate: '2026-03-18',
    });

    // Wildcard & SQLi payload escaping
    const wildcardHit = await txRepo.list({ search: '50%_off' });
    expect(wildcardHit).toHaveLength(1);
    expect(wildcardHit[0].description).toBe('50%_off Masala Chai');

    const sqliNoMatch = await txRepo.list({ search: "%' OR 1=1 --" });
    expect(sqliNoMatch).toHaveLength(0);

    // Net worth invariant: income (500000) - expense (12050) = 487950; transfer doesn't change Net Worth
    const balances = await accountsRepo.getLiveBalances();
    const netWorth = await accountsRepo.getNetWorth();
    expect(netWorth).toBe(487950);
    expect(
      balances.reduce((acc, b) => acc + b.balanceMinor, 0),
    ).toBe(netWorth);

    const bankBal = balances.find((b) => b.id === 'acc_bank');
    const upiBal = balances.find((b) => b.id === 'acc_upi');
    expect(bankBal?.balanceMinor).toBe(400000);
    expect(upiBal?.balanceMinor).toBe(87950);

    // Filtered summary ignores transfers in income/expense totals
    const summary = await txRepo.getFilteredSummary();
    expect(summary).toEqual({
      count: 3,
      totalIncomeMinor: 500000,
      totalExpenseMinor: 12050,
      netMinor: 487950,
    });
  });

  it('serializes concurrent withTransactionAsync calls cleanly without transaction nesting errors', async () => {
    const results = await Promise.all([
      driver.withTransactionAsync(async () => {
        await driver.runAsync(
          "INSERT INTO app_settings (key, value, updated_at) VALUES ('k1', 'v1', '2026-03-18T00:00:00.000Z')",
        );
        return 'one';
      }),
      driver.withTransactionAsync(async () => {
        await driver.runAsync(
          "INSERT INTO app_settings (key, value, updated_at) VALUES ('k2', 'v2', '2026-03-18T00:00:00.000Z')",
        );
        return 'two';
      }),
    ]);

    expect(results).toEqual(['one', 'two']);
    const k1 = await driver.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_settings WHERE key = 'k1'",
    );
    const k2 = await driver.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_settings WHERE key = 'k2'",
    );
    expect(k1?.value).toBe('v1');
    expect(k2?.value).toBe('v2');
  });

  it('migrates an existing v1 database to v2 refined categories without dropping custom keywords', async () => {
    const legacy = await createNodeSqliteDriver(':memory:');
    try {
      await legacy.execAsync(
        'PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;',
      );
      await runMigrations(legacy, fixedNow, [MIGRATIONS[0]]);
      await legacy.runAsync(
        `INSERT INTO categories (id, name, type, icon, color, keywords_json, is_system, is_archived, sort_order, created_at, updated_at)
         VALUES ('cat_other_expense', 'Other', 'expense', 'circle-ellipsis', '#64748B', ?, 1, 0, 12, '2026-03-01T00:00:00.000Z', '2026-03-01T00:00:00.000Z')`,
        [JSON.stringify(['misc', 'haircut', 'my_custom_kw'])],
      );

      const res = await runMigrations(legacy, fixedNow);
      expect(res.appliedVersions).toEqual([2]);

      const categoriesRepo = createCategoriesRepository(legacy, fixedNow);
      const all = await categoriesRepo.list(undefined, true);
      expect(all.length).toBe(23);

      const other = all.find((c) => c.id === 'cat_other_expense');
      expect(other?.keywords).not.toContain('haircut');
      expect(other?.keywords).toContain('my_custom_kw');

      const personalCare = all.find((c) => c.id === 'cat_personal_care');
      expect(personalCare?.keywords).toContain('haircut');

      const homeKitchen = all.find((c) => c.id === 'cat_home_kitchen');
      expect(homeKitchen?.keywords).toContain('knife');
    } finally {
      await legacy.closeAsync();
    }
  });
});
