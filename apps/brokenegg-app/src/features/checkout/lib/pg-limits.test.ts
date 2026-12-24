import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { toPgText, truncateEucKr } from './pg-limits';

const base = { title: '3D 매뉴얼 제작', payerName: '홍길동', payerEmail: 'hong@example.com' };

describe('truncateEucKr', () => {
  it('counts Hangul as 2 bytes and never splits a character', () => {
    assert.equal(truncateEucKr('가'.repeat(30), 50), '가'.repeat(25));
    assert.equal(truncateEucKr('a가가', 4), 'a가');
    assert.equal(truncateEucKr('a'.repeat(60), 50), 'a'.repeat(50));
    assert.equal(truncateEucKr('가😀', 5), '가');
  });
});

describe('toPgText', () => {
  it('leaves short KRW values unchanged', () => {
    assert.deepEqual(toPgText('KRW', base), {
      orderName: base.title,
      customer: { fullName: base.payerName, email: base.payerEmail },
    });
  });

  it('fits KRW values to KICC limits and omits an over-long email', () => {
    const at = (n: number) => 'a'.repeat(n - 6) + '@b.com';
    const r = toPgText('KRW', { title: '가'.repeat(100), payerName: '나'.repeat(50), payerEmail: at(51) });
    assert.equal(r.orderName, '가'.repeat(25));
    assert.deepEqual(r.customer, { fullName: '나'.repeat(10) });
    assert.equal(toPgText('KRW', { ...base, payerEmail: at(50) }).customer.email, at(50));
  });

  it('keeps the USD (Eximbay) behaviour', () => {
    const r = toPgText('USD', { ...base, title: 'x'.repeat(120), payerName: 'y'.repeat(50) });
    assert.equal(r.orderName.length, 100);
    assert.equal(r.customer.fullName.length, 50);
  });
});
