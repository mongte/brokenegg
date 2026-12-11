import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney, parseAmountToMinor, sanitizeAmountInput } from './money';

describe('parseAmountToMinor', () => {
  it('KRW: integer won, commas and spaces ignored', () => {
    assert.equal(parseAmountToMinor('3,300,000', 'KRW'), 3300000);
    assert.equal(parseAmountToMinor(' 100 ', 'KRW'), 100);
  });
  it('KRW: rejects decimals and letters', () => {
    assert.equal(parseAmountToMinor('100.5', 'KRW'), null);
    assert.equal(parseAmountToMinor('1e5', 'KRW'), null);
    assert.equal(parseAmountToMinor('', 'KRW'), null);
  });
  it('USD: dollars to cents without float error', () => {
    assert.equal(parseAmountToMinor('2500', 'USD'), 250000);
    assert.equal(parseAmountToMinor('2500.5', 'USD'), 250050);
    assert.equal(parseAmountToMinor('0.29', 'USD'), 29); // 0.29*100 = 28.999… in float
    assert.equal(parseAmountToMinor('19.99', 'USD'), 1999);
  });
  it('USD: rejects 3 decimals', () => {
    assert.equal(parseAmountToMinor('1.999', 'USD'), null);
  });
  it('rejects values past safe integer', () => {
    assert.equal(parseAmountToMinor('9'.repeat(20), 'KRW'), null);
  });
});

describe('sanitizeAmountInput', () => {
  it('KRW keeps digits only (paste with commas/currency sign)', () => {
    assert.equal(sanitizeAmountInput('₩3,300,000원', 'KRW'), '3300000');
    assert.equal(sanitizeAmountInput('12.5', 'KRW'), '125');
  });
  it('USD keeps one dot and two decimals', () => {
    assert.equal(sanitizeAmountInput('$2,500.505', 'USD'), '2500.50');
    assert.equal(sanitizeAmountInput('1.2.3', 'USD'), '1.23');
    assert.equal(sanitizeAmountInput('abc', 'USD'), '');
  });
});

describe('formatMoney', () => {
  it('formats with currency symbol and scale', () => {
    assert.equal(formatMoney(3300000, 'KRW'), '₩3,300,000');
    assert.equal(formatMoney(250050, 'USD'), '$2,500.50');
  });
});
