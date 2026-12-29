import {
  CURRENCY_META,
  computeBaseAmountMinor,
  formatMoney,
  formatMoneyFallback,
  isValidCurrencyCode,
  majorToMinor,
  minorToDecimalString,
  minorToMajor,
  normalizeCurrencyCode,
} from '../domain/currency';

describe('Minor-unit Currency Math & Indian Formatting', () => {
  it('avoids IEEE-754 float drift on decimal conversions', () => {
    expect(majorToMinor(19.99, 'INR')).toBe(1999);
    expect(majorToMinor('120.50', 'INR')).toBe(12050);
    expect(majorToMinor(0.1 + 0.2, 'USD')).toBe(30);
    expect(majorToMinor(1500, 'JPY')).toBe(1500);
    expect(majorToMinor('999.9', 'JPY')).toBe(1000);

    expect(minorToMajor(1999, 'INR')).toBe(19.99);
    expect(minorToDecimalString(1999, 'INR')).toBe('19.99');
    expect(minorToDecimalString(5, 'INR')).toBe('0.05');
    expect(minorToDecimalString(1500, 'JPY')).toBe('1500');
  });

  it('rejects invalid currency codes and malformed amounts', () => {
    expect(isValidCurrencyCode('INR')).toBe(true);
    expect(isValidCurrencyCode('usd')).toBe(true);
    expect(isValidCurrencyCode('INVALID')).toBe(false);
    expect(isValidCurrencyCode('')).toBe(false);
    expect(isValidCurrencyCode('123')).toBe(false);

    expect(() => normalizeCurrencyCode('INVALID')).toThrow();
    expect(() => normalizeCurrencyCode('')).toThrow();
    expect(() => majorToMinor('..50', 'INR')).toThrow();
    expect(() => majorToMinor(Number.NaN, 'INR')).toThrow();
    expect(CURRENCY_META.INR.exponent).toBe(2);
    expect(CURRENCY_META.JPY.exponent).toBe(0);
  });

  it('computes baseAmountMinor accurately and rejects invalid exchangeRate', () => {
    expect(computeBaseAmountMinor(12050, 'INR', 'INR')).toEqual({
      exchangeRate: 1.0,
      baseAmountMinor: 12050,
    });

    const fx = computeBaseAmountMinor(1500, 'USD', 'INR', 84.5);
    expect(fx).toEqual({
      exchangeRate: 84.5,
      baseAmountMinor: 126750,
    });

    expect(computeBaseAmountMinor(100, 'USD', 'INR', 1.005)).toEqual({
      exchangeRate: 1.005,
      baseAmountMinor: 101,
    });

    // Offline fallback rate when exchangeRate is omitted
    const fallbackFx = computeBaseAmountMinor(1000, 'USD', 'INR');
    expect(fallbackFx.exchangeRate).toBeGreaterThan(0);
    expect(fallbackFx.baseAmountMinor).toBeGreaterThan(0);

    expect(() => computeBaseAmountMinor(1000, 'USD', 'INR', 0)).toThrow();
    expect(() => computeBaseAmountMinor(1000, 'USD', 'INR', -5)).toThrow();
    expect(() =>
      computeBaseAmountMinor(1000, 'USD', 'INR', Number.NaN),
    ).toThrow();
  });

  it('formats INR using Indian 3,2,2 grouping and symbol', () => {
    const formatted = formatMoney(123456789, 'INR');
    expect(formatted).toContain('₹');
    expect(formatted).toContain('12,34,567.89');

    expect(formatMoneyFallback(123456789, 'INR')).toBe('₹12,34,567.89');
    expect(formatMoneyFallback(125075, 'USD')).toBe('$1,250.75');
    expect(formatMoneyFallback(1500, 'JPY')).toBe('¥1,500');
  });
});
