import {
  repairJsonText,
  validateAndNormalizeEngineOutput,
  validateJsonAgainstSchema,
  type ActionRegistry,
} from '../index';

const sampleRegistry: ActionRegistry = {
  domainName: 'expense-tracker',
  systemPromptPreamble: 'Extract actions.',
  tools: [
    {
      name: 'log_transactions',
      description: 'Log transactions',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['items'],
        properties: {
          items: {
            type: 'array',
            minItems: 1,
            maxItems: 8,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['type', 'amount', 'description'],
              properties: {
                type: { type: 'string', enum: ['expense', 'income', 'transfer'] },
                amount: { type: 'number', minimum: 0.01 },
                description: { type: 'string', minLength: 1 },
                date: { type: 'string', format: 'date' },
              },
            },
          },
        },
      },
      validate: (args): args is Record<string, unknown> => {
        const items = (args as { items?: { amount?: number }[] }).items;
        return Array.isArray(items) && items.every((it) => (it.amount ?? 0) <= 100_000_000);
      },
    },
  ],
};

describe('JSON repair & schema output validation', () => {
  it('strips think tags, markdown fences, prose, and trailing commas outside strings', () => {
    const noisy = `<think>reasoning with { braces } inside</think>
Here is the JSON output:
\`\`\`json
{
  "actions": [
    {
      "action": "log_transactions",
      "arguments": {
        "items": [
          { "type": "expense", "amount": 120, "description": "chai, }", },
        ],
      },
    },
  ],
}
\`\`\`
Done!`;

    const repaired = repairJsonText(noisy);
    const parsed = JSON.parse(repaired) as { actions: unknown[] };
    expect(parsed.actions).toHaveLength(1);

    const validated = validateAndNormalizeEngineOutput(
      noisy,
      sampleRegistry,
      'tier1_llama_rn',
    );
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.proposals).toHaveLength(1);
      expect(validated.proposals[0].sourceTier).toBe('tier1_llama_rn');
      expect(validated.proposals[0].arguments).toEqual({
        items: [{ type: 'expense', amount: 120, description: 'chai, }' }],
      });
    }
  });

  it('normalizes single-action { action, arguments } shortcut into actions array', () => {
    const shortcut = JSON.stringify({
      action: 'log_transactions',
      arguments: {
        items: [{ type: 'expense', amount: 50, description: 'auto', date: '2024-02-29' }],
      },
    });
    const res = validateAndNormalizeEngineOutput(
      shortcut,
      sampleRegistry,
      'tier0_apple_fm',
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.proposals[0].action).toBe('log_transactions');
      expect(res.proposals[0].sourceTier).toBe('tier0_apple_fm');
    }
  });

  it('rejects invalid calendar dates like 2026-02-30 and 2025-02-29', () => {
    const invalidDatePayload = JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 100,
                description: 'coffee',
                date: '2026-02-30',
              },
            ],
          },
        },
      ],
    });
    const res = validateAndNormalizeEngineOutput(
      invalidDatePayload,
      sampleRegistry,
      'tier1_llama_rn',
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.join(' ')).toContain('invalid ISO date');
    }

    const nonLeapRes = validateJsonAgainstSchema(
      { dt: '2025-02-29' },
      {
        type: 'object',
        required: ['dt'],
        properties: { dt: { type: 'string', format: 'date' } },
      },
    );
    expect(nonLeapRes.valid).toBe(false);
  });

  it('rejects unknown actions, custom tool.validate failures, and malformed JSON without throwing', () => {
    const unknownAction = validateAndNormalizeEngineOutput(
      JSON.stringify({ actions: [{ action: 'hack_bank', arguments: {} }] }),
      sampleRegistry,
      'tier1_llama_rn',
    );
    expect(unknownAction.ok).toBe(false);

    const tooLarge = validateAndNormalizeEngineOutput(
      JSON.stringify({
        actions: [
          {
            action: 'log_transactions',
            arguments: {
              items: [{ type: 'expense', amount: 999_999_999, description: 'typo' }],
            },
          },
        ],
      }),
      sampleRegistry,
      'tier1_llama_rn',
    );
    expect(tooLarge.ok).toBe(false);

    const garbage = validateAndNormalizeEngineOutput(
      'not json at all',
      sampleRegistry,
      'tier0_apple_fm',
    );
    expect(garbage.ok).toBe(false);
  });

  it('preserves triple backticks inside JSON string fields in fenced and unfenced responses', () => {
    const fencedWithBackticks = `Here is the parsed action:
\`\`\`json
{
  "actions": [
    {
      "action": "log_transactions",
      "arguments": {
        "items": [
          { "type": "expense", "amount": 500, "description": "bought \`\`\`book\`\`\`" }
        ]
      }
    }
  ]
}
\`\`\`
All set!`;

    const fencedRes = validateAndNormalizeEngineOutput(
      fencedWithBackticks,
      sampleRegistry,
      'tier1_llama_rn',
    );
    expect(fencedRes.ok).toBe(true);
    if (fencedRes.ok) {
      expect(fencedRes.proposals[0].arguments).toEqual({
        items: [{ type: 'expense', amount: 500, description: 'bought ```book```' }],
      });
    }

    const rawWithBackticks = JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [{ type: 'expense', amount: 250, description: 'note ```code``` here' }],
          },
        },
      ],
    });
    const rawRes = validateAndNormalizeEngineOutput(
      rawWithBackticks,
      sampleRegistry,
      'tier0_apple_fm',
    );
    expect(rawRes.ok).toBe(true);
    if (rawRes.ok) {
      expect(rawRes.proposals[0].arguments).toEqual({
        items: [{ type: 'expense', amount: 250, description: 'note ```code``` here' }],
      });
    }
  });

  it('enforces Object.hasOwn prototype safety in validateJsonAgainstSchema', () => {
    const protoPropRes = validateJsonAgainstSchema(
      { amount: 100, toString: 'unexpected' },
      {
        type: 'object',
        additionalProperties: false,
        required: ['amount'],
        properties: { amount: { type: 'number' } },
      },
    );
    expect(protoPropRes.valid).toBe(false);
    expect(protoPropRes.errors.join(' ')).toContain('unexpected additional property "toString"');

    const protoRefRes = validateJsonAgainstSchema(
      { val: 1 },
      {
        $defs: {},
        $ref: '#/$defs/__proto__',
      },
    );
    expect(protoRefRes.valid).toBe(false);
    expect(protoRefRes.errors.join(' ')).toContain('unresolved $ref');

    const protoRequiredRes = validateJsonAgainstSchema(
      {},
      {
        type: 'object',
        required: ['toString'],
        properties: { toString: { type: 'string' as const } },
      },
    );
    expect(protoRequiredRes.valid).toBe(false);
    expect(protoRequiredRes.errors.join(' ')).toContain('missing required property "toString"');
  });

  it('extracts fenced JSON even when earlier prose contains brackets or braces', () => {
    const withBrackets =
      'Step [1]: Here is the action payload:\n```json\n{"actions":[{"action":"log_transactions","arguments":{"items":[{"type":"expense","amount":500,"description":"bought ```book```"}]}}]}\n```';
    const bracketRes = validateAndNormalizeEngineOutput(
      withBrackets,
      sampleRegistry,
      'tier1_llama_rn',
    );
    expect(bracketRes.ok).toBe(true);
    if (bracketRes.ok) {
      expect(bracketRes.proposals[0].arguments).toEqual({
        items: [{ type: 'expense', amount: 500, description: 'bought ```book```' }],
      });
    }

    const withBraces =
      'Output format {actions}: \n```json\n{"actions":[{"action":"log_transactions","arguments":{"items":[{"type":"expense","amount":500,"description":"bought ```book```"}]}}]}\n```';
    const braceRes = validateAndNormalizeEngineOutput(
      withBraces,
      sampleRegistry,
      'tier1_llama_rn',
    );
    expect(braceRes.ok).toBe(true);
    if (braceRes.ok) {
      expect(braceRes.proposals[0].arguments).toEqual({
        items: [{ type: 'expense', amount: 500, description: 'bought ```book```' }],
      });
    }

    const withThinkAndUnclosedBracket =
      '<think>Step [0] ```json\n{"fake":1}\n```</think>\nNote [see payload:\n```json\n{"actions":[{"action":"log_transactions","arguments":{"items":[{"type":"expense","amount":75,"description":"tea",},],}}]}\n```';
    const thinkRes = validateAndNormalizeEngineOutput(
      withThinkAndUnclosedBracket,
      sampleRegistry,
      'tier1_llama_rn',
    );
    expect(thinkRes.ok).toBe(true);
    if (thinkRes.ok) {
      expect(thinkRes.proposals[0].arguments).toEqual({
        items: [{ type: 'expense', amount: 75, description: 'tea' }],
      });
    }

    const jsonStringContainingFenceSyntax = JSON.stringify({
      actions: [
        {
          action: 'log_transactions',
          arguments: {
            items: [
              {
                type: 'expense',
                amount: 120,
                description: 'note ```json\n[1, 2]\n``` end',
              },
            ],
          },
        },
      ],
    });
    const embeddedRes = validateAndNormalizeEngineOutput(
      jsonStringContainingFenceSyntax,
      sampleRegistry,
      'tier0_apple_fm',
    );
    expect(embeddedRes.ok).toBe(true);
    if (embeddedRes.ok) {
      expect(embeddedRes.proposals[0].arguments).toEqual({
        items: [
          {
            type: 'expense',
            amount: 120,
            description: 'note ```json\n[1, 2]\n``` end',
          },
        ],
      });
    }
  });
});
