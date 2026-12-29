import {
  expectRejectsOrFails,
  normalizeCaptureResult,
} from '../helpers/contractAdapters';
import { createTestApp } from '../helpers/harness';

describe('Tier 2 — F8: Expense NL Parser Boundary, Edge & Negative Cases', () => {
  it('T2-F08-01: returns empty drafts/proposals for empty, whitespace, punctuation, and non-financial chatter', async () => {
    const app = await createTestApp({ storage: 'memory' });
    for (const input of ['', '   ', '???', 'good morning how are you']) {
      const res = normalizeCaptureResult(
        await app.controller.captureText(input, '2026-03-18'),
      );
      expect(res.drafts).toEqual([]);
      expect(res.editProposals).toEqual([]);
      expect(res.deleteProposals).toEqual([]);
    }
  });

  it('T2-F08-02: rejects zero and negative amounts without emitting non-positive drafts', async () => {
    const app = await createTestApp({ storage: 'memory' });
    for (const input of [
      'paid 0 for coffee',
      'spent -200 on lunch',
      'Rs 0.00 test',
    ]) {
      const res = normalizeCaptureResult(
        await app.controller.captureText(input, '2026-03-18'),
      );
      expect(res.drafts.filter((d) => d.amountMinor <= 0)).toEqual([]);
      expect(res.drafts).toEqual([]);
    }
  });

  it('T2-F08-03: rejects same-account transfers so they cannot be committed as valid transfers', async () => {
    const app = await createTestApp({ storage: 'memory' });
    for (const input of [
      'transfer 500 from UPI to UPI',
      'moved 1000 from cash to cash',
    ]) {
      const res = normalizeCaptureResult(
        await app.controller.captureText(input, '2026-03-18'),
      );
      if (res.rawDrafts.length > 0) {
        await expectRejectsOrFails(() =>
          app.controller.commitDrafts(res.rawDrafts),
        );
      } else {
        expect(res.drafts).toEqual([]);
      }
    }
    expect(await app.controller.transactions.list()).toHaveLength(0);
  });

  it('T2-F08-04: handles invalid calendar dates safely without emitting impossible dates like 2026-02-31', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const isoDateRe = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
    const cases = [
      { input: '31/02 500 snacks', expectedMinor: 50000, impossibleDate: '2026-02-31' },
      { input: '99/99 200 tea', expectedMinor: 20000, impossibleDate: '2026-99-99' },
    ];

    for (const tc of cases) {
      const res = normalizeCaptureResult(
        await app.controller.captureText(tc.input, '2026-03-18'),
      );
      expect(res.tierUsed).toBe('tier2_deterministic');
      expect(Array.isArray(res.drafts)).toBe(true);
      expect(res.drafts.length).toBeLessThanOrEqual(1);
      const serialized = JSON.stringify(res.raw);
      expect(serialized).not.toContain(tc.impossibleDate);
      expect(serialized).not.toContain('2026-02-31');

      for (const draft of res.drafts) {
        expect(draft.amountMinor).toBe(tc.expectedMinor);
        expect(typeof draft.occurredDate).toBe('string');
        expect(draft.occurredDate).toMatch(isoDateRe);
        expect(draft.occurredDate).not.toBe('2026-02-31');
        const parsed = new Date(`${draft.occurredDate}T00:00:00.000Z`);
        expect(Number.isNaN(parsed.getTime())).toBe(false);
        expect(parsed.toISOString().slice(0, 10)).toBe(draft.occurredDate);
      }
    }
  });

  it('T2-F08-05: distinguishes monetary amounts from merchant/quantity/address numbers', async () => {
    const app = await createTestApp({ storage: 'memory' });

    const r1 = normalizeCaptureResult(
      await app.controller.captureText('paid 240 at 7-Eleven', '2026-03-18'),
    );
    expect(r1.drafts[0]?.amountMinor).toBe(24000);

    const r2 = normalizeCaptureResult(
      await app.controller.captureText('bought 2 coffees for 300', '2026-03-18'),
    );
    expect(r2.drafts[0]?.amountMinor).toBe(30000);

    const r3 = normalizeCaptureResult(
      await app.controller.captureText('Sector 18 metro 60', '2026-03-18'),
    );
    expect(r3.drafts[0]?.amountMinor).toBe(6000);
  });

  it('T2-F08-06: handles noisy formatting, malformed numbers, and 1,000-char ReDoS stress input within Tier 2 latency bounds', async () => {
    const app = await createTestApp({ storage: 'memory' });
    await app.controller.settings.setAiProfile('tier2_only');

    // Warm up regex tables
    await app.controller.captureText('100 tea', '2026-03-18');

    const noisyStart = performance.now();
    const noisy = normalizeCaptureResult(
      await app.controller.captureText(
        '  PAID   Rs.  1,234.50   FOR  ZOMATO  ',
        '2026-03-18',
      ),
    );
    const noisyElapsed = performance.now() - noisyStart;
    expect(noisy.tierUsed).toBe('tier2_deterministic');
    expect(noisy.drafts).toHaveLength(1);
    expect(noisy.drafts[0].amountMinor).toBe(123450);
    const noisyTrace = noisy.trace.find((t) => t.tier === 'tier2_deterministic');
    expect(noisyTrace).toBeDefined();
    expect(noisyTrace!.latencyMs).toBeLessThan(10);
    expect(noisyElapsed).toBeLessThan(50);

    const malformed = normalizeCaptureResult(
      await app.controller.captureText('Rs ..50 tea', '2026-03-18'),
    );
    expect(malformed.tierUsed).toBe('tier2_deterministic');
    for (const d of malformed.drafts) {
      expect(Number.isFinite(d.amountMinor)).toBe(true);
      expect(d.amountMinor).toBeGreaterThan(0);
    }

    const stressInput = `${'paid 100 and '.repeat(75)}for chai via UPI`;
    expect(stressInput.length).toBeGreaterThanOrEqual(950);
    const start = performance.now();
    const stressRes = normalizeCaptureResult(
      await app.controller.captureText(stressInput, '2026-03-18'),
    );
    const elapsed = performance.now() - start;
    const stressTrace = stressRes.trace.find(
      (t) => t.tier === 'tier2_deterministic',
    );
    expect(stressTrace).toBeDefined();
    expect(stressTrace!.latencyMs).toBeLessThan(25);
    expect(elapsed).toBeLessThan(100);
    for (const d of stressRes.drafts) {
      expect(Number.isFinite(d.amountMinor)).toBe(true);
    }
  });
});
