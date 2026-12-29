let idCounter = 0;

export function generateId(prefix = 'id'): string {
  const globalCrypto = (
    globalThis as { crypto?: { randomUUID?: () => string } }
  ).crypto;
  if (globalCrypto && typeof globalCrypto.randomUUID === 'function') {
    return `${prefix}_${globalCrypto.randomUUID()}`;
  }
  idCounter = (idCounter + 1) % 1_000_000;
  const ts = Date.now().toString(36);
  const cnt = idCounter.toString(36).padStart(4, '0');
  const rand = Math.floor(Math.random() * 0x1_000_000)
    .toString(36)
    .padStart(5, '0');
  return `${prefix}_${ts}_${cnt}_${rand}`;
}

export function daysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12) {
    return 0;
  }
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidCalendarDate(dateIso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) {
    return false;
  }
  const maxDay = daysInMonth(year, month);
  return day >= 1 && day <= maxDay;
}

export function isValidYearMonth(yearMonth: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(yearMonth);
}

export function formatDateIsoFromDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addCalendarDays(dateIso: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!match) {
    throw new Error(`Invalid ISO calendar date: ${dateIso}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatDateIsoFromDate(dt);
}

export function sanitizeBindParams(
  params?: unknown[],
): (string | number | Uint8Array | null)[] {
  if (!params || params.length === 0) {
    return [];
  }
  return params.map((value) => {
    if (value === undefined || value === null) {
      return null;
    }
    if (typeof value === 'boolean') {
      return value ? 1 : 0;
    }
    if (typeof value === 'bigint') {
      const asNum = Number(value);
      return Number.isSafeInteger(asNum) ? asNum : String(value);
    }
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      value instanceof Uint8Array
    ) {
      return value;
    }
    return String(value);
  });
}

export function cloneRow<T>(row: T | undefined | null): T | null {
  if (row === undefined || row === null) {
    return null;
  }
  return { ...row };
}
