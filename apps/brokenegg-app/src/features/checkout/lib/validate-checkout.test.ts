import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateCheckout, CHECKOUT_FIELD_ORDER } from './validate-checkout';
import { CONSENT_KEYS, NO_CONSENTS, type Consents } from './terms';

const ALL: Consents = { delivery: true, copyright: true, hosting: true, refund: true, privacy: true };
const base = { payerName: '홍길동', payerEmail: 'Hong@Example.com', consents: ALL };

describe('validateCheckout', () => {
  it('passes and normalizes a valid input', () => {
    const r = validateCheckout({ ...base, payerName: '  홍\t 길동 \n', payerEmail: '  Hong@Example.COM ' });
    assert.deepEqual(r.errors, {});
    assert.deepEqual(r.value, { payerName: '홍 길동', payerEmail: 'hong@example.com' });
  });

  it('requires name and email', () => {
    const r = validateCheckout({ ...base, payerName: '   ', payerEmail: '' });
    assert.equal(r.errors.payerName, 'name_required');
    assert.equal(r.errors.payerEmail, 'email_required');
    assert.equal(r.value, null);
  });

  it('rejects malformed email and over-long name (code points)', () => {
    assert.equal(validateCheckout({ ...base, payerEmail: 'a@b' }).errors.payerEmail, 'email_invalid');
    assert.equal(validateCheckout({ ...base, payerEmail: 'a b@c.d' }).errors.payerEmail, 'email_invalid');
    assert.equal(validateCheckout({ ...base, payerName: '가'.repeat(50) }).errors.payerName, undefined);
    assert.equal(validateCheckout({ ...base, payerName: '가'.repeat(51) }).errors.payerName, 'name_max');
    assert.equal(validateCheckout({ ...base, payerName: '😀'.repeat(50) }).errors.payerName, undefined);
  });

  it('requires every consent', () => {
    const r = validateCheckout({ ...base, consents: NO_CONSENTS });
    for (const k of CONSENT_KEYS) assert.equal(r.errors[`consent_${k}`], 'consent_required');
    const one = validateCheckout({ ...base, consents: { ...ALL, refund: false } });
    assert.deepEqual(Object.keys(one.errors), ['consent_refund']);
  });

  it('treats only literal true as consent (server input is untrusted)', () => {
    const forged = { ...ALL, privacy: 'true' } as unknown as Consents;
    assert.equal(validateCheckout({ ...base, consents: forged }).errors.consent_privacy, 'consent_required');
    const missing = validateCheckout({ ...base, consents: undefined as unknown as Consents });
    assert.equal(Object.keys(missing.errors).length, CONSENT_KEYS.length);
  });

  it('field order covers every field once', () => {
    assert.equal(new Set(CHECKOUT_FIELD_ORDER).size, 2 + CONSENT_KEYS.length);
  });
});
