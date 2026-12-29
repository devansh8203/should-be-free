import {
  type ActionRegistry,
  type DomainRuntimeContext,
  type Tier2FallbackPlugin,
  createTestEngine,
  loadExpenseActionRegistry,
  loadLocalActionEngineModule,
  normalizeCaptureResult,
  parseWithEngine,
  validateGbnfGrammar,
} from '../helpers/contractAdapters';
import { checkEngineDecouplingBoundary } from '../helpers/fsChecks';
import {
  createFakeLlmProvider,
  createTestApp,
  withOfflineNetworkGuard,
} from '../helpers/harness';

const CTX: DomainRuntimeContext = {
  referenceDateIso: '2026-06-15',
  timezone: 'Asia/Kolkata',
  locale: 'en-IN',
};

describe('Tier 3 — v2 Extensibility, Engine Decoupling & Offline Privacy Boundaries', () => {
  it('T3-28: appending v2 query_transactions tool to v1 expense registry compiles to GBNF and executes with zero engine changes', async () => {
    const engineMod = loadLocalActionEngineModule();
    const v1Registry = loadExpenseActionRegistry();

    const v1Names = v1Registry.tools.map((t) => t.name);
    expect(v1Names).toEqual(
      expect.arrayContaining([
        'log_transactions',
        'edit_transaction',
        'delete_transaction',
      ]),
    );
    expect(v1Names).not.toContain('query_transactions');

    const v2Registry: ActionRegistry = {
      ...v1Registry,
      domainName: `${v1Registry.domainName}_v2`,
      tools: [
        ...v1Registry.tools,
        {
          name: 'query_transactions',
          description: 'Deterministic local Q&A query over expenses',
          parameters: {
            type: 'object',
            properties: {
              metric: {
                type: 'string',
                enum: ['sum', 'count', 'avg', 'top_categories'],
              },
              type: { type: 'string', enum: ['expense', 'income'] },
              category: { type: 'string' },
              account: { type: 'string' },
              startDate: { type: 'string', format: 'date' },
              endDate: { type: 'string', format: 'date' },
              groupBy: {
                type: 'string',
                enum: ['category', 'account', 'day', 'month'],
              },
            },
            required: ['metric'],
          },
        },
      ],
    };

    const rootSchema = engineMod.compileActionRegistryToRootSchema(v2Registry);
    const gbnf = engineMod.compileSchemaToGbnf(rootSchema);
    const report = validateGbnfGrammar(gbnf);
    expect(report.valid).toBe(true);
    expect(gbnf).toContain('log_transactions');
    expect(gbnf).toContain('edit_transaction');
    expect(gbnf).toContain('delete_transaction');
    expect(gbnf).toContain('query_transactions');

    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'query_transactions',
        arguments: {
          metric: 'sum',
          type: 'expense',
          category: 'Food',
          startDate: '2026-05-01',
          endDate: '2026-05-31',
        },
      },
    });
    const engine = createTestEngine({ registry: v2Registry, tier1 });
    const res = await parseWithEngine(
      engine,
      'How much did I spend on food last month?',
      CTX,
    );

    expect(res.tierUsed).toBe('tier1_llama_rn');
    expect(res.proposals).toHaveLength(1);
    expect(res.proposals[0].action).toBe('query_transactions');
    expect(res.proposals[0].arguments).toMatchObject({
      metric: 'sum',
      category: 'Food',
      startDate: '2026-05-01',
      endDate: '2026-05-31',
    });
  });

  it('T3-29: verifies zero UI/SQLite/app imports in local-action-engine and runs a non-expense habit_tracker domain', async () => {
    const boundary = checkEngineDecouplingBoundary();
    expect(boundary.filesScanned).toBeGreaterThan(0);
    expect(boundary.violations).toEqual([]);
    expect(boundary.packageJsonViolations).toEqual([]);

    const engineMod = loadLocalActionEngineModule();
    const habitRegistry: ActionRegistry = {
      domainName: 'habit_tracker',
      systemPromptPreamble: 'Track workouts and daily habits.',
      tools: [
        {
          name: 'log_workout',
          description: 'Log a workout session',
          parameters: {
            type: 'object',
            properties: {
              activity: { type: 'string', minLength: 1, maxLength: 50 },
              durationMinutes: { type: 'integer', minimum: 1, maximum: 600 },
            },
            required: ['activity', 'durationMinutes'],
          },
        },
        {
          name: 'complete_habit',
          description: 'Mark a habit complete',
          parameters: {
            type: 'object',
            properties: {
              habitName: { type: 'string', minLength: 1, maxLength: 50 },
              date: { type: 'string', format: 'date' },
            },
            required: ['habitName'],
          },
        },
      ],
    };

    const gbnf = engineMod.compileSchemaToGbnf(
      engineMod.compileActionRegistryToRootSchema(habitRegistry),
    );
    expect(validateGbnfGrammar(gbnf).valid).toBe(true);

    const habitTier2: Tier2FallbackPlugin = {
      id: 'habit_tier2',
      parse(input) {
        if (/ran|run/i.test(input)) {
          return [
            {
              action: 'log_workout',
              arguments: { activity: 'running', durationMinutes: 30 },
              confidence: 0.9,
              sourceTier: 'tier2_deterministic',
            },
          ];
        }
        return [];
      },
    };

    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'complete_habit',
        arguments: { habitName: 'Meditation', date: '2026-06-15' },
      },
    });

    const engine1 = createTestEngine({
      registry: habitRegistry,
      tier1,
      tier2: habitTier2,
    });
    const r1 = await parseWithEngine(engine1, 'Completed meditation today', CTX);
    expect(r1.proposals[0].action).toBe('complete_habit');

    const engine2 = createTestEngine({
      registry: habitRegistry,
      tier2: habitTier2,
    });
    const r2 = await parseWithEngine(engine2, 'Ran for 30 minutes', CTX);
    expect(r2.proposals[0].action).toBe('log_workout');
    expect(r2.proposals[0].arguments).toMatchObject({
      activity: 'running',
      durationMinutes: 30,
    });
  });

  it('T3-30: enforces 100% offline zero-network and telemetry-free trace across full end-to-end AppController workflow', async () => {
    await withOfflineNetworkGuard(async (spy) => {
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
                amount: 220,
                description: 'South Indian filter coffee',
                account: 'UPI',
                date: '2026-06-15',
              },
            ],
          },
          tokensPerSec: 31.0,
        },
      });
      const app = await createTestApp({
        storage: 'memory',
        now: '2026-06-15T06:00:00.000Z',
        engineConfig: { tier1Provider: tier1, providers: [tier1] },
      });

      const cap1 = normalizeCaptureResult(
        await app.controller.captureText(
          'Paid 220 for South Indian filter coffee via UPI',
          '2026-06-15',
        ),
      );
      await app.controller.commitDrafts(cap1.rawDrafts);

      await app.controller.settings.setAiProfile('tier2_only');
      const cap2 = normalizeCaptureResult(
        await app.controller.captureText('150 auto via cash', '2026-06-15'),
      );
      await app.controller.commitDrafts(cap2.rawDrafts);

      await app.controller.budgets.getMonthlyAnalytics('2026-06');
      await app.controller.accounts.getNetWorth();
      await app.controller.portability.exportCsv();
      await app.controller.portability.exportJsonBackup();
      await app.controller.widget.getWidgetSnapshot('2026-06-15');

      const allowedTraceKeys = new Set([
        'tier',
        'status',
        'reason',
        'latencyMs',
        'tokensPerSec',
      ]);
      expect(cap1.trace.length).toBeGreaterThan(0);
      expect(cap2.trace.length).toBeGreaterThan(0);
      for (const entry of [...cap1.trace, ...cap2.trace]) {
        for (const key of Object.keys(entry)) {
          expect(allowedTraceKeys.has(key)).toBe(true);
        }
      }
      spy.assertZeroNetworkCalls();
    });
  });
});
