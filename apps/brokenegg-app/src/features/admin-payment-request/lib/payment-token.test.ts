import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generatePaymentToken } from './payment-token';

describe('generatePaymentToken', () => {
  it('is 43-char base64url (≥32 required by DB)', () => {
    const t = generatePaymentToken();
    assert.equal(t.length, 43);
    assert.match(t, /^[A-Za-z0-9_-]+$/);
  });
  it('does not repeat', () => {
    const seen = new Set(Array.from({ length: 500 }, generatePaymentToken));
    assert.equal(seen.size, 500);
  });
});

describe('generatePaymentToken ↔ isPaymentTokenShape', () => {
  it('every issued token passes the customer-page shape check', async () => {
    const { isPaymentTokenShape } = await import('@/entities/payment-request/lib/token');
    for (let i = 0; i < 200; i++) assert.equal(isPaymentTokenShape(generatePaymentToken()), true);
  });
});
