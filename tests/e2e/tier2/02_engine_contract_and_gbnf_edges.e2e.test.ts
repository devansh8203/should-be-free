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

const CTX: DomainRuntimeContext = {
  referenceDateIso: '2026-03-18',
  timezone: 'Asia/Kolkata',
  locale: 'en-IN',
};

const STRICT_EXPENSE_REGISTRY: ActionRegistry = {
  domainName: 'strict_expenses',
  systemPromptPreamble: 'Extract validated expense calls.',
  tools: [
    {
      name: 'log_transactions',
      description: 'Log positive expense items',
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
              additionalProperties: false,
            },
          },
        },
        required: ['items'],
        additionalProperties: false,
      },
    },
  ],
};

const FALLBACK_TIER2: Tier2FallbackPlugin = {
  id: 'safe_fallback',
  parse() {
    return [
      {
        action: 'log_transactions',
        arguments: {
          items: [{ type: 'expense', amount: 150, description: 'fallback coffee' }],
        },
        confidence: 0.8,
        sourceTier: 'tier2_deterministic',
      },
    ];
  },
};

describe('Tier 2 — F3: Action Engine Contract Edge & Negative Cases', () => {
  it('T2-F03-01: rejects an ActionRegistry with empty tools array', () => {
    const { compileActionRegistryToRootSchema } = loadLocalActionEngineModule();
    const emptyRegistry: ActionRegistry = {
      domainName: 'empty',
      systemPromptPreamble: 'Empty',
      tools: [],
    };
    expect(() => compileActionRegistryToRootSchema(emptyRegistry)).toThrow();
    expect(() => createTestEngine({ registry: emptyRegistry })).toThrow();
  });

  it('T2-F03-02: rejects duplicate tool names inside ActionRegistry', () => {
    const { compileActionRegistryToRootSchema } = loadLocalActionEngineModule();
    const dupRegistry: ActionRegistry = {
      domainName: 'dup',
      systemPromptPreamble: 'Duplicate tools',
      tools: [
        STRICT_EXPENSE_REGISTRY.tools[0],
        { ...STRICT_EXPENSE_REGISTRY.tools[0] },
      ],
    };
    expect(() => compileActionRegistryToRootSchema(dupRegistry)).toThrow();
    expect(() => createTestEngine({ registry: dupRegistry })).toThrow();
  });

  it('T2-F03-03: short-circuits empty and whitespace-only transcripts without invoking LLM providers', async () => {
    const tier0 = createFakeLlmProvider({
      tier: 'tier0_apple_fm',
      available: true,
      behavior: { mode: 'fail', errorCode: 'should_not_be_called' },
    });
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: { mode: 'fail', errorCode: 'should_not_be_called' },
    });
    const engine = createTestEngine({
      registry: STRICT_EXPENSE_REGISTRY,
      tier0,
      tier1,
      tier2: FALLBACK_TIER2,
    });

    const r1 = await parseWithEngine(engine, '', CTX);
    const r2 = await parseWithEngine(engine, '   \t\n  ', CTX);

    expect(r1.proposals).toEqual([]);
    expect(r2.proposals).toEqual([]);
    expect(tier0.calls).toHaveLength(0);
    expect(tier1.calls).toHaveLength(0);
  });

  it('T2-F03-04: custom ToolDefinition.validate returning false rejects Tier 1 and cascades to Tier 2', async () => {
    const validatedRegistry: ActionRegistry = {
      domainName: 'custom_validator',
      systemPromptPreamble: 'Validate with custom predicate.',
      tools: [
        {
          ...STRICT_EXPENSE_REGISTRY.tools[0],
          validate: (args): args is Record<string, unknown> => {
            const rec = args as { items?: Array<{ amount?: number }> };
            return Boolean(
              rec?.items?.every(
                (i) => typeof i.amount === 'number' && i.amount <= 1000,
              ),
            );
          },
        },
      ],
    };

    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'log_transactions',
        arguments: {
          items: [{ type: 'expense', amount: 99999, description: 'rejected' }],
        },
      },
    });
    const engine = createTestEngine({
      registry: validatedRegistry,
      tier1,
      tier2: FALLBACK_TIER2,
    });

    const res = await parseWithEngine(engine, 'coffee 150', CTX);
    expect(res.tierUsed).toBe('tier2_deterministic');
    expect(
      res.trace.some((t) => t.tier === 'tier1_llama_rn' && t.status === 'failed'),
    ).toBe(true);
    expect(res.proposals).toHaveLength(1);
  });

  it('T2-F03-05: rejects hallucinated/unregistered action name from Tier 1 and falls back cleanly', async () => {
    const tier1 = createFakeLlmProvider({
      tier: 'tier1_llama_rn',
      available: true,
      behavior: {
        mode: 'succeed',
        action: 'send_money_external',
        arguments: { recipient: 'attacker', amount: 50000 },
      },
    });
    const engine = createTestEngine({
      registry: STRICT_EXPENSE_REGISTRY,
      tier1,
      tier2: FALLBACK_TIER2,
    });

    const res = await parseWithEngine(engine, 'coffee 150', CTX);
    expect(res.tierUsed).toBe('tier2_deterministic');
    expect(
      res.proposals.every((p) => p.action !== 'send_money_external'),
    ).toBe(true);
    expect(
      res.trace.some((t) => t.tier === 'tier1_llama_rn' && t.status === 'failed'),
    ).toBe(true);
  });
});

describe('Tier 2 — F4: GBNF Compiler & Validator Boundary & Negative Cases', () => {
  it('T2-F04-01: throws explicit error when compiling a dangling $ref', () => {
    const { compileSchemaToGbnf } = loadLocalActionEngineModule();
    const brokenSchema: JsonSchema = {
      type: 'object',
      properties: {
        item: { $ref: '#/$defs/MissingType' },
      },
    };
    expect(() => compileSchemaToGbnf(brokenSchema)).toThrow(
      /MissingType|\$ref|\bref\b|unresolved|missing|unknown|not found/i,
    );
  });

  it('T2-F04-02: handles cyclic $ref safely without stack overflow or hang', () => {
    const { compileSchemaToGbnf } = loadLocalActionEngineModule();
    const cyclicSchema: JsonSchema = {
      $defs: {
        Node: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            child: { $ref: '#/$defs/Node' },
          },
          required: ['label'],
        },
      },
      $ref: '#/$defs/Node',
    };

    const start = performance.now();
    let compiled: string | null = null;
    let caughtErr: unknown = null;
    try {
      compiled = compileSchemaToGbnf(cyclicSchema);
    } catch (err) {
      caughtErr = err;
    }
    expect(performance.now() - start).toBeLessThan(1000);
    if (caughtErr !== null) {
      expect(caughtErr).toBeInstanceOf(Error);
      expect(caughtErr).not.toBeInstanceOf(RangeError);
      expect(caughtErr).not.toBeInstanceOf(TypeError);
      expect(caughtErr).not.toBeInstanceOf(ReferenceError);
      expect(String(caughtErr)).not.toMatch(/Maximum call stack/i);
    } else {
      expect(typeof compiled).toBe('string');
      expect(validateGbnfGrammar(compiled!).valid).toBe(true);
    }
  });

  it('T2-F04-03: catches truncated JSON and non-JSON garbage from Tier 1 and recovers via Tier 2', async () => {
    for (const badRaw of [
      '{"action":"log_transactions","arguments":{"items":[{"amount":120',
      'Sorry, I am just an AI assistant and cannot output JSON.',
    ]) {
      const tier1 = createFakeLlmProvider({
        tier: 'tier1_llama_rn',
        available: true,
        behavior: { mode: 'raw', rawText: badRaw },
      });
      const engine = createTestEngine({
        registry: STRICT_EXPENSE_REGISTRY,
        tier1,
        tier2: FALLBACK_TIER2,
      });

      const res = await parseWithEngine(engine, '150 coffee', CTX);
      expect(res.tierUsed).toBe('tier2_deterministic');
      expect(
        res.trace.some((t) => t.tier === 'tier1_llama_rn' && t.status === 'failed'),
      ).toBe(true);
      expect(res.proposals).toHaveLength(1);
    }
  });

  it('T2-F04-04: rejects wrong types, missing required fields, invalid enum, and negative minimum violations', async () => {
    const invalidArgCases: Array<Record<string, unknown>> = [
      // (a) wrong type: amount as string
      { items: [{ type: 'expense', amount: '150', description: 'tea' }] },
      // (b) missing required field: items omitted
      {},
      // (c) invalid enum: barter
      { items: [{ type: 'barter', amount: 150, description: 'tea' }] },
      // (d) minimum violation: negative amount
      { items: [{ type: 'expense', amount: -10, description: 'tea' }] },
    ];

    for (const badArgs of invalidArgCases) {
      const tier1 = createFakeLlmProvider({
        tier: 'tier1_llama_rn',
        available: true,
        behavior: {
          mode: 'succeed',
          action: 'log_transactions',
          arguments: badArgs,
        },
      });
      const engine = createTestEngine({
        registry: STRICT_EXPENSE_REGISTRY,
        tier1,
        tier2: FALLBACK_TIER2,
      });

      const res = await parseWithEngine(engine, '150 tea', CTX);
      expect(res.tierUsed).toBe('tier2_deterministic');
      expect(
        res.trace.some((t) => t.tier === 'tier1_llama_rn' && t.status === 'failed'),
      ).toBe(true);
    }
  });

  it('T2-F04-05: escapes quotes, backslashes, and Unicode symbols cleanly in GBNF enum/const rules', () => {
    const { compileSchemaToGbnf } = loadLocalActionEngineModule();
    const schema: JsonSchema = {
      type: 'object',
      properties: {
        symbol: { type: 'string', enum: ['a"b', 'c\\d', '₹'] },
      },
      required: ['symbol'],
    };

    const gbnf = compileSchemaToGbnf(schema);
    const report = validateGbnfGrammar(gbnf);
    expect(report.valid).toBe(true);
    expect(report.syntaxErrors).toEqual([]);
    expect(gbnf).toContain('₹');
  });
});
