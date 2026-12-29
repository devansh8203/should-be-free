import {
  type ActionRegistry,
  type DomainRuntimeContext,
  type Tier2FallbackPlugin,
  buildTransactionFilters,
  createTestEngine,
  createTestSpeechCoordinator,
  findCategoryByName,
  loadExpenseActionRegistry,
  loadLocalActionEngineModule,
  normalizeCaptureResult,
  normalizeCategory,
  normalizeFilteredSummary,
  parseWithEngine,
  validateGbnfGrammar,
} from '../helpers/contractAdapters';
import { checkEngineDecouplingBoundary } from '../helpers/fsChecks';
import {
  createFakeLlmProvider,
  createFakeSpeechAdapter,
  createTestApp,
} from '../helpers/harness';

const CTX: DomainRuntimeContext = {
  referenceDateIso: '2026-06-15',
  timezone: 'Asia/Kolkata',
  locale: 'en-IN',
};

describe('Tier 4 — Scenario S4-10: v2 Q&A Extensibility & Multi-App Engine Decoupling', () => {
  it('S4-10: powers v1 Expense Tracker, v2 Q&A query_transactions, and a standalone Fitness Tracker with zero engine changes', async () => {
    // 0. Static decoupling check
    const boundary = checkEngineDecouplingBoundary();
    expect(boundary.filesScanned).toBeGreaterThan(0);
    expect(boundary.violations).toEqual([]);
    expect(boundary.packageJsonViolations).toEqual([]);

    const engineMod = loadLocalActionEngineModule();

    // Domain A: v1 Expense Tracker
    const app = await createTestApp({
      storage: 'memory',
      now: '2026-06-15T06:00:00.000Z',
    });
    const food = findCategoryByName(
      (await app.controller.categories.list('expense')).map(normalizeCategory),
      /food/i,
    );
    const c1 = normalizeCaptureResult(
      await app.controller.captureText(
        'Paid 400 for biryani and 150 for coffee via UPI',
        '2026-06-10',
      ),
    );
    await app.controller.commitDrafts(
      c1.rawDrafts.map((d) => ({ ...d, categoryId: food.id })),
    );

    // Domain B: v2 Expense Tracker with query_transactions Q&A
    const v1Registry = loadExpenseActionRegistry();
    const v2Registry: ActionRegistry = {
      ...v1Registry,
      domainName: 'expense_tracker_v2_qa',
      tools: [
        ...v1Registry.tools,
        {
          name: 'query_transactions',
          description: 'Answer natural language spending questions locally',
          parameters: {
            type: 'object',
            properties: {
              metric: { type: 'string', enum: ['sum', 'count', 'top_categories'] },
              category: { type: 'string' },
              startDate: { type: 'string', format: 'date' },
              endDate: { type: 'string', format: 'date' },
            },
            required: ['metric'],
          },
        },
      ],
    };

    const gbnfV1 = engineMod.compileSchemaToGbnf(
      engineMod.compileActionRegistryToRootSchema(v1Registry),
    );
    const gbnfV2 = engineMod.compileSchemaToGbnf(
      engineMod.compileActionRegistryToRootSchema(v2Registry),
    );
    expect(validateGbnfGrammar(gbnfV1).valid).toBe(true);
    expect(validateGbnfGrammar(gbnfV2).valid).toBe(true);
    expect(gbnfV2).toContain('query_transactions');
    expect(gbnfV2).not.toBe(gbnfV1);

    const qaTier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'query_transactions',
        arguments: {
          metric: 'sum',
          category: 'Food',
          startDate: '2026-06-01',
          endDate: '2026-06-30',
        },
      },
    });
    const qaEngine = createTestEngine({ registry: v2Registry, tier1: qaTier1 });
    const qaRes = await parseWithEngine(
      qaEngine,
      'Total food spend in June 2026',
      CTX,
    );
    expect(qaRes.proposals).toHaveLength(1);
    expect(qaRes.proposals[0].action).toBe('query_transactions');

    // Pipe structured Q&A proposal into deterministic local AppController query
    const qaArgs = qaRes.proposals[0].arguments as {
      startDate: string;
      endDate: string;
    };
    const localAnswer = normalizeFilteredSummary(
      await app.controller.transactions.getFilteredSummary(
        buildTransactionFilters({
          categoryIds: [food.id],
          dateFrom: qaArgs.startDate,
          dateTo: qaArgs.endDate,
        }),
      ),
    );
    expect(localAnswer.totalExpenseMinor).toBe(55000);

    // Domain C: Brand-new Should-Be-Free Fitness Tracker powered by identical engine + SpeechCoordinator
    const fitnessRegistry: ActionRegistry = {
      domainName: 'fitness_tracker',
      systemPromptPreamble: 'Extract workout and water intake logs.',
      tools: [
        {
          name: 'log_workout',
          description: 'Log exercise session',
          parameters: {
            type: 'object',
            properties: {
              exercise: { type: 'string', minLength: 1, maxLength: 50 },
              minutes: { type: 'integer', minimum: 1, maximum: 600 },
            },
            required: ['exercise', 'minutes'],
          },
        },
        {
          name: 'log_water_intake',
          description: 'Log water drank in milliliters',
          parameters: {
            type: 'object',
            properties: {
              ml: { type: 'integer', minimum: 50, maximum: 5000 },
            },
            required: ['ml'],
          },
        },
      ],
    };

    const gbnfFitness = engineMod.compileSchemaToGbnf(
      engineMod.compileActionRegistryToRootSchema(fitnessRegistry),
    );
    expect(validateGbnfGrammar(gbnfFitness).valid).toBe(true);
    expect(gbnfFitness).toContain('log_workout');
    expect(gbnfFitness).toContain('log_water_intake');
    expect(gbnfFitness).not.toBe(gbnfV2);

    const fitnessTier2: Tier2FallbackPlugin = {
      id: 'fitness_tier2',
      parse(input) {
        const m = /(\d+)\s*ml/i.exec(input);
        if (m) {
          return [
            {
              action: 'log_water_intake',
              arguments: { ml: Number(m[1]) },
              confidence: 0.95,
              sourceTier: 'tier2_deterministic',
            },
          ];
        }
        return [];
      },
    };

    const speech = createTestSpeechCoordinator([
      createFakeSpeechAdapter({
        kind: 'expo_speech_recognition',
        available: true,
        transcript: 'Drank 500 ml water',
      }),
    ]);
    await speech.start({ locale: 'en-IN', preferOffline: true });
    const voice = await speech.stop();

    const fitnessEngine = createTestEngine({
      registry: fitnessRegistry,
      tier2: fitnessTier2,
    });
    const fitnessRes = await parseWithEngine(fitnessEngine, voice.transcript, CTX);
    expect(fitnessRes.proposals).toHaveLength(1);
    expect(fitnessRes.proposals[0].action).toBe('log_water_intake');
    expect(fitnessRes.proposals[0].arguments).toEqual({ ml: 500 });
  });
});
