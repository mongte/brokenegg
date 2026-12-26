import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPaymentMail, type PaymentMailContext } from './payment-mail';

const ctx: PaymentMailContext = {
  requestId: 'req-1',
  paymentId: 'be-1',
  company: '샘플전자(주)',
  title: '3D 매뉴얼 <b>제작</b>',
  requestAmount: 3_300_000,
  currency: 'KRW',
  test: false,
  siteUrl: 'https://www.brokenegg.co.kr/',
};
const paid = { kind: 'paid', amount: 3_300_000, at: '2027-01-03T05:20:00Z', method: 'card', requestWasOpen: true } as const;

test('결제 완료: 제목에 고객사와 금액, 본문에 한국 시각과 관리자 링크', () => {
  const m = buildPaymentMail(paid, ctx);
  assert.equal(m.subject, '[결제 완료] 샘플전자(주) ₩3,300,000');
  assert.match(m.html, /2027년 1월 3일 14:20/);
  assert.match(m.html, /https:\/\/www\.brokenegg\.co\.kr\/ko\/admin\/dashboard\/payments\/req-1"/);
  assert.doesNotMatch(m.html, /테스트 결제/);
});

test('입력값은 태그로 해석되지 않는다', () => {
  const m = buildPaymentMail(paid, ctx);
  assert.match(m.html, /3D 매뉴얼 &lt;b&gt;제작/);
});

test('테스트 채널이면 제목과 본문에 밝힌다', () => {
  const m = buildPaymentMail(paid, { ...ctx, test: true });
  assert.match(m.subject, /^\[테스트\] \[결제 완료\]/);
  assert.match(m.html, /실제 돈은 움직이지 않았습니다/);
});

test('같은 변화는 같은 메일, 다음 부분 환불은 다른 키', () => {
  const a = buildPaymentMail({ kind: 'refunded', amount: 100, totalCancelled: 100, full: false }, ctx);
  const again = buildPaymentMail({ kind: 'refunded', amount: 100, totalCancelled: 100, full: false }, ctx);
  const next = buildPaymentMail({ kind: 'refunded', amount: 100, totalCancelled: 200, full: false }, ctx);
  assert.deepEqual(a, again);
  assert.notEqual(a.idempotencyKey, next.idempotencyKey);
  assert.equal(a.subject, '[부분 환불] 샘플전자(주) ₩100');
});

test('닫힌 링크 결제·환불 실패·중복 결제·금액 불일치는 확인 필요로 알린다', () => {
  for (const n of [
    { ...paid, requestWasOpen: false },
    { kind: 'refund_failed', amount: 1, refundId: 'r1', reason: 'PG 거절' } as const,
    { kind: 'duplicate', amount: 1 } as const,
    { kind: 'mismatch' } as const,
  ]) {
    assert.match(buildPaymentMail(n, ctx).subject, /^\[확인 필요/);
  }
});
