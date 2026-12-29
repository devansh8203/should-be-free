export interface DateMatchSpan {
  start: number;
  end: number;
  text: string;
  kind: 'date' | 'time';
}

export interface DateExtractionResult {
  dateIso: string | null;
  spans: DateMatchSpan[];
  strippedText: string;
}

const WORD_DAYS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const MONTHS: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

export function isValidCalendarDate(
  year: number,
  month: number,
  day: number,
): boolean {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function formatIsoDate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDateParts(
  isoDate: string,
): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }
  return { year, month, day };
}

export function addDaysIso(isoDate: string, deltaDays: number): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) {
    throw new Error(`Invalid ISO reference date: "${isoDate}"`);
  }
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + deltaDays));
  return formatIsoDate(
    dt.getUTCFullYear(),
    dt.getUTCMonth() + 1,
    dt.getUTCDate(),
  );
}

function getWeekdayUtc(isoDate: string): number {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) {
    return 0;
  }
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

function spansOverlap(
  spans: readonly DateMatchSpan[],
  start: number,
  end: number,
): boolean {
  return spans.some((s) => start < s.end && end > s.start);
}

export function extractDateWithSpans(
  text: string,
  referenceDateIso: string,
  locale = 'en-IN',
): DateExtractionResult {
  const refParts = parseIsoDateParts(referenceDateIso);
  if (!refParts) {
    throw new Error(`Invalid referenceDateIso "${referenceDateIso}". Expected YYYY-MM-DD.`);
  }

  const spans: DateMatchSpan[] = [];
  let resolvedDateIso: string | null = null;

  const recordSpan = (
    start: number,
    end: number,
    kind: 'date' | 'time',
    candidateDateIso?: string,
  ): void => {
    if (spansOverlap(spans, start, end)) {
      return;
    }
    spans.push({
      start,
      end,
      text: text.slice(start, end),
      kind,
    });
    if (kind === 'date' && candidateDateIso && !resolvedDateIso) {
      resolvedDateIso = candidateDateIso;
    }
  };

  // 1. Time spans (stripped so "at 5pm" / "8:30" never leak into amounts)
  const timeRegex =
    /\b(?:at\s+)?(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*(?:am|pm))?\b|\b(?:at\s+)?(?:1[0-2]|0?[1-9])\s*(?:am|pm)\b/gi;
  for (const match of text.matchAll(timeRegex)) {
    if (match.index !== undefined) {
      recordSpan(match.index, match.index + match[0].length, 'time');
    }
  }

  // 2. Explicit ISO date YYYY-MM-DD
  const isoRegex = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
  for (const match of text.matchAll(isoRegex)) {
    if (match.index !== undefined) {
      const y = Number(match[1]);
      const m = Number(match[2]);
      const d = Number(match[3]);
      if (isValidCalendarDate(y, m, d)) {
        recordSpan(
          match.index,
          match.index + match[0].length,
          'date',
          formatIsoDate(y, m, d),
        );
      }
    }
  }

  // 3. Relative day phrases (longest match first: day before yesterday / parso -> yesterday / kal -> today)
  const twoDaysAgoRegex = /\b(?:day\s+before\s+yesterday|parso)\b/gi;
  for (const match of text.matchAll(twoDaysAgoRegex)) {
    if (match.index !== undefined) {
      recordSpan(
        match.index,
        match.index + match[0].length,
        'date',
        addDaysIso(referenceDateIso, -2),
      );
    }
  }

  const yesterdayRegex = /\b(?:yesterday|kal|last\s+night)\b/gi;
  for (const match of text.matchAll(yesterdayRegex)) {
    if (match.index !== undefined) {
      recordSpan(
        match.index,
        match.index + match[0].length,
        'date',
        addDaysIso(referenceDateIso, -1),
      );
    }
  }

  const todayRegex =
    /\b(?:today|just\s+now|now|this\s+(?:morning|afternoon|evening)|tonight)\b/gi;
  for (const match of text.matchAll(todayRegex)) {
    if (match.index !== undefined) {
      recordSpan(
        match.index,
        match.index + match[0].length,
        'date',
        referenceDateIso,
      );
    }
  }

  // 4. "N days ago"
  const daysAgoRegex =
    /\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s+days?\s+ago\b/gi;
  for (const match of text.matchAll(daysAgoRegex)) {
    if (match.index !== undefined) {
      const rawCount = match[1].toLowerCase();
      const count = /^\d+$/.test(rawCount)
        ? Number(rawCount)
        : (WORD_DAYS[rawCount] ?? 1);
      recordSpan(
        match.index,
        match.index + match[0].length,
        'date',
        addDaysIso(referenceDateIso, -count),
      );
    }
  }

  // 5. "N weeks ago" / "last week"
  const weeksAgoRegex = /\b(\d+|a|an|one|two|three|four)\s+weeks?\s+ago\b/gi;
  for (const match of text.matchAll(weeksAgoRegex)) {
    if (match.index !== undefined) {
      const rawCount = match[1].toLowerCase();
      const count = /^\d+$/.test(rawCount)
        ? Number(rawCount)
        : (WORD_DAYS[rawCount] ?? 1);
      recordSpan(
        match.index,
        match.index + match[0].length,
        'date',
        addDaysIso(referenceDateIso, -7 * count),
      );
    }
  }

  const lastWeekRegex = /\blast\s+week\b/gi;
  for (const match of text.matchAll(lastWeekRegex)) {
    if (match.index !== undefined) {
      recordSpan(
        match.index,
        match.index + match[0].length,
        'date',
        addDaysIso(referenceDateIso, -7),
      );
    }
  }

  // 6. "last <weekday>"
  const lastWeekdayRegex =
    /\blast\s+(sunday|sun|monday|mon|tuesday|tues?|wednesday|wed|thursday|thurs?|friday|fri|saturday|sat)\b/gi;
  for (const match of text.matchAll(lastWeekdayRegex)) {
    if (match.index !== undefined) {
      const targetDow = WEEKDAYS[match[1].toLowerCase()];
      const refDow = getWeekdayUtc(referenceDateIso);
      let diff = (refDow - targetDow + 7) % 7;
      if (diff === 0) {
        diff = 7;
      }
      recordSpan(
        match.index,
        match.index + match[0].length,
        'date',
        addDaysIso(referenceDateIso, -diff),
      );
    }
  }

  // 7. Month-day / day-month ("on 15th of Dec", "15 Dec", "Dec 15", "Dec 15, 2026")
  const dayMonthRegex =
    /\b(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\b(?:\s*,?\s*(\d{4}))?/gi;
  for (const match of text.matchAll(dayMonthRegex)) {
    if (match.index !== undefined) {
      const day = Number(match[1]);
      const month = MONTHS[match[2].toLowerCase()];
      let year = match[3] ? Number(match[3]) : refParts.year;
      if (!match[3]) {
        const candidate = formatIsoDate(year, month, day);
        if (candidate > referenceDateIso) {
          year -= 1;
        }
      }
      if (isValidCalendarDate(year, month, day)) {
        recordSpan(
          match.index,
          match.index + match[0].length,
          'date',
          formatIsoDate(year, month, day),
        );
      }
    }
  }

  const monthDayRegex =
    /\b(?:on\s+)?(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b(?:\s*,?\s*(\d{4}))?/gi;
  for (const match of text.matchAll(monthDayRegex)) {
    if (match.index !== undefined) {
      const month = MONTHS[match[1].toLowerCase()];
      const day = Number(match[2]);
      let year = match[3] ? Number(match[3]) : refParts.year;
      if (!match[3]) {
        const candidate = formatIsoDate(year, month, day);
        if (candidate > referenceDateIso) {
          year -= 1;
        }
      }
      if (isValidCalendarDate(year, month, day)) {
        recordSpan(
          match.index,
          match.index + match[0].length,
          'date',
          formatIsoDate(year, month, day),
        );
      }
    }
  }

  // 8. Standalone ordinal ("on 15th", "on the 15th", "on 31st")
  const ordinalRegex = /\b(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/gi;
  for (const match of text.matchAll(ordinalRegex)) {
    if (match.index !== undefined) {
      const day = Number(match[1]);
      if (day >= 1 && day <= 31) {
        let year = refParts.year;
        let month = refParts.month;
        if (day > refParts.day) {
          month -= 1;
          if (month < 1) {
            month = 12;
            year -= 1;
          }
        }
        for (let step = 0; step < 12; step++) {
          if (isValidCalendarDate(year, month, day)) {
            recordSpan(
              match.index,
              match.index + match[0].length,
              'date',
              formatIsoDate(year, month, day),
            );
            break;
          }
          month -= 1;
          if (month < 1) {
            month = 12;
            year -= 1;
          }
        }
      }
    }
  }

  // 9. Numeric slash/dash dates ("01/12", "01/12/2026", "12-01-2026")
  const numericDateRegex = /\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/g;
  const isUsLocale = locale.toLowerCase().startsWith('en-us');
  for (const match of text.matchAll(numericDateRegex)) {
    if (match.index !== undefined) {
      const first = Number(match[1]);
      const second = Number(match[2]);
      let year = refParts.year;
      if (match[3]) {
        const rawYear = Number(match[3]);
        year = rawYear < 100 ? 2000 + rawYear : rawYear;
      }

      let day: number;
      let month: number;
      if (isUsLocale) {
        month = first;
        day = second;
        if (!isValidCalendarDate(year, month, day) && isValidCalendarDate(year, second, first)) {
          month = second;
          day = first;
        }
      } else {
        day = first;
        month = second;
        if (!isValidCalendarDate(year, month, day) && isValidCalendarDate(year, first, second)) {
          month = first;
          day = second;
        }
      }

      if (isValidCalendarDate(year, month, day)) {
        if (!match[3]) {
          const candidate = formatIsoDate(year, month, day);
          if (candidate > referenceDateIso) {
            const prevYear = year - 1;
            if (isValidCalendarDate(prevYear, month, day)) {
              year = prevYear;
            }
          }
        }
        recordSpan(
          match.index,
          match.index + match[0].length,
          'date',
          formatIsoDate(year, month, day),
        );
      }
    }
  }

  // Sort spans and build strippedText
  const sortedSpans = [...spans].sort((a, b) => a.start - b.start);
  let cursor = 0;
  let stripped = '';
  for (const span of sortedSpans) {
    if (span.start > cursor) {
      stripped += text.slice(cursor, span.start);
    }
    stripped += ' ';
    cursor = Math.max(cursor, span.end);
  }
  if (cursor < text.length) {
    stripped += text.slice(cursor);
  }

  const strippedText = stripped.replace(/\s+/g, ' ').trim();

  return {
    dateIso: resolvedDateIso,
    spans: sortedSpans,
    strippedText,
  };
}
