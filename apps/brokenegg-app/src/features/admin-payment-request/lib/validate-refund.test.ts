import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRefund, validateCancelReason, REASON_MAX } from './validate-refund';

test('전액 환불: 잔액과 같은 금액은 통과', () => {
  const r = validateRefund({ amount: '1,000', reason: ' 고객 요청 ' }, 'KRW', 1000);
  assert.deepEqual(r.value, { amount: 1000, reason: '고객 요청' });
});

test('부분 환불: USD 는 센트로 바뀐다', () => {
  const r = validateRefund({ amount: '0.5', reason: '일부 취소' }, 'USD', 100);
  assert.equal(r.value?.amount, 50);
});

test('잔액을 넘으면 막는다', () => {
  const r = validateRefund({ amount: '1001', reason: '사유' }, 'KRW', 1000);
  assert.equal(r.value, undefined);
  assert.match(r.errors.amount ?? '', /환불 가능 금액/);
});

test('0원, 빈 값, 잘못된 형식', () => {
  assert.match(validateRefund({ amount: '0', reason: 'x' }, 'KRW', 1000).errors.amount ?? '', /0보다/);
  assert.match(validateRefund({ amount: '', reason: 'x' }, 'KRW', 1000).errors.amount ?? '', /입력/);
  assert.match(validateRefund({ amount: '1.5', reason: 'x' }, 'KRW', 1000).errors.amount ?? '', /형식/);
  assert.match(validateRefund({ amount: '1.234', reason: 'x' }, 'USD', 1000).errors.amount ?? '', /형식/);
});

test('잔액이 없으면 금액과 상관없이 막는다', () => {
  const r = validateRefund({ amount: '100', reason: '사유' }, 'KRW', 0);
  assert.match(r.errors.amount ?? '', /남아 있지/);
});

test('사유: 필수, 공백만은 빈 값, 길이 제한(코드 포인트)', () => {
  assert.ok(validateRefund({ amount: '1', reason: '   ' }, 'KRW', 10).errors.reason);
  assert.ok(validateRefund({ amount: '1', reason: '가'.repeat(REASON_MAX + 1) }, 'KRW', 10).errors.reason);
  assert.equal(validateRefund({ amount: '1', reason: '😀'.repeat(REASON_MAX) }, 'KRW', 10).errors.reason, undefined);
});

test('링크 취소 사유', () => {
  assert.deepEqual(validateCancelReason('  금액  변경 '), { reason: '금액 변경' });
  assert.ok(validateCancelReason('').error);
});
