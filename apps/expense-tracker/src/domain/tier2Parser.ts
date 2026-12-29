import type {
  ActionProposal,
  ActionRegistry,
  DomainRuntimeContext,
  Tier2FallbackPlugin,
} from '@should-be-free/local-action-engine';

import {
  addCalendarDays,
  daysInMonth,
  formatDateIsoFromDate,
  isValidCalendarDate,
} from '../db/utils';
import type { LogTransactionItemArgs } from './expenseActions';

export interface ParserAccountHint {
  id?: string;
  name: string;
  type?: string;
}

export interface ParserCategoryHint {
  id?: string;
  name: string;
  type: 'expense' | 'income' | 'transfer';
  keywords: string[];
  isSystem?: boolean;
  isCustom?: boolean;
}

interface ParsedDateResult {
  dateIso: string | null;
  strippedText: string;
  matched: boolean;
}

interface ExtractedAmountResult {
  amount: number | null;
  currency: string | null;
  matchedSpan: string | null;
  explicitZeroOrNegative: boolean;
  malformedDecimal: boolean;
  hasExplicitCurrencyOrMultiplier: boolean;
}

const DEFAULT_ACCOUNT_ALIASES: readonly {
  canonical: string;
  aliases: readonly string[];
}[] = [
  {
    canonical: 'Credit Card',
    aliases: [
      'rupay credit',
      'credit card',
      'mastercard',
      'amex',
      'visa',
      'credit',
      'cc',
    ],
  },
  {
    canonical: 'UPI',
    aliases: [
      'google pay',
      'cred pay',
      'bharatpe',
      'phonepe',
      'paytm',
      'gpay',
      'bhim',
      'upi',
    ],
  },
  {
    canonical: 'Bank Account',
    aliases: [
      'bank account',
      'netbanking',
      'debit card',
      'yes bank',
      'federal',
      'canara',
      'kotak',
      'icici',
      'hdfc',
      'axis',
      'idfc',
      'imps',
      'neft',
      'rtgs',
      'bank',
      'sbi',
      'bob',
      'pnb',
    ],
  },
  {
    canonical: 'Cash',
    aliases: ['cash', 'notes', 'pocket', 'change'],
  },
  {
    canonical: 'Savings',
    aliases: ['savings'],
  },
];

const DEFAULT_CATEGORY_HINTS: readonly ParserCategoryHint[] = [
  {
    name: 'Food & Dining',
    type: 'expense',
    keywords: [
      'lunch',
      'dinner',
      'breakfast',
      'brunch',
      'dosa',
      'idli',
      'biryani',
      'pizza',
      'burger',
      'thali',
      'paratha',
      'restaurant',
      'dhaba',
      'canteen',
      'mess',
      'tiffin',
      'swiggy',
      'zomato',
      'eatsure',
      'dominos',
      'mcdonalds',
      'kfc',
      'subway',
      'haldiram',
      'bar',
      'drinks',
      'beer',
      'pub',
      'food',
      'meal',
    ],
  },
  {
    name: 'Chai & Snacks',
    type: 'expense',
    keywords: [
      'chai',
      'tea',
      'coffee',
      'cafe',
      'starbucks',
      'blue tokai',
      'third wave',
      'ccd',
      'snacks',
      'samosa',
      'maggi',
      'ice cream',
      'dessert',
      'bakery',
      'momos',
      'chaat',
      'vada pav',
      'biscuit',
    ],
  },
  {
    name: 'Groceries',
    type: 'expense',
    keywords: [
      'groceries',
      'grocery',
      'zepto',
      'blinkit',
      'instamart',
      'bigbasket',
      'dmart',
      'd-mart',
      'jiomart',
      'reliance fresh',
      'spencers',
      'supermarket',
      'kirana',
      'sabzi',
      'vegetables',
      'veggies',
      'fruits',
      'milk',
      'dairy',
      'bread',
      'eggs',
      'paneer',
      'atta',
      'rice',
      'ration',
      'meat',
      'chicken',
      'fish',
    ],
  },
  {
    name: 'Transport & Auto',
    type: 'expense',
    keywords: [
      'uber',
      'ola',
      'rapido',
      'namma yatri',
      'indrive',
      'blusmart',
      'blu smart',
      'auto',
      'rickshaw',
      'cab',
      'taxi',
      'metro',
      'dmrc',
      'bus',
      'bmtc',
      'train',
      'irctc',
      'flight',
      'indigo',
      'air india',
      'vistara',
      'akasa',
      'parking',
      'toll',
      'fastag',
      'commute',
      'ticket',
    ],
  },
  {
    name: 'Fuel',
    type: 'expense',
    keywords: [
      'petrol',
      'diesel',
      'cng',
      'fuel',
      'hpcl',
      'bpcl',
      'iocl',
      'shell',
      'indian oil',
      'bharat petroleum',
      'ev charging',
    ],
  },
  {
    name: 'Bills & Utilities',
    type: 'expense',
    keywords: [
      'electricity',
      'power',
      'bescom',
      'tata power',
      'adani electricity',
      'water',
      'gas',
      'lpg',
      'indane',
      'bharat gas',
      'hp gas',
      'igl',
      'mgl',
      'wifi',
      'broadband',
      'jiofiber',
      'airtel',
      'jio',
      'bsnl',
      'act fibernet',
      'recharge',
      'mobile bill',
      'postpaid',
      'prepaid',
      'dth',
      'tata play',
      'emi',
      'loan',
      'insurance',
      'lic',
      'maintenance',
      'utility',
      'bill',
    ],
  },
  {
    name: 'Rent',
    type: 'expense',
    keywords: [
      'rent',
      'house rent',
      'flat rent',
      'pg',
      'hostel',
      'landlord',
      'brokerage',
    ],
  },
  {
    name: 'Shopping',
    type: 'expense',
    keywords: [
      'amazon',
      'flipkart',
      'myntra',
      'ajio',
      'nykaa',
      'meesho',
      'tata cliq',
      'croma',
      'reliance digital',
      'decathlon',
      'ikea',
      'zara',
      'h&m',
      'uniqlo',
      'westside',
      'zudio',
      'clothes',
      'shoes',
      'shirt',
      'jeans',
      'electronics',
      'gadgets',
      'gift',
      'books',
      'shopping',
      'mall',
      'stationery',
    ],
  },
  {
    name: 'Health',
    type: 'expense',
    keywords: [
      'medicine',
      'medicines',
      'pharmacy',
      'apollo',
      '1mg',
      'tata 1mg',
      'pharmeasy',
      'netmeds',
      'medplus',
      'doctor',
      'clinic',
      'hospital',
      'lab',
      'blood test',
      'checkup',
      'dentist',
      'gym',
      'cult',
      'cultfit',
      'health',
      'protein',
      'supplements',
      'medical',
    ],
  },
  {
    name: 'Entertainment',
    type: 'expense',
    keywords: [
      'movie',
      'movies',
      'cinema',
      'pvr',
      'inox',
      'bookmyshow',
      'bms',
      'concert',
      'bowling',
      'gaming',
      'playstation',
      'steam',
      'outing',
      'club',
      'party',
      'hotel',
      'oyo',
      'airbnb',
      'makemytrip',
      'mmt',
      'goibibo',
      'trip',
      'resort',
    ],
  },
  {
    name: 'Subscriptions',
    type: 'expense',
    keywords: [
      'netflix',
      'prime',
      'amazon prime',
      'hotstar',
      'jiohotstar',
      'spotify',
      'youtube',
      'youtube premium',
      'apple',
      'icloud',
      'chatgpt',
      'claude',
      'ott',
      'subscription',
      'membership',
      'saas',
      'plan',
      'renewal',
    ],
  },
  {
    name: 'Other',
    type: 'expense',
    keywords: [
      'misc',
      'other',
      'haircut',
      'salon',
      'barber',
      'urban company',
      'laundry',
      'maid',
      'cook',
      'plumber',
      'electrician',
      'repair',
      'course',
      'tuition',
      'fees',
      'donation',
      'tip',
    ],
  },
  {
    name: 'Salary',
    type: 'income',
    keywords: [
      'salary',
      'paycheck',
      'stipend',
      'wages',
      'bonus',
      'appraisal',
      'payroll',
    ],
  },
  {
    name: 'Freelance',
    type: 'income',
    keywords: [
      'freelance',
      'consulting',
      'client',
      'project',
      'gig',
      'invoice',
      'commission',
      'dividend',
      'interest',
      'rental income',
      'sold',
    ],
  },
  {
    name: 'Refund / Cashback',
    type: 'income',
    keywords: [
      'refund',
      'cashback',
      'reimbursement',
      'reimbursed',
      'reward',
      'reversal',
      'return',
      'credit back',
    ],
  },
  {
    name: 'Transfer',
    type: 'transfer',
    keywords: [
      'transfer',
      'self transfer',
      'atm',
      'withdrawal',
      'deposit',
      'moved',
    ],
  },
];

const WEEKDAY_INDEX: Readonly<Record<string, number>> = {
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

const MONTH_INDEX: Readonly<Record<string, number>> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const SPOKEN_UNITS: Readonly<Record<string, number>> = {
  zero: 0,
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
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const SPOKEN_TENS: Readonly<Record<string, number>> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const SPOKEN_SCALE: Readonly<Record<string, number>> = {
  hundred: 100,
  thousand: 1000,
  lakh: 100_000,
  lakhs: 100_000,
  lac: 100_000,
  lacs: 100_000,
  crore: 10_000_000,
  crores: 10_000_000,
};

function normalizeTextStage1(raw: string): string {
  // Cap length to keep execution strictly bounded (<10ms even on adversarial strings)
  const capped = raw.slice(0, 2000);
  let text = capped
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip conversational filler prefixes carefully (do not strip action verbs like paid/delete/change)
  for (let i = 0; i < 3; i += 1) {
    const prev = text;
    text = text
      .replace(
        /^(?:hey|hi|hello|ok|okay|please|pls|kindly|can you|could you)\b[,:\s]*/i,
        '',
      )
      .replace(/^i\s+just\b[,:\s]*/i, '')
      .replace(
        /^(?:log|add|record|enter)\s+(?:an?\s+)?(?:entry|expense|transaction|income)?[:,\s]*/i,
        '',
      )
      .replace(/^(?:note|entry)\s+(?!to\b)[:,\s]*/i, '')
      .trim();
    if (text === prev) {
      break;
    }
  }

  return text;
}

function expandSpokenNumbers(text: string): string {
  // Expand "one and a half thousand/lakh/crore" or "two and a half lakh"
  let result = text.replace(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten)\s+and\s+a\s+half\s+(hundred|thousand|lakh|lakhs|lac|lacs|crore|crores)\b/gi,
    (_m, baseWord: string, scaleWord: string) => {
      const base = SPOKEN_UNITS[baseWord.toLowerCase()] ?? 0;
      const scale = SPOKEN_SCALE[scaleWord.toLowerCase()] ?? 1;
      return String(Math.round((base + 0.5) * scale));
    },
  );

  // Token-based finite state parser for spoken number phrases (O(n), ReDoS-free)
  const tokens = result.split(' ');
  const out: string[] = [];
  let i = 0;

  const isNumberWord = (tok: string): boolean => {
    const lower = tok.toLowerCase();
    return (
      lower in SPOKEN_UNITS ||
      lower in SPOKEN_TENS ||
      lower in SPOKEN_SCALE ||
      lower === 'and'
    );
  };

  while (i < tokens.length) {
    const lower = tokens[i].toLowerCase();
    // Avoid turning standalone "one" (e.g. "last one") or "and" into numbers unless part of a multi-word number or followed by currency
    if (!(lower in SPOKEN_UNITS) && !(lower in SPOKEN_TENS)) {
      out.push(tokens[i]);
      i += 1;
      continue;
    }

    let j = i;
    let total = 0;
    let current = 0;
    let wordCount = 0;
    let sawScale = false;
    let sawTensOrCompound = false;

    while (j < tokens.length && isNumberWord(tokens[j])) {
      const w = tokens[j].toLowerCase();
      if (w === 'and') {
        const nextW = tokens[j + 1]?.toLowerCase() ?? '';
        if (
          j > i &&
          (nextW in SPOKEN_UNITS || nextW in SPOKEN_TENS) &&
          sawScale
        ) {
          j += 1;
          continue;
        }
        break;
      }
      if (w in SPOKEN_UNITS) {
        if (
          current > 0 &&
          ((current % 10 === 0 && current < 100) ||
            (current % 100 === 0 && current < 1000))
        ) {
          current += SPOKEN_UNITS[w];
          sawTensOrCompound = true;
        } else if (current === 0) {
          current = SPOKEN_UNITS[w];
        } else {
          break;
        }
        wordCount += 1;
        j += 1;
        continue;
      }
      if (w in SPOKEN_TENS) {
        if (current === 0 || (current % 100 === 0 && current < 1000)) {
          current += SPOKEN_TENS[w];
          sawTensOrCompound = true;
          wordCount += 1;
          j += 1;
          continue;
        }
        break;
      }
      if (w in SPOKEN_SCALE) {
        const scale = SPOKEN_SCALE[w];
        if (current === 0) {
          current = 1;
        }
        if (scale === 100) {
          current *= 100;
        } else {
          total += current * scale;
          current = 0;
        }
        sawScale = true;
        wordCount += 1;
        j += 1;
        continue;
      }
      break;
    }

    const combined = total + current;
    const nextTok = (tokens[j] ?? '').toLowerCase();
    const followedByCurrency =
      /^(?:rupees?|rs\.?|inr|bucks|dollars?|usd|euros?|eur|pounds?|gbp)$/.test(
        nextTok,
      );

    const shouldReplace =
      combined > 0 &&
      (sawScale ||
        sawTensOrCompound ||
        wordCount >= 2 ||
        (lower !== 'one' && followedByCurrency));

    if (shouldReplace) {
      out.push(String(combined));
      i = j;
    } else {
      out.push(tokens[i]);
      i += 1;
    }
  }

  result = out.join(' ');
  return result;
}

function getPreviousWeekday(refIso: string, targetDay: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(refIso);
  if (!match) {
    return refIso;
  }
  const dt = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  const currentDay = dt.getUTCDay();
  let diff = currentDay - targetDay;
  if (diff <= 0) {
    diff += 7;
  }
  return addCalendarDays(refIso, -diff);
}

function resolveMonthDay(
  refIso: string,
  day: number,
  explicitMonth?: number,
  explicitYear?: number,
): string | null {
  const refMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(refIso);
  if (!refMatch) {
    return null;
  }
  const refYear = Number(refMatch[1]);
  const refMonth = Number(refMatch[2]);
  const refDay = Number(refMatch[3]);

  let year = explicitYear ?? refYear;
  let month = explicitMonth ?? refMonth;

  if (explicitMonth === undefined) {
    if (day > refDay) {
      month -= 1;
      if (month < 1) {
        month = 12;
        year -= 1;
      }
    }
  } else if (explicitYear === undefined && month > refMonth) {
    year -= 1;
  }

  if (month < 1 || month > 12) {
    return null;
  }
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    return null;
  }
  const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return isValidCalendarDate(candidate) ? candidate : null;
}

const MONTH_NAMES_PATTERN = Object.keys(MONTH_INDEX).join('|');
const DMY_DATE_RE = new RegExp(
  `(?:\\bon\\s+)?(?:the\\s+)?\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_NAMES_PATTERN})(?:\\s+(\\d{4}))?\\b`,
  'i',
);
const MDY_DATE_RE = new RegExp(
  `(?:\\bon\\s+)?\\b(${MONTH_NAMES_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`,
  'i',
);
const ORDINAL_DATE_RE = /(?:\bon\s+)?(?:the\s+)?\b(\d{1,2})(?:st|nd|rd|th)\b/i;

const REL_DATE_PATTERNS: readonly {
  re: RegExp;
  resolve: (m: RegExpExecArray, referenceDateIso: string) => string | null;
}[] = [
  {
    re: /\b(?:day before yesterday|parso)\b/i,
    resolve: (_m, refIso) => addCalendarDays(refIso, -2),
  },
  {
    re: /\b(?:yesterday|kal|last night)\b/i,
    resolve: (_m, refIso) => addCalendarDays(refIso, -1),
  },
  {
    re: /\b(?:today|just now|tonight|this morning|this afternoon|this evening)\b/i,
    resolve: (_m, refIso) => refIso,
  },
  {
    re: /\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s+days?\s+ago\b/i,
    resolve: (m, refIso) => {
      const rawN = m[1].toLowerCase();
      const n =
        rawN === 'a' || rawN === 'an'
          ? 1
          : (SPOKEN_UNITS[rawN] ?? Number(rawN));
      return Number.isFinite(n) && n >= 0
        ? addCalendarDays(refIso, -n)
        : null;
    },
  },
  {
    re: /\b(\d+|a|an|one|two|three|four)\s+weeks?\s+ago\b/i,
    resolve: (m, refIso) => {
      const rawN = m[1].toLowerCase();
      const n =
        rawN === 'a' || rawN === 'an'
          ? 1
          : (SPOKEN_UNITS[rawN] ?? Number(rawN));
      return Number.isFinite(n) && n >= 0
        ? addCalendarDays(refIso, -7 * n)
        : null;
    },
  },
  {
    re: /\blast week\b/i,
    resolve: (_m, refIso) => addCalendarDays(refIso, -7),
  },
  {
    re: /\blast\s+(sunday|sun|monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thur|thurs|friday|fri|saturday|sat)\b/i,
    resolve: (m, refIso) => {
      const dayIdx = WEEKDAY_INDEX[m[1].toLowerCase()];
      return dayIdx !== undefined ? getPreviousWeekday(refIso, dayIdx) : null;
    },
  },
];

export function extractAndStripDate(
  text: string,
  referenceDateIso: string,
): ParsedDateResult {
  let working = text;
  let dateIso: string | null = null;
  let matched = false;

  // Strip time expressions first so "at 5pm" / "8:30" never leak into amounts
  if (working.includes(':') || /\b(?:am|pm)\b/i.test(working)) {
    working = working
      .replace(/\b(?:at\s+)?\d{1,2}:\d{2}(?:\s*(?:am|pm))?\b/gi, ' ')
      .replace(/\b(?:at\s+)\d{1,2}\s*(?:am|pm)\b/gi, ' ');
  }

  // 1. YYYY-MM-DD explicit ISO date
  if (working.includes('-')) {
    working = working.replace(
      /\b(\d{4})-(\d{2})-(\d{2})\b/,
      (_full, yStr: string, mStr: string, dStr: string) => {
        const candidate = `${yStr}-${mStr}-${dStr}`;
        if (isValidCalendarDate(candidate) && dateIso === null) {
          dateIso = candidate;
        }
        matched = true;
        return ' ';
      },
    );
  }

  // 2. DD/MM(/YYYY) or DD-MM-YYYY (strict calendar validation!)
  if (working.includes('/')) {
    working = working.replace(
      /(?:\bon\s+)?\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/,
      (_full, dStr: string, mStr: string, yStr?: string) => {
        const day = Number(dStr);
        const month = Number(mStr);
        const refYear = Number(referenceDateIso.slice(0, 4));
        let year = refYear;
        if (yStr) {
          year = yStr.length === 2 ? 2000 + Number(yStr) : Number(yStr);
        }
        if (month >= 1 && month <= 12) {
          const maxDay = daysInMonth(year, month);
          if (day >= 1 && day <= maxDay && dateIso === null) {
            dateIso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          }
        }
        // Strip the DD/MM token even if impossible calendar date (e.g. 31/02, 99/99)
        matched = true;
        return ' ';
      },
    );
  }

  // 3. Relative phrases (day before yesterday / parso, yesterday / kal, today, N days/weeks ago, last weekday)
  for (const item of REL_DATE_PATTERNS) {
    const m = item.re.exec(working);
    if (m) {
      if (dateIso === null) {
        dateIso = item.resolve(m, referenceDateIso);
      }
      matched = true;
      working = working.replace(item.re, ' ');
    }
  }

  // 4. "15 Dec", "15th of December", "Dec 15", "on 15th"
  const dmyMatch = DMY_DATE_RE.exec(working);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = MONTH_INDEX[dmyMatch[2].toLowerCase()];
    const year = dmyMatch[3] ? Number(dmyMatch[3]) : undefined;
    if (dateIso === null) {
      dateIso = resolveMonthDay(referenceDateIso, day, month, year);
    }
    matched = true;
    working = working.replace(DMY_DATE_RE, ' ');
  }

  const mdyMatch = MDY_DATE_RE.exec(working);
  if (mdyMatch) {
    const month = MONTH_INDEX[mdyMatch[1].toLowerCase()];
    const day = Number(mdyMatch[2]);
    const year = mdyMatch[3] ? Number(mdyMatch[3]) : undefined;
    if (dateIso === null) {
      dateIso = resolveMonthDay(referenceDateIso, day, month, year);
    }
    matched = true;
    working = working.replace(MDY_DATE_RE, ' ');
  }

  const ordinalMatch = ORDINAL_DATE_RE.exec(working);
  if (ordinalMatch) {
    const day = Number(ordinalMatch[1]);
    if (dateIso === null) {
      dateIso = resolveMonthDay(referenceDateIso, day);
    }
    matched = true;
    working = working.replace(ORDINAL_DATE_RE, ' ');
  }

  return {
    dateIso,
    strippedText: working.replace(/\s+/g, ' ').trim(),
    matched,
  };
}

function resolveCurrencyFromToken(
  token: string | undefined,
  defaultCurrency: string,
): string | null {
  if (!token) {
    return null;
  }
  const t = token.trim().toLowerCase().replace(/\.$/, '');
  if (t === '₹' || t === 'rs' || t === 'inr' || t === 'rupee' || t === 'rupees') {
    return 'INR';
  }
  if (t === 'buck' || t === 'bucks') {
    return defaultCurrency === 'INR' ? 'INR' : 'USD';
  }
  if (t === 's$' || t === 'sgd') {
    return 'SGD';
  }
  if (t === '$' || t === 'usd' || t === 'dollar' || t === 'dollars') {
    return 'USD';
  }
  if (t === '€' || t === 'eur' || t === 'euro' || t === 'euros') {
    return 'EUR';
  }
  if (t === '£' || t === 'gbp' || t === 'pound' || t === 'pounds') {
    return 'GBP';
  }
  if (t === 'aed' || t === 'dirham' || t === 'dirhams') {
    return 'AED';
  }
  if (t === '¥' || t === 'jpy' || t === 'yen') {
    return 'JPY';
  }
  return null;
}

function resolveMultiplier(word: string | undefined): number {
  if (!word) {
    return 1;
  }
  const w = word.toLowerCase();
  if (w === 'k' || w === 'thousand') {
    return 1_000;
  }
  if (
    w === 'l' ||
    w === 'lac' ||
    w === 'lacs' ||
    w === 'lakh' ||
    w === 'lakhs'
  ) {
    return 100_000;
  }
  if (w === 'cr' || w === 'crore' || w === 'crores') {
    return 10_000_000;
  }
  if (w === 'hundred') {
    return 100;
  }
  return 1;
}

function maskNonMonetaryTokens(text: string): string {
  return text
    .replace(/\b\d+-[a-zA-Z0-9-]+\b/g, (m) => ' '.repeat(m.length))
    .replace(
      /\b(?:sector|phase|block|plot|flat|room|floor|gate|nh|route|bus)\s+\d+[a-zA-Z]?\b/gi,
      (m) => ' '.repeat(m.length),
    );
}

export function extractAmountAndCurrency(
  clause: string,
  defaultCurrency: string,
): ExtractedAmountResult {
  if (/(?:^|[\s₹$€£])\.\.\d+/.test(clause) || /\d+\.\.\d+/.test(clause)) {
    return {
      amount: null,
      currency: null,
      matchedSpan: null,
      explicitZeroOrNegative: false,
      malformedDecimal: true,
      hasExplicitCurrencyOrMultiplier: false,
    };
  }

  // Check explicit negative currency/number first
  const negMatch =
    /(?:^|\s)(?:-\s*(?:₹|rs\.?|inr|s\$|\$|€|£|¥|aed|sgd|usd|eur|gbp)?\s*|(?:-|₹|rs\.?|inr|s\$|\$|€|£|¥)\s*-\s*)(\d[\d,]*(?:\.\d+)?)/i.exec(
      clause,
    );
  if (negMatch && !/\b7-eleven\b/i.test(negMatch[0])) {
    // Ensure '-' is not part of a separator or range, and precedes the number
    return {
      amount: null,
      currency: null,
      matchedSpan: negMatch[0],
      explicitZeroOrNegative: true,
      malformedDecimal: false,
      hasExplicitCurrencyOrMultiplier: true,
    };
  }

  const masked = maskNonMonetaryTokens(clause);

  const amountTokenRe =
    /(S\$|₹|Rs\.?|INR|USD|EUR|GBP|AED|SGD|JPY|\$|€|£|¥)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakh|lakhs|lac|lacs|l|cr|crore|crores|hundred)?(?:\s*(INR|Rs\.?|rupees?|bucks|USD|dollars?|EUR|euros?|GBP|pounds?|AED|dirhams?|SGD|JPY|yen))?\b/gi;

  interface Candidate {
    raw: string;
    index: number;
    amount: number;
    currency: string | null;
    hasCurrencyOrMultiplier: boolean;
    precededByPricePrep: boolean;
    isQuantityBeforePluralNoun: boolean;
  }

  const candidates: Candidate[] = [];
  let match: RegExpExecArray | null;
  while ((match = amountTokenRe.exec(masked)) !== null) {
    const prefixCur = match[1];
    const numRaw = match[2].replace(/,/g, '');
    const multWord = match[3];
    const suffixCur = match[4];

    // If 'l' is directly attached (e.g. "2l"), ok, but ensure it's not a word
    const baseNum = Number(numRaw);
    if (!Number.isFinite(baseNum)) {
      continue;
    }

    const mult = resolveMultiplier(multWord);
    const amount = Math.round(baseNum * mult * 10000) / 10000;
    const currency =
      resolveCurrencyFromToken(prefixCur, defaultCurrency) ??
      resolveCurrencyFromToken(suffixCur, defaultCurrency);
    const hasCurrencyOrMultiplier =
      Boolean(prefixCur) || Boolean(suffixCur) || mult > 1;

    const beforeSlice = masked.slice(Math.max(0, match.index - 12), match.index);
    const afterSlice = masked.slice(match.index + match[0].length);
    const precededByPricePrep = /\b(?:for|at|worth|of|cost|paid|spent|got|received)\s*$/i.test(
      beforeSlice,
    );
    const isQuantityBeforePluralNoun =
      !hasCurrencyOrMultiplier &&
      /^\s+[a-z]{2,}s\b/i.test(afterSlice) &&
      baseNum <= 20;

    candidates.push({
      raw: match[0].trim(),
      index: match.index,
      amount,
      currency,
      hasCurrencyOrMultiplier,
      precededByPricePrep,
      isQuantityBeforePluralNoun,
    });
  }

  if (candidates.length === 0) {
    return {
      amount: null,
      currency: null,
      matchedSpan: null,
      explicitZeroOrNegative: false,
      malformedDecimal: false,
      hasExplicitCurrencyOrMultiplier: false,
    };
  }

  // Pick best candidate (preferring currency/multiplier, then non-quantity, then price preposition / larger)
  const sorted = [...candidates].sort((a, b) => {
    if (a.hasCurrencyOrMultiplier !== b.hasCurrencyOrMultiplier) {
      return a.hasCurrencyOrMultiplier ? -1 : 1;
    }
    if (a.isQuantityBeforePluralNoun !== b.isQuantityBeforePluralNoun) {
      return a.isQuantityBeforePluralNoun ? 1 : -1;
    }
    if (a.precededByPricePrep !== b.precededByPricePrep) {
      return a.precededByPricePrep ? -1 : 1;
    }
    return b.amount - a.amount;
  });

  const chosen = sorted[0];
  if (chosen.amount <= 0) {
    return {
      amount: null,
      currency: chosen.currency,
      matchedSpan: chosen.raw,
      explicitZeroOrNegative: true,
      malformedDecimal: false,
      hasExplicitCurrencyOrMultiplier: chosen.hasCurrencyOrMultiplier,
    };
  }

  return {
    amount: chosen.amount,
    currency: chosen.currency,
    matchedSpan: chosen.raw,
    explicitZeroOrNegative: false,
    malformedDecimal: false,
    hasExplicitCurrencyOrMultiplier: chosen.hasCurrencyOrMultiplier,
  };
}

function getAccountMatchers(
  customAccounts: ParserAccountHint[],
): { canonical: string; pattern: string }[] {
  const matchers: { canonical: string; pattern: string }[] = [];
  for (const acc of customAccounts) {
    const trimmed = acc.name.trim();
    if (trimmed.length > 0) {
      matchers.push({ canonical: trimmed, pattern: trimmed.toLowerCase() });
    }
  }
  for (const entry of DEFAULT_ACCOUNT_ALIASES) {
    for (const alias of entry.aliases) {
      matchers.push({ canonical: entry.canonical, pattern: alias });
    }
  }
  // Longest pattern first so "credit card" beats "credit", "HDFC Bank" beats "bank"
  matchers.sort((a, b) => b.pattern.length - a.pattern.length);
  return matchers;
}

function isWordBoundaryChar(ch: string | undefined): boolean {
  if (!ch) {
    return true;
  }
  const code = ch.charCodeAt(0);
  const isDigit = code >= 48 && code <= 57;
  const isUpper = code >= 65 && code <= 90;
  const isLower = code >= 97 && code <= 122;
  const isUnderscore = code === 95;
  return !isDigit && !isUpper && !isLower && !isUnderscore;
}

function findWholeWordSpan(
  originalText: string,
  lowerText: string,
  termLower: string,
): string | null {
  if (termLower.length === 0) {
    return null;
  }
  let pos = lowerText.indexOf(termLower);
  while (pos !== -1) {
    const before = pos === 0 ? undefined : lowerText[pos - 1];
    const after =
      pos + termLower.length >= lowerText.length
        ? undefined
        : lowerText[pos + termLower.length];
    if (isWordBoundaryChar(before) && isWordBoundaryChar(after)) {
      return originalText.slice(pos, pos + termLower.length);
    }
    pos = lowerText.indexOf(termLower, pos + 1);
  }
  return null;
}

const ACCOUNT_PREP_PREFIX_RE =
  /\b(?:via|using|through|by|from|on|to|in|into)\s+$/i;

function resolveAccountToken(
  rawName: string,
  matchers: { canonical: string; pattern: string }[],
): string | null {
  const lower = rawName.trim().toLowerCase();
  if (!lower) {
    return null;
  }
  for (const m of matchers) {
    if (findWholeWordSpan(rawName, lower, m.pattern) !== null) {
      return m.canonical;
    }
  }
  return null;
}

function extractAccountFromClause(
  text: string,
  matchers: { canonical: string; pattern: string }[],
): { account: string | null; matchedSpan: string | null } {
  const lower = text.toLowerCase();
  // Check explicit preposition + account first
  for (const m of matchers) {
    let pos = lower.indexOf(m.pattern);
    while (pos !== -1) {
      const before = pos === 0 ? undefined : lower[pos - 1];
      const after =
        pos + m.pattern.length >= lower.length
          ? undefined
          : lower[pos + m.pattern.length];
      if (isWordBoundaryChar(before) && isWordBoundaryChar(after)) {
        const prefixSlice = text.slice(Math.max(0, pos - 12), pos);
        const prepMatch = ACCOUNT_PREP_PREFIX_RE.exec(prefixSlice);
        if (prepMatch) {
          return {
            account: m.canonical,
            matchedSpan: `${prepMatch[0]}${text.slice(pos, pos + m.pattern.length)}`,
          };
        }
      }
      pos = lower.indexOf(m.pattern, pos + 1);
    }
  }
  // Standalone account mention
  for (const m of matchers) {
    const hit = findWholeWordSpan(text, lower, m.pattern);
    if (hit !== null) {
      return { account: m.canonical, matchedSpan: hit };
    }
  }
  return { account: null, matchedSpan: null };
}

function matchCategoryFromText(
  text: string,
  txType: 'expense' | 'income' | 'transfer',
  categories: readonly ParserCategoryHint[],
): { category: string | null; matched: boolean } {
  if (txType === 'transfer') {
    const transferCat = categories.find((c) => c.type === 'transfer');
    return {
      category: transferCat?.name ?? 'Transfer',
      matched: true,
    };
  }

  const candidates = categories.filter((c) => c.type === txType);
  const lower = text.toLowerCase();

  let bestCat: string | null = null;
  let bestScore = 0;

  for (const cat of candidates) {
    const catNameLower = cat.name.toLowerCase();
    if (findWholeWordSpan(text, lower, catNameLower) !== null) {
      const score = catNameLower.length + 2;
      if (score > bestScore) {
        bestScore = score;
        bestCat = cat.name;
      }
    }
    for (const kw of cat.keywords) {
      const term = kw.toLowerCase();
      if (!term) {
        continue;
      }
      if (findWholeWordSpan(text, lower, term) !== null) {
        const score = term.length + (cat.isCustom === true ? 1000 : 0);
        if (score > bestScore) {
          bestScore = score;
          bestCat = cat.name;
        }
      }
    }
  }

  if (bestCat) {
    return { category: bestCat, matched: true };
  }

  if (txType === 'income') {
    if (/\b(refund|cashback|reimburs|reward|reversal|return)\b/i.test(lower)) {
      return { category: 'Refund / Cashback', matched: false };
    }
    return { category: 'Salary', matched: false };
  }

  const otherCat = candidates.find((c) => c.name.toLowerCase() === 'other');
  return { category: otherCat?.name ?? 'Other', matched: false };
}

function classifyClauseType(
  clause: string,
  matchers: { canonical: string; pattern: string }[],
): {
  type: 'expense' | 'income' | 'transfer';
  fromAccount: string | null;
  toAccount: string | null;
  invalidSelfTransfer: boolean;
} {
  // 1. ATM withdrawal -> Bank Account (or mentioned bank) -> Cash
  if (
    /\b(?:atm\s+withdr(?:ew|awal)|withdr(?:ew|awal)\s+(?:from\s+)?atm)\b/i.test(
      clause,
    ) ||
    (/\bwithdr(?:ew|awal)\b/i.test(clause) &&
      /\b(?:atm|cash|bank|sbi|hdfc|icici|axis|kotak)\b/i.test(clause))
  ) {
    const mentioned = extractAccountFromClause(clause, matchers).account;
    const bankAcc =
      mentioned && mentioned !== 'Cash' ? mentioned : 'Bank Account';
    return {
      type: 'transfer',
      fromAccount: bankAcc,
      toAccount: 'Cash',
      invalidSelfTransfer: false,
    };
  }

  // 2. Cash deposit -> Cash -> Bank Account (or mentioned bank)
  if (
    /\bdeposit(?:ed)?\b/i.test(clause) &&
    !/\bsecurity\s+deposit\b/i.test(clause)
  ) {
    const mentioned = extractAccountFromClause(clause, matchers).account;
    const destAcc =
      mentioned && mentioned !== 'Cash' ? mentioned : 'Bank Account';
    return {
      type: 'transfer',
      fromAccount: 'Cash',
      toAccount: destAcc,
      invalidSelfTransfer: false,
    };
  }

  // 3. Explicit transfer keywords, "from <AccountA> to <AccountB>", or "to <AccountB> from <AccountA>"
  const hasFrom = /\bfrom\b/i.test(clause);
  const hasToOrInto = /\b(?:to|into)\b/i.test(clause);

  const fromToMatch =
    hasFrom && hasToOrInto
      ? /\bfrom\s+([a-zA-Z0-9\s-]{1,35}?)\s+(?:to|into)\s+([a-zA-Z0-9\s-]{1,35}?)(?=\s+(?:from|to|into|via|using|through|by|with|for|on|at|\d)|[.,;!?]*$)/i.exec(
          clause,
        )
      : null;
  const toFromMatch =
    hasFrom && hasToOrInto
      ? /\b(?:to|into)\s+([a-zA-Z0-9\s-]{1,35}?)\s+from\s+([a-zA-Z0-9\s-]{1,35}?)(?=\s+(?:from|to|into|via|using|through|by|with|for|on|at|\d)|[.,;!?]*$)/i.exec(
          clause,
        )
      : null;

  const fromToResolvedFrom = fromToMatch
    ? resolveAccountToken(fromToMatch[1], matchers)
    : null;
  const fromToResolvedTo = fromToMatch
    ? resolveAccountToken(fromToMatch[2], matchers)
    : null;
  const toFromResolvedTo = toFromMatch
    ? resolveAccountToken(toFromMatch[1], matchers)
    : null;
  const toFromResolvedFrom = toFromMatch
    ? resolveAccountToken(toFromMatch[2], matchers)
    : null;

  const hasTwoSidedFromTo =
    fromToResolvedFrom !== null && fromToResolvedTo !== null;
  const hasTwoSidedToFrom =
    toFromResolvedFrom !== null && toFromResolvedTo !== null;

  const resolvedFrom = hasTwoSidedFromTo
    ? fromToResolvedFrom
    : hasTwoSidedToFrom
      ? toFromResolvedFrom
      : (fromToResolvedFrom ?? toFromResolvedFrom);
  const resolvedTo = hasTwoSidedFromTo
    ? fromToResolvedTo
    : hasTwoSidedToFrom
      ? toFromResolvedTo
      : (fromToResolvedTo ?? toFromResolvedTo);

  const isTransferVerb =
    /\b(?:transfer(?:red)?|moved?|sent\s+to\s+my|self\s+transfer|top(?:ped)?\s*up|loaded)\b/i.test(
      clause,
    );

  if (isTransferVerb || (resolvedFrom !== null && resolvedTo !== null)) {
    let fromAcc = resolvedFrom;
    let toAcc = resolvedTo;

    if (!fromAcc || !toAcc) {
      const toOnly = hasToOrInto
        ? /\b(?:to|into)\s+([a-zA-Z0-9\s-]{1,35}?)(?=\s+(?:from|to|into|via|using|through|by|with|for|on|at|\d)|[.,;!?]*$)/i.exec(
            clause,
          )
        : null;
      const fromOnly = hasFrom
        ? /\bfrom\s+([a-zA-Z0-9\s-]{1,35}?)(?=\s+(?:from|to|into|via|using|through|by|with|for|on|at|\d)|[.,;!?]*$)/i.exec(
            clause,
          )
        : null;
      if (!toAcc && toOnly) {
        toAcc = resolveAccountToken(toOnly[1], matchers);
      }
      if (!fromAcc && fromOnly) {
        fromAcc = resolveAccountToken(fromOnly[1], matchers);
      }
      if (!toAcc && /\b(?:top(?:ped)?\s*up|loaded)\b/i.test(clause)) {
        const topUpDest =
          /\b(?:top(?:ped)?\s*up|loaded)\s+(?:my\s+)?([a-zA-Z][a-zA-Z\s]{1,25}?)(?=\s+(?:via|using|through|by|from|with|for|on|at|\d)|$)/i.exec(
            clause,
          );
        if (topUpDest) {
          toAcc = resolveAccountToken(topUpDest[1], matchers);
        }
      }
    }

    if (fromAcc && toAcc && fromAcc === toAcc) {
      return {
        type: 'transfer',
        fromAccount: fromAcc,
        toAccount: toAcc,
        invalidSelfTransfer: true,
      };
    }

    return {
      type: 'transfer',
      fromAccount: fromAcc,
      toAccount: toAcc,
      invalidSelfTransfer: false,
    };
  }

  // 4. Income vs Expense ("got" disambiguation guard)
  const explicitIncomeRe =
    /\b(?:received|earned|credited|salary|stipend|freelance|bonus|cashback|refund|reimbursed|reimbursement|dividend|interest|pocket\s+money|won|sold|income|paid\s+me)\b/i;

  if (explicitIncomeRe.test(clause)) {
    return {
      type: 'income',
      fromAccount: null,
      toAccount: null,
      invalidSelfTransfer: false,
    };
  }

  if (/\bgot\b/i.test(clause)) {
    const hasFromSource = /\bfrom\b/i.test(clause);
    const hasForItem = /\bfor\b/i.test(clause);
    if (hasFromSource && !hasForItem) {
      return {
        type: 'income',
        fromAccount: null,
        toAccount: null,
        invalidSelfTransfer: false,
      };
    }
  }

  return {
    type: 'expense',
    fromAccount: null,
    toAccount: null,
    invalidSelfTransfer: false,
  };
}

function splitClausesWithGuard(
  text: string,
  defaultCurrency: string,
): string[] {
  // Replace separators carefully while preserving commas inside numbers like 1,20,000.50
  const sepRe =
    /\s+(?:and|also|plus)\s+|,\s*and\s+|,\s+|\s*\+\s*|\s*;\s*/i;

  // Tokenize keeping separators so we can merge back if either side has no amount
  const parts: string[] = [];
  const seps: string[] = [];
  let remaining = text;
  while (remaining.length > 0) {
    const m = sepRe.exec(remaining);
    if (!m) {
      parts.push(remaining.trim());
      break;
    }
    parts.push(remaining.slice(0, m.index).trim());
    seps.push(m[0]);
    remaining = remaining.slice(m.index + m[0].length);
  }

  if (parts.length <= 1) {
    return [text];
  }

  const hasValidAmountToken = (segment: string): boolean => {
    if (!/\d/.test(segment)) {
      return false;
    }
    const dateStripped = extractAndStripDate(segment, '2026-01-01').strippedText;
    const amt = extractAmountAndCurrency(dateStripped, defaultCurrency);
    return amt.amount !== null || amt.explicitZeroOrNegative;
  };

  const merged: string[] = [];
  let buffer = parts[0];
  for (let i = 0; i < seps.length; i += 1) {
    const nextPart = parts[i + 1] ?? '';
    if (!nextPart) {
      continue;
    }
    const leftOk = hasValidAmountToken(buffer);
    const rightOk = hasValidAmountToken(nextPart);
    if (leftOk && rightOk) {
      merged.push(buffer);
      buffer = nextPart;
    } else {
      buffer = `${buffer} ${seps[i].trim()} ${nextPart}`.replace(/\s+/g, ' ').trim();
    }
  }
  if (buffer.length > 0) {
    merged.push(buffer);
  }
  return merged;
}

function cleanDescription(
  clause: string,
  amountSpan: string | null,
  accountSpan: string | null,
  txType: 'expense' | 'income' | 'transfer',
): string {
  let desc = clause;
  if (amountSpan) {
    desc = desc.replace(amountSpan, ' ');
  }
  if (accountSpan) {
    desc = desc.replace(accountSpan, ' ');
  }

  // Strip leading/trailing currency tokens & prepositions/verbs
  desc = desc
    .replace(/\b(?:INR|USD|EUR|GBP|AED|SGD|JPY|Rs\.?|rupees?|bucks)\b/gi, ' ')
    .replace(/[₹$€£¥]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (let i = 0; i < 3; i += 1) {
    desc = desc
      .replace(
        /^(?:i\s+)?(?:paid|spent|bought|ordered|booked|billed|charged|debited|gave|ate|drank|took|filled|recharged|renewed|subscribed|got|received|earned|credited|transferred|moved|withdrew|deposited)\b\s*/i,
        '',
      )
      .replace(/^(?:for|on|at|to|from|via|using|by|in|into|of|worth|the|a|an)\b\s*/i, '')
      .replace(/\s+(?:for|on|at|to|from|via|using|by|in|into)$/i, '')
      .replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, '')
      .trim();
  }

  if (desc.length === 0) {
    if (txType === 'transfer') {
      return 'Account transfer';
    }
    if (txType === 'income') {
      return 'Income';
    }
    return 'Expense';
  }
  return desc;
}

function parseCommandIntent(
  normalized: string,
  referenceDateIso: string,
  defaultCurrency: string,
  accountMatchers: { canonical: string; pattern: string }[],
  categories: readonly ParserCategoryHint[],
): ActionProposal[] | null {
  // 1. Delete last
  if (
    /^(?:delete|remove|undo|cancel|erase)\s+(?:the\s+)?(?:last|previous|latest|recent)(?:\s+(?:entry|expense|transaction|item|one))?$/i.test(
      normalized,
    )
  ) {
    return [
      {
        action: 'delete_transaction',
        arguments: { target: { selector: 'last' } },
        confidence: 0.94,
        sourceTier: 'tier2_deterministic',
        rawTextSpan: normalized,
      },
    ];
  }

  // 2. Delete by description
  const delMatch =
    /^(?:delete|remove|cancel|erase)\s+(?:the\s+)?(?:last\s+)?(.+?)(?:\s+(?:entry|expense|transaction))?$/i.exec(
      normalized,
    );
  if (delMatch) {
    const query = delMatch[1].trim();
    if (
      query.length > 0 &&
      !/^(?:last|previous|latest|recent|it|this|that|entry|expense|transaction|one)$/i.test(
        query,
      )
    ) {
      return [
        {
          action: 'delete_transaction',
          arguments: { target: { selector: 'by_description', query } },
          confidence: 0.88,
          sourceTier: 'tier2_deterministic',
          rawTextSpan: normalized,
        },
      ];
    }
  }

  // 3. Edit command
  const editMatch =
    /^(?:change|edit|update|fix|set|modify)\s+(?:the\s+)?(?:(last|previous|latest|recent)\s+)?(.*?)\s+to\s+(.+)$/i.exec(
      normalized,
    );
  if (editMatch) {
    const hasLastWord = Boolean(editMatch[1]);
    let rawTarget = editMatch[2].trim();
    const rawValue = editMatch[3].trim();

    let explicitField: string | null = null;
    const fieldSuffixMatch =
      /^(.*?)\s*\b(amount|category|account|date|merchant|note|description|type)\b$/i.exec(
        rawTarget,
      );
    if (fieldSuffixMatch) {
      explicitField = fieldSuffixMatch[2].toLowerCase();
      rawTarget = fieldSuffixMatch[1].trim();
    }

    const strippedTarget = rawTarget
      .replace(/^(?:the\s+)?(?:entry|expense|transaction|item|one)\b/i, '')
      .trim();
    const isStandaloneLastWord =
      /^(?:last|previous|latest|recent)(?:\s+(?:entry|expense|transaction|item|one))?$/i.test(
        strippedTarget,
      );

    const selector: 'last' | 'by_description' =
      (hasLastWord && strippedTarget.length === 0) || isStandaloneLastWord
        ? 'last'
        : strippedTarget.length === 0 && explicitField !== null
          ? 'last'
          : strippedTarget.length > 0
            ? 'by_description'
            : 'last';

    const target =
      selector === 'last'
        ? { selector: 'last' as const }
        : { selector: 'by_description' as const, query: strippedTarget };

    const patch: Record<string, unknown> = {};
    const dateParsed = extractAndStripDate(rawValue, referenceDateIso);
    if (dateParsed.dateIso) {
      patch.date = dateParsed.dateIso;
    }

    const accParsed = extractAccountFromClause(
      dateParsed.strippedText,
      accountMatchers,
    );
    if (accParsed.account) {
      patch.account = accParsed.account;
    }

    const amtScanText = accParsed.matchedSpan
      ? dateParsed.strippedText.replace(accParsed.matchedSpan, ' ').trim()
      : dateParsed.strippedText;
    const amtParsed = extractAmountAndCurrency(amtScanText, defaultCurrency);
    if (amtParsed.explicitZeroOrNegative || amtParsed.malformedDecimal) {
      return [];
    }
    if (amtParsed.amount !== null) {
      patch.amount = amtParsed.amount;
      if (amtParsed.currency) {
        patch.currency = amtParsed.currency;
      }
    }

    if (explicitField === 'category') {
      const catMatch = matchCategoryFromText(rawValue, 'expense', categories);
      patch.category = catMatch.matched ? catMatch.category : rawValue;
    } else if (explicitField === 'merchant') {
      patch.merchant = rawValue;
    } else if (explicitField === 'note' || explicitField === 'description') {
      patch.description = rawValue;
    } else if (explicitField === 'type') {
      const lowerVal = rawValue.toLowerCase();
      if (
        lowerVal === 'expense' ||
        lowerVal === 'income' ||
        lowerVal === 'transfer'
      ) {
        patch.type = lowerVal;
      }
    } else if (
      explicitField === 'date' ||
      explicitField === 'amount' ||
      explicitField === 'account'
    ) {
      if (
        (explicitField === 'date' && patch.date === undefined) ||
        (explicitField === 'amount' && patch.amount === undefined) ||
        (explicitField === 'account' && patch.account === undefined)
      ) {
        return [];
      }
    } else if (
      patch.amount === undefined &&
      patch.account === undefined &&
      patch.date === undefined
    ) {
      const catMatch = matchCategoryFromText(rawValue, 'expense', categories);
      if (catMatch.matched && catMatch.category) {
        patch.category = catMatch.category;
      } else {
        patch.description = rawValue;
      }
    }

    if (Object.keys(patch).length === 0) {
      return [];
    }

    return [
      {
        action: 'edit_transaction',
        arguments: { target, patch },
        confidence: 0.9,
        sourceTier: 'tier2_deterministic',
        rawTextSpan: normalized,
      },
    ];
  }

  return null;
}

export function createExpenseTier2Parser(): Tier2FallbackPlugin {
  return {
    id: 'expense-tier2-deterministic',

    parse(
      input: string,
      context: DomainRuntimeContext,
      _registry: ActionRegistry,
    ): ActionProposal[] {
      if (typeof input !== 'string') {
        return [];
      }

      const stage1Base = normalizeTextStage1(input);
      if (stage1Base.length === 0 || /^[^a-zA-Z0-9₹$€£¥]+$/.test(stage1Base)) {
        return [];
      }

      const normalized = expandSpokenNumbers(stage1Base);
      const metadata = context.metadata ?? {};

      const defaultCurrency =
        typeof metadata.defaultCurrency === 'string' &&
        metadata.defaultCurrency.trim().length > 0
          ? metadata.defaultCurrency.trim().toUpperCase()
          : 'INR';

      const defaultAccountName =
        typeof metadata.defaultAccountName === 'string' &&
        metadata.defaultAccountName.trim().length > 0
          ? metadata.defaultAccountName.trim()
          : 'UPI';

      const customAccounts: ParserAccountHint[] = Array.isArray(
        metadata.accounts,
      )
        ? (metadata.accounts as ParserAccountHint[])
        : [];
      const accountMatchers = getAccountMatchers(customAccounts);

      const categoryHints: readonly ParserCategoryHint[] =
        Array.isArray(metadata.categories) && metadata.categories.length > 0
          ? (metadata.categories as ParserCategoryHint[])
          : DEFAULT_CATEGORY_HINTS;

      const referenceDateIso = isValidCalendarDate(context.referenceDateIso)
        ? context.referenceDateIso
        : formatDateIsoFromDate(new Date());

      // Stage 2: Command Intent Classification
      const commandProposals = parseCommandIntent(
        normalized,
        referenceDateIso,
        defaultCurrency,
        accountMatchers,
        categoryHints,
      );
      if (commandProposals !== null) {
        return commandProposals;
      }

      // Stage 3: Pre-extract trailing shared account & global date
      let globalAccount: string | null = null;
      const trailingAccountMatch =
        /\b(?:via|using|through|by|on)\s+([a-zA-Z0-9\s]{2,25})$/i.exec(
          normalized,
        );
      if (trailingAccountMatch) {
        globalAccount = resolveAccountToken(
          trailingAccountMatch[1],
          accountMatchers,
        );
      }

      const globalDateParsed = extractAndStripDate(normalized, referenceDateIso);
      const globalDate = globalDateParsed.dateIso;

      // Stage 4: Guarded multi-item clause splitting
      const clauses = splitClausesWithGuard(normalized, defaultCurrency);

      const items: LogTransactionItemArgs[] = [];
      let confidenceSum = 0;

      // Stage 5: Per-clause extraction
      for (const rawClause of clauses) {
        // 5a: Date extraction + span stripping FIRST
        const dateRes = extractAndStripDate(rawClause, referenceDateIso);
        const clauseDate = dateRes.dateIso ?? globalDate ?? referenceDateIso;
        const clauseWithoutDate = dateRes.strippedText;

        // 5b: Transaction Type Classification
        const typeRes = classifyClauseType(clauseWithoutDate, accountMatchers);
        if (typeRes.invalidSelfTransfer) {
          continue;
        }

        // 5c: Currency & Amount Extraction
        const amtRes = extractAmountAndCurrency(
          clauseWithoutDate,
          defaultCurrency,
        );
        if (
          amtRes.malformedDecimal ||
          amtRes.explicitZeroOrNegative ||
          amtRes.amount === null ||
          amtRes.amount <= 0
        ) {
          continue;
        }

        // 5d: Account Extraction
        const accRes = extractAccountFromClause(
          clauseWithoutDate,
          accountMatchers,
        );

        let account = defaultAccountName;
        let toAccount: string | undefined;

        if (typeRes.type === 'transfer') {
          if (typeRes.fromAccount !== null && typeRes.toAccount !== null) {
            account = typeRes.fromAccount;
            toAccount = typeRes.toAccount;
          } else if (typeRes.fromAccount === null && typeRes.toAccount !== null) {
            toAccount = typeRes.toAccount;
            const customNames = customAccounts
              .map((a) => a.name.trim())
              .filter((n) => n.length > 0);
            const activePool =
              customNames.length > 0
                ? customNames
                : Array.from(new Set(accountMatchers.map((m) => m.canonical)));
            const candidateFrom =
              accRes.account && accRes.account !== toAccount
                ? accRes.account
                : null;
            if (candidateFrom) {
              account = candidateFrom;
            } else if (
              defaultAccountName !== toAccount &&
              (customNames.length === 0 ||
                activePool.some(
                  (n) => n.toLowerCase() === defaultAccountName.toLowerCase(),
                ))
            ) {
              account = defaultAccountName;
            } else {
              const preferred = ['Bank Account', 'UPI', 'Cash'];
              const fromPreferred = preferred.find(
                (p) =>
                  p !== toAccount &&
                  activePool.some((n) => n.toLowerCase() === p.toLowerCase()),
              );
              const fromPool = activePool.find(
                (n) => n.toLowerCase() !== toAccount!.toLowerCase(),
              );
              const distinct = fromPreferred ?? fromPool;
              if (!distinct) {
                continue;
              }
              account = distinct;
            }
          } else {
            account = typeRes.fromAccount ?? accRes.account ?? defaultAccountName;
            toAccount =
              typeRes.toAccount ??
              (account === 'Cash' ? 'Bank Account' : 'Cash');
          }
          if (account === toAccount) {
            continue;
          }
        } else {
          account = accRes.account ?? globalAccount ?? defaultAccountName;
        }

        // 5e: Description Cleanup & Category Matching
        const description = cleanDescription(
          clauseWithoutDate,
          amtRes.matchedSpan,
          accRes.matchedSpan,
          typeRes.type,
        );

        const catRes = matchCategoryFromText(
          `${description} ${clauseWithoutDate}`,
          typeRes.type,
          categoryHints,
        );

        const currency = amtRes.currency ?? defaultCurrency;

        const item: LogTransactionItemArgs = {
          type: typeRes.type,
          amount: amtRes.amount,
          currency,
          description,
          category: catRes.category ?? undefined,
          account,
          ...(toAccount ? { toAccount } : {}),
          date: clauseDate,
        };

        // Stage 6: Confidence scoring
        const leftoverWords = description
          .split(/\s+/)
          .filter((w) => w.length > 0).length;
        const hasCleanDesc =
          description.length > 0 &&
          !['Expense', 'Income', 'Account transfer'].includes(description);
        let conf = 0.5;
        if (amtRes.amount > 0) conf += 0.25;
        if (hasCleanDesc) conf += 0.15;
        if (catRes.matched) conf += 0.05;
        if (accRes.account !== null || dateRes.matched) conf += 0.05;
        if (leftoverWords > 4) conf -= 0.2;
        conf = Math.max(0, Math.min(1, Number(conf.toFixed(4))));

        items.push(item);
        confidenceSum += conf;
      }

      if (items.length === 0) {
        return [];
      }

      const avgConfidence = Number((confidenceSum / items.length).toFixed(4));
      return [
        {
          action: 'log_transactions',
          arguments: { items },
          confidence: avgConfidence,
          sourceTier: 'tier2_deterministic',
          rawTextSpan: input,
        },
      ];
    },
  };
}

export const expenseTier2Parser: Tier2FallbackPlugin =
  createExpenseTier2Parser();
