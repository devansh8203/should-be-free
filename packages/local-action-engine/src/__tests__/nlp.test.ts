import {
  expandSpokenNumbers,
  extractAmountAndCurrency,
  extractDateWithSpans,
  normalizeUtterance,
  splitClausesGuarded,
} from '../index';

describe('Pure-TS NLP primitives', () => {
  it('normalizes whitespace, smart quotes, dashes, and optional filler prefixes', () => {
    expect(normalizeUtterance('  “Paid”   250 — for   ‘chai’  ')).toBe(
      '"Paid" 250 - for \'chai\'',
    );
    expect(
      normalizeUtterance('Hey please log 120 for chai', {
        stripFillerPrefixes: true,
      }),
    ).toBe('120 for chai');
  });

  it('expands spoken English and Indian-scale number words accurately', () => {
    expect(expandSpokenNumbers('two hundred fifty for lunch')).toBe(
      '250 for lunch',
    );
    expect(expandSpokenNumbers('one and a half thousand for cab')).toBe(
      '1500 for cab',
    );
    expect(expandSpokenNumbers('two and a half lakh salary')).toBe(
      '250000 salary',
    );
    expect(expandSpokenNumbers('two lakh rent')).toBe('200000 rent');
    expect(expandSpokenNumbers('twenty-five for a coffee')).toBe(
      '25 for a coffee',
    );
    expect(expandSpokenNumbers('a hundred bucks')).toBe('100 bucks');
  });

  it('extracts relative/calendar dates & strips time spans anchored to referenceDateIso', () => {
    const ref = '2026-12-27'; // Sunday

    const yesterday = extractDateWithSpans('kal 60 auto at 5pm', ref);
    expect(yesterday.dateIso).toBe('2026-12-26');
    expect(yesterday.strippedText).toBe('60 auto');

    const parso = extractDateWithSpans('parso 8:30 dinner 450', ref);
    expect(parso.dateIso).toBe('2026-12-25');
    expect(parso.strippedText).toBe('dinner 450');

    const daysAgo = extractDateWithSpans('2 days ago 150 auto', ref);
    expect(daysAgo.dateIso).toBe('2026-12-25');

    const lastFri = extractDateWithSpans('paid 500 last Friday', ref);
    expect(lastFri.dateIso).toBe('2026-12-25');

    const ordinal = extractDateWithSpans('Paid 800 for dinner on 15th', ref);
    expect(ordinal.dateIso).toBe('2026-12-15');
    expect(ordinal.strippedText).toBe('Paid 800 for dinner');

    const monthOrdinal = extractDateWithSpans('on the 15th of Dec 300', ref);
    expect(monthOrdinal.dateIso).toBe('2026-12-15');

    const inDate = extractDateWithSpans('paid 400 on 01/12', ref, 'en-IN');
    expect(inDate.dateIso).toBe('2026-12-01');

    const usDate = extractDateWithSpans('paid 400 on 01/12', ref, 'en-US');
    expect(usDate.dateIso).toBe('2026-01-12');
  });

  it('extracts currencies, Indian/Western commas, multipliers, and disambiguates counts', () => {
    expect(extractAmountAndCurrency('Salary 1.2 lakh credited')).toMatchObject({
      amount: 120000,
      currency: 'INR',
    });
    expect(extractAmountAndCurrency('Paid ₹1,20,000.50 for laptop')).toMatchObject({
      amount: 120000.5,
      currency: 'INR',
    });
    expect(extractAmountAndCurrency('Paid $12 for ChatGPT')).toMatchObject({
      amount: 12,
      currency: 'USD',
    });
    expect(extractAmountAndCurrency('Spent S$18 for grab')).toMatchObject({
      amount: 18,
      currency: 'SGD',
    });
    expect(extractAmountAndCurrency('Spent A$45 and €20')).toMatchObject({
      amount: 45,
      currency: 'AUD',
    });
    expect(extractAmountAndCurrency('2 coffees 180')).toMatchObject({
      amount: 180,
      currency: 'INR',
    });
    expect(extractAmountAndCurrency('2cr property')).toMatchObject({
      amount: 20000000,
    });
    // Word "hundred" works, bare "h" does not multiply
    expect(extractAmountAndCurrency('5 hundred snacks')).toMatchObject({
      amount: 500,
    });
    expect(extractAmountAndCurrency('Rs. 500 snacks')).toMatchObject({
      amount: 500,
      currency: 'INR',
    });
    expect(extractAmountAndCurrency('120Rs cab')).toMatchObject({
      amount: 120,
      currency: 'INR',
    });
    expect(extractAmountAndCurrency('2.5k flight')).toMatchObject({
      amount: 2500,
      currency: 'INR',
    });
    expect(extractAmountAndCurrency('paid 120h')).toBeNull();
  });

  it('splits multi-item clauses only when both sides carry valid amounts', () => {
    expect(
      splitClausesGuarded('Paid 120 for chai and 350 for lunch via UPI', {
        referenceDateIso: '2026-12-27',
      }),
    ).toEqual(['Paid 120 for chai', '350 for lunch via UPI']);

    expect(
      splitClausesGuarded('Paid 250 for chai and samosa', {
        referenceDateIso: '2026-12-27',
      }),
    ).toEqual(['Paid 250 for chai and samosa']);

    expect(
      splitClausesGuarded('Paid 120 for chai and samosa + 350 for lunch', {
        referenceDateIso: '2026-12-27',
      }),
    ).toEqual(['Paid 120 for chai and samosa', '350 for lunch']);

    // Ordinal "15th" must not be mistaken for an amount when guarding splits
    expect(
      splitClausesGuarded('On 15th and paid 200 for lunch', {
        referenceDateIso: '2026-12-27',
      }),
    ).toEqual(['On 15th and paid 200 for lunch']);

    // Comma-formatted Indian and international numbers must NOT be split
    expect(
      splitClausesGuarded('Paid ₹1,20,000.50 for laptop', {
        referenceDateIso: '2026-12-27',
      }),
    ).toEqual(['Paid ₹1,20,000.50 for laptop']);

    expect(
      splitClausesGuarded('Paid 120,500 for laptop', {
        referenceDateIso: '2026-12-27',
      }),
    ).toEqual(['Paid 120,500 for laptop']);

    expect(
      splitClausesGuarded('Paid 1,20,000 for laptop, and 350 for mouse', {
        referenceDateIso: '2026-12-27',
      }),
    ).toEqual(['Paid 1,20,000 for laptop', '350 for mouse']);

    // Spoken-number "and" phrases must NOT be split internally
    expect(
      splitClausesGuarded('Paid two and a half lakh for car', {
        referenceDateIso: '2026-12-27',
      }),
    ).toEqual(['Paid two and a half lakh for car']);

    expect(
      splitClausesGuarded('Paid two hundred and fifty for chai', {
        referenceDateIso: '2026-12-27',
      }),
    ).toEqual(['Paid two hundred and fifty for chai']);

    expect(
      splitClausesGuarded('Paid two and a half lakh for car and 350 for lunch', {
        referenceDateIso: '2026-12-27',
      }),
    ).toEqual(['Paid two and a half lakh for car', '350 for lunch']);
  });

  it('steps backward across shorter months when resolving standalone ordinals', () => {
    expect(extractDateWithSpans('Paid 500 on 31st', '2026-03-15', 'en-IN').dateIso).toBe(
      '2026-01-31',
    );
    expect(extractDateWithSpans('Paid 500 on 29th', '2025-03-15', 'en-IN').dateIso).toBe(
      '2025-01-29',
    );
    expect(extractDateWithSpans('Paid 500 on 31st', '2026-01-15', 'en-IN').dateIso).toBe(
      '2025-12-31',
    );
  });

  it('preserves date, time, and ordinal phrases adjacent to clause separators', () => {
    const opts = {
      referenceDateIso: '2026-03-15',
      locale: 'en-IN',
      defaultCurrency: 'INR',
    };

    expect(
      splitClausesGuarded(
        'Paid one thousand two hundred and fifty for dinner on 15th and 2,500 for cab',
        opts,
      ),
    ).toEqual([
      'Paid one thousand two hundred and fifty for dinner on 15th',
      '2,500 for cab',
    ]);

    expect(
      splitClausesGuarded('Paid 500 yesterday and 200 for cab', opts),
    ).toEqual(['Paid 500 yesterday', '200 for cab']);

    expect(
      splitClausesGuarded('Paid 500 at 5:30 pm and 200 for coffee', opts),
    ).toEqual(['Paid 500 at 5:30 pm', '200 for coffee']);

    expect(
      splitClausesGuarded('Paid 500 for dinner and yesterday 200 for cab', opts),
    ).toEqual(['Paid 500 for dinner', 'yesterday 200 for cab']);

    expect(
      splitClausesGuarded('Paid 500 yesterday, 200 for cab', opts),
    ).toEqual(['Paid 500 yesterday', '200 for cab']);

    expect(
      splitClausesGuarded('Paid 500 on Dec 15, 2026 and 200 for cab', opts),
    ).toEqual(['Paid 500 on Dec 15, 2026', '200 for cab']);
  });
});
