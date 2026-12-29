export interface CurrencyMeta {
  code: string;
  symbol: string;
  exponent: number;
  defaultLocale: string;
}

export const CURRENCY_META: Readonly<Record<string, CurrencyMeta>> = {
  INR: { code: 'INR', symbol: '₹', exponent: 2, defaultLocale: 'en-IN' },
  USD: { code: 'USD', symbol: '$', exponent: 2, defaultLocale: 'en-US' },
  EUR: { code: 'EUR', symbol: '€', exponent: 2, defaultLocale: 'en-IE' },
  GBP: { code: 'GBP', symbol: '£', exponent: 2, defaultLocale: 'en-GB' },
  AED: { code: 'AED', symbol: 'AED ', exponent: 2, defaultLocale: 'en-AE' },
  SGD: { code: 'SGD', symbol: 'S$', exponent: 2, defaultLocale: 'en-SG' },
  CAD: { code: 'CAD', symbol: 'C$', exponent: 2, defaultLocale: 'en-CA' },
  AUD: { code: 'AUD', symbol: 'A$', exponent: 2, defaultLocale: 'en-AU' },
  JPY: { code: 'JPY', symbol: '¥', exponent: 0, defaultLocale: 'ja-JP' },
  KRW: { code: 'KRW', symbol: '₩', exponent: 0, defaultLocale: 'ko-KR' },
};

export const SUPPORTED_CURRENCY_CODES = Object.keys(CURRENCY_META);

// Static offline pivot rates (units per 1 USD) used only when a foreign-currency
// transaction is logged without an explicit user-supplied exchangeRate.
const OFFLINE_USD_PIVOT_RATES: Readonly<Record<string, number>> = {
  USD: 1,
  INR: 85,
  EUR: 0.92,
  GBP: 0.79,
  AED: 3.6725,
  SGD: 1.34,
  CAD: 1.38,
  AUD: 1.53,
  JPY: 155,
  KRW: 1380,
};

export function isValidCurrencyCode(code: string): boolean {
  if (typeof code !== 'string') {
    return false;
  }
  const normalized = code.trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(CURRENCY_META, normalized);
}

export function normalizeCurrencyCode(code: string): string {
  if (typeof code !== 'string') {
    throw new Error(`Invalid currency code: ${String(code)}`);
  }
  const normalized = code.trim().toUpperCase();
  if (!Object.prototype.hasOwnProperty.call(CURRENCY_META, normalized)) {
    throw new Error(`Unsupported or invalid ISO currency code: "${code}"`);
  }
  return normalized;
}

export function getCurrencyMeta(currency: string): CurrencyMeta {
  const code = normalizeCurrencyCode(currency);
  return CURRENCY_META[code];
}

function expandScientificNotation(raw: string): string {
  const sciMatch = /^([+-]?)(\d+)(?:\.(\d*))?[eE]([+-]?\d+)$/.exec(raw);
  if (!sciMatch) {
    return raw;
  }
  const sign = sciMatch[1];
  const intPart = sciMatch[2];
  const fracPart = sciMatch[3] ?? '';
  const exp = Number(sciMatch[4]);
  const digits = intPart + fracPart;
  const decimalPos = intPart.length + exp;
  if (decimalPos <= 0) {
    return `${sign}0.${'0'.repeat(-decimalPos)}${digits}`;
  }
  if (decimalPos >= digits.length) {
    return `${sign}${digits}${'0'.repeat(decimalPos - digits.length)}`;
  }
  return `${sign}${digits.slice(0, decimalPos)}.${digits.slice(decimalPos)}`;
}

export function majorToMinor(amount: number | string, currency: string): number {
  const meta = getCurrencyMeta(currency);

  let str: string;
  if (typeof amount === 'number') {
    if (!Number.isFinite(amount)) {
      throw new Error(`Invalid monetary amount: ${String(amount)}`);
    }
    str = expandScientificNotation(String(amount));
  } else if (typeof amount === 'string') {
    str = amount.trim().replace(/,/g, '');
    if (str.length === 0) {
      throw new Error('Monetary amount string cannot be empty');
    }
    str = expandScientificNotation(str);
  } else {
    throw new Error(`Invalid monetary amount type: ${typeof amount}`);
  }

  const parsed = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(str);
  if (!parsed) {
    throw new Error(`Malformed monetary amount: "${String(amount)}"`);
  }

  const sign = parsed[1] === '-' ? -1 : 1;
  const wholeStr = parsed[2];
  const fracStr = parsed[3] ?? '';
  const factor = Math.pow(10, meta.exponent);
  const wholeMinor = Number(wholeStr) * factor;

  let fracMinor = 0;
  if (meta.exponent === 0) {
    if (fracStr.length > 0 && Number(fracStr[0]) >= 5) {
      fracMinor = 1;
    }
  } else {
    const padded = fracStr.padEnd(meta.exponent + 1, '0');
    const kept = Number(padded.slice(0, meta.exponent));
    const roundDigit = Number(padded[meta.exponent]);
    fracMinor = roundDigit >= 5 ? kept + 1 : kept;
  }

  const total = sign * (wholeMinor + fracMinor);
  if (!Number.isSafeInteger(total)) {
    throw new Error(`Monetary amount out of safe integer range: ${String(amount)}`);
  }
  return total === 0 ? 0 : total;
}

export function minorToMajor(minor: number, currency: string): number {
  const meta = getCurrencyMeta(currency);
  if (typeof minor !== 'number' || !Number.isFinite(minor)) {
    throw new Error(`Invalid minor-unit value: ${String(minor)}`);
  }
  const factor = Math.pow(10, meta.exponent);
  return minor / factor;
}

export function minorToDecimalString(minor: number, currency: string): string {
  const meta = getCurrencyMeta(currency);
  if (typeof minor !== 'number' || !Number.isInteger(minor)) {
    throw new Error(`Minor-unit value must be an integer, received ${String(minor)}`);
  }
  if (meta.exponent === 0) {
    return String(minor);
  }
  const sign = minor < 0 ? '-' : '';
  const absStr = String(Math.abs(minor)).padStart(meta.exponent + 1, '0');
  const splitIdx = absStr.length - meta.exponent;
  return `${sign}${absStr.slice(0, splitIdx)}.${absStr.slice(splitIdx)}`;
}

export function getOfflineFallbackRate(
  fromCurrency: string,
  toCurrency: string,
): number {
  const from = normalizeCurrencyCode(fromCurrency);
  const to = normalizeCurrencyCode(toCurrency);
  if (from === to) {
    return 1.0;
  }
  const fromRate = OFFLINE_USD_PIVOT_RATES[from];
  const toRate = OFFLINE_USD_PIVOT_RATES[to];
  if (!fromRate || !toRate) {
    return 1.0;
  }
  return Math.round((toRate / fromRate) * 1_000_000) / 1_000_000;
}

export function computeBaseAmountMinor(
  amountMinor: number,
  currency: string,
  baseCurrency: string,
  exchangeRate?: number,
): { exchangeRate: number; baseAmountMinor: number } {
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    throw new Error(
      `amountMinor must be a positive integer, received ${String(amountMinor)}`,
    );
  }
  const srcMeta = getCurrencyMeta(currency);
  const baseMeta = getCurrencyMeta(baseCurrency);

  if (exchangeRate !== undefined) {
    if (
      typeof exchangeRate !== 'number' ||
      !Number.isFinite(exchangeRate) ||
      exchangeRate <= 0
    ) {
      throw new Error(
        `exchangeRate must be a finite positive number, received ${String(exchangeRate)}`,
      );
    }
  }

  if (srcMeta.code === baseMeta.code) {
    return {
      exchangeRate: 1.0,
      baseAmountMinor: amountMinor,
    };
  }

  const effectiveRate =
    exchangeRate !== undefined
      ? exchangeRate
      : getOfflineFallbackRate(srcMeta.code, baseMeta.code);

  const rateStr = expandScientificNotation(String(effectiveRate));
  const rateMatch = /^(\d+)(?:\.(\d+))?$/.exec(rateStr);

  let baseAmountMinor: number;
  if (rateMatch) {
    const rateInt = rateMatch[1];
    const rateFrac = rateMatch[2] ?? '';
    const rateDigits = BigInt(`${rateInt}${rateFrac}`);
    const numerator =
      BigInt(amountMinor) *
      rateDigits *
      BigInt(`1${'0'.repeat(baseMeta.exponent)}`);
    const denominator = BigInt(
      `1${'0'.repeat(srcMeta.exponent + rateFrac.length)}`,
    );
    const quotient = numerator / denominator;
    const remainder = numerator % denominator;
    const rounded =
      remainder * BigInt(2) >= denominator ? quotient + BigInt(1) : quotient;
    baseAmountMinor = rounded <= BigInt(0) ? 1 : Number(rounded);
  } else {
    const srcFactor = Math.pow(10, srcMeta.exponent);
    const baseFactor = Math.pow(10, baseMeta.exponent);
    const baseMajor = (amountMinor / srcFactor) * effectiveRate;
    baseAmountMinor = Math.max(1, Math.round(baseMajor * baseFactor));
  }

  return {
    exchangeRate: effectiveRate,
    baseAmountMinor,
  };
}

function groupIndianDigits(intStr: string): string {
  if (intStr.length <= 3) {
    return intStr;
  }
  const lastThree = intStr.slice(-3);
  const rest = intStr.slice(0, -3);
  const groups: string[] = [];
  for (let i = rest.length; i > 0; i -= 2) {
    groups.unshift(rest.slice(Math.max(0, i - 2), i));
  }
  return `${groups.join(',')},${lastThree}`;
}

function groupWesternDigits(intStr: string): string {
  if (intStr.length <= 3) {
    return intStr;
  }
  const groups: string[] = [];
  for (let i = intStr.length; i > 0; i -= 3) {
    groups.unshift(intStr.slice(Math.max(0, i - 3), i));
  }
  return groups.join(',');
}

export function formatMoneyFallback(minor: number, currency: string): string {
  const meta = getCurrencyMeta(currency);
  const sign = minor < 0 ? '-' : '';
  const decimalStr = minorToDecimalString(Math.abs(Math.round(minor)), meta.code);
  const [intPart, fracPart] = decimalStr.split('.');
  const grouped =
    meta.code === 'INR' ? groupIndianDigits(intPart) : groupWesternDigits(intPart);
  const formattedNumber =
    fracPart !== undefined ? `${grouped}.${fracPart}` : grouped;
  return `${sign}${meta.symbol}${formattedNumber}`;
}

export function formatMoney(
  minor: number,
  currency: string,
  locale?: string,
): string {
  const meta = getCurrencyMeta(currency);
  if (typeof minor !== 'number' || !Number.isFinite(minor)) {
    throw new Error(`Invalid minor-unit value for formatMoney: ${String(minor)}`);
  }
  const targetLocale = meta.code === 'INR' ? 'en-IN' : (locale ?? meta.defaultLocale);
  const major = minorToMajor(Math.round(minor), meta.code);
  try {
    return new Intl.NumberFormat(targetLocale, {
      style: 'currency',
      currency: meta.code,
      minimumFractionDigits: meta.exponent,
      maximumFractionDigits: meta.exponent,
    }).format(major);
  } catch {
    return formatMoneyFallback(minor, meta.code);
  }
}
