import { z } from 'zod';
import type {
  ActionProposal,
  ActionRegistry,
  InferenceTier,
  JsonSchema,
  JsonSchemaType,
} from '../types';

export interface SchemaValidationResult {
  valid: boolean;
  errors: string[];
}

export type EngineOutputValidationResult =
  | { ok: true; proposals: ActionProposal[] }
  | { ok: false; errors: string[] };

const ActionEnvelopeItemSchema = z
  .object({
    action: z.string().min(1),
    arguments: z.record(z.string(), z.unknown()),
    confidence: z.number().min(0).max(1).optional(),
    rawTextSpan: z.string().optional(),
  })
  .strict();

const ActionEnvelopeSchema = z
  .object({
    actions: z.array(ActionEnvelopeItemSchema).min(1).max(8),
  })
  .strict();

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stripTrailingCommasOutsideStrings(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    if (ch === ',') {
      let j = i + 1;
      while (j < input.length && /\s/.test(input[j])) {
        j++;
      }
      if (j < input.length && (input[j] === '}' || input[j] === ']')) {
        continue;
      }
    }

    out += ch;
  }

  return out;
}

interface JsonContainerBounds {
  text: string;
  start: number;
  end: number;
}

function extractOutermostJsonContainerWithBounds(
  input: string,
): JsonContainerBounds | null {
  const firstObj = input.indexOf('{');
  const firstArr = input.indexOf('[');
  let start = -1;
  if (firstObj !== -1 && firstArr !== -1) {
    start = Math.min(firstObj, firstArr);
  } else {
    start = Math.max(firstObj, firstArr);
  }

  if (start === -1) {
    return null;
  }

  const openChar = input[start];
  const closeChar = openChar === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return {
          text: input.slice(start, i + 1),
          start,
          end: i + 1,
        };
      }
    }
  }

  return {
    text: input.slice(start).trim(),
    start,
    end: input.length,
  };
}

function tryParseJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function extractFromFenceStart(cleaned: string, jsonStart: number): string {
  const slice = cleaned.slice(jsonStart);
  const bounds = extractOutermostJsonContainerWithBounds(slice);
  const extracted = bounds ? bounds.text : slice.trim();
  return stripTrailingCommasOutsideStrings(extracted).trim();
}

export function repairJsonText(rawText: string): string {
  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  const firstBounds = extractOutermostJsonContainerWithBounds(cleaned);
  const firstRepaired = firstBounds
    ? stripTrailingCommasOutsideStrings(firstBounds.text).trim()
    : cleaned;
  const firstIsValid = firstBounds !== null && tryParseJson(firstRepaired);

  // Check explicitly tagged ```json fences first, then untagged ``` fences before { or [.
  // Never split a fence that lies strictly inside an already-valid outermost JSON container
  // (e.g. triple backticks inside a JSON string field).
  const fenceRegexes = [/```\s*json\s*(?=[{\[])/gi, /```\s*(?=[{\[])/gi];
  let firstInvalidFenceCandidate: string | null = null;

  for (const regex of fenceRegexes) {
    for (const match of cleaned.matchAll(regex)) {
      if (match.index === undefined) {
        continue;
      }
      const fenceStart = match.index;
      if (
        firstIsValid &&
        firstBounds !== null &&
        fenceStart >= firstBounds.start &&
        fenceStart < firstBounds.end
      ) {
        continue;
      }

      const candidate = extractFromFenceStart(
        cleaned,
        fenceStart + match[0].length,
      );
      if (tryParseJson(candidate)) {
        return candidate;
      }
      if (firstInvalidFenceCandidate === null) {
        firstInvalidFenceCandidate = candidate;
      }
    }
  }

  if (firstIsValid) {
    return firstRepaired;
  }

  if (firstInvalidFenceCandidate !== null) {
    return firstInvalidFenceCandidate;
  }

  const firstFenceIdx = cleaned.indexOf('```');
  const firstJsonIdx = firstBounds ? firstBounds.start : Number.POSITIVE_INFINITY;
  if (firstFenceIdx !== -1 && firstFenceIdx < firstJsonIdx) {
    const greedyFenceMatch = /```(?:json)?\s*([\s\S]*)```/i.exec(cleaned);
    if (greedyFenceMatch) {
      cleaned = greedyFenceMatch[1].trim();
    } else {
      cleaned = cleaned
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
    }
    const afterFenceBounds = extractOutermostJsonContainerWithBounds(cleaned);
    const extracted = afterFenceBounds ? afterFenceBounds.text : cleaned;
    return stripTrailingCommasOutsideStrings(extracted).trim();
  }

  return firstRepaired;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function isValidIsoDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return isValidCalendarDate(year, month, day);
}

function isValidIsoDateTimeString(value: string): boolean {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|([+-])(\d{2}):(\d{2}))$/.exec(
      value,
    );
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (!isValidCalendarDate(year, month, day)) {
    return false;
  }
  if (hour > 23 || minute > 59 || second > 59) {
    return false;
  }
  if (match[7] !== 'Z') {
    const offHour = Number(match[9]);
    const offMin = Number(match[10]);
    if (offHour > 23 || offMin > 59) {
      return false;
    }
  }
  return true;
}

function matchesJsonType(value: unknown, expected: JsonSchemaType): boolean {
  switch (expected) {
    case 'object':
      return isPlainObject(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    default:
      return false;
  }
}

function validateNode(
  value: unknown,
  schema: JsonSchema,
  rootSchema: JsonSchema,
  path: string,
  errors: string[],
  activeRefs: Set<string>,
): void {
  if (schema.$ref !== undefined) {
    if (!schema.$ref.startsWith('#/$defs/')) {
      errors.push(`${path}: unsupported $ref "${schema.$ref}"`);
      return;
    }
    const defName = schema.$ref.slice('#/$defs/'.length);
    const defs = rootSchema.$defs;
    const target =
      defs && Object.hasOwn(defs, defName) ? defs[defName] : undefined;
    if (!target) {
      errors.push(`${path}: unresolved $ref "${schema.$ref}"`);
      return;
    }
    if (activeRefs.has(defName)) {
      errors.push(`${path}: circular $ref "${schema.$ref}"`);
      return;
    }
    activeRefs.add(defName);
    validateNode(value, target, rootSchema, path, errors, activeRefs);
    activeRefs.delete(defName);
    return;
  }

  if (schema.const !== undefined && value !== schema.const) {
    errors.push(`${path}: expected constant ${JSON.stringify(schema.const)}`);
    return;
  }

  if (schema.enum !== undefined && !schema.enum.includes(value as string | number | boolean | null)) {
    errors.push(`${path}: value must be one of ${JSON.stringify(schema.enum)}`);
    return;
  }

  if (schema.oneOf !== undefined) {
    let matches = 0;
    for (const variant of schema.oneOf) {
      const subErrors: string[] = [];
      validateNode(value, variant, rootSchema, path, subErrors, activeRefs);
      if (subErrors.length === 0) {
        matches++;
      }
    }
    if (matches !== 1) {
      errors.push(`${path}: expected value to match exactly one schema in oneOf (matched ${matches})`);
    }
    return;
  }

  if (schema.anyOf !== undefined) {
    let matched = false;
    for (const variant of schema.anyOf) {
      const subErrors: string[] = [];
      validateNode(value, variant, rootSchema, path, subErrors, activeRefs);
      if (subErrors.length === 0) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      errors.push(`${path}: expected value to match at least one schema in anyOf`);
    }
    return;
  }

  if (schema.type !== undefined) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowed.some((t) => matchesJsonType(value, t))) {
      errors.push(`${path}: expected type ${allowed.join(' | ')}`);
      return;
    }
  }

  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push(`${path}: string length ${value.length} < minLength ${schema.minLength}`);
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      errors.push(`${path}: string length ${value.length} > maxLength ${schema.maxLength}`);
    }
    if (schema.format === 'date' && !isValidIsoDateString(value)) {
      errors.push(`${path}: invalid ISO date "${value}"`);
    }
    if (schema.format === 'date-time' && !isValidIsoDateTimeString(value)) {
      errors.push(`${path}: invalid ISO date-time "${value}"`);
    }
  }

  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) {
      errors.push(`${path}: value ${value} < minimum ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      errors.push(`${path}: value ${value} > maximum ${schema.maximum}`);
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push(`${path}: array length ${value.length} < minItems ${schema.minItems}`);
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      errors.push(`${path}: array length ${value.length} > maxItems ${schema.maxItems}`);
    }
    if (schema.items) {
      for (let i = 0; i < value.length; i++) {
        validateNode(
          value[i],
          schema.items,
          rootSchema,
          `${path}[${i}]`,
          errors,
          activeRefs,
        );
      }
    }
  }

  if (isPlainObject(value)) {
    const props = schema.properties ?? {};
    for (const reqKey of schema.required ?? []) {
      if (!Object.hasOwn(value, reqKey) || value[reqKey] === undefined) {
        errors.push(`${path}: missing required property "${reqKey}"`);
      }
    }

    for (const [key, propVal] of Object.entries(value)) {
      if (Object.hasOwn(props, key)) {
        validateNode(
          propVal,
          props[key],
          rootSchema,
          `${path}.${key}`,
          errors,
          activeRefs,
        );
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}: unexpected additional property "${key}"`);
      }
    }
  }
}

export function validateJsonAgainstSchema(
  value: unknown,
  schema: JsonSchema,
  rootSchema: JsonSchema = schema,
): SchemaValidationResult {
  const errors: string[] = [];
  validateNode(value, schema, rootSchema, '$', errors, new Set<string>());
  return {
    valid: errors.length === 0,
    errors,
  };
}

function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

export function validateAndNormalizeEngineOutput(
  rawText: string,
  registry: ActionRegistry,
  sourceTier: InferenceTier,
  defaultConfidence = 0.9,
): EngineOutputValidationResult {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return { ok: false, errors: ['Model output is empty.'] };
  }

  const repaired = repairJsonText(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(repaired);
  } catch {
    return { ok: false, errors: ['Output could not be parsed as valid JSON.'] };
  }

  if (
    isPlainObject(parsed) &&
    typeof parsed.action === 'string' &&
    'arguments' in parsed &&
    !('actions' in parsed)
  ) {
    parsed = { actions: [parsed] };
  }

  const envelopeResult = ActionEnvelopeSchema.safeParse(parsed);
  if (!envelopeResult.success) {
    const errors = envelopeResult.error.issues.map((issue) => {
      const issuePath = issue.path.length > 0 ? issue.path.join('.') : 'root';
      return `${issuePath}: ${issue.message}`;
    });
    return { ok: false, errors };
  }

  const toolByName = new Map(registry.tools.map((t) => [t.name, t]));
  const proposals: ActionProposal[] = [];
  const validationErrors: string[] = [];

  for (let i = 0; i < envelopeResult.data.actions.length; i++) {
    const item = envelopeResult.data.actions[i];
    const tool = toolByName.get(item.action);
    if (!tool) {
      validationErrors.push(`actions[${i}]: unknown tool "${item.action}"`);
      continue;
    }

    const schemaCheck = validateJsonAgainstSchema(
      item.arguments,
      tool.parameters,
      tool.parameters,
    );
    if (!schemaCheck.valid) {
      for (const err of schemaCheck.errors) {
        validationErrors.push(`actions[${i}].arguments (${err})`);
      }
      continue;
    }

    if (tool.validate && !tool.validate(item.arguments)) {
      validationErrors.push(
        `actions[${i}].arguments: failed custom tool.validate check for "${tool.name}"`,
      );
      continue;
    }

    const proposal: ActionProposal = {
      action: item.action,
      arguments: item.arguments,
      confidence: clampConfidence(item.confidence ?? defaultConfidence),
      sourceTier,
      ...(item.rawTextSpan !== undefined ? { rawTextSpan: item.rawTextSpan } : {}),
    };
    proposals.push(proposal);
  }

  if (validationErrors.length > 0) {
    return { ok: false, errors: validationErrors };
  }

  return { ok: true, proposals };
}
