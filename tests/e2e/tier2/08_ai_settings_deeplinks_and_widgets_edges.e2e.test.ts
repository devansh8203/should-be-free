import {
  buildTransactionInput,
  expectRejectsOrFails,
  findAccountByName,
  findCategoryByName,
  loadLocalActionEngineModule,
  normalizeAccount,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeDeepLink,
  normalizeSettings,
  normalizeWidgetSnapshot,
} from '../helpers/contractAdapters';
import {
  createFakeLlmProvider,
  createTestApp,
  withOfflineNetworkGuard,
} from '../helpers/harness';

describe('Tier 2 — F17: AI Settings, Model Manager & Sandbox Edge & Negative Cases', () => {
  it('T2-F17-01: rejects invalid AI profile and invalid theme while keeping prior settings unchanged', async () => {
    const app = await createTestApp({ storage: 'memory' });
    await app.controller.settings.setAiProfile('light');
    await app.controller.settings.setTheme('dark');

    await expectRejectsOrFails(() =>
      app.controller.settings.setAiProfile('cloud_gpt4'),
    );
    await expectRejectsOrFails(() =>
      app.controller.settings.setTheme('ultraviolet'),
    );

    const after = normalizeSettings(await app.controller.settings.getAll());
    expect(after.aiProfile).toBe('light');
    expect(after.theme).toBe('dark');
  });

  it('T2-F17-02: smart profile without local GGUF weights silently degrades to Tier 2 without blocking capture', async () => {
    const missingTier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: false,
      unavailableReason: 'weights_not_downloaded',
    });
    const app = await createTestApp({
      storage: 'memory',
      engineConfig: { tier1Provider: missingTier1, providers: [missingTier1] },
    });

    await app.controller.settings.setAiProfile('smart');
    const res = normalizeCaptureResult(
      await app.controller.captureText('250 auto', '2026-03-18'),
    );
    expect(res.tierUsed).toBe('tier2_deterministic');
    expect(res.drafts).toHaveLength(1);
    expect(res.drafts[0].amountMinor).toBe(25000);
  });

  it('T2-F17-03: running 10 Sandbox captureText() calls (expenses, income, transfers, edits, deletes) causes zero DB mutation', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const upi = findAccountByName(
      (await app.controller.accounts.list()).map(normalizeAccount),
      'UPI',
    );
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 10000,
        description: 'Seed 1',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-15',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 20000,
        description: 'Seed 2',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-16',
      }),
    );

    const sandboxPrompts = [
      '450 uber',
      'Paid 120 for chai and 350 for lunch via UPI',
      'Received 1.2 lakh salary in bank',
      'Transferred 5000 from Bank to UPI',
      'withdrew 2000 from ATM',
      'change last expense to 999',
      'delete last transaction',
      'paid $20 for hosting',
      '1.5k shoes yesterday',
      'got 500 cashback',
    ];
    for (const prompt of sandboxPrompts) {
      await app.controller.captureText(prompt, '2026-03-18');
    }

    const txsAfter = await app.controller.transactions.list();
    expect(txsAfter).toHaveLength(2);
  });

  it('T2-F17-04: corrupt Tier 1 model artifact degrades safely to Tier 2 and MODEL_CATALOG enforces negative integrity invariants', async () => {
    const { MODEL_CATALOG } = loadLocalActionEngineModule();
    expect(MODEL_CATALOG.length).toBeGreaterThanOrEqual(8);

    const ids = new Set<string>();
    const filenames = new Set<string>();
    const lightMinRams: number[] = [];
    const smartMinRams: number[] = [];

    for (const entry of MODEL_CATALOG) {
      expect(ids.has(entry.id)).toBe(false);
      expect(filenames.has(entry.filename)).toBe(false);
      ids.add(entry.id);
      filenames.add(entry.filename);

      // Strictly HTTPS HuggingFace URLs ending with the declared filename, zero whitespace
      expect(entry.downloadUrl).toMatch(/^https:\/\/huggingface\.co\/\S+$/);
      expect(entry.downloadUrl.endsWith(entry.filename)).toBe(true);
      expect(entry.sizeBytes).toBeGreaterThan(10_000_000);
      expect(entry.minRamBytes).toBeGreaterThan(0);

      if (entry.kind === 'llm_gguf') {
        expect(entry.filename.endsWith('.gguf')).toBe(true);
        expect(['light', 'smart']).toContain(entry.profile);
        if (entry.profile === 'light') lightMinRams.push(entry.minRamBytes);
        if (entry.profile === 'smart') smartMinRams.push(entry.minRamBytes);
      } else {
        expect(entry.kind).toBe('whisper_ggml');
        expect(entry.filename.endsWith('.bin')).toBe(true);
        expect(entry.profile).toBe('stt');
      }

      expect(
        entry.sha256 === undefined || /^[a-f0-9]{64}$/i.test(entry.sha256),
      ).toBe(true);
    }

    expect(lightMinRams.length).toBeGreaterThanOrEqual(1);
    expect(smartMinRams.length).toBeGreaterThanOrEqual(1);
    expect(Math.max(...lightMinRams)).toBeLessThanOrEqual(
      Math.min(...smartMinRams),
    );

    // Corrupt Tier 1 artifact (error response and runtime throw) must degrade cleanly to Tier 2 without ledger mutation
    const corruptTier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'fail',
        errorCode: 'corrupt_model',
        errorMessage: 'Invalid GGUF magic header',
      },
    });
    const app = await createTestApp({
      storage: 'memory',
      engineConfig: { tier1Provider: corruptTier1, providers: [corruptTier1] },
    });
    await app.controller.settings.setAiProfile('light');

    const resFail = normalizeCaptureResult(
      await app.controller.captureText('320 coffee via UPI', '2026-03-18'),
    );
    expect(resFail.tierUsed).toBe('tier2_deterministic');
    expect(corruptTier1.calls).toHaveLength(1);
    expect(
      resFail.trace.some(
        (t) => t.tier === 'tier1_llama_rn' && t.status === 'failed',
      ),
    ).toBe(true);
    expect(resFail.drafts).toHaveLength(1);
    expect(resFail.drafts[0].amountMinor).toBe(32000);

    corruptTier1.setBehavior({
      mode: 'throw',
      error: new Error('Truncated GGUF artifact: invalid magic bytes'),
    });
    const resThrow = normalizeCaptureResult(
      await app.controller.captureText('320 coffee via UPI', '2026-03-18'),
    );
    expect(resThrow.tierUsed).toBe('tier2_deterministic');
    expect(corruptTier1.calls).toHaveLength(2);
    expect(resThrow.drafts).toHaveLength(1);
    expect(resThrow.drafts[0].amountMinor).toBe(32000);
    expect(await app.controller.transactions.list()).toHaveLength(0);
  });

  it('T2-F17-05: Settings mutations and Sandbox parsing trigger zero outbound network requests', async () => {
    await withOfflineNetworkGuard(async (spy) => {
      const app = await createTestApp({ storage: 'memory' });
      await app.controller.settings.setAiProfile('light');
      await app.controller.settings.setWhisperEnabled(true);
      await app.controller.settings.setTheme('dark');
      await app.controller.captureText('Paid 180 for filter coffee via UPI', '2026-03-18');
      spy.assertZeroNetworkCalls();
    });
  });
});

describe('Tier 2 — F18: Quick-Capture Deep Links & Widget Edge & Negative Cases', () => {
  it('T2-F18-01: rejects foreign and malicious URL schemes cleanly', async () => {
    const app = await createTestApp({ storage: 'memory' });
    for (const url of [
      'https://evil.com/capture?mode=voice',
      'javascript:alert(1)',
      'otherapp://capture?mode=text',
    ]) {
      const parsed = normalizeDeepLink(
        app.controller.deepLink.parseCaptureUrl(url),
      );
      expect(parsed.valid).toBe(false);
    }
  });

  it('T2-F18-02: handles unsupported or empty mode query parameters deterministically without propagating arbitrary values', async () => {
    const app = await createTestApp({ storage: 'memory' });
    for (const url of [
      'shouldbefree://capture?mode=camera',
      'shouldbefree://capture?mode=',
    ]) {
      const parsed = normalizeDeepLink(
        app.controller.deepLink.parseCaptureUrl(url),
      );
      expect(
        !parsed.valid || parsed.mode === 'voice' || parsed.mode === 'text',
      ).toBe(true);
      expect(parsed.mode).not.toBe('camera');
      expect(parsed.mode).not.toBe('');
    }
  });

  it('T2-F18-03: defaults capture mode cleanly when query string is omitted (shouldbefree://capture)', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const parsed = normalizeDeepLink(
      app.controller.deepLink.parseCaptureUrl('shouldbefree://capture'),
    );
    expect(parsed.valid).toBe(true);
    expect(['voice', 'text']).toContain(parsed.mode);
  });

  it('T2-F18-04: handles empty, malformed, unknown-route, and invalid percent-encoding URLs without throwing', async () => {
    const app = await createTestApp({ storage: 'memory' });
    for (const bad of [
      '',
      'not a url',
      'shouldbefree://unknown-route',
      'shouldbefree://capture?mode=%ZZ',
    ]) {
      let raw: unknown;
      expect(() => {
        raw = app.controller.deepLink.parseCaptureUrl(bad);
      }).not.toThrow();
      const parsed = normalizeDeepLink(raw);
      if (bad !== 'shouldbefree://capture?mode=%ZZ') {
        expect(parsed.valid).toBe(false);
      } else {
        expect(
          !parsed.valid || parsed.mode === 'voice' || parsed.mode === 'text',
        ).toBe(true);
        expect(parsed.mode).not.toBe('%ZZ');
      }
    }
  });

  it('T2-F18-05: widget.getWidgetSnapshot returns zeroed, NaN-free payload with valid deep links on empty DB', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const snap = normalizeWidgetSnapshot(
      await app.controller.widget.getWidgetSnapshot('2026-03-18'),
    );
    expect(snap.todaySpendMinor).toBe(0);
    expect(snap.monthSpendMinor).toBe(0);
    expect(snap.currency).toBe('INR');
    expect(snap.recentTransactions).toEqual([]);
    expect(snap.deepLinks.voice).toContain('shouldbefree://capture');
    expect(snap.deepLinks.text).toContain('shouldbefree://capture');
  });
});
