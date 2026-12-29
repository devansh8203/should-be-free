import {
  normalizeCaptureResult,
  normalizeCommitResult,
  normalizeDeepLink,
  normalizeWidgetSnapshot,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 3 — Deep-Link Quick Capture × NL Mutations & Undo × Widget Snapshot', () => {
  it('T3-23: deep-link capture URLs (voice|text) trigger capture/commit and immediately refresh widget snapshot', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-06-15T06:00:00.000Z',
    });

    const voiceLink = normalizeDeepLink(
      app.controller.deepLink.parseCaptureUrl(
        'shouldbefree://capture?mode=voice',
      ),
    );
    expect(voiceLink.valid).toBe(true);
    expect(voiceLink.mode).toBe('voice');

    const textLink = normalizeDeepLink(
      app.controller.deepLink.parseCaptureUrl(
        'shouldbefree://capture?mode=text',
      ),
    );
    expect(textLink.valid).toBe(true);
    expect(textLink.mode).toBe('text');

    const before = normalizeWidgetSnapshot(
      await app.controller.widget.getWidgetSnapshot('2026-06-15'),
    );
    expect(before.todaySpendMinor).toBe(0);
    expect(before.recentTransactions).toEqual([]);

    const cap = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 180 for coffee via UPI',
        '2026-06-15',
      ),
    );
    await app.controller.commitDrafts(cap.rawDrafts);

    const after = normalizeWidgetSnapshot(
      await app.controller.widget.getWidgetSnapshot('2026-06-15'),
    );
    expect(after.todaySpendMinor).toBe(18000);
    expect(after.monthSpendMinor).toBe(18000);
    expect(after.recentTransactions.length).toBeGreaterThanOrEqual(1);
    expect(after.recentTransactions[0].amountMinor).toBe(18000);
  });

  it('T3-24: malformed deep links are safe and NL edit, delete, and 5s Undo propagate live to Widget snapshot', async () => {
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-06-15T06:00:00.000Z',
    });

    for (const badUrl of [
      'shouldbefree://capture?mode=invalid',
      'https://evil.example/capture',
      'shouldbefree://unknown',
    ]) {
      let raw: unknown;
      expect(() => {
        raw = app.controller.deepLink.parseCaptureUrl(badUrl);
      }).not.toThrow();
      const parsed = normalizeDeepLink(raw);
      if (badUrl !== 'shouldbefree://capture?mode=invalid') {
        expect(parsed.valid).toBe(false);
      } else {
        expect(
          parsed.valid === false ||
            parsed.mode === 'voice' ||
            parsed.mode === 'text',
        ).toBe(true);
      }
    }

    const cap = normalizeCaptureResult(
      await app.controller.captureText('Paid 500 for dinner via UPI', '2026-06-15'),
    );
    await app.controller.commitDrafts(cap.rawDrafts);
    expect(
      normalizeWidgetSnapshot(
        await app.controller.widget.getWidgetSnapshot('2026-06-15'),
      ).todaySpendMinor,
    ).toBe(50000);

    const editCap = normalizeCaptureResult(
      await app.controller.captureText('change last to 750', '2026-06-15'),
    );
    await app.controller.applyEditProposal(editCap.rawEditProposals[0]);
    expect(
      normalizeWidgetSnapshot(
        await app.controller.widget.getWidgetSnapshot('2026-06-15'),
      ).todaySpendMinor,
    ).toBe(75000);

    const delCap = normalizeCaptureResult(
      await app.controller.captureText('delete last', '2026-06-15'),
    );
    const delApplied = normalizeCommitResult(
      await app.controller.applyDeleteProposal(delCap.rawDeleteProposals[0]),
    );
    expect(typeof delApplied.undoToken).toBe('string');
    expect((delApplied.undoToken ?? '').length).toBeGreaterThan(0);
    expect(
      normalizeWidgetSnapshot(
        await app.controller.widget.getWidgetSnapshot('2026-06-15'),
      ).todaySpendMinor,
    ).toBe(0);

    app.clock.advanceMs(2000);
    await app.controller.undoLastCommit(delApplied.undoToken!);
    expect(
      normalizeWidgetSnapshot(
        await app.controller.widget.getWidgetSnapshot('2026-06-15'),
      ).todaySpendMinor,
    ).toBe(75000);
  });
});
