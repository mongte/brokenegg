import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildPaymentLinkUrl, effectiveStatus } from './status';

describe('effectiveStatus', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  it('pending past expiry → expired', () => {
    assert.equal(effectiveStatus({ status: 'pending', expires_at: '2026-12-06T11:59:59Z' }, now), 'expired');
  });
  it('pending before expiry stays pending', () => {
    assert.equal(effectiveStatus({ status: 'pending', expires_at: '2026-12-20T00:00:00Z' }, now), 'pending');
  });
  it('paid is never shown as expired', () => {
    assert.equal(effectiveStatus({ status: 'paid', expires_at: '2026-01-01T00:00:00Z' }, now), 'paid');
  });
});

describe('buildPaymentLinkUrl', () => {
  it('joins base, locale and token without double slash', () => {
    assert.equal(buildPaymentLinkUrl('https://x.app/', 'en', 'tok'), 'https://x.app/en/pay/tok');
  });
});
