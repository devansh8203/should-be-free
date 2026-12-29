import type { InferenceTier } from '@should-be-free/local-action-engine';

import type { ParseTier, TransactionType } from '../db/types';
import { CURRENCY_META, formatMoney, getCurrencyMeta } from '../domain/currency';

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function getLocalDateIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalYearMonth(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function addLocalCalendarDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map((n) => Number(n));
  if (!y || !m || !d) {
    return isoDate;
  }
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getLocalDateIso(dt);
}

export function formatAmount(
  minor: number,
  currency: string,
  locale?: string,
): string {
  return formatMoney(minor, currency, locale);
}

export function formatSignedAmount(
  minor: number,
  type: TransactionType,
  currency: string,
  locale?: string,
): string {
  const absFormatted = formatMoney(Math.abs(minor), currency, locale);
  if (type === 'expense') {
    return `-${absFormatted}`;
  }
  if (type === 'income') {
    return `+${absFormatted}`;
  }
  return absFormatted;
}

export function formatCompactAmount(minor: number, currency: string): string {
  const meta = getCurrencyMeta(currency);
  const symbol =
    CURRENCY_META[meta.code]?.symbol ?? meta.symbol ?? meta.code;
  const divisor = 10 ** meta.exponent;
  const major = Math.abs(minor) / divisor;
  const sign = minor < 0 ? '-' : '';

  if (meta.code === 'INR') {
    if (major >= 10_000_000) {
      return `${sign}${symbol}${(major / 10_000_000).toFixed(1).replace(/\.0$/, '')}Cr`;
    }
    if (major >= 100_000) {
      return `${sign}${symbol}${(major / 100_000).toFixed(1).replace(/\.0$/, '')}L`;
    }
    if (major >= 1_000) {
      return `${sign}${symbol}${(major / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
    }
    return `${sign}${symbol}${Math.round(major)}`;
  }

  if (major >= 1_000_000) {
    return `${sign}${symbol}${(major / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (major >= 1_000) {
    return `${sign}${symbol}${(major / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return `${sign}${symbol}${Math.round(major)}`;
}

export function formatDateHeaderLabel(
  isoDate: string,
  todayIso: string = getLocalDateIso(),
): string {
  const parts = isoDate.split('-').map((n) => Number(n));
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return isoDate;
  }
  const [year, month, day] = parts;
  const monthLabel = MONTHS_SHORT[month - 1] ?? String(month);

  if (isoDate === todayIso) {
    return `Today · ${day} ${monthLabel}`;
  }
  if (isoDate === addLocalCalendarDays(todayIso, -1)) {
    return `Yesterday · ${day} ${monthLabel}`;
  }
  return `${day} ${monthLabel} ${year}`;
}

export function formatMonthTitle(yearMonth: string): string {
  const [yStr, mStr] = yearMonth.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!year || !month || month < 1 || month > 12) {
    return yearMonth;
  }
  return `${MONTHS_LONG[month - 1]} ${year}`;
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const [yStr, mStr] = yearMonth.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!year || !month || month < 1 || month > 12) {
    return yearMonth;
  }
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = ((totalMonths % 12) + 12) % 12;
  return `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}`;
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes >= 1_000_000_000) {
    return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
  }
  if (bytes >= 1_000_000) {
    const mb = bytes / 1_000_000;
    return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
  }
  if (bytes >= 1_000) {
    return `${Math.round(bytes / 1_000)} KB`;
  }
  return `${Math.round(bytes)} B`;
}

export function formatTierLabel(tier: ParseTier | InferenceTier): string {
  switch (tier) {
    case 'tier0_apple_fm':
      return 'Apple FM';
    case 'tier1_llama_rn':
      return 'Local LLM';
    case 'tier2_deterministic':
      return 'Rule Parser';
    case 'manual':
      return 'Manual';
    case 'recurring':
      return 'Recurring';
    case 'import':
      return 'Imported';
  }
}
