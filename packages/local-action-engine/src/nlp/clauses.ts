import { extractAmountAndCurrency } from './currency';
import { extractDateWithSpans } from './dates';
import { expandSpokenNumbers, findSpokenNumberAndSpans } from './spokenNumbers';

export interface SplitClausesOptions {
  referenceDateIso?: string;
  locale?: string;
  defaultCurrency?: string;
}

const CLAUSE_SEPARATOR_REGEX =
  /\s*(?:,\s*and\s+|\s+and\s+|(?:(?<!\d),|,(?!\d))|\s*\+\s*|\s*;\s*|\s+also\s+|\s+plus\s+)\s*/gi;

const MASK_SPACE = ' ';
const MASK_SENTINEL = '\u0001';

interface TextSpan {
  start: number;
  end: number;
}

function maskSpan(
  chars: string[],
  start: number,
  end: number,
  fillChar: string,
): void {
  for (let i = start; i < end && i < chars.length; i++) {
    chars[i] = fillChar;
  }
}

function collectDateAndOrdinalSpans(
  text: string,
  referenceDateIso: string,
  locale: string,
): TextSpan[] {
  const spans: TextSpan[] = [];
  const dateInfo = extractDateWithSpans(text, referenceDateIso, locale);
  for (const span of dateInfo.spans) {
    spans.push({ start: span.start, end: span.end });
  }
  const ordinalRegex = /\b\d{1,2}(?:st|nd|rd|th)\b/gi;
  for (const match of text.matchAll(ordinalRegex)) {
    if (match.index !== undefined) {
      spans.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  return spans;
}

function buildMaskedTextForAmountCheck(
  text: string,
  dateAndOrdinalSpans: readonly TextSpan[],
): string {
  const chars = text.split('');
  for (const span of dateAndOrdinalSpans) {
    maskSpan(chars, span.start, span.end, MASK_SPACE);
  }
  return chars.join('');
}

function buildSeparatorSearchText(
  text: string,
  dateAndOrdinalSpans: readonly TextSpan[],
  maskedText: string,
): string {
  // Use a non-whitespace sentinel so leading/trailing \s* in CLAUSE_SEPARATOR_REGEX
  // stops at true whitespace boundaries and never swallows adjacent date/time tokens.
  const chars = text.split('');
  for (const span of dateAndOrdinalSpans) {
    maskSpan(chars, span.start, span.end, MASK_SENTINEL);
  }
  for (const span of findSpokenNumberAndSpans(maskedText)) {
    maskSpan(chars, span.start, span.end, MASK_SENTINEL);
  }
  return chars.join('');
}

function segmentHasAmount(
  maskedSegment: string,
  defaultCurrency: string,
): boolean {
  const expanded = expandSpokenNumbers(maskedSegment);
  return extractAmountAndCurrency(expanded, defaultCurrency) !== null;
}

export function splitClausesGuarded(
  text: string,
  options?: SplitClausesOptions,
): string[] {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return [];
  }

  const refDate = options?.referenceDateIso ?? '2026-01-01';
  const locale = options?.locale ?? 'en-IN';
  const defaultCurrency = options?.defaultCurrency ?? 'INR';

  const dateAndOrdinalSpans = collectDateAndOrdinalSpans(
    trimmed,
    refDate,
    locale,
  );
  const masked = buildMaskedTextForAmountCheck(trimmed, dateAndOrdinalSpans);
  const separatorSearchText = buildSeparatorSearchText(
    trimmed,
    dateAndOrdinalSpans,
    masked,
  );

  // Locate separator boundaries on separatorSearchText so separators inside dates or
  // spoken-number phrases aren't matched, while preserving unmasked text for slicing.
  const separators: { start: number; end: number; raw: string }[] = [];
  for (const match of separatorSearchText.matchAll(CLAUSE_SEPARATOR_REGEX)) {
    if (match.index !== undefined && match[0].length > 0) {
      separators.push({
        start: match.index,
        end: match.index + match[0].length,
        raw: trimmed.slice(match.index, match.index + match[0].length),
      });
    }
  }

  if (separators.length === 0) {
    return [trimmed];
  }

  const rawSegments: string[] = [];
  const maskedSegments: string[] = [];
  let cursor = 0;

  for (const sep of separators) {
    rawSegments.push(trimmed.slice(cursor, sep.start));
    maskedSegments.push(masked.slice(cursor, sep.start));
    cursor = sep.end;
  }
  rawSegments.push(trimmed.slice(cursor));
  maskedSegments.push(masked.slice(cursor));

  const mergedClauses: string[] = [];
  let currentRaw = rawSegments[0];
  let currentMasked = maskedSegments[0];

  for (let i = 1; i < rawSegments.length; i++) {
    const sepRaw = separators[i - 1].raw;
    const nextRaw = rawSegments[i];
    const nextMasked = maskedSegments[i];

    const leftHasAmount = segmentHasAmount(currentMasked, defaultCurrency);
    const rightHasAmount = segmentHasAmount(nextMasked, defaultCurrency);

    if (leftHasAmount && rightHasAmount) {
      const cleanedCurrent = currentRaw.trim();
      if (cleanedCurrent.length > 0) {
        mergedClauses.push(cleanedCurrent);
      }
      currentRaw = nextRaw;
      currentMasked = nextMasked;
    } else {
      currentRaw = `${currentRaw}${sepRaw}${nextRaw}`;
      currentMasked = `${currentMasked}${sepRaw}${nextMasked}`;
    }
  }

  const finalClause = currentRaw.trim();
  if (finalClause.length > 0) {
    mergedClauses.push(finalClause);
  }

  return mergedClauses;
}
