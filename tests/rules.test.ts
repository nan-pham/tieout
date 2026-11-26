import { describe, expect, test } from 'vitest';
import { chargeCents, dollarsToCents, roundHalfUpDiv, centsDecimalToMicros, dollarsToMicros } from '../src/engine/util';

describe('rounding and money', () => {
  test('half up, applied once', () => {
    expect(roundHalfUpDiv(5, 2)).toBe(3);
    expect(roundHalfUpDiv(-5, 2)).toBe(-3);
    expect(roundHalfUpDiv(40_000 * 16, 30)).toBe(21_333); // partial first-month allowance
    expect(roundHalfUpDiv(30_000 * 15 + 45_000 * 16, 31)).toBe(37_742); // mid-month allowance amendment
    expect(roundHalfUpDiv(1_200_000 * 16, 365)).toBe(52_603); // $12,000 × 16 / 365 = $526.03
    expect(roundHalfUpDiv(2_400_000 * 31, 365)).toBe(203_836); // $24,000 × 31 / 365
  });
  test('exact parsing', () => {
    expect(dollarsToCents('1,437.36')).toBe(143_736);
    expect(dollarsToCents('0.00')).toBe(0);
    expect(dollarsToMicros('$0.08')).toBe(80_000);
    expect(centsDecimalToMicros('8.00')).toBe(80_000);
    expect(chargeCents(28_502, 160_000)).toBe(456_032);
  });
});
