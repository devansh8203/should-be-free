import {
  buildSchemaAwareFakeJson,
  findAccountByName,
  getBalanceForAccount,
  loadExpenseActionRegistry,
  loadLocalActionEngineModule,
  normalizeAccount,
  normalizeCaptureResult,
  normalizeLiveBalances,
  normalizeTransaction,
  validateGbnfGrammar,
} from '../helpers/contractAdapters';
import { createFakeLlmProvider, createTestApp } from '../helpers/harness';

describe('Tier 3 — 3-Tier AI Pipeline Cascade Integration with AppController', () => {
  it('T3-14: Tier 0 guardrail refusal cascades silently to GBNF-constrained Tier 1 and commits with sourceTier trace', async () => {
    const tier0 = createFakeLlmProvider({
      tier: 'tier0_apple_fm',
      available: true,
      behavior: {
        mode: 'fail',
        errorCode: 'GUARDRAIL_REFUSAL',
        errorMessage: 'Safety guardrail refusal',
        latencyMs: 120,
      },
    });
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'log_transactions',
        arguments: {
          items: [
            {
              type: 'expense',
              amount: 450,
              description: 'knife set at Ikea',
              merchant: 'Ikea',
              account: 'Credit Card',
              date: '2026-06-15',
            },
          ],
        },
        tokensPerSec: 36.2,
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
    const card = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      /credit card/i,
    );

    const cap = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 450 for knife set at Ikea via Credit Card',
        '2026-06-15',
      ),
    );
    expect(cap.tierUsed).toBe('tier1_llama_rn');
    expect(tier1.calls).toHaveLength(1);
    expect(validateGbnfGrammar(tier1.calls[0].gbnfGrammar).valid).toBe(true);
    expect(cap.trace[0]).toMatchObject({ tier: 'tier0_apple_fm', status: 'failed' });
    expect(cap.trace[1]).toMatchObject({ tier: 'tier1_llama_rn', status: 'succeeded' });

    await app.controller.commitDrafts(cap.rawDrafts);
    const txs = (await app.controller.transactions.list()).map(normalizeTransaction);
    expect(txs).toHaveLength(1);
    expect(txs[0].amountMinor).toBe(45000);
    expect(txs[0].sourceTier).toBe('tier1_llama_rn');
    expect(
      getBalanceForAccount(
        normalizeLiveBalances(await app.controller.accounts.getLiveBalances()),
        card.id,
      ),
    ).toBe(-45000);
  });

  it('T3-15: Tier 0 unavailable + Tier 1 timeout cascades cleanly to fast Tier 2 parser and commits multi-item batch', async () => {
    const tier0 = createFakeLlmProvider({
      tier: 'tier0_apple_fm',
      available: false,
      unavailableReason: 'ios_lt_26',
    });
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: { mode: 'fail', errorCode: 'TIMEOUT', latencyMs: 5000 },
    });

    const app = await createTestApp({
      storage: 'memory',
      engineConfig: {
        tier0Provider: tier0,
        tier1Provider: tier1,
        providers: [tier0, tier1],
      },
    });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );

    const cap = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 120 for chai and 350 for lunch via UPI',
        '2026-06-15',
      ),
    );
    expect(cap.tierUsed).toBe('tier2_deterministic');
    expect(cap.trace.map((t) => `${t.tier}:${t.status}`)).toEqual([
      'tier0_apple_fm:skipped',
      'tier1_llama_rn:failed',
      'tier2_deterministic:succeeded',
    ]);
    const t2Trace = cap.trace.find((t) => t.tier === 'tier2_deterministic');
    expect(t2Trace).toBeDefined();
    expect(typeof t2Trace!.latencyMs).toBe('number');
    expect(t2Trace!.latencyMs).toBeLessThan(50);

    await app.controller.commitDrafts(cap.rawDrafts);
    const txs = (await app.controller.transactions.list()).map(normalizeTransaction);
    expect(txs).toHaveLength(2);
    expect(txs.map((t) => t.amountMinor).sort((a, b) => a - b)).toEqual([
      12000, 35000,
    ]);
    expect(
      getBalanceForAccount(
        normalizeLiveBalances(await app.controller.accounts.getLiveBalances()),
        upi.id,
      ),
    ).toBe(-47000);
  });

  it('T3-16: Rule-Only AI profile bypasses available Tier 0/Tier 1 providers and aligns with DeviceProfiler & MODEL_CATALOG', async () => {
    const { recommendDeviceProfile, MODEL_CATALOG } =
      loadLocalActionEngineModule();
    const GiB = 1024 ** 3;
    expect(['tier2_only', 'light']).toContain(recommendDeviceProfile(null));
    expect(recommendDeviceProfile(2 * GiB)).toBe('tier2_only');
    expect(recommendDeviceProfile(4 * GiB)).toBe('light');
    expect(recommendDeviceProfile(6 * GiB)).toBe('smart');
    expect(MODEL_CATALOG.some((m) => m.profile === 'light')).toBe(true);
    expect(MODEL_CATALOG.some((m) => m.profile === 'smart')).toBe(true);
    expect(MODEL_CATALOG.some((m) => m.profile === 'stt')).toBe(true);

    const tier0 = createFakeLlmProvider({
      tier: 'tier0_apple_fm',
      available: true,
      behavior: { mode: 'fail', errorCode: 'should_not_run' },
    });
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: { mode: 'fail', errorCode: 'should_not_run' },
    });

    const app = await createTestApp({
      storage: 'memory',
      engineConfig: {
        tier0Provider: tier0,
        tier1Provider: tier1,
        providers: [tier0, tier1],
      },
    });
    await app.controller.settings.setAiProfile('tier2_only');

    const cap = normalizeCaptureResult(
      await app.controller.captureText('450 uber via UPI', '2026-06-15'),
    );
    expect(tier0.calls).toHaveLength(0);
    expect(tier1.calls).toHaveLength(0);
    expect(cap.tierUsed).toBe('tier2_deterministic');
    expect(cap.drafts[0].amountMinor).toBe(45000);
  });

  it('T3-17: Tier 1 fenced valid JSON succeeds while schema-invalid JSON cascades safely to Tier 2', async () => {
    const engineMod = loadLocalActionEngineModule();
    const expenseRegistry = loadExpenseActionRegistry();
    const rootSchema =
      engineMod.compileActionRegistryToRootSchema(expenseRegistry);
    const validJson = buildSchemaAwareFakeJson(
      rootSchema,
      'log_transactions',
      {
        items: [
          {
            type: 'expense',
            amount: 240,
            description: 'cold brew',
            account: 'UPI',
            date: '2026-06-15',
          },
        ],
      },
    );
    const fencedValidJson = `  \n\`\`\`json\n${validJson}\n\`\`\`\n  `;

    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'sequence',
        responses: [
          {
            mode: 'raw',
            rawText: fencedValidJson,
          },
          {
            mode: 'succeed',
            action: 'log_transactions',
            arguments: {
              items: [
                {
                  type: 'expense',
                  amount: -500,
                  description: 'bad negative',
                  date: 'not-a-date',
                },
              ],
            },
          },
          {
            mode: 'succeed',
            action: 'drop_tables',
            arguments: {},
          },
        ],
      },
    });

    const app = await createTestApp({
      storage: 'memory',
      engineConfig: { tier1Provider: tier1, providers: [tier1] },
    });

    // Case A: valid Tier 1 response
    const validCap = normalizeCaptureResult(
      await app.controller.captureText('240 cold brew via UPI', '2026-06-15'),
    );
    expect(validCap.tierUsed).toBe('tier1_llama_rn');
    expect(validCap.drafts[0].amountMinor).toBe(24000);

    // Case B1: negative amount / bad date cascades to Tier 2
    const fallbackCap1 = normalizeCaptureResult(
      await app.controller.captureText('300 lunch via UPI', '2026-06-15'),
    );
    expect(fallbackCap1.tierUsed).toBe('tier2_deterministic');
    expect(fallbackCap1.drafts[0].amountMinor).toBe(30000);

    // Case B2: unregistered action cascades to Tier 2
    const fallbackCap2 = normalizeCaptureResult(
      await app.controller.captureText('150 chai via UPI', '2026-06-15'),
    );
    expect(fallbackCap2.tierUsed).toBe('tier2_deterministic');
    expect(fallbackCap2.drafts[0].amountMinor).toBe(15000);
    expect(tier1.calls).toHaveLength(3);
  });
});
