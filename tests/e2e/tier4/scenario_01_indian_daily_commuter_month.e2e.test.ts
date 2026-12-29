import {
  assertAccountingInvariants,
  buildBudgetInput,
  findAccountByName,
  findCategoryByName,
  getBalanceForAccount,
  normalizeAccount,
  normalizeBudget,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeCommitResult,
  normalizeCsvString,
  normalizeLiveBalances,
  normalizeMonthlyAnalytics,
  normalizeNetWorth,
  normalizeWidgetSnapshot,
  parseRfc4180Csv,
} from '../helpers/contractAdapters';
import { createTestApp, withOfflineNetworkGuard } from '../helpers/harness';

describe('Tier 4 — Scenario S4-01: Indian Daily Commuter Full Month (Offline Tier 2)', () => {
  it('S4-01: tracks full June 2026 commuter month with Hinglish NL capture, budgets, undo, ATM transfer, NL edit, and CSV export', async () => {
    await withOfflineNetworkGuard(async (spy) => {
      const app = await createTestApp({
        storage: 'memory',
        now: '2026-06-01T06:00:00.000Z',
      });
      await app.controller.settings.setAiProfile('tier2_only');

      const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
      const categories = (await app.controller.categories.list()).map(
        normalizeCategory,
      );
      expect(accounts).toHaveLength(5);
      expect(categories).toHaveLength(23);

      const bank = findAccountByName(accounts, /bank/i);
      const upi = findAccountByName(accounts, 'UPI');
      const cash = findAccountByName(accounts, 'Cash');
      const card = findAccountByName(accounts, /credit card/i);
      const savings = findAccountByName(accounts, /savings/i);

      await app.controller.accounts.update(bank.id, { openingBalanceMinor: 12000000 });
      await app.controller.accounts.update(upi.id, { openingBalanceMinor: 1500000 });
      await app.controller.accounts.update(cash.id, { openingBalanceMinor: 300000 });
      await app.controller.accounts.update(card.id, { openingBalanceMinor: 0 });
      await app.controller.accounts.update(savings.id, { openingBalanceMinor: 25000000 });
      expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(
        38800000,
      );

      const expenseCats = categories.filter((c) => c.type === 'expense');
      const food = findCategoryByName(expenseCats, /food/i);
      const transport = findCategoryByName(expenseCats, /transport/i);
      const groceries =
        expenseCats.find((c) => /grocer/i.test(c.name)) ?? expenseCats[0];

      await app.controller.budgets.setBudget(
        buildBudgetInput({ categoryId: food.id, yearMonth: 'DEFAULT', limitMinor: 800000 }),
      );
      await app.controller.budgets.setBudget(
        buildBudgetInput({ categoryId: transport.id, yearMonth: 'DEFAULT', limitMinor: 400000 }),
      );
      await app.controller.budgets.setBudget(
        buildBudgetInput({ categoryId: groceries.id, yearMonth: 'DEFAULT', limitMinor: 600000 }),
      );
      await app.controller.budgets.setBudget(
        buildBudgetInput({ categoryId: null, yearMonth: 'DEFAULT', limitMinor: 2500000 }),
      );

      // Day 2: multi-item NL capture
      app.clock.set('2026-06-02T07:00:00.000Z');
      const d2 = normalizeCaptureResult(
        await app.controller.captureText(
          'Paid 120 for chai and 350 for lunch via UPI',
          '2026-06-02',
        ),
      );
      await app.controller.commitDrafts(
        d2.rawDrafts.map((d) => ({ ...d, categoryId: food.id, accountId: upi.id })),
      );
      expect(
        getBalanceForAccount(
          normalizeLiveBalances(await app.controller.accounts.getLiveBalances()),
          upi.id,
        ),
      ).toBe(1453000);

      // Day 5: shorthand + relative yesterday
      app.clock.set('2026-06-05T07:00:00.000Z');
      const d5a = normalizeCaptureResult(
        await app.controller.captureText(
          '1.5k zepto groceries via UPI',
          '2026-06-05',
        ),
      );
      await app.controller.commitDrafts(
        d5a.rawDrafts.map((d) => ({ ...d, categoryId: groceries.id })),
      );
      const d5b = normalizeCaptureResult(
        await app.controller.captureText(
          '450 uber yesterday via cash',
          '2026-06-05',
        ),
      );
      expect(d5b.drafts[0].occurredDate).toBe('2026-06-04');
      await app.controller.commitDrafts(
        d5b.rawDrafts.map((d) => ({ ...d, categoryId: transport.id })),
      );

      // Day 8: dinner + accidental duplicate undone within 1500ms
      app.clock.set('2026-06-08T14:00:00.000Z');
      const d8 = normalizeCaptureResult(
        await app.controller.captureText(
          'Paid 850 for dinner at Meghana Foods via UPI',
          '2026-06-08',
        ),
      );
      await app.controller.commitDrafts(
        d8.rawDrafts.map((d) => ({ ...d, categoryId: food.id })),
      );
      const accidental = normalizeCommitResult(
        await app.controller.commitDrafts(
          d8.rawDrafts.map((d) => ({ ...d, categoryId: food.id })),
        ),
      );
      expect(typeof accidental.undoToken).toBe('string');
      expect((accidental.undoToken ?? '').length).toBeGreaterThan(0);
      app.clock.advanceMs(1500);
      await app.controller.undoLastCommit(accidental.undoToken!);

      // Day 12: salary income + ATM cash withdrawal
      app.clock.set('2026-06-12T06:00:00.000Z');
      const netBeforeDay12 = normalizeNetWorth(
        await app.controller.accounts.getNetWorth(),
      );
      const salCap = normalizeCaptureResult(
        await app.controller.captureText(
          'Received 1.2 lakh salary in bank',
          '2026-06-12',
        ),
      );
      await app.controller.commitDrafts(salCap.rawDrafts);

      const atmCap = normalizeCaptureResult(
        await app.controller.captureText(
          'Withdrew 5000 cash from bank',
          '2026-06-12',
        ),
      );
      await app.controller.commitDrafts(atmCap.rawDrafts);
      expect(normalizeNetWorth(await app.controller.accounts.getNetWorth())).toBe(
        netBeforeDay12 + 12000000,
      );

      // Day 18: Food budget transitions safe -> warning -> over
      app.clock.set('2026-06-18T15:00:00.000Z');
      const f1 = normalizeCaptureResult(
        await app.controller.captureText(
          'Paid 4200 for team dinner on credit card',
          '2026-06-18',
        ),
      );
      await app.controller.commitDrafts(
        f1.rawDrafts.map((d) => ({ ...d, categoryId: food.id })),
      );
      expect(
        (await app.controller.budgets.listForMonth('2026-06'))
          .map(normalizeBudget)
          .find((b) => b.categoryId === food.id)?.status,
      ).toBe('safe');

      const f2 = normalizeCaptureResult(
        await app.controller.captureText(
          'Paid 1800 for swiggy party order via UPI',
          '2026-06-18',
        ),
      );
      await app.controller.commitDrafts(
        f2.rawDrafts.map((d) => ({ ...d, categoryId: food.id })),
      );
      expect(
        (await app.controller.budgets.listForMonth('2026-06'))
          .map(normalizeBudget)
          .find((b) => b.categoryId === food.id)?.status,
      ).toBe('warning');

      const f3 = normalizeCaptureResult(
        await app.controller.captureText(
          'Paid 1100 for Blue Tokai coffee beans via UPI',
          '2026-06-18',
        ),
      );
      await app.controller.commitDrafts(
        f3.rawDrafts.map((d) => ({ ...d, categoryId: food.id })),
      );
      expect(
        (await app.controller.budgets.listForMonth('2026-06'))
          .map(normalizeBudget)
          .find((b) => b.categoryId === food.id)?.status,
      ).toBe('over');

      // Day 22: NL correction on Blue Tokai (1100 -> 900)
      app.clock.set('2026-06-22T06:00:00.000Z');
      const editCap = normalizeCaptureResult(
        await app.controller.captureText('Change Blue Tokai to 900', '2026-06-22'),
      );
      await app.controller.applyEditProposal(editCap.rawEditProposals[0]);

      const foodFinal = (await app.controller.budgets.listForMonth('2026-06'))
        .map(normalizeBudget)
        .find((b) => b.categoryId === food.id);
      expect(foodFinal?.spentMinor).toBe(822000);
      expect(foodFinal?.status).toBe('over');

      // Day 30: month-end reconciliation, invariants, widget, and CSV
      app.clock.set('2026-06-30T10:00:00.000Z');
      await assertAccountingInvariants(app.controller, '2026-06');

      const analytics = normalizeMonthlyAnalytics(
        await app.controller.budgets.getMonthlyAnalytics('2026-06'),
      );
      expect(analytics.incomeMinor).toBe(12000000);
      // Food 822000 + Groceries 150000 + Transport 45000 = 1017000
      expect(analytics.expenseMinor).toBe(1017000);
      expect(analytics.netMinor).toBe(12000000 - 1017000);

      const widget = normalizeWidgetSnapshot(
        await app.controller.widget.getWidgetSnapshot('2026-06-30'),
      );
      expect(widget.monthSpendMinor).toBe(1017000);

      const csv = normalizeCsvString(await app.controller.portability.exportCsv());
      const parsedCsv = parseRfc4180Csv(csv);
      expect(parsedCsv.rows).toHaveLength(
        (await app.controller.transactions.list()).length,
      );
      spy.assertZeroNetworkCalls();
    });
  });
});
