import {
  buildTransactionInput,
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
  checkContractedAppRoutesAndComponents,
  checkExpoAndBuildConfig,
} from '../helpers/fsChecks';
import { createFakeLlmProvider, createTestApp } from '../helpers/harness';

describe('Tier 1 — F17: AI & Voice Settings, Model Manager & Live Test Parser Sandbox', () => {
  it('T1-F17-01: persists AI profile switching and forces Tier 2 execution when set to tier2_only', async () => {
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'log_transactions',
        arguments: {
          items: [{ type: 'expense', amount: 999, description: 'from_llm' }],
        },
      },
    });
    const app = await createTestApp({
      storage: 'memory',
      engineConfig: { tier1Provider: tier1, providers: [tier1] },
    });

    await app.controller.settings.setAiProfile('light');
    expect(normalizeSettings(await app.controller.settings.getAll()).aiProfile).toBe('light');

    await app.controller.settings.setAiProfile('smart');
    expect(normalizeSettings(await app.controller.settings.getAll()).aiProfile).toBe('smart');

    await app.controller.settings.setAiProfile('tier2_only');
    const afterRule = normalizeSettings(await app.controller.settings.getAll());
    expect(afterRule.aiProfile).toBe('tier2_only');

    const res = normalizeCaptureResult(
      await app.controller.captureText('450 uber via UPI', '2026-03-18'),
    );
    expect(res.tierUsed).toBe('tier2_deterministic');
    expect(tier1.calls).toHaveLength(0);
  });

  it('T1-F17-02: Whisper offline fallback toggle persists across file-backed DB reopen', async () => {
    const app = await createTestApp({ storage: 'temp-file' });
    await app.controller.settings.setWhisperEnabled(true);
    expect(normalizeSettings(await app.controller.settings.getAll()).whisperEnabled).toBe(true);

    const reopened1 = await app.reopen();
    expect(
      normalizeSettings(await reopened1.controller.settings.getAll()).whisperEnabled,
    ).toBe(true);

    await reopened1.controller.settings.setWhisperEnabled(false);
    const reopened2 = await reopened1.reopen();
    expect(
      normalizeSettings(await reopened2.controller.settings.getAll()).whisperEnabled,
    ).toBe(false);
  });

  it('T1-F17-03: theme preference persists across dark, light, and system modes', async () => {
    const app = await createTestApp({ storage: 'memory' });
    for (const theme of ['dark', 'light', 'system']) {
      await app.controller.settings.setTheme(theme);
      expect(normalizeSettings(await app.controller.settings.getAll()).theme).toBe(
        theme,
      );
    }
  });

  it('T1-F17-04: Live Test Parser Sandbox returns drafts, tierUsed, latency, and trace with zero ledger mutation', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const res = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 120 for chai and 350 for lunch via UPI',
        '2026-03-18',
      ),
    );

    expect(res.drafts).toHaveLength(2);
    expect(res.tierUsed).toBe('tier2_deterministic');
    expect(res.totalLatencyMs).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(res.trace)).toBe(true);
    expect(res.trace.length).toBeGreaterThanOrEqual(1);
    expect(await app.controller.transactions.list()).toHaveLength(0);
  });

  it('T1-F17-05: all Settings routes exist and MODEL_CATALOG exposes Model Manager metadata', () => {
    const { missingRoutes } = checkContractedAppRoutesAndComponents();
    const expectedSettingsRoutes = [
      'apps/expense-tracker/app/(tabs)/settings.tsx',
      'apps/expense-tracker/app/settings/accounts.tsx',
      'apps/expense-tracker/app/settings/categories.tsx',
      'apps/expense-tracker/app/settings/recurring.tsx',
      'apps/expense-tracker/app/settings/ai.tsx',
      'apps/expense-tracker/app/settings/widgets.tsx',
      'apps/expense-tracker/app/settings/preferences.tsx',
      'apps/expense-tracker/app/settings/backup.tsx',
    ];
    for (const route of expectedSettingsRoutes) {
      expect(missingRoutes).not.toContain(route);
    }

    const { MODEL_CATALOG } = loadLocalActionEngineModule();
    expect(MODEL_CATALOG.length).toBeGreaterThanOrEqual(8);
    for (const entry of MODEL_CATALOG) {
      expect(entry.id.length).toBeGreaterThan(0);
      expect(entry.displayName.length).toBeGreaterThan(0);
      expect(entry.sizeBytes).toBeGreaterThan(0);
      expect(entry.minRamBytes).toBeGreaterThan(0);
      expect(entry.downloadUrl).toMatch(/^https:\/\//);
    }
  });
});

describe('Tier 1 — F18: Quick-Capture Deep Links, Shortcuts & Widget Support', () => {
  it('T1-F18-01: parses shouldbefree://capture?mode=voice deep link accurately', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const parsed = normalizeDeepLink(
      app.controller.deepLink.parseCaptureUrl(
        'shouldbefree://capture?mode=voice',
      ),
    );
    expect(parsed.valid).toBe(true);
    expect(parsed.mode).toBe('voice');
  });

  it('T1-F18-02: parses shouldbefree://capture?mode=text deep link accurately', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const parsed = normalizeDeepLink(
      app.controller.deepLink.parseCaptureUrl(
        'shouldbefree://capture?mode=text',
      ),
    );
    expect(parsed.valid).toBe(true);
    expect(parsed.mode).toBe('text');
  });

  it('T1-F18-03: widget.getWidgetSnapshot returns today/month spend, currency, recent items, and deep-link URLs', async () => {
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
        amountMinor: 25000,
        description: 'Earlier meal',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-10',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 15000,
        description: 'Today coffee',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-18',
      }),
    );

    const snapshot = normalizeWidgetSnapshot(
      await app.controller.widget.getWidgetSnapshot('2026-03-18'),
    );
    expect(snapshot.todaySpendMinor).toBe(15000);
    expect(snapshot.monthSpendMinor).toBe(40000);
    expect(snapshot.currency).toBe('INR');
    expect(snapshot.recentTransactions.length).toBeGreaterThanOrEqual(2);
    expect(snapshot.deepLinks.voice).toContain('shouldbefree://capture');
    expect(snapshot.deepLinks.text).toContain('shouldbefree://capture');
  });

  it('T1-F18-04: widget snapshot updates reactively for today vs earlier month expenses and excludes transfers', async () => {
    const app = await createTestApp({ storage: 'memory' });
    const accounts = (await app.controller.accounts.list()).map(normalizeAccount);
    const bank = findAccountByName(accounts, /bank/i);
    const upi = findAccountByName(accounts, 'UPI');
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 35000,
        description: 'Today lunch',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-18',
      }),
    );
    const snap1 = normalizeWidgetSnapshot(
      await app.controller.widget.getWidgetSnapshot('2026-03-18'),
    );
    expect(snap1.todaySpendMinor).toBe(35000);
    expect(snap1.monthSpendMinor).toBe(35000);

    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'expense',
        amountMinor: 50000,
        description: 'Earlier dinner',
        accountId: upi.id,
        categoryId: food.id,
        occurredDate: '2026-03-10',
      }),
    );
    await app.controller.transactions.create(
      buildTransactionInput({
        type: 'transfer',
        amountMinor: 200000,
        description: 'Transfer excluded',
        accountId: bank.id,
        toAccountId: upi.id,
        occurredDate: '2026-03-18',
      }),
    );

    const snap2 = normalizeWidgetSnapshot(
      await app.controller.widget.getWidgetSnapshot('2026-03-18'),
    );
    expect(snap2.todaySpendMinor).toBe(35000);
    expect(snap2.monthSpendMinor).toBe(85000);
  });

  it('T1-F18-05: capture route, widget setup screen, and shouldbefree URL scheme align', () => {
    const { missingRoutes } = checkContractedAppRoutesAndComponents();
    expect(missingRoutes).not.toContain('apps/expense-tracker/app/capture.tsx');
    expect(missingRoutes).not.toContain('apps/expense-tracker/app/settings/widgets.tsx');

    const expo = checkExpoAndBuildConfig();
    expect(expo.hasScheme).toBe(true);
  });
});
