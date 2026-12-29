import {
  assertAccountingInvariants,
  createTestSpeechCoordinator,
  normalizeCaptureResult,
  normalizeMonthlyAnalytics,
  normalizeTransaction,
} from '../helpers/contractAdapters';
import {
  createFakeLlmProvider,
  createFakeSpeechAdapter,
  createTestApp,
  withOfflineNetworkGuard,
} from '../helpers/harness';

describe('Tier 4 — Scenario S4-04: Hybrid AI & Speech Fallback Lifecycle Across a Full Offline Day', () => {
  it('S4-04: exercises OS STT -> Whisper fallback and Tier 0 -> Tier 1 -> Tier 2 -> Rule-Only cascade with 0 network calls', async () => {
    await withOfflineNetworkGuard(async (spy) => {
      const osStt = createFakeSpeechAdapter({
        kind: 'expo_speech_recognition',
        available: true,
        transcripts: [
          'Paid 160 for filter coffee via UPI',
          'Paid 1200 for chef knife and cocktail shot glasses via Credit Card',
        ],
      });
      const whisper = createFakeSpeechAdapter({
        kind: 'whisper_rn',
        available: true,
        transcript: 'Paid 350 for auto and 150 for metro via cash',
      });
      const speech = createTestSpeechCoordinator([osStt, whisper]);

      const tier0 = createFakeLlmProvider({
        tier: 'tier0_apple_fm',
        available: true,
        behavior: {
          mode: 'sequence',
          responses: [
            {
              mode: 'succeed',
              action: 'log_transactions',
              arguments: {
                items: [
                  {
                    type: 'expense',
                    amount: 160,
                    description: 'filter coffee',
                    account: 'UPI',
                    date: '2026-06-15',
                  },
                ],
              },
            },
            {
              mode: 'fail',
              errorCode: 'GUARDRAIL_REFUSAL',
              errorMessage: 'Apple FM guardrail misfire',
            },
          ],
        },
      });
      const tier1 = createFakeLlmProvider({
        tier: 'tier1_llama_rn',
        available: true,
        behavior: {
          mode: 'sequence',
          responses: [
            {
              mode: 'succeed',
              action: 'log_transactions',
              arguments: {
                items: [
                  {
                    type: 'expense',
                    amount: 1200,
                    description: 'chef knife and cocktail shot glasses',
                    account: 'Credit Card',
                    date: '2026-06-15',
                  },
                ],
              },
              tokensPerSec: 33.4,
            },
            {
              mode: 'fail',
              errorCode: 'TIMEOUT',
              errorMessage: 'Tier 1 timeout',
            },
          ],
        },
      });

      const app = await createTestApp({
        storage: 'memory',
        now: '2026-06-15T06:00:00.000Z',
        engineConfig: {
          tier0Provider: tier0,
          tier1Provider: tier1,
          providers: [tier0, tier1],
        },
      });

      // 1. Morning: OS STT -> Tier 0 Apple FM succeeds
      await speech.start({ locale: 'en-IN', preferOffline: true });
      const s1 = await speech.stop();
      expect(s1.provider).toBe('expo_speech_recognition');
      const cap1 = normalizeCaptureResult(
        await app.controller.captureText(s1.transcript, '2026-06-15'),
      );
      expect(cap1.tierUsed).toBe('tier0_apple_fm');
      await app.controller.commitDrafts(cap1.rawDrafts);

      // 2. Noon: OS STT -> Tier 0 guardrail refusal -> Tier 1 LlamaRn succeeds
      await speech.start({ locale: 'en-IN', preferOffline: true });
      const s2 = await speech.stop();
      const cap2 = normalizeCaptureResult(
        await app.controller.captureText(s2.transcript, '2026-06-15'),
      );
      expect(cap2.tierUsed).toBe('tier1_llama_rn');
      expect(cap2.trace[0]).toMatchObject({ tier: 'tier0_apple_fm', status: 'failed' });
      expect(cap2.trace[1]).toMatchObject({ tier: 'tier1_llama_rn', status: 'succeeded' });
      await app.controller.commitDrafts(cap2.rawDrafts);

      // 3. Commute: OS STT unavailable -> Whisper -> Tier 0 unavailable & Tier 1 timeout -> Tier 2 succeeds
      osStt.setAvailable(false);
      tier0.setAvailable(false, 'unavailable');
      await speech.start({ locale: 'en-IN', preferOffline: true });
      const s3 = await speech.stop();
      expect(s3.provider).toBe('whisper_rn');
      const cap3 = normalizeCaptureResult(
        await app.controller.captureText(s3.transcript, '2026-06-15'),
      );
      expect(cap3.tierUsed).toBe('tier2_deterministic');
      expect(cap3.drafts).toHaveLength(2);
      await app.controller.commitDrafts(cap3.rawDrafts);

      // 4. Night: Low-battery Rule-Only mode -> skips LLM tiers completely
      const tier1CallsBeforeNight = tier1.calls.length;
      await app.controller.settings.setAiProfile('tier2_only');
      const cap4 = normalizeCaptureResult(
        await app.controller.captureText(
          'Paid 400 for biryani via UPI',
          '2026-06-15',
        ),
      );
      expect(cap4.tierUsed).toBe('tier2_deterministic');
      expect(tier1.calls.length).toBe(tier1CallsBeforeNight);
      await app.controller.commitDrafts(cap4.rawDrafts);

      // Invariants
      const txs = (await app.controller.transactions.list()).map(
        normalizeTransaction,
      );
      expect(txs).toHaveLength(5);
      const analytics = normalizeMonthlyAnalytics(
        await app.controller.budgets.getMonthlyAnalytics('2026-06'),
      );
      expect(analytics.expenseMinor).toBe(16000 + 120000 + 35000 + 15000 + 40000);
      await assertAccountingInvariants(app.controller, '2026-06');
      spy.assertZeroNetworkCalls();
    });
  });
});
