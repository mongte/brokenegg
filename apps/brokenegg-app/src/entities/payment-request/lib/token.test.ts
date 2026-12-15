import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isPaymentTokenShape, requestNumber } from './token';

describe('isPaymentTokenShape', () => {
  it('accepts 43-char base64url', () => {
    assert.equal(isPaymentTokenShape('a'.repeat(40) + '_-Z'), true);
  });
  it('rejects other lengths and characters', () => {
    assert.equal(isPaymentTokenShape('a'.repeat(42)), false);
    assert.equal(isPaymentTokenShape('a'.repeat(44)), false);
    assert.equal(isPaymentTokenShape('a'.repeat(42) + '='), false);
    assert.equal(isPaymentTokenShape('a'.repeat(42) + '/'), false);
    assert.equal(isPaymentTokenShape(''), false);
  });
});

describe('requestNumber', () => {
  it('uses the first 8 hex chars, uppercased', () => {
    assert.equal(requestNumber('3f2a9c1b-0d4e-4c3a-9b1a-1234567890ab'), '3F2A9C1B');
    assert.equal(requestNumber('3f2a-9c1b-0d4e'), '3F2A9C1B');
  });
});
