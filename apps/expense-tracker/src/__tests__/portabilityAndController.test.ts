import type { LLMProvider } from '@should-be-free/local-action-engine';

import { createNodeSqliteDriver, type DatabaseDriver } from '../db';
import { createAppController, sha256Hex, type AppController } from '../services';

describe('Portability (CSV/JSON) & AppController End-to-End Integration', () => {
  let driver: DatabaseDriver;
  let nowMs: number;
  let controller: AppController;

  beforeEach(async () => {
    nowMs = new Date('2026-03-18T10:00:00.000Z').getTime();
    driver = await createNodeSqliteDriver(':memory:');
    controller = createAppController({
      driver,
      nowProvider: () => new Date(nowMs),
    });
    await controller.initialize();
  });

  afterEach(async () => {
    await driver.closeAsync();
  });

  it('computes exact FIPS 180-4 SHA-256 vectors with pure TypeScript', () => {
    expect(sha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('captures, commits drafts, applies edits/deletes, and enforces 5s single-use undo window', async () => {
    const capture = await controller.captureText(
      'Paid 120 for chai and 350 for lunch via UPI',
    );
    expect(capture.tierUsed).toBe('tier2_deterministic');
    expect(capture.drafts).toHaveLength(2);
    expect(capture.drafts[0].amountMinor).toBe(12000);
    expect(capture.drafts[1].amountMinor).toBe(35000);

    const commitRes = await controller.commitDrafts(capture.drafts);
    expect(commitRes.ids).toHaveLength(2);

    // Undo within 5s succeeds, then second undo rejects
    nowMs += 4500;
    const undoRes = await controller.undoLastCommit(commitRes.undoToken);
    expect(undoRes.undone).toBe(true);
    expect(await controller.transactions.list()).toHaveLength(0);
    await expect(
      controller.undoLastCommit(commitRes.undoToken),
    ).rejects.toThrow();

    // Commit again, then expire undo window (>5000ms)
    const commitRes2 = await controller.commitDrafts([capture.drafts[0]]);
    nowMs += 6000;
    await expect(
      controller.undoLastCommit(commitRes2.undoToken),
    ).rejects.toThrow(/expired/i);

    // NL Edit & undo
    const editCapture = await controller.captureText('Change chai to 180 via Cash');
    expect(editCapture.editProposals).toHaveLength(1);
    const editApply = await controller.applyEditProposal(
      editCapture.editProposals[0],
    );
    expect(editApply.transaction.amountMinor).toBe(18000);
    expect(editApply.transaction.accountId).toBe('acc_cash');

    // Boundary float edit uses majorToMinor (1.005 -> 101, avoiding 1.005 * 100 = 100.49999999999999 -> 100)
    const boundaryEdit = await controller.applyEditProposal({
      targetTransactionId: editApply.transaction.id,
      arguments: {
        target: { selector: 'last' },
        patch: { amount: 1.005 },
      },
    });
    expect(boundaryEdit.transaction.amountMinor).toBe(101);

    // NL Delete & undo restores row
    const delCapture = await controller.captureText('Delete the last entry');
    expect(delCapture.deleteProposals).toHaveLength(1);
    const delApply = await controller.applyDeleteProposal(
      delCapture.deleteProposals[0],
    );
    expect(delApply.deletedId).toBe(editApply.transaction.id);
    expect(await controller.transactions.list()).toHaveLength(0);

    await controller.undoLastCommit(delApply.undoToken);
    expect(await controller.transactions.list()).toHaveLength(1);
  });

  it('respects aiProfile=tier2_only skipping LLM providers and cascades through LocalActionEngine otherwise', async () => {
    let tier1Calls = 0;
    const mockTier1: LLMProvider = {
      tier: 'tier1_llama_rn',
      async isAvailable() {
        return { available: true };
      },
      async generate() {
        tier1Calls += 1;
        return {
          ok: true,
          latencyMs: 12,
          rawText: JSON.stringify({
            actions: [
              {
                action: 'log_transactions',
                arguments: {
                  items: [
                    {
                      type: 'expense',
                      amount: 450,
                      description: 'Uber ride',
                      category: 'Transport & Auto',
                      account: 'UPI',
                    },
                  ],
                },
              },
            ],
          }),
        };
      },
    };

    const engineController = createAppController({
      driver,
      engineConfig: { tier1Provider: mockTier1 },
      nowProvider: () => new Date(nowMs),
    });

    // Default ai_profile is 'light' -> Tier 1 should run
    const res1 = await engineController.captureText('450 uber');
    expect(res1.tierUsed).toBe('tier1_llama_rn');
    expect(tier1Calls).toBe(1);

    // Switch to tier2_only -> Tier 1 must be skipped
    await engineController.settings.setAiProfile('tier2_only');
    const res2 = await engineController.captureText('450 uber');
    expect(res2.tierUsed).toBe('tier2_deterministic');
    expect(tier1Calls).toBe(1);
  });

  it('exports RFC-4180 CSV with formula injection protection and atomic checksummed JSON backup/restore', async () => {
    // Empty CSV still emits valid header with CRLF
    const emptyCsv = await controller.portability.exportCsv();
    expect(emptyCsv.endsWith('\r\n')).toBe(true);
    expect(emptyCsv.split('\r\n').filter(Boolean)).toHaveLength(1);

    await controller.transactions.create({
      type: 'expense',
      amountMinor: 12050,
      categoryId: 'cat_chai_snacks',
      accountId: 'acc_upi',
      description: '=SUM(A1)',
      merchant: 'Chaayos, Koramangala',
      note: 'With "cardamom"',
      rawInput: '+2+2',
      occurredDate: '2026-03-18',
    });

    await controller.transactions.create({
      type: 'expense',
      amountMinor: 5000,
      categoryId: 'cat_chai_snacks',
      accountId: 'acc_upi',
      description: '\t=CMD()',
      merchant: '\r=CMD()',
      note: '-1+1',
      rawInput: '@SUM(1,2)',
      occurredDate: '2026-03-19',
    });

    const csv = await controller.portability.exportCsv();
    expect(csv).toContain("'=SUM(A1)");
    expect(csv).toContain('"Chaayos, Koramangala"');
    expect(csv).toContain('"With ""cardamom"""');
    expect(csv).toContain("'+2+2");
    expect(csv).toContain("'\t=CMD()");
    expect(csv).toContain('"\'\r=CMD()"');
    expect(csv).toContain("'-1+1");
    expect(csv).toContain("'@SUM(1,2)");

    const backupJson = await controller.portability.exportJsonBackup();
    const validation = await controller.portability.validateBackup(backupJson);
    expect(validation.valid).toBe(true);
    expect(validation.counts?.transactions).toBe(2);

    // Tamper detection rejects modified payload without touching DB
    const tampered = JSON.parse(backupJson) as {
      data: { transactions: { amount_minor: number }[] };
    };
    tampered.data.transactions[0].amount_minor = 999999;
    const tamperVal = await controller.portability.validateBackup(
      JSON.stringify(tampered),
    );
    expect(tamperVal.valid).toBe(false);
    await expect(
      controller.portability.restoreJsonBackup(JSON.stringify(tampered)),
    ).rejects.toThrow();

    // Delete txs then restore from valid backup
    const existing = await controller.transactions.list();
    for (const tx of existing) {
      await controller.transactions.delete(tx.id);
    }
    expect(await controller.transactions.list()).toHaveLength(0);

    const restoreRes =
      await controller.portability.restoreJsonBackup(backupJson);
    expect(restoreRes.restored).toBe(true);
    expect(await controller.transactions.list()).toHaveLength(2);
  });

  it('parses capture deep links safely and builds widget snapshots', async () => {
    expect(
      controller.deepLink.parseCaptureUrl('shouldbefree://capture'),
    ).toEqual({
      valid: true,
      target: 'capture',
      route: 'capture',
      mode: 'voice',
    });
    expect(
      controller.deepLink.parseCaptureUrl('shouldbefree://capture?mode=text'),
    ).toEqual({
      valid: true,
      target: 'capture',
      route: 'capture',
      mode: 'text',
    });
    expect(
      controller.deepLink.parseCaptureUrl('shouldbefree://capture?mode=camera'),
    ).toBeNull();
    expect(
      controller.deepLink.parseCaptureUrl('https://evil.com/capture'),
    ).toBeNull();
    expect(controller.deepLink.parseCaptureUrl('not a url %ZZ')).toBeNull();

    await controller.transactions.create({
      type: 'expense',
      amountMinor: 25000,
      categoryId: 'cat_food_dining',
      accountId: 'acc_upi',
      description: 'Lunch',
      occurredDate: '2026-03-18',
    });

    const snap = await controller.widget.getWidgetSnapshot('2026-03-18');
    expect(snap.currency).toBe('INR');
    expect(snap.todaySpendMinor).toBe(25000);
    expect(snap.monthSpendMinor).toBe(25000);
    expect(snap.recentTransactions).toHaveLength(1);
    expect(snap.deepLinks.voice).toBe('shouldbefree://capture?mode=voice');
    expect(snap.deepLinks.text).toBe('shouldbefree://capture?mode=text');
  });

  it('exposes offline-safe ModelManager catalog without making network calls', async () => {
    const catalog = controller.modelManager.listCatalog();
    expect(catalog.length).toBeGreaterThanOrEqual(6);
    expect(await controller.modelManager.listInstalled()).toEqual([]);
    expect(
      await controller.modelManager.getLocalUri('qwen3.5-0.8b-q4km'),
    ).toBeNull();
  });
});
