import type { ActionRegistry, JsonSchema, JsonSchemaType } from '../types';

export class SchemaCompilationError extends Error {
  public readonly schemaPath?: string;

  constructor(message: string, schemaPath?: string) {
    super(schemaPath ? `${message} (at ${schemaPath})` : message);
    this.name = 'SchemaCompilationError';
    this.schemaPath = schemaPath;
  }
}

const DEFAULT_MAX_ACTIONS = 8;

function cloneJsonSchema(schema: JsonSchema): JsonSchema {
  return JSON.parse(JSON.stringify(schema)) as JsonSchema;
}

function rewriteRefs(node: unknown, refMap: Map<string, string>): void {
  if (!node || typeof node !== 'object') {
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      rewriteRefs(item, refMap);
    }
    return;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.$ref === 'string' && obj.$ref.startsWith('#/$defs/')) {
    const defName = obj.$ref.slice('#/$defs/'.length);
    const mapped = refMap.get(defName);
    if (mapped) {
      obj.$ref = `#/$defs/${mapped}`;
    }
  }
  for (const [key, value] of Object.entries(obj)) {
    if (key !== '$ref') {
      rewriteRefs(value, refMap);
    }
  }
}

export function compileActionRegistryToRootSchema(
  registry: ActionRegistry,
): JsonSchema {
  if (!registry || !Array.isArray(registry.tools) || registry.tools.length === 0) {
    throw new SchemaCompilationError(
      'ActionRegistry must define at least one tool.',
      'registry.tools',
    );
  }

  const seenNames = new Set<string>();
  const mergedDefs: Record<string, JsonSchema> = {};
  const actionVariants: JsonSchema[] = [];

  for (let i = 0; i < registry.tools.length; i++) {
    const tool = registry.tools[i];
    if (!tool || typeof tool.name !== 'string' || tool.name.trim().length === 0) {
      throw new SchemaCompilationError(
        'Tool definition must have a non-empty name.',
        `registry.tools[${i}].name`,
      );
    }
    if (seenNames.has(tool.name)) {
      throw new SchemaCompilationError(
        `Duplicate tool name "${tool.name}" in ActionRegistry.`,
        `registry.tools[${i}].name`,
      );
    }
    seenNames.add(tool.name);

    const clonedParams = cloneJsonSchema(tool.parameters);
    const refMap = new Map<string, string>();

    if (clonedParams.$defs) {
      const defEntries = Object.entries(clonedParams.$defs);
      const renamed = new Set<string>();
      const allocatedNames = new Set<string>(Object.keys(mergedDefs));
      for (const [defName] of defEntries) {
        refMap.set(defName, defName);
        allocatedNames.add(defName);
      }

      const allocateCandidate = (defName: string): string => {
        let candidate = `${tool.name}__${defName}`;
        let suffix = 1;
        while (allocatedNames.has(candidate)) {
          candidate = `${tool.name}__${defName}_${suffix++}`;
        }
        allocatedNames.add(candidate);
        return candidate;
      };

      let changed = true;
      while (changed) {
        changed = false;
        for (const [defName, defSchema] of defEntries) {
          if (renamed.has(defName) || !Object.hasOwn(mergedDefs, defName)) {
            continue;
          }
          const candidateSchema = cloneJsonSchema(defSchema);
          rewriteRefs(candidateSchema, refMap);
          if (
            JSON.stringify(mergedDefs[defName]) !==
            JSON.stringify(candidateSchema)
          ) {
            renamed.add(defName);
            refMap.set(defName, allocateCandidate(defName));
            changed = true;
          }
        }
      }

      for (const [defName, defSchema] of defEntries) {
        const mappedName = refMap.get(defName)!;
        if (!Object.hasOwn(mergedDefs, mappedName)) {
          rewriteRefs(defSchema, refMap);
          Object.defineProperty(mergedDefs, mappedName, {
            value: defSchema,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
      }

      delete clonedParams.$defs;
      if (refMap.size > 0) {
        rewriteRefs(clonedParams, refMap);
      }
    }

    actionVariants.push({
      type: 'object',
      additionalProperties: false,
      required: ['action', 'arguments'],
      properties: {
        action: { const: tool.name },
        arguments: clonedParams,
      },
    });
  }

  const rootSchema: JsonSchema = {
    type: 'object',
    additionalProperties: false,
    required: ['actions'],
    properties: {
      actions: {
        type: 'array',
        minItems: 1,
        maxItems: DEFAULT_MAX_ACTIONS,
        items:
          actionVariants.length === 1
            ? actionVariants[0]
            : { oneOf: actionVariants },
      },
    },
  };

  if (Object.keys(mergedDefs).length > 0) {
    rootSchema.$defs = mergedDefs;
  }

  return rootSchema;
}

function escapeGbnfLiteralContent(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\') {
      out += '\\\\';
    } else if (ch === '"') {
      out += '\\"';
    } else if (ch === '\n') {
      out += '\\n';
    } else if (ch === '\r') {
      out += '\\r';
    } else if (ch === '\t') {
      out += '\\t';
    } else {
      out += ch;
    }
  }
  return out;
}

function jsonLiteralToGbnf(value: string | number | boolean | null): string {
  const jsonText = JSON.stringify(value);
  return `"${escapeGbnfLiteralContent(jsonText)}"`;
}

function sanitizeRuleName(raw: string): string {
  const normalized = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!normalized || !/^[a-z]/.test(normalized)) {
    return `rule-${normalized || 'anon'}`;
  }
  return normalized;
}

export class JsonSchemaToGbnfCompiler {
  private rules = new Map<string, string>();
  private ruleCounter = 0;
  private usedPrimitives = new Set<string>();
  private rootDefs: Record<string, JsonSchema> = {};
  private resolvingRefs = new Set<string>();
  private refRuleNames = new Map<string, string>();

  public compile(schema: JsonSchema): string {
    this.rules.clear();
    this.ruleCounter = 0;
    this.usedPrimitives.clear();
    this.rootDefs = schema.$defs ?? {};
    this.resolvingRefs.clear();
    this.refRuleNames.clear();

    const rootBody = this.compileNode(schema, 'root', 'root', true);

    const lines: string[] = [`root ::= ${rootBody}`];
    for (const [name, body] of this.rules.entries()) {
      if (name !== 'root') {
        lines.push(`${name} ::= ${body}`);
      }
    }

    const primitiveOrder = [
      'string-char',
      'string',
      'iso-date',
      'iso-date-time',
      'pos-number',
      'number',
      'pos-integer',
      'integer',
      'boolean',
      'null',
      'json-kv',
      'json-object',
      'json-array',
      'json-value',
    ];

    for (const prim of primitiveOrder) {
      if (this.usedPrimitives.has(prim)) {
        lines.push(`${prim} ::= ${this.getPrimitiveDefinition(prim)}`);
      }
    }

    lines.push('ws ::= [ \\t\\n]{0,1}');
    return lines.join('\n');
  }

  private allocateRuleName(hint: string): string {
    const base = sanitizeRuleName(hint);
    const reserved = new Set([
      'root',
      'ws',
      'string-char',
      'string',
      'iso-date',
      'iso-date-time',
      'pos-number',
      'number',
      'pos-integer',
      'integer',
      'boolean',
      'null',
      'json-kv',
      'json-object',
      'json-array',
      'json-value',
    ]);
    if (!this.rules.has(base) && !reserved.has(base)) {
      return base;
    }
    let idx = ++this.ruleCounter;
    let candidate = `${base}-${idx}`;
    while (this.rules.has(candidate) || reserved.has(candidate)) {
      idx = ++this.ruleCounter;
      candidate = `${base}-${idx}`;
    }
    return candidate;
  }

  private defineRule(hint: string, body: string): string {
    const name = this.allocateRuleName(hint);
    this.rules.set(name, body);
    return name;
  }

  private markPrimitive(name: string): string {
    if (this.usedPrimitives.has(name)) {
      return name;
    }
    this.usedPrimitives.add(name);
    if (name === 'json-object') {
      this.markPrimitive('json-kv');
      this.markPrimitive('json-value');
    } else if (name === 'json-array') {
      this.markPrimitive('json-value');
    } else if (name === 'json-kv') {
      this.markPrimitive('string');
      this.markPrimitive('json-value');
    } else if (name === 'json-value') {
      this.markPrimitive('string');
      this.markPrimitive('number');
      this.markPrimitive('boolean');
      this.markPrimitive('null');
      this.markPrimitive('json-object');
      this.markPrimitive('json-array');
    }
    return name;
  }

  private getPrimitiveDefinition(name: string): string {
    switch (name) {
      case 'string-char':
        return '[^"\\\\\\x7F\\x00-\\x1F] | "\\\\" (["\\\\/bfnrt] | "u" [0-9a-fA-F]{4})';
      case 'string':
        return '"\\"" ( [^"\\\\\\x7F\\x00-\\x1F] | "\\\\" (["\\\\/bfnrt] | "u" [0-9a-fA-F]{4}) )* "\\"" ws';
      case 'iso-date':
        return '"\\"" [0-9]{4} "-" ("0"[1-9] | "1"[0-2]) "-" ("0"[1-9] | [12][0-9] | "3"[01]) "\\"" ws';
      case 'iso-date-time':
        return '"\\"" [0-9]{4} "-" ("0"[1-9] | "1"[0-2]) "-" ("0"[1-9] | [12][0-9] | "3"[01]) "T" ([01][0-9] | "2"[0-3]) ":" [0-5][0-9] ":" [0-5][0-9] ("." [0-9]{1,6})? ("Z" | [+-] ([01][0-9] | "2"[0-3]) ":" [0-5][0-9]) "\\"" ws';
      case 'pos-number':
        return '([0] | [1-9] [0-9]{0,11}) ("." [0-9]{1,4})? ws';
      case 'number':
        return '("-"? ([0] | [1-9] [0-9]{0,11})) ("." [0-9]{1,4})? ws';
      case 'pos-integer':
        return '([0] | [1-9] [0-9]{0,11}) ws';
      case 'integer':
        return '("-"? ([0] | [1-9] [0-9]{0,11})) ws';
      case 'boolean':
        return '("true" | "false") ws';
      case 'null':
        return '"null" ws';
      case 'json-kv':
        return 'string ":" ws json-value';
      case 'json-object':
        return '"{" ws (json-kv ("," ws json-kv)*)? "}" ws';
      case 'json-array':
        return '"[" ws (json-value ("," ws json-value)*)? "]" ws';
      case 'json-value':
        return 'string | number | boolean | null | json-object | json-array';
      default:
        throw new SchemaCompilationError(`Unknown primitive rule: ${name}`);
    }
  }

  private compileNode(
    schema: JsonSchema,
    hint: string,
    path: string,
    inlineRoot = false,
  ): string {
    if (!schema || typeof schema !== 'object') {
      throw new SchemaCompilationError('Schema node must be an object.', path);
    }

    if (schema.$ref !== undefined) {
      return this.compileRef(schema.$ref, path);
    }

    if (schema.const !== undefined) {
      return `${jsonLiteralToGbnf(schema.const)} ws`;
    }

    if (schema.enum !== undefined) {
      if (!Array.isArray(schema.enum) || schema.enum.length === 0) {
        throw new SchemaCompilationError(
          'enum must be a non-empty array.',
          `${path}.enum`,
        );
      }
      const alts = schema.enum.map((v) => jsonLiteralToGbnf(v));
      return alts.length === 1 ? `${alts[0]} ws` : `(${alts.join(' | ')}) ws`;
    }

    if (schema.oneOf !== undefined) {
      return this.compileUnion(schema.oneOf, hint, `${path}.oneOf`, inlineRoot);
    }

    if (schema.anyOf !== undefined) {
      return this.compileUnion(schema.anyOf, hint, `${path}.anyOf`, inlineRoot);
    }

    if (Array.isArray(schema.type)) {
      if (schema.type.length === 0) {
        throw new SchemaCompilationError(
          'type array must not be empty.',
          `${path}.type`,
        );
      }
      const branches = schema.type.map((t, idx) =>
        this.compileTypedSchema({ ...schema, type: t }, `${hint}-${t}`, `${path}.type[${idx}]`, false),
      );
      return branches.length === 1 ? branches[0] : `(${branches.join(' | ')})`;
    }

    if (schema.type !== undefined) {
      return this.compileTypedSchema(
        { ...schema, type: schema.type },
        hint,
        path,
        inlineRoot,
      );
    }

    // Infer type if properties/items present without explicit type
    if (schema.properties !== undefined || schema.required !== undefined) {
      return this.compileTypedSchema({ ...schema, type: 'object' }, hint, path, inlineRoot);
    }
    if (schema.items !== undefined || schema.minItems !== undefined || schema.maxItems !== undefined) {
      return this.compileTypedSchema({ ...schema, type: 'array' }, hint, path, inlineRoot);
    }

    return this.markPrimitive('json-value');
  }

  private compileRef(ref: string, path: string): string {
    if (!ref.startsWith('#/$defs/')) {
      throw new SchemaCompilationError(
        `Unsupported or invalid $ref "${ref}". Expected "#/$defs/<name>".`,
        `${path}.$ref`,
      );
    }
    const defName = ref.slice('#/$defs/'.length);
    const target = Object.hasOwn(this.rootDefs, defName)
      ? this.rootDefs[defName]
      : undefined;
    if (!target) {
      throw new SchemaCompilationError(
        `Unresolved $ref "${ref}".`,
        `${path}.$ref`,
      );
    }
    if (this.resolvingRefs.has(defName)) {
      throw new SchemaCompilationError(
        `Circular $ref detected for "${ref}".`,
        `${path}.$ref`,
      );
    }
    const existingRule = this.refRuleNames.get(defName);
    if (existingRule) {
      return existingRule;
    }

    this.resolvingRefs.add(defName);
    try {
      const ruleName = this.allocateRuleName(`def-${defName}`);
      this.rules.set(ruleName, 'string'); // placeholder to reserve slot cleanly
      const body = this.compileNode(target, `def-${defName}`, `#/$defs/${defName}`, true);
      this.rules.set(ruleName, body);
      this.refRuleNames.set(defName, ruleName);
      return ruleName;
    } finally {
      this.resolvingRefs.delete(defName);
    }
  }

  private compileUnion(
    variants: JsonSchema[],
    hint: string,
    path: string,
    inlineRoot: boolean,
  ): string {
    if (!Array.isArray(variants) || variants.length === 0) {
      throw new SchemaCompilationError(
        'Union (oneOf/anyOf) must be a non-empty array.',
        path,
      );
    }
    const compiled = variants.map((variant, idx) => {
      const expr = this.compileNode(variant, `${hint}-v${idx}`, `${path}[${idx}]`, false);
      return expr;
    });
    const unionExpr = compiled.join(' | ');
    if (inlineRoot || compiled.length === 1) {
      return unionExpr;
    }
    return this.defineRule(`${hint}-union`, unionExpr);
  }

  private compileTypedSchema(
    schema: JsonSchema & { type: JsonSchemaType },
    hint: string,
    path: string,
    inlineRoot: boolean,
  ): string {
    switch (schema.type) {
      case 'string':
        return this.compileString(schema, path);
      case 'number':
        this.validateNumericBounds(schema, path);
        return schema.minimum !== undefined && schema.minimum >= 0
          ? this.markPrimitive('pos-number')
          : this.markPrimitive('number');
      case 'integer':
        this.validateNumericBounds(schema, path);
        return schema.minimum !== undefined && schema.minimum >= 0
          ? this.markPrimitive('pos-integer')
          : this.markPrimitive('integer');
      case 'boolean':
        return this.markPrimitive('boolean');
      case 'null':
        return this.markPrimitive('null');
      case 'array':
        return this.compileArray(schema, hint, path, inlineRoot);
      case 'object':
        return this.compileObject(schema, hint, path, inlineRoot);
      default:
        throw new SchemaCompilationError(
          `Unsupported JSON Schema type "${String(schema.type)}".`,
          `${path}.type`,
        );
    }
  }

  private validateNumericBounds(schema: JsonSchema, path: string): void {
    if (
      schema.minimum !== undefined &&
      schema.maximum !== undefined &&
      schema.minimum > schema.maximum
    ) {
      throw new SchemaCompilationError(
        `Invalid numeric bounds: minimum (${schema.minimum}) > maximum (${schema.maximum}).`,
        path,
      );
    }
  }

  private compileString(schema: JsonSchema, path: string): string {
    if (schema.format === 'date') {
      return this.markPrimitive('iso-date');
    }
    if (schema.format === 'date-time') {
      return this.markPrimitive('iso-date-time');
    }

    const min = schema.minLength;
    const max = schema.maxLength;
    if (min !== undefined && (!Number.isInteger(min) || min < 0)) {
      throw new SchemaCompilationError(
        `Invalid minLength: ${String(min)}.`,
        `${path}.minLength`,
      );
    }
    if (max !== undefined && (!Number.isInteger(max) || max < 0)) {
      throw new SchemaCompilationError(
        `Invalid maxLength: ${String(max)}.`,
        `${path}.maxLength`,
      );
    }
    if (min !== undefined && max !== undefined && min > max) {
      throw new SchemaCompilationError(
        `Invalid string length bounds: minLength (${min}) > maxLength (${max}).`,
        path,
      );
    }

    if (min === undefined && max === undefined) {
      return this.markPrimitive('string');
    }

    this.markPrimitive('string-char');
    if (min !== undefined && max !== undefined) {
      return `"\\"" string-char{${min},${max}} "\\"" ws`;
    }
    if (min !== undefined) {
      if (min === 0) {
        return this.markPrimitive('string');
      }
      if (min === 1) {
        return `"\\"" string-char+ "\\"" ws`;
      }
      return `"\\"" string-char{${min}} string-char* "\\"" ws`;
    }
    return `"\\"" string-char{0,${max}} "\\"" ws`;
  }

  private compileArray(
    schema: JsonSchema,
    hint: string,
    path: string,
    inlineRoot: boolean,
  ): string {
    const min = schema.minItems;
    const max = schema.maxItems;
    if (min !== undefined && (!Number.isInteger(min) || min < 0)) {
      throw new SchemaCompilationError(
        `Invalid minItems: ${String(min)}.`,
        `${path}.minItems`,
      );
    }
    if (max !== undefined && (!Number.isInteger(max) || max < 0)) {
      throw new SchemaCompilationError(
        `Invalid maxItems: ${String(max)}.`,
        `${path}.maxItems`,
      );
    }
    if (min !== undefined && max !== undefined && min > max) {
      throw new SchemaCompilationError(
        `Invalid array bounds: minItems (${min}) > maxItems (${max}).`,
        path,
      );
    }

    if (max === 0) {
      const emptyExpr = '"[" ws "]" ws';
      return inlineRoot ? emptyExpr : this.defineRule(`${hint}-arr`, emptyExpr);
    }

    const itemExpr = schema.items
      ? this.compileNode(schema.items, `${hint}-item`, `${path}.items`, false)
      : this.markPrimitive('json-value');

    let body: string;
    const effectiveMin = min ?? 0;

    if (effectiveMin >= 1 && max !== undefined) {
      if (effectiveMin === 1 && max === 1) {
        body = `"[" ws ${itemExpr} "]" ws`;
      } else {
        body = `"[" ws ${itemExpr} ("," ws ${itemExpr}){${effectiveMin - 1},${max - 1}} "]" ws`;
      }
    } else if (effectiveMin >= 1 && max === undefined) {
      if (effectiveMin === 1) {
        body = `"[" ws ${itemExpr} ("," ws ${itemExpr})* "]" ws`;
      } else {
        body = `"[" ws ${itemExpr} ("," ws ${itemExpr}){${effectiveMin - 1}} ("," ws ${itemExpr})* "]" ws`;
      }
    } else if (max !== undefined) {
      if (max === 1) {
        body = `"[" ws ${itemExpr}? "]" ws`;
      } else {
        body = `"[" ws (${itemExpr} ("," ws ${itemExpr}){0,${max - 1}})? "]" ws`;
      }
    } else {
      body = `"[" ws (${itemExpr} ("," ws ${itemExpr})*)? "]" ws`;
    }

    return inlineRoot ? body : this.defineRule(`${hint}-arr`, body);
  }

  private compileObject(
    schema: JsonSchema,
    hint: string,
    path: string,
    inlineRoot: boolean,
  ): string {
    const props = schema.properties ?? {};
    const propKeys = Object.keys(props);
    const requiredSet = new Set<string>();
    const requiredKeys: string[] = [];

    for (const key of schema.required ?? []) {
      if (!requiredSet.has(key)) {
        requiredSet.add(key);
        requiredKeys.push(key);
      }
    }

    const optionalKeys = propKeys.filter((k) => !requiredSet.has(k));

    if (requiredKeys.length === 0 && propKeys.length === 0) {
      if (schema.additionalProperties === false) {
        const emptyObj = '"{" ws "}" ws';
        return inlineRoot ? emptyObj : this.defineRule(`${hint}-obj`, emptyObj);
      }
      return this.markPrimitive('json-object');
    }

    if (requiredKeys.length === 0 && optionalKeys.length > 0) {
      const kvAlternatives = optionalKeys.map((key) => {
        const valExpr = this.compileNode(
          props[key],
          `${hint}-${key}`,
          `${path}.properties.${key}`,
          false,
        );
        return `(${jsonLiteralToGbnf(key)} ws ":" ws ${valExpr})`;
      });
      if (schema.additionalProperties === true) {
        this.markPrimitive('json-kv');
        kvAlternatives.push('json-kv');
      }
      const kvRuleName = this.defineRule(`${hint}-kv`, kvAlternatives.join(' | '));
      let objBody: string;
      if (schema.additionalProperties === true) {
        objBody = `"{" ws (${kvRuleName} ("," ws ${kvRuleName})*)? "}" ws`;
      } else if (optionalKeys.length === 1) {
        objBody = `"{" ws ${kvRuleName}? "}" ws`;
      } else {
        objBody = `"{" ws (${kvRuleName} ("," ws ${kvRuleName}){0,${optionalKeys.length - 1}})? "}" ws`;
      }
      return inlineRoot ? objBody : this.defineRule(`${hint}-obj`, objBody);
    }

    const reqParts = requiredKeys.map((key) => {
      const propSchema = Object.hasOwn(props, key) ? props[key] : undefined;
      const valExpr = propSchema
        ? this.compileNode(propSchema, `${hint}-${key}`, `${path}.properties.${key}`, false)
        : this.markPrimitive('json-value');
      return `${jsonLiteralToGbnf(key)} ws ":" ws ${valExpr}`;
    });

    const optParts = optionalKeys.map((key) => {
      const valExpr = this.compileNode(
        props[key],
        `${hint}-${key}`,
        `${path}.properties.${key}`,
        false,
      );
      return `("," ws ${jsonLiteralToGbnf(key)} ws ":" ws ${valExpr})?`;
    });

    const extraParts: string[] = [];
    if (schema.additionalProperties === true) {
      this.markPrimitive('json-kv');
      extraParts.push('("," ws json-kv)*');
    }

    const parts = [reqParts.join(' "," ws '), ...optParts, ...extraParts].filter(
      (p) => p.length > 0,
    );
    const objBody = `"{" ws ${parts.join(' ')} "}" ws`;

    return inlineRoot ? objBody : this.defineRule(`${hint}-obj`, objBody);
  }
}

export function compileSchemaToGbnf(schema: JsonSchema): string {
  const compiler = new JsonSchemaToGbnfCompiler();
  return compiler.compile(schema);
}
