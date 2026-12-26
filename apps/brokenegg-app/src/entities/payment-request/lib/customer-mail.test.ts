import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCustomerMail, type CustomerMailContext } from './customer-mail';

const ctx: CustomerMailContext = {
  paymentId: 'be-1',
  locale: 'ko',
  payerName: '홍길동',
  title: '3D 매뉴얼 <b>제작</b>',
  requestNo: '43208C97',
  currency: 'KRW',
  test: false,
  payUrl: 'https://www.brokenegg.co.kr/ko/pay/TOKEN',
  contactEmail: 'help@example.com',
};
const paid = { kind: 'paid', amount: 3_300_000, at: '2027-01-03T05:20:00Z' } as const;

test('결제 완료 메일(한국어): 금액·한국 시각·결제 페이지 링크, 답장은 회사로', () => {
  const m = buildCustomerMail(paid, ctx);
  assert.equal(m.subject, '[브로큰에그] 결제가 완료되었습니다');
  assert.match(m.html, /홍길동님/);
  assert.match(m.html, /₩3,300,000/);
  assert.match(m.html, /2027년 1월 3일 14:20/);
  assert.match(m.html, /href="https:\/\/www\.brokenegg\.co\.kr\/ko\/pay\/TOKEN"/);
  assert.equal(m.replyTo, 'help@example.com');
});

test('영어 링크로 결제하면 영어 메일과 KST 표기', () => {
  const m = buildCustomerMail({ ...paid, amount: 250_000 }, { ...ctx, locale: 'en', currency: 'USD', title: '3D manual', payerName: 'Jane' });
  assert.equal(m.subject, '[Broken Egg] Payment complete');
  assert.match(m.html, /\$2,500\.00/);
  assert.match(m.html, /14:20 KST/);
  assert.doesNotMatch(m.html, /[가-힣]/);
});

test('입력값은 태그로 해석되지 않는다', () => {
  const m = buildCustomerMail(paid, { ...ctx, payerName: '<img src=x>' });
  assert.doesNotMatch(m.html, /<img|<b>제작/);
});

test('이름이 없어도 인사말이 자연스럽다', () => {
  assert.doesNotMatch(buildCustomerMail(paid, { ...ctx, payerName: null }).html, /null|님,/);
});

test('부분 환불은 누적 금액을 함께, 한 번에 전액 환불이면 환불 금액만', () => {
  const part = buildCustomerMail({ kind: 'refunded', amount: 600, totalCancelled: 1000, full: true }, ctx);
  assert.match(part.html, /누적 환불 금액/);
  const full = buildCustomerMail({ kind: 'refunded', amount: 1000, totalCancelled: 1000, full: true }, ctx);
  assert.equal(full.subject, '[브로큰에그] 환불이 완료되었습니다');
  assert.doesNotMatch(full.html, /누적/);
});

test('테스트 결제를 밝히고, 관리자 메일과 다른 키를 쓴다', () => {
  const m = buildCustomerMail(paid, { ...ctx, test: true });
  assert.match(m.subject, /^\[테스트\] /);
  assert.match(m.html, /테스트 결제입니다/);
  assert.equal(m.idempotencyKey, 'customer-paid/be-1');
});
