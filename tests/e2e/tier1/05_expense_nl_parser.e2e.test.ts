import {
  findAccountByName,
  normalizeAccount,
  normalizeCaptureResult,
  normalizeCommitResult,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 1 — F8: Expense NL Action Registry & <10ms Tier 2 Parser', () => {
  it('T1-F08-01: parses Indian English & Hinglish single expenses accurately in <10ms', async () => {
    const app = await createTestApp({ storage: 'memory' });
    await app.controller.settings.setAiProfile('tier2_only');

    // Warm up regex tables
    await app.controller.captureText('100 tea', '2026-03-18');

    const cases = [
      { input: '450 uber', expectedMinor: 45000 },
      { input: 'got coffee 150', expectedMinor: 15000 },
      { input: 'Paid Rs 299 for Netflix', expectedMinor: 29900 },
      { input: '₹1,250 groceries at DMart via UPI', expectedMinor: 125000 },
    ];

    for (const tc of cases) {
      const start = performance.now();
      const res = normalizeCaptureResult(
        await app.controller.captureText(tc.input, '2026-03-18'),
      );
      const elapsed = performance.now() - start;

      expect(res.tierUsed).toBe('tier2_deterministic');
      expect(res.drafts).toHaveLength(1);
      expect(res.drafts[0].type).toBe('expense');
      expect(res.drafts[0].amountMinor).toBe(tc.expectedMinor);
      const tier2Trace = res.trace.find((t) => t.tier === 'tier2_deterministic');
      expect(tier2Trace).toBeDefined();
      expect(tier2Trace!.latencyMs).toBeLessThan(10);
      expect(elapsed).toBeLessThan(50);
    }
  });

  it('T1-F08-02: disambiguates "got" expense vs income (cashback, salary, refund)', async () => {
    const app = await createTestApp({ storage: 'memory' });

    const coffee = normalizeCaptureResult(
      await app.controller.captureText('got coffee 150', '2026-03-18'),
    );
    expect(coffee.drafts[0].type).toBe('expense');
    expect(coffee.drafts[0].amountMinor).toBe(15000);

    const cashback = normalizeCaptureResult(
      await app.controller.captureText('got 500 cashback', '2026-03-18'),
    );
    expect(cashback.drafts[0].type).toBe('income');
    expect(cashback.drafts[0].amountMinor).toBe(50000);

    const salary = normalizeCaptureResult(
      await app.controller.captureText('received 1.2 lakh salary in bank', '2026-03-18'),
    );
    expect(salary.drafts[0].type).toBe('income');
    expect(salary.drafts[0].amountMinor).toBe(12000000);

    const refund = normalizeCaptureResult(
      await app.controller.captureText('refund 350 from Swiggy', '2026-03-18'),
    );
    expect(refund.drafts[0].type).toBe('income');
    expect(refund.drafts[0].amountMinor).toBe(35000);
  });

  it('T1-F08-03: splits multi-item sentence into 2 drafts while keeping "chai and samosa 250" as 1 draft', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const upi = findAccountByName(accounts, 'UPI');

    const multi = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 120 for chai and 350 for lunch via UPI',
        '2026-03-18',
      ),
    );
    expect(multi.drafts).toHaveLength(2);
    expect(multi.drafts.map((d) => d.amountMinor)).toEqual([12000, 35000]);
    for (const draft of multi.drafts) {
      expect(draft.type).toBe('expense');
      const isUpi =
        draft.accountId === upi.id ||
        (draft.accountName ?? '').toLowerCase() === 'upi';
      expect(isUpi).toBe(true);
    }

    const single = normalizeCaptureResult(
      await app.controller.captureText('chai and samosa 250', '2026-03-18'),
    );
    expect(single.drafts).toHaveLength(1);
    expect(single.drafts[0].type).toBe('expense');
    expect(single.drafts[0].amountMinor).toBe(25000);
    expect(single.drafts[0].description.toLowerCase()).toContain('chai');
    expect(single.drafts[0].description.toLowerCase()).toContain('samosa');
  });

  it('T1-F08-04: parses explicit transfers and ATM withdrawals into Bank -> UPI/Cash transfers', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const bank = findAccountByName(accounts, /bank/i);
    const upi = findAccountByName(accounts, 'UPI');
    const cash = findAccountByName(accounts, 'Cash');

    const transfer = normalizeCaptureResult(
      await app.controller.captureText(
        'Transferred 5000 from Bank to UPI',
        '2026-03-18',
      ),
    );
    expect(transfer.drafts).toHaveLength(1);
    expect(transfer.drafts[0].type).toBe('transfer');
    expect(transfer.drafts[0].amountMinor).toBe(500000);
    expect(
      transfer.drafts[0].accountId === bank.id ||
        /bank/i.test(transfer.drafts[0].accountName ?? ''),
    ).toBe(true);
    expect(
      transfer.drafts[0].toAccountId === upi.id ||
        /upi/i.test(transfer.drafts[0].toAccountName ?? ''),
    ).toBe(true);

    const atm1 = normalizeCaptureResult(
      await app.controller.captureText('withdrew 2000 from ATM', '2026-03-18'),
    );
    expect(atm1.drafts).toHaveLength(1);
    expect(atm1.drafts[0].type).toBe('transfer');
    expect(atm1.drafts[0].amountMinor).toBe(200000);
    expect(
      atm1.drafts[0].toAccountId === cash.id ||
        /cash/i.test(atm1.drafts[0].toAccountName ?? ''),
    ).toBe(true);

    const atm2 = normalizeCaptureResult(
      await app.controller.captureText('ATM withdrawal 3000', '2026-03-18'),
    );
    expect(atm2.drafts).toHaveLength(1);
    expect(atm2.drafts[0].type).toBe('transfer');
    expect(atm2.drafts[0].amountMinor).toBe(300000);
  });

  it('T1-F08-05: expands Indian currency shorthand (k, lakh, L, cr) accurately', async () => {
    const app = await createTestApp({ storage: 'memory' });

    const cases = [
      { text: '1.5k shoes', minor: 150000 },
      { text: '1.2 lakh salary', minor: 12000000 },
      { text: '1.5 cr flat booking', minor: 1500000000 },
      { text: '2.5L car downpayment', minor: 25000000 },
    ];

    for (const tc of cases) {
      const res = normalizeCaptureResult(
        await app.controller.captureText(tc.text, '2026-03-18'),
      );
      expect(res.drafts).toHaveLength(1);
      expect(res.drafts[0].amountMinor).toBe(tc.minor);
    }
  });

  it('T1-F08-06: resolves relative dates (yesterday, last Friday) and India DD/MM dates deterministically', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-03-18T06:00:00.000Z',
    });

    const yesterday = normalizeCaptureResult(
      await app.controller.captureText('yesterday 200 auto', '2026-03-18'),
    );
    expect(yesterday.drafts[0].occurredDate).toBe('2026-03-17');

    const lastFriday = normalizeCaptureResult(
      await app.controller.captureText('last Friday 800 dinner', '2026-03-18'),
    );
    expect(lastFriday.drafts[0].occurredDate).toBe('2026-03-13');

    const ddmm = normalizeCaptureResult(
      await app.controller.captureText('15/03 600 petrol', '2026-03-18'),
    );
    expect(ddmm.drafts[0].occurredDate).toBe('2026-03-15');

    const ddmmyyyy = normalizeCaptureResult(
      await app.controller.captureText('05/01/2026 1000 gift', '2026-03-18'),
    );
    expect(ddmmyyyy.drafts[0].occurredDate).toBe('2026-01-05');
  });

  it('T1-F08-07: parses NL edit_transaction and delete_transaction commands (last & by_description) with exact targets and patches', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const cash = findAccountByName(accounts, 'Cash');

    // Seed baseline items so controller can resolve targets cleanly
    const seed1 = normalizeCaptureResult(
      await app.controller.captureText('120 chai via UPI', '2026-03-18'),
    );
    const c1 = normalizeCommitResult(
      await app.controller.commitDrafts(seed1.rawDrafts),
    );
    const seed2 = normalizeCaptureResult(
      await app.controller.captureText('450 uber via UPI', '2026-03-18'),
    );
    const c2 = normalizeCommitResult(
      await app.controller.commitDrafts(seed2.rawDrafts),
    );
    const chaiTxId = c1.ids[0];
    const uberTxId = c2.ids[0];

    const inspectProposal = (proposal: Record<string, unknown>) => {
      const args =
        (proposal.arguments as Record<string, unknown> | undefined) ?? proposal;
      const target = args.target as Record<string, unknown> | undefined;
      const patch =
        (args.patch as Record<string, unknown> | undefined) ??
        (proposal.patch as Record<string, unknown> | undefined) ??
        (proposal.after as Record<string, unknown> | undefined);
      const resolvedId =
        (proposal.targetTransactionId as string | undefined) ??
        (proposal.transactionId as string | undefined) ??
        ((proposal.before as Record<string, unknown> | undefined)?.id as
          | string
          | undefined) ??
        ((proposal.targetTransaction as Record<string, unknown> | undefined)?.id as
          | string
          | undefined);
      return { target, patch, resolvedId };
    };

    const editLast = normalizeCaptureResult(
      await app.controller.captureText('change last expense to 180', '2026-03-18'),
    );
    expect(editLast.editProposals.length).toBeGreaterThanOrEqual(1);
    const e1 = inspectProposal(editLast.editProposals[0]);
    expect(e1.target?.selector === 'last' || e1.resolvedId === uberTxId).toBe(true);
    const e1Amount = e1.patch?.amountMinor ?? e1.patch?.amount_minor ?? e1.patch?.amount;
    expect(e1Amount === 180 || e1Amount === 18000).toBe(true);

    const editByDesc = normalizeCaptureResult(
      await app.controller.captureText('change uber to 500 via Cash', '2026-03-18'),
    );
    expect(editByDesc.editProposals.length).toBeGreaterThanOrEqual(1);
    const e2 = inspectProposal(editByDesc.editProposals[0]);
    const e2TargetsUber =
      (e2.target?.selector === 'by_description' &&
        String(e2.target.query ?? '').toLowerCase().includes('uber')) ||
      e2.resolvedId === uberTxId;
    expect(e2TargetsUber).toBe(true);
    const e2Amount = e2.patch?.amountMinor ?? e2.patch?.amount_minor ?? e2.patch?.amount;
    expect(e2Amount === 500 || e2Amount === 50000).toBe(true);
    const e2Account = String(
      e2.patch?.accountId ?? e2.patch?.account_id ?? e2.patch?.account ?? '',
    );
    expect(e2Account === cash.id || /cash/i.test(e2Account)).toBe(true);

    const deleteLast = normalizeCaptureResult(
      await app.controller.captureText('delete last transaction', '2026-03-18'),
    );
    expect(deleteLast.deleteProposals.length).toBeGreaterThanOrEqual(1);
    const d1 = inspectProposal(deleteLast.deleteProposals[0]);
    expect(d1.target?.selector === 'last' || d1.resolvedId === uberTxId).toBe(true);

    const deleteByDesc = normalizeCaptureResult(
      await app.controller.captureText('remove the chai entry', '2026-03-18'),
    );
    expect(deleteByDesc.deleteProposals.length).toBeGreaterThanOrEqual(1);
    const d2 = inspectProposal(deleteByDesc.deleteProposals[0]);
    const d2TargetsChai =
      (d2.target?.selector === 'by_description' &&
        String(d2.target.query ?? '').toLowerCase().includes('chai')) ||
      d2.resolvedId === chaiTxId;
    expect(d2TargetsChai).toBe(true);
  });
});
