import {
  JsonSchemaToGbnfCompiler,
  SchemaCompilationError,
  compileActionRegistryToRootSchema,
  compileSchemaToGbnf,
  type ActionRegistry,
  type JsonSchema,
} from '../index';

function buildExpenseTestRegistry(includeV2Query = false): ActionRegistry {
  const tools: ActionRegistry['tools'] = [
    {
      name: 'log_transactions',
      description: 'Log one or more financial transactions',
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
                currency: { type: 'string' },
                description: { type: 'string', minLength: 1 },
                merchant: { type: 'string' },
                category: { type: 'string' },
                account: { type: 'string' },
                toAccount: { type: 'string' },
                date: { type: 'string', format: 'date' },
              },
            },
          },
        },
      },
    },
    {
      name: 'edit_transaction',
      description: 'Edit an existing transaction',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['target', 'patch'],
        properties: {
          target: {
            type: 'object',
            additionalProperties: false,
            required: ['selector'],
            properties: {
              selector: { type: 'string', enum: ['last', 'by_description'] },
              query: { type: 'string' },
            },
          },
          patch: {
            type: 'object',
            additionalProperties: false,
            properties: {
              amount: { type: 'number', minimum: 0.01 },
              currency: { type: 'string' },
              category: { type: 'string' },
              account: { type: 'string' },
              toAccount: { type: 'string' },
              date: { type: 'string', format: 'date' },
              description: { type: 'string' },
              merchant: { type: 'string' },
              type: { type: 'string', enum: ['expense', 'income', 'transfer'] },
            },
          },
        },
      },
    },
    {
      name: 'delete_transaction',
      description: 'Delete an existing transaction',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['target'],
        properties: {
          target: {
            type: 'object',
            additionalProperties: false,
            required: ['selector'],
            properties: {
              selector: { type: 'string', enum: ['last', 'by_description'] },
              query: { type: 'string' },
            },
          },
        },
      },
    },
  ];

  if (includeV2Query) {
    tools.push({
      name: 'query_transactions',
      description: 'Query transactions for v2 Q&A',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['metric'],
        properties: {
          metric: {
            type: 'string',
            enum: ['sum', 'count', 'list', 'top_categories'],
          },
          dateRange: {
            type: 'object',
            additionalProperties: false,
            required: ['start', 'end'],
            properties: {
              start: { type: 'string', format: 'date' },
              end: { type: 'string', format: 'date' },
            },
          },
        },
      },
    });
  }

  return {
    domainName: 'expense-tracker',
    systemPromptPreamble: 'Extract structured actions.',
    tools,
  };
}

describe('GBNF compiler & ActionRegistry root schema', () => {
  it('throws SchemaCompilationError when registry has 0 tools', () => {
    const emptyRegistry: ActionRegistry = {
      domainName: 'empty',
      systemPromptPreamble: 'Empty',
      tools: [],
    };
    expect(() => compileActionRegistryToRootSchema(emptyRegistry)).toThrow(
      SchemaCompilationError,
    );
  });

  it('throws SchemaCompilationError on duplicate tool names', () => {
    const dupRegistry: ActionRegistry = {
      domainName: 'dup',
      systemPromptPreamble: 'Dup',
      tools: [
        {
          name: 'ping',
          description: 'Ping 1',
          parameters: { type: 'object', properties: {} },
        },
        {
          name: 'ping',
          description: 'Ping 2',
          parameters: { type: 'object', properties: {} },
        },
      ],
    };
    expect(() => compileActionRegistryToRootSchema(dupRegistry)).toThrow(
      SchemaCompilationError,
    );
  });

  it('compiles v1 expense registry deterministically with bounded ws and {m,n} repetition', () => {
    const registry = buildExpenseTestRegistry(false);
    const rootSchema = compileActionRegistryToRootSchema(registry);
    const gbnf1 = compileSchemaToGbnf(rootSchema);
    const gbnf2 = new JsonSchemaToGbnfCompiler().compile(rootSchema);

    expect(gbnf1).toBe(gbnf2);
    expect(gbnf1.startsWith('root ::= ')).toBe(true);
    expect(gbnf1).toContain('ws ::= [ \\t\\n]{0,1}');
    expect(gbnf1).toContain('iso-date ::= ');
    expect(gbnf1).toContain('pos-number ::= ');
    expect(gbnf1).toContain('{0,7}');
    expect(gbnf1).toContain('log_transactions');
    expect(gbnf1).toContain('edit_transaction');
    expect(gbnf1).toContain('delete_transaction');
  });

  it('prevents leading-comma GBNF bug for 0-required-key optional objects like tx-patch', () => {
    const patchSchema: JsonSchema = {
      type: 'object',
      additionalProperties: false,
      properties: {
        amount: { type: 'number', minimum: 0.01 },
        category: { type: 'string' },
        date: { type: 'string', format: 'date' },
      },
    };
    const gbnf = compileSchemaToGbnf(patchSchema);
    // Must use kv alternation pattern rather than optional leading comma after '{'
    expect(gbnf).not.toMatch(/"\{" ws \("," ws/);
    expect(gbnf).toMatch(/root-kv ::= .*\n/);
    expect(gbnf).toContain('(root-kv ("," ws root-kv){0,2})?');
  });

  it('supports v2 query_transactions and arbitrary non-expense schemas without hardcoding', () => {
    const v2Registry = buildExpenseTestRegistry(true);
    const v2Root = compileActionRegistryToRootSchema(v2Registry);
    const v2Gbnf = compileSchemaToGbnf(v2Root);

    expect(v2Gbnf).toContain('query_transactions');
    expect(v2Gbnf).toContain('top_categories');

    const reminderRegistry: ActionRegistry = {
      domainName: 'reminders',
      systemPromptPreamble: 'Schedule reminders.',
      tools: [
        {
          name: 'create_reminder',
          description: 'Create a reminder',
          parameters: {
            type: 'object',
            additionalProperties: false,
            required: ['title', 'dueAt', 'priority'],
            properties: {
              title: { type: 'string', minLength: 1, maxLength: 80 },
              dueAt: { type: 'string', format: 'date-time' },
              priority: { type: 'integer', minimum: 1, maximum: 5 },
              done: { type: 'boolean' },
              tags: {
                type: 'array',
                minItems: 0,
                maxItems: 3,
                items: { type: 'string' },
              },
              note: { type: ['string', 'null'] },
            },
          },
        },
      ],
    };

    const reminderGbnf = compileSchemaToGbnf(
      compileActionRegistryToRootSchema(reminderRegistry),
    );
    expect(reminderGbnf).toContain('create_reminder');
    expect(reminderGbnf).toContain('iso-date-time ::=');
    expect(reminderGbnf).toContain('pos-integer ::=');
    expect(reminderGbnf).toContain('boolean ::=');
    expect(reminderGbnf).toContain('null ::=');
    expect(reminderGbnf).toContain('string-char{1,80}');
  });

  it('merges tool $defs and resolves $ref while rejecting unresolved or circular $ref', () => {
    const registryWithDefs: ActionRegistry = {
      domainName: 'defs-test',
      systemPromptPreamble: 'Test defs.',
      tools: [
        {
          name: 'tool_a',
          description: 'Tool A',
          parameters: {
            type: 'object',
            required: ['target'],
            properties: {
              target: { $ref: '#/$defs/target' },
            },
            $defs: {
              target: {
                type: 'object',
                required: ['id'],
                properties: { id: { type: 'string' } },
              },
            },
          },
        },
        {
          name: 'tool_b',
          description: 'Tool B with conflicting target def',
          parameters: {
            type: 'object',
            required: ['target'],
            properties: {
              target: { $ref: '#/$defs/target' },
            },
            $defs: {
              target: {
                type: 'object',
                required: ['code'],
                properties: { code: { type: 'integer' } },
              },
            },
          },
        },
      ],
    };

    const root = compileActionRegistryToRootSchema(registryWithDefs);
    expect(Object.keys(root.$defs ?? {}).length).toBe(2);
    const gbnf = compileSchemaToGbnf(root);
    expect(gbnf).toContain('def-target');
    expect(gbnf).toContain('def-tool-b-target');

    const unresolvedSchema: JsonSchema = {
      type: 'object',
      required: ['x'],
      properties: { x: { $ref: '#/$defs/missing' } },
    };
    expect(() => compileSchemaToGbnf(unresolvedSchema)).toThrow(
      SchemaCompilationError,
    );

    const circularSchema: JsonSchema = {
      $defs: {
        a: { $ref: '#/$defs/b' },
        b: { $ref: '#/$defs/a' },
      },
      type: 'object',
      required: ['entry'],
      properties: { entry: { $ref: '#/$defs/a' } },
    };
    expect(() => compileSchemaToGbnf(circularSchema)).toThrow(
      SchemaCompilationError,
    );
  });

  it('rejects invalid array/string/numeric bounds and distinguishes additionalProperties', () => {
    expect(() =>
      compileSchemaToGbnf({ type: 'array', minItems: 5, maxItems: 2 }),
    ).toThrow(SchemaCompilationError);
    expect(() =>
      compileSchemaToGbnf({ type: 'string', minLength: 10, maxLength: 3 }),
    ).toThrow(SchemaCompilationError);
    expect(() =>
      compileSchemaToGbnf({ type: 'number', minimum: 10, maximum: 5 }),
    ).toThrow(SchemaCompilationError);

    const closedEmpty = compileSchemaToGbnf({
      type: 'object',
      additionalProperties: false,
    });
    expect(closedEmpty).toContain('root ::= "{" ws "}" ws');

    const openEmpty = compileSchemaToGbnf({ type: 'object' });
    expect(openEmpty).toContain('root ::= json-object');
    expect(openEmpty).toContain('json-kv ::=');
    expect(openEmpty).toContain('json-value ::=');
    expect(openEmpty).toContain('json-array ::=');
    expect(openEmpty).toContain('string ::=');
    expect(openEmpty).toContain('number ::=');
    expect(openEmpty).toContain('boolean ::=');
    expect(openEmpty).toContain('null ::=');
  });

  it('emits 100% self-contained GBNF primitives for additionalProperties: true and open objects', () => {
    const assertSelfContained = (gbnf: string): void => {
      const defined = new Set<string>();
      const rhsLines: string[] = [];
      for (const line of gbnf.split('\n')) {
        const idx = line.indexOf(' ::= ');
        if (idx === -1) continue;
        defined.add(line.slice(0, idx).trim());
        rhsLines.push(line.slice(idx + 5));
      }
      for (const rhs of rhsLines) {
        const stripped = rhs
          .replace(/"(?:\\.|[^"\\])*"/g, ' ')
          .replace(/\[(?:\\.|[^\]\\])*\]/g, ' ')
          .replace(/\{[0-9,]+\}/g, ' ');
        for (const token of stripped.matchAll(/\b([a-z][a-z0-9-]*)\b/g)) {
          expect(defined.has(token[1])).toBe(true);
        }
      }
    };

    assertSelfContained(compileSchemaToGbnf({ type: 'object' }));
    assertSelfContained(
      compileSchemaToGbnf({
        type: 'object',
        additionalProperties: true,
        properties: { a: { type: 'string' } },
      }),
    );
    assertSelfContained(compileSchemaToGbnf({ type: 'array' }));
  });

  it('preserves earlier tool $defs wrappers when later tool has identically named wrapper with conflicting inner $def', () => {
    const registry: ActionRegistry = {
      domainName: 'defs-wrapper-test',
      systemPromptPreamble: 'Test wrapper defs.',
      tools: [
        {
          name: 'tool_a',
          description: 'Tool A',
          parameters: {
            type: 'object',
            required: ['payload'],
            properties: { payload: { $ref: '#/$defs/outer' } },
            $defs: {
              outer: { $ref: '#/$defs/inner' },
              inner: { type: 'string' },
            },
          },
        },
        {
          name: 'tool_b',
          description: 'Tool B',
          parameters: {
            type: 'object',
            required: ['payload'],
            properties: { payload: { $ref: '#/$defs/outer' } },
            $defs: {
              outer: { $ref: '#/$defs/inner' },
              inner: { type: 'integer' },
            },
          },
        },
      ],
    };

    const root = compileActionRegistryToRootSchema(registry);
    expect(root.$defs?.inner).toEqual({ type: 'string' });
    expect(root.$defs?.outer).toEqual({ $ref: '#/$defs/inner' });
    expect(root.$defs?.tool_b__inner).toEqual({ type: 'integer' });
    expect(root.$defs?.tool_b__outer).toEqual({ $ref: '#/$defs/tool_b__inner' });

    const gbnf = compileSchemaToGbnf(root);
    expect(gbnf).toContain('def-outer');
    expect(gbnf).toContain('def-tool-b-outer');
  });

  it('rejects prototype property names in $ref lookups', () => {
    expect(() =>
      compileSchemaToGbnf({
        $defs: {},
        $ref: '#/$defs/__proto__',
      }),
    ).toThrow(SchemaCompilationError);

    expect(() =>
      compileSchemaToGbnf({
        $defs: {},
        $ref: '#/$defs/toString',
      }),
    ).toThrow(SchemaCompilationError);
  });
});
