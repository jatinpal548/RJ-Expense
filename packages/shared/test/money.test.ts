import { describe, it, expect } from 'vitest';
import { formatINR, parseRupeesToPaise, groupIndian, fromDb, sumPaise } from '../src/money';
import { businessDateOf, addDays, presetRange, endOfMonth } from '../src/dates';

describe('money', () => {
  it('parses without floats', () => {
    expect(parseRupeesToPaise('0.1')).toBe(10);
    expect(parseRupeesToPaise('1,250.5')).toBe(125050);
    expect(parseRupeesToPaise('₹ 99.99')).toBe(9999);
    expect(parseRupeesToPaise('१२३')).toBe(12300);
    expect(parseRupeesToPaise('1.234')).toBeNull();
    expect(parseRupeesToPaise('abc')).toBeNull();
    expect(parseRupeesToPaise('-5')).toBeNull();
  });
  it('formats Indian grouping', () => {
    expect(groupIndian(1234567)).toBe('12,34,567');
    expect(formatINR(125000050)).toBe('₹12,50,000.50');
    expect(formatINR(100000)).toBe('₹1,000');
    expect(formatINR(-50000)).toBe('−₹500');
    expect(formatINR(0)).toBe('₹0');
  });
  it('db conversion and sums', () => {
    expect(fromDb('123')).toBe(123);
    expect(fromDb(null)).toBe(0);
    expect(() => fromDb('1.5')).toThrow();
    expect(sumPaise([10, 20, 30])).toBe(60);
  });
});

describe('IST business dates', () => {
  it('UTC 18:29 is same day, 18:30 is next day in IST', () => {
    expect(businessDateOf(Date.parse('2026-12-16T18:29:59Z'))).toBe('2026-12-16');
    expect(businessDateOf(Date.parse('2026-12-16T18:30:00Z'))).toBe('2026-12-17');
  });
  it('helpers', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(endOfMonth('2024-02-10')).toBe('2024-02-29');
    expect(presetRange('month', Date.parse('2026-12-16T06:00:00Z'))).toEqual({ from: '2026-12-01', to: '2026-12-16' });
    expect(presetRange('last_month', Date.parse('2026-01-05T06:00:00Z'))).toEqual({ from: '2025-12-01', to: '2025-12-31' });
  });
});

import { normalizeIndianMobile, isStrongPassword, authEmailForMobile } from '../src/schemas';
describe('mobile login helpers', () => {
  it('normalises Indian mobiles to E.164', () => {
    expect(normalizeIndianMobile('98765 43210')).toBe('+919876543210');
    expect(normalizeIndianMobile('+91-98765-43210')).toBe('+919876543210');
    expect(normalizeIndianMobile('09876543210')).toBe('+919876543210');
    expect(normalizeIndianMobile('919876543210')).toBe('+919876543210');
    expect(normalizeIndianMobile('5876543210')).toBeNull();
    expect(normalizeIndianMobile('98765')).toBeNull();
  });
  it('password policy and auth identity', () => {
    expect(isStrongPassword('abcd1234')).toBe(true);
    expect(isStrongPassword('abcdefgh')).toBe(false);
    expect(isStrongPassword('1234567')).toBe(false);
    expect(authEmailForMobile('+919876543210')).toBe('919876543210@phone.rjps.invalid');
  });
});
