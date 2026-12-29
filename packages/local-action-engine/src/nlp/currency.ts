export interface AmountCurrencyResult {
  amount: number;
  currency: string;
  hasExplicitCurrency: boolean;
  matchedSpan: string;
  strippedText: string;
}

const MULTIPLIERS: Record<string, number> = {
  hundred: 100,
  k: 1_000,
  thousand: 1_000,
  l: 100_000,
  lac: 100_000,
  lacs: 100_000,
  lakh: 100_000,
  lakhs: 100_000,
  mn: 1_000_000,
  million: 1_000_000,
  cr: 10_000_000,
  crore: 10_000_000,
  crores: 10_000_000,
};

function mapPrefixCurrency(token: string): string | null {
  const normalized = token.trim().toUpperCase().replace(/\.$/, '');
  switch (normalized) {
    case 'S$':
    case 'SGD':
      return 'SGD';
    case 'C$':
    case 'CAD':
      return 'CAD';
    case 'A$':
    case 'AUD':
      return 'AUD';
    case 'US$':
    case '$':
    case 'USD':
      return 'USD';
    case '₹':
    case 'RS':
    case 'INR':
      return 'INR';
    case '€':
    case 'EUR':
      return 'EUR';
    case '£':
    case 'GBP':
      return 'GBP';
    case 'AED':
      return 'AED';
    case '¥':
    case 'JPY':
      return 'JPY';
    case '₩':
    case 'KRW':
      return 'KRW';
    default:
      return null;
  }
}

function mapSuffixCurrency(token: string, defaultCurrency: string): string | null {
  const normalized = token.trim().toLowerCase().replace(/\.$/, '');
  switch (normalized) {
    case 'inr':
    case 'rs':
    case 'rupee':
    case 'rupees':
      return 'INR';
    case 'bucks':
      return defaultCurrency === 'USD' ? 'USD' : 'INR';
    case 'usd':
    case 'dollar':
    case 'dollars':
      return 'USD';
    case 'eur':
    case 'euro':
    case 'euros':
      return 'EUR';
    case 'gbp':
    case 'pound':
    case 'pounds':
      return 'GBP';
    case 'aed':
    case 'dirham':
    case 'dirhams':
      return 'AED';
    case 'sgd':
      return 'SGD';
    case 'cad':
      return 'CAD';
    case 'aud':
      return 'AUD';
    case 'jpy':
    case 'yen':
      return 'JPY';
    case 'krw':
    case 'won':
      return 'KRW';
    default:
      return null;
  }
}

const AMOUNT_CANDIDATE_REGEX =
  /(?:(?<prefix>S\$|C\$|A\$|US\$|₹|€|£|¥|₩|\$|\b(?:Rs\.?|INR|USD|EUR|GBP|AED|SGD|CAD|AUD|JPY|KRW))\s*)?(?<num>(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d+)?)(?:\s*(?<mult>hundred|thousand|lakhs?|lacs?|millions?|crores?|cr|mn|k|l)\b)?(?:\s*(?<suffix>(?:INR|rupees?|bucks|USD|dollars?|EUR|euros?|GBP|pounds?|AED|dirhams?|SGD|CAD|AUD|JPY|yen|KRW|won)\b|Rs\.?(?=\s|$|[,;!?])))?/gi;

const QUANTITY_UNIT_AFTER_REGEX =
  /^\s+(?:coffees?|cups?|samosas?|chais?|items?|tickets?|people|persons?|pcs|pieces?|plates?|bottles?|rides?|trips?|km|kms|kg|kgs|mins?|minutes?|hrs?|hours?|days?|weeks?|months?|years?)\b/i;

interface AmountCandidate {
  amount: number;
  currency: string;
  hasExplicitCurrency: boolean;
  hasMultiplier: boolean;
  followedByQuantityUnit: boolean;
  start: number;
  end: number;
}

export function extractAmountAndCurrency(
  text: string,
  defaultCurrency = 'INR',
): AmountCurrencyResult | null {
  const candidates: AmountCandidate[] = [];

  for (const match of text.matchAll(AMOUNT_CANDIDATE_REGEX)) {
    if (match.index === undefined || !match.groups?.num) {
      continue;
    }

    const start = match.index;
    const end = start + match[0].length;

    // Avoid matching partial digits inside larger numbers/codes like "2026" or "12th"
    const charBefore = start > 0 ? text[start - 1] : '';
    const charAfter = end < text.length ? text[end] : '';
    if (!match.groups.prefix && /[A-Za-z0-9.]/.test(charBefore)) {
      continue;
    }
    if (!match.groups.suffix && !match.groups.mult && /[A-Za-z0-9]/.test(charAfter)) {
      continue;
    }

    const numericRaw = match.groups.num.replace(/,/g, '');
    const baseNum = Number.parseFloat(numericRaw);
    if (!Number.isFinite(baseNum) || baseNum <= 0) {
      continue;
    }

    const multKey = match.groups.mult?.toLowerCase();
    const multiplier = multKey ? (MULTIPLIERS[multKey] ?? 1) : 1;
    const amount = Math.round(baseNum * multiplier * 10000) / 10000;
    if (!Number.isFinite(amount) || amount <= 0) {
      continue;
    }

    const prefixCurrency = match.groups.prefix
      ? mapPrefixCurrency(match.groups.prefix)
      : null;
    const suffixCurrency = match.groups.suffix
      ? mapSuffixCurrency(match.groups.suffix, defaultCurrency)
      : null;
    const resolvedCurrency = prefixCurrency ?? suffixCurrency ?? defaultCurrency;
    const hasExplicitCurrency = prefixCurrency !== null || suffixCurrency !== null;

    const trailingText = text.slice(end);
    const followedByQuantityUnit =
      !hasExplicitCurrency &&
      !multKey &&
      QUANTITY_UNIT_AFTER_REGEX.test(trailingText);

    candidates.push({
      amount,
      currency: resolvedCurrency,
      hasExplicitCurrency,
      hasMultiplier: Boolean(multKey),
      followedByQuantityUnit,
      start,
      end,
    });
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => {
    if (a.hasExplicitCurrency !== b.hasExplicitCurrency) {
      return a.hasExplicitCurrency ? -1 : 1;
    }
    if (a.followedByQuantityUnit !== b.followedByQuantityUnit) {
      return a.followedByQuantityUnit ? 1 : -1;
    }
    if (a.hasMultiplier !== b.hasMultiplier) {
      return a.hasMultiplier ? -1 : 1;
    }
    if (a.amount !== b.amount) {
      return b.amount - a.amount;
    }
    return a.start - b.start;
  });

  const best = candidates[0];
  const matchedSpan = text.slice(best.start, best.end).trim();
  const strippedText = `${text.slice(0, best.start)} ${text.slice(best.end)}`
    .replace(/\s+/g, ' ')
    .trim();

  return {
    amount: best.amount,
    currency: best.currency,
    hasExplicitCurrency: best.hasExplicitCurrency,
    matchedSpan,
    strippedText,
  };
}
