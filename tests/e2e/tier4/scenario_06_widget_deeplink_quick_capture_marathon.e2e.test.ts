import {
  assertAccountingInvariants,
  buildBudgetInput,
  createTestSpeechCoordinator,
  normalizeCaptureResult,
  normalizeCommitResult,
  normalizeDeepLink,
  normalizeWidgetSnapshot,
} from '../helpers/contractAdapters';
import {
  createFakeSpeechAdapter,
  createTestApp,
} from '../helpers/harness';

describe('Tier 4 — Scenario S4-06: Widget & Deep-Link Quick-Capture Marathon', () => {
  it('S4-06: runs a full day of voice/text deep-link quick captures with chip tweaks, NL edit/delete/undo, and live widget snapshots', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-06-18T05:00:00.000Z',
    });
    await app.controller.budgets.setBudget(
      buildBudgetInput({
        categoryId: null,
        yearMonth: '2026-06',
        limitMinor: 3000000,
      }),
    );

    // 1. Initial empty widget snapshot
    const s0 = normalizeWidgetSnapshot(
      await app.controller.widget.getWidgetSnapshot('2026-06-18'),
    );
    expect(s0.todaySpendMinor).toBe(0);
    expect(s0.monthSpendMinor).toBe(0);
    expect(s0.recentTransactions).toEqual([]);

    // 2. Voice deep link -> speech capture -> commit
    const link1 = normalizeDeepLink(
      app.controller.deepLink.parseCaptureUrl('shouldbefree://capture?mode=voice'),
    );
    expect(link1.valid).toBe(true);
    expect(link1.mode).toBe('voice');

    const speech = createTestSpeechCoordinator([
      createFakeSpeechAdapter({
        kind: 'expo_speech_recognition',
        available: true,
        transcript: 'Paid 95 for chai and bun maska via UPI',
      }),
    ]);
    await speech.start({ locale: 'en-IN', preferOffline: true });
    const voiceRes = await speech.stop();
    const cap1 = normalizeCaptureResult(
      await app.controller.captureText(voiceRes.transcript, '2026-06-18'),
    );
    await app.controller.commitDrafts(cap1.rawDrafts);

    const s1 = normalizeWidgetSnapshot(
      await app.controller.widget.getWidgetSnapshot('2026-06-18'),
    );
    expect(s1.todaySpendMinor).toBe(9500);
    expect(s1.recentTransactions.length).toBeGreaterThanOrEqual(1);

    // 3. Text deep link -> multi-item capture + chip tweak (650 -> 700) -> commit
    const link2 = normalizeDeepLink(
      app.controller.deepLink.parseCaptureUrl('shouldbefree://capture?mode=text'),
    );
    expect(link2.valid).toBe(true);
    expect(link2.mode).toBe('text');

    const cap2 = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 650 for lunch and 220 for uber via Credit Card',
        '2026-06-18',
      ),
    );
    expect(cap2.rawDrafts).toHaveLength(2);
    const tweakedDrafts = cap2.rawDrafts.map((d, idx) =>
      idx === 0 ? { ...d, amountMinor: 70000 } : d,
    );
    await app.controller.commitDrafts(tweakedDrafts);

    const s2 = normalizeWidgetSnapshot(
      await app.controller.widget.getWidgetSnapshot('2026-06-18'),
    );
    expect(s2.todaySpendMinor).toBe(101500);

    // 4. Malformed deep link must be handled safely without altering snapshot
    expect(() =>
      app.controller.deepLink.parseCaptureUrl(
        'shouldbefree://capture?mode=telepathy',
      ),
    ).not.toThrow();
    expect(
      normalizeWidgetSnapshot(
        await app.controller.widget.getWidgetSnapshot('2026-06-18'),
      ).todaySpendMinor,
    ).toBe(101500);

    // 5. Quick-capture NL edit (uber 220 -> 250)
    const editCap = normalizeCaptureResult(
      await app.controller.captureText('change uber to 250', '2026-06-18'),
    );
    await app.controller.applyEditProposal(editCap.rawEditProposals[0]);
    expect(
      normalizeWidgetSnapshot(
        await app.controller.widget.getWidgetSnapshot('2026-06-18'),
      ).todaySpendMinor,
    ).toBe(104500);

    // 6. Quick-capture NL delete + 5s Undo
    const delCap = normalizeCaptureResult(
      await app.controller.captureText('delete last', '2026-06-18'),
    );
    const delApplied = normalizeCommitResult(
      await app.controller.applyDeleteProposal(delCap.rawDeleteProposals[0]),
    );
    expect(typeof delApplied.undoToken).toBe('string');
    expect((delApplied.undoToken ?? '').length).toBeGreaterThan(0);
    expect(
      normalizeWidgetSnapshot(
        await app.controller.widget.getWidgetSnapshot('2026-06-18'),
      ).todaySpendMinor,
    ).toBeLessThan(104500);

    app.clock.advanceMs(2500);
    await app.controller.undoLastCommit(delApplied.undoToken!);
    expect(
      normalizeWidgetSnapshot(
        await app.controller.widget.getWidgetSnapshot('2026-06-18'),
      ).todaySpendMinor,
    ).toBe(104500);

    await assertAccountingInvariants(app.controller, '2026-06');
  });
});
