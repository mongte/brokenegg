import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_PAYMENT_REQUEST_INPUT,
  validatePaymentRequest,
  type PaymentRequestInput,
} from './validate-payment-request';

const valid: PaymentRequestInput = {
  ...EMPTY_PAYMENT_REQUEST_INPUT,
  clientCompany: '  샘플전자(주) ',
  clientEmail: ' Buyer@Example.COM ',
  title: '3D 제품 뷰어 2종',
  amount: '3,300,000',
};

describe('validatePaymentRequest', () => {
  it('accepts a valid input and normalizes it', () => {
    const { errors, value } = validatePaymentRequest(valid);
    assert.deepEqual(errors, {});
    assert.ok(value);
    assert.equal(value.client_company, '샘플전자(주)');
    assert.equal(value.client_email, 'buyer@example.com');
    assert.equal(value.client_name, null); // empty optional → null
    assert.equal(value.amount, 3300000);
    assert.equal(value.currency, 'KRW');
    assert.equal(value.expiresInDays, 14);
  });

  it('requires company, title and amount', () => {
    const { errors, value } = validatePaymentRequest(EMPTY_PAYMENT_REQUEST_INPUT);
    assert.equal(value, null);
    assert.ok(errors.clientCompany);
    assert.ok(errors.title);
    assert.ok(errors.amount);
    assert.equal(errors.clientEmail, undefined); // optional & empty → no format error
  });

  it('whitespace-only required fields fail', () => {
    const { errors } = validatePaymentRequest({ ...valid, clientCompany: '   ', title: '\t' });
    assert.ok(errors.clientCompany);
    assert.ok(errors.title);
  });

  it('rejects bad email only when given', () => {
    assert.ok(validatePaymentRequest({ ...valid, clientEmail: 'no-at-sign' }).errors.clientEmail);
  });

  it('enforces amount bounds per currency', () => {
    assert.ok(validatePaymentRequest({ ...valid, amount: '99' }).errors.amount);
    assert.ok(validatePaymentRequest({ ...valid, amount: '1000000001' }).errors.amount);
    const usd = validatePaymentRequest({ ...valid, currency: 'USD', locale: 'en', amount: '2500.5' });
    assert.equal(usd.value?.amount, 250050);
    assert.ok(validatePaymentRequest({ ...valid, currency: 'USD', amount: '0.99' }).errors.amount);
  });

  it('rejects unknown currency/locale (tampered request)', () => {
    const r = validatePaymentRequest({ ...valid, currency: 'EUR', locale: 'jp' });
    assert.ok(r.errors.currency);
    assert.ok(r.errors.locale);
    assert.equal(r.value, null);
  });

  it('expiry days must be 1–90 integers', () => {
    assert.ok(validatePaymentRequest({ ...valid, expiresInDays: '0' }).errors.expiresInDays);
    assert.ok(validatePaymentRequest({ ...valid, expiresInDays: '91' }).errors.expiresInDays);
    assert.ok(validatePaymentRequest({ ...valid, expiresInDays: '1.5' }).errors.expiresInDays);
    assert.equal(validatePaymentRequest({ ...valid, expiresInDays: '90' }).value?.expiresInDays, 90);
  });

  it('counts length in code points', () => {
    assert.equal(validatePaymentRequest({ ...valid, title: '가'.repeat(200) }).errors.title, undefined);
    assert.ok(validatePaymentRequest({ ...valid, title: '가'.repeat(201) }).errors.title);
  });
});
