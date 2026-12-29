import {
  assertAccountingInvariants,
  buildAccountInput,
  buildCategoryInput,
  buildTransactionFilters,
  normalizeAccount,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeCsvString,
  normalizeFilteredSummary,
  parseRfc4180Csv,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 4 — Scenario S4-09: Custom Taxonomy, Mid-Year Archiving & Tax Audit CSV', () => {
  it('S4-09: builds consultant taxonomy with custom NL keywords, archives mid-year, excludes from H2 capture, and audits full year', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-03-10T06:00:00.000Z',
    });

    const saas = normalizeCategory(
      await app.controller.categories.create(
        buildCategoryInput({
          name: 'SaaS & AI',
          type: 'expense',
          keywords: ['github', 'figma', 'claude', 'vercel'],
        }),
      ),
    );
    const clientTravel = normalizeCategory(
      await app.controller.categories.create(
        buildCategoryInput({
          name: 'Client Travel',
          type: 'expense',
          keywords: ['indigo', 'airport cab', 'client hotel'],
        }),
      ),
    );
    const consultingIncome = normalizeCategory(
      await app.controller.categories.create(
        buildCategoryInput({
          name: 'Consulting Income',
          type: 'income',
          keywords: ['retainer', 'invoice'],
        }),
      ),
    );

    const expCats = (await app.controller.categories.list('expense')).map(
      normalizeCategory,
    );
    await app.controller.categories.reorder([
      saas.id,
      clientTravel.id,
      ...expCats
        .filter((c) => c.id !== saas.id && c.id !== clientTravel.id)
        .map((c) => c.id),
    ]);

    const bizCurrent = normalizeAccount(
      await app.controller.accounts.create(
        buildAccountInput({ name: 'Business Current', type: 'bank' }),
      ),
    );
    const legacyWallet = normalizeAccount(
      await app.controller.accounts.create(
        buildAccountInput({ name: 'Legacy Wallet', type: 'wallet' }),
      ),
    );

    // H1 captures auto-matching custom categories and accounts
    const h1Cap1 = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 2400 for github and figma via Business Current',
        '2026-03-10',
      ),
    );
    expect(
      h1Cap1.drafts.every(
        (d) =>
          d.categoryId === saas.id ||
          (d.categoryName ?? '').toLowerCase() === 'saas & ai',
      ),
    ).toBe(true);
    await app.controller.commitDrafts(
      h1Cap1.rawDrafts.map((d) => ({ ...d, accountId: bizCurrent.id, categoryId: saas.id })),
    );

    const h1Cap2 = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 4800 for indigo flight via Legacy Wallet',
        '2026-04-12',
      ),
    );
    expect(
      h1Cap2.drafts[0].categoryId === clientTravel.id ||
        (h1Cap2.drafts[0].categoryName ?? '').toLowerCase() === 'client travel',
    ).toBe(true);
    await app.controller.commitDrafts(
      h1Cap2.rawDrafts.map((d) => ({
        ...d,
        accountId: legacyWallet.id,
        categoryId: clientTravel.id,
      })),
    );

    const h1Cap3 = normalizeCaptureResult(
      await app.controller.captureText(
        'Received 95000 client retainer in Business Current',
        '2026-05-01',
      ),
    );
    expect(h1Cap3.drafts[0].type).toBe('income');
    await app.controller.commitDrafts(
      h1Cap3.rawDrafts.map((d) => ({
        ...d,
        accountId: bizCurrent.id,
        categoryId: consultingIncome.id,
      })),
    );

    // Mid-year cleanup: archive Legacy Wallet and Client Travel
    await app.controller.accounts.archive(legacyWallet.id);
    await app.controller.categories.archive(clientTravel.id);

    expect(
      (await app.controller.accounts.list(false))
        .map(normalizeAccount)
        .some((a) => a.id === legacyWallet.id),
    ).toBe(false);
    expect(
      (await app.controller.categories.list('expense', false))
        .map(normalizeCategory)
        .some((c) => c.id === clientTravel.id),
    ).toBe(false);

    // H2 capture must NOT assign archived Client Travel
    const h2Cap = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 3000 for indigo via Business Current',
        '2026-09-15',
      ),
    );
    expect(h2Cap.drafts[0].categoryId).not.toBe(clientTravel.id);
    await app.controller.commitDrafts(h2Cap.rawDrafts);

    // Year-end tax audit covering active + archived business categories
    const auditFilter = buildTransactionFilters({
      dateFrom: '2026-01-01',
      dateTo: '2026-12-31',
      categoryIds: [saas.id, clientTravel.id],
    });
    const auditSummary = normalizeFilteredSummary(
      await app.controller.transactions.getFilteredSummary(auditFilter),
    );
    expect(auditSummary.totalExpenseMinor).toBe(240000 + 480000);

    const auditCsv = normalizeCsvString(
      await app.controller.portability.exportCsv(auditFilter),
    );
    const parsedAudit = parseRfc4180Csv(auditCsv);
    expect(parsedAudit.rows.length).toBe(auditSummary.count);

    await assertAccountingInvariants(app.controller, '2026-03');
    await assertAccountingInvariants(app.controller, '2026-04');
    await assertAccountingInvariants(app.controller, '2026-05');
  });
});
