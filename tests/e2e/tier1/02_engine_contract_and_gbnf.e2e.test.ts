import {
  type ActionRegistry,
  type DomainRuntimeContext,
  type JsonSchema,
  type Tier2FallbackPlugin,
  createTestEngine,
  loadLocalActionEngineModule,
  parseWithEngine,
  validateGbnfGrammar,
} from '../helpers/contractAdapters';
import { createFakeLlmProvider } from '../helpers/harness';

const DEFAULT_CTX: DomainRuntimeContext = {
  referenceDateIso: '2026-03-18',
  timezone: 'Asia/Kolkata',
  locale: 'en-IN',
  vocabularyHints: ['Swiggy', 'Zomato'],
  promptContextLines: ['Default currency: INR'],
};

const TODO_REGISTRY: ActionRegistry = {
  domainName: 'todo_tracker',
  systemPromptPreamble: 'Convert natural language into structured task actions.',
  tools: [
    {
      name: 'create_task',
      description: 'Create a personal to-do item',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 80 },
          dueDate: { type: 'string', format: 'date' },
          priority: { type: 'string', enum: ['low', 'medium', 'high'] },
        },
        required: ['title', 'priority'],
        additionalProperties: false,
      },
    },
  ],
};

describe('Tier 1 — F3: Decoupled Reusable Action Engine Contract', () => {
  it('T1-F03-01: public barrel exports all 5 contracted runtime symbols with expected types', () => {
    const engineMod = loadLocalActionEngineModule();
    expect(typeof engineMod.compileActionRegistryToRootSchema).toBe('function');
    expect(typeof engineMod.compileSchemaToGbnf).toBe('function');
    expect(typeof engineMod.createLocalActionEngine).toBe('function');
    expect(typeof engineMod.recommendDeviceProfile).toBe('function');
    expect(Array.isArray(engineMod.MODEL_CATALOG)).toBe(true);
    expect(engineMod.MODEL_CATALOG.length).toBeGreaterThan(0);
  });

  it('T1-F03-02: executes a non-expense domain ActionRegistry (todo_tracker) cleanly via Tier 1 provider', async () => {
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'create_task',
        arguments: {
          title: 'Buy milk',
          dueDate: '2026-03-19',
          priority: 'high',
        },
      },
    });
    const engine = createTestEngine({ registry: TODO_REGISTRY, tier1 });
    const result = await parseWithEngine(
      engine,
      'Buy milk tomorrow high priority',
      DEFAULT_CTX,
    );

    expect(result.tierUsed).toBe('tier1_llama_rn');
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].action).toBe('create_task');
    expect(result.proposals[0].arguments).toMatchObject({
      title: 'Buy milk',
      dueDate: '2026-03-19',
      priority: 'high',
    });
    expect(result.proposals[0].confidence).toBeGreaterThanOrEqual(0);
    expect(result.proposals[0].confidence).toBeLessThanOrEqual(1);
    expect(result.proposals[0].sourceTier).toBe('tier1_llama_rn');
    expect(result.trace.length).toBeGreaterThanOrEqual(1);
  });

  it('T1-F03-03: v2 query_transactions Q&A tool compiles to GBNF and executes with zero engine code changes', async () => {
    const engineMod = loadLocalActionEngineModule();
    const v2Registry: ActionRegistry = {
      domainName: 'expense_tracker_v2',
      systemPromptPreamble: 'Log, edit, delete, or query personal expenses.',
      tools: [
        {
          name: 'log_transactions',
          description: 'Log one or more financial transactions',
          parameters: {
            type: 'object',
            properties: {
              items: {
                type: 'array',
                minItems: 1,
                maxItems: 5,
                items: {
                  type: 'object',
                  properties: {
                    type: { type: 'string', enum: ['expense', 'income', 'transfer'] },
                    amount: { type: 'number', minimum: 0.01 },
                    description: { type: 'string', minLength: 1, maxLength: 64 },
                  },
                  required: ['type', 'amount', 'description'],
                },
              },
            },
            required: ['items'],
          },
        },
        {
          name: 'query_transactions',
          description: 'Run deterministic local Q&A aggregation over expenses',
          parameters: {
            type: 'object',
            properties: {
              aggregation: { type: 'string', enum: ['sum', 'count', 'list'] },
              category: { type: 'string' },
              dateFrom: { type: 'string', format: 'date' },
              dateTo: { type: 'string', format: 'date' },
            },
            required: ['aggregation'],
          },
        },
      ],
    };

    const rootSchema = engineMod.compileActionRegistryToRootSchema(v2Registry);
    const gbnf = engineMod.compileSchemaToGbnf(rootSchema);
    const report = validateGbnfGrammar(gbnf);
    expect(report.valid).toBe(true);
    expect(gbnf).toContain('query_transactions');

    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'query_transactions',
        arguments: {
          aggregation: 'sum',
          category: 'Food',
          dateFrom: '2026-03-01',
          dateTo: '2026-03-31',
        },
      },
    });
    const engine = createTestEngine({ registry: v2Registry, tier1 });
    const result = await parseWithEngine(
      engine,
      'How much did I spend on Food in March?',
      DEFAULT_CTX,
    );

    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].action).toBe('query_transactions');
    expect(result.proposals[0].arguments).toMatchObject({
      aggregation: 'sum',
      category: 'Food',
      dateFrom: '2026-03-01',
      dateTo: '2026-03-31',
    });
  });

  it('T1-F03-04: propagates DomainRuntimeContext to both LLMProviderRequest and Tier2FallbackPlugin', async () => {
    const seenTier2Contexts: DomainRuntimeContext[] = [];
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: { mode: 'fail', errorCode: 'simulated_skip' },
    });
    const tier2: Tier2FallbackPlugin = {
      id: 'spy_tier2',
      parse(_input, ctx) {
        seenTier2Contexts.push(ctx);
        return [
          {
            action: 'create_task',
            arguments: { title: 'Chai', priority: 'low' },
            confidence: 0.9,
            sourceTier: 'tier2_deterministic',
          },
        ];
      },
    };

    const engine = createTestEngine({ registry: TODO_REGISTRY, tier1, tier2 });
    await parseWithEngine(engine, 'Remind me to order Swiggy', DEFAULT_CTX);

    expect(tier1.calls).toHaveLength(1);
    const combinedPrompt = `${tier1.calls[0].systemPrompt}\n${tier1.calls[0].userPrompt}`;
    expect(combinedPrompt).toContain('2026-03-18');
    expect(combinedPrompt).toContain('Default currency: INR');
    expect(seenTier2Contexts).toHaveLength(1);
    expect(seenTier2Contexts[0].referenceDateIso).toBe('2026-03-18');
    expect(seenTier2Contexts[0].timezone).toBe('Asia/Kolkata');
    expect(seenTier2Contexts[0].locale).toBe('en-IN');
    expect(seenTier2Contexts[0].vocabularyHints).toEqual(['Swiggy', 'Zomato']);
  });

  it('T1-F03-05: returns ordered trace and EngineParseResult contract for multi-proposal output', async () => {
    const tier2: Tier2FallbackPlugin = {
      id: 'multi_tier2',
      parse() {
        return [
          {
            action: 'create_task',
            arguments: { title: 'Call mom', priority: 'high' },
            confidence: 0.95,
            sourceTier: 'tier2_deterministic',
          },
          {
            action: 'create_task',
            arguments: { title: 'Pay electricity bill', priority: 'medium' },
            confidence: 0.9,
            sourceTier: 'tier2_deterministic',
          },
        ];
      },
    };
    const engine = createTestEngine({ registry: TODO_REGISTRY, tier2 });
    const res = await parseWithEngine(
      engine,
      'Call mom and pay electricity bill',
      DEFAULT_CTX,
    );

    expect(res.transcript).toBe('Call mom and pay electricity bill');
    expect(res.proposals).toHaveLength(2);
    expect(res.tierUsed).toBe('tier2_deterministic');
    expect(typeof res.totalLatencyMs).toBe('number');
    expect(res.totalLatencyMs).toBeGreaterThanOrEqual(0);
    expect(res.trace.length).toBeGreaterThanOrEqual(1);
    for (const entry of res.trace) {
      expect([
        'tier0_apple_fm',
        'tier1_llama_rn',
        'tier2_deterministic',
      ]).toContain(entry.tier);
      expect(['succeeded', 'skipped', 'failed']).toContain(entry.status);
      expect(entry.latencyMs).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('Tier 1 — F4: Pure-TS JSON-Schema-to-GBNF Compiler & Validator', () => {
  it('T1-F04-01: compiles all primitive JSON Schema types into valid GBNF with root ::= production', () => {
    const { compileSchemaToGbnf } = loadLocalActionEngineModule();
    const schema: JsonSchema = {
      type: 'object',
      properties: {
        name: { type: 'string' },
        price: { type: 'number' },
        qty: { type: 'integer' },
        active: { type: 'boolean' },
        empty: { type: 'null' },
      },
      required: ['name', 'price', 'qty', 'active', 'empty'],
      additionalProperties: false,
    };

    const gbnf = compileSchemaToGbnf(schema);
    const report = validateGbnfGrammar(gbnf);
    expect(report.valid).toBe(true);
    expect(report.hasRoot).toBe(true);
    expect(gbnf).toContain('name');
    expect(gbnf).toContain('price');
    expect(gbnf).toContain('qty');
    expect(gbnf).toContain('active');
    expect(gbnf).toContain('empty');
  });

  it('T1-F04-02: emits bounded {m,n} repetition rules for minItems/maxItems and minLength/maxLength', () => {
    const { compileSchemaToGbnf } = loadLocalActionEngineModule();
    const schema: JsonSchema = {
      type: 'object',
      properties: {
        tags: {
          type: 'array',
          minItems: 1,
          maxItems: 5,
          items: { type: 'string', minLength: 1, maxLength: 64 },
        },
      },
      required: ['tags'],
    };

    const gbnf = compileSchemaToGbnf(schema);
    const report = validateGbnfGrammar(gbnf);
    expect(report.valid).toBe(true);
    // Bounded quantifier syntax {m,n} appears for bounded length/item counts
    expect(gbnf).toMatch(/\{\d+,\d+\}/);
  });

  it('T1-F04-03: compiles ISO format:date, enum, and const literals faithfully', () => {
    const { compileSchemaToGbnf } = loadLocalActionEngineModule();
    const schema: JsonSchema = {
      type: 'object',
      properties: {
        action: { const: 'log_transactions' },
        txType: { type: 'string', enum: ['expense', 'income', 'transfer'] },
        date: { type: 'string', format: 'date' },
      },
      required: ['action', 'txType', 'date'],
    };

    const gbnf = compileSchemaToGbnf(schema);
    const report = validateGbnfGrammar(gbnf);
    expect(report.valid).toBe(true);
    expect(gbnf).toContain('log_transactions');
    expect(gbnf).toContain('expense');
    expect(gbnf).toContain('income');
    expect(gbnf).toContain('transfer');
    // Explicit digit patterns for YYYY-MM-DD
    expect(gbnf).toMatch(/\[0-9\](?:\{4\}|[\s\S]*-)/);
  });

  it('T1-F04-04: compiles discriminated unions (oneOf/anyOf) and $defs/$ref with all referenced rules defined', () => {
    const { compileActionRegistryToRootSchema, compileSchemaToGbnf } =
      loadLocalActionEngineModule();
    const registry: ActionRegistry = {
      domainName: 'multi_tool',
      systemPromptPreamble: 'Pick one action.',
      tools: [
        {
          name: 'alpha_action',
          description: 'Alpha',
          parameters: {
            type: 'object',
            $defs: {
              Tag: { type: 'string', enum: ['a', 'b'] },
            },
            properties: {
              tag: { $ref: '#/$defs/Tag' },
            },
            required: ['tag'],
          },
        },
        {
          name: 'beta_action',
          description: 'Beta',
          parameters: {
            type: 'object',
            properties: {
              count: { type: 'integer', minimum: 1, maximum: 10 },
            },
            required: ['count'],
          },
        },
      ],
    };

    const rootSchema = compileActionRegistryToRootSchema(registry);
    const gbnf = compileSchemaToGbnf(rootSchema);
    const report = validateGbnfGrammar(gbnf);
    expect(report.valid).toBe(true);
    expect(report.undefinedReferences).toEqual([]);
    expect(gbnf).toContain('alpha_action');
    expect(gbnf).toContain('beta_action');
  });

  it('T1-F04-05: compileSchemaToGbnf is 100% deterministic across repeated calls', () => {
    const { compileActionRegistryToRootSchema, compileSchemaToGbnf } =
      loadLocalActionEngineModule();
    const rootSchema = compileActionRegistryToRootSchema(TODO_REGISTRY);
    const run1 = compileSchemaToGbnf(rootSchema);
    const run2 = compileSchemaToGbnf(rootSchema);
    const run3 = compileSchemaToGbnf(rootSchema);
    expect(run1).toBe(run2);
    expect(run2).toBe(run3);
  });

  it('T1-F04-06: normalizes JSON wrapped in markdown fences and validates against schema', async () => {
    const engineMod = loadLocalActionEngineModule();
    const rootSchema = engineMod.compileActionRegistryToRootSchema(TODO_REGISTRY);
    const rawValid = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'create_task',
        arguments: { title: 'Submit report', priority: 'medium' },
      },
    });
    const probe = await rawValid.generate({
      systemPrompt: '',
      userPrompt: '',
      jsonSchema: rootSchema,
      gbnfGrammar: '',
    });
    const fencedJson = `  \n\`\`\`json\n${probe.rawText ?? '{}'}\n\`\`\`\n  `;

    const fencedTier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: { mode: 'raw', rawText: fencedJson },
    });
    const engine = createTestEngine({ registry: TODO_REGISTRY, tier1: fencedTier1 });
    const res = await parseWithEngine(engine, 'Submit report', DEFAULT_CTX);

    expect(res.tierUsed).toBe('tier1_llama_rn');
    expect(res.proposals).toHaveLength(1);
    expect(res.proposals[0].action).toBe('create_task');
    expect(res.proposals[0].arguments).toMatchObject({
      title: 'Submit report',
      priority: 'medium',
    });
  });
});
