export interface NormalizeUtteranceOptions {
  stripFillerPrefixes?: boolean;
}

const FILLER_PREFIX_REGEX =
  /^(?:hey|ok|okay|please|pls|kindly|i\s+just|just|log|add|entry|note|record)(?:\s+|[:,]\s*)/i;

export function stripConversationalFillers(text: string): string {
  let current = text.trim();
  while (current.length > 0) {
    const match = FILLER_PREFIX_REGEX.exec(current);
    if (!match) {
      break;
    }
    const rest = current.slice(match[0].length).trim();
    if (rest.length === 0) {
      break;
    }
    current = rest;
  }
  return current;
}

export function normalizeUtterance(
  text: string,
  options?: NormalizeUtteranceOptions,
): string {
  const normalized = text
    .replace(/\u00A0/g, ' ')
    .replace(/[‘’‚]/g, "'")
    .replace(/[“”„]/g, '"')
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

  if (options?.stripFillerPrefixes) {
    return stripConversationalFillers(normalized);
  }
  return normalized;
}
