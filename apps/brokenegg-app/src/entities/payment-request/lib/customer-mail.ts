import { escapeHtml, mailTable } from '../../../shared/lib/mail-table';
import type { Currency } from '../model/types';
import { formatMoney } from './money';

/** 결제자에게 알릴 변화. 금액은 통화 최소 단위. 중복 결제·금액 불일치 등은 관리자가 확인한 뒤 직접 연락한다. */
export type CustomerNotice =
  | { kind: 'paid'; amount: number; at: string }
  | { kind: 'refunded'; amount: number; totalCancelled: number; full: boolean };

export interface CustomerMailContext {
  paymentId: string;
  /** 결제 페이지 언어 (payment_requests.locale) */
  locale: string;
  payerName: string | null;
  title: string;
  requestNo: string;
  currency: Currency;
  test: boolean;
  /** 고객 결제 페이지. 상태와 카드 영수증을 볼 수 있다. */
  payUrl: string;
  contactEmail: string;
}

const COPY = {
  ko: {
    hello: (name: string) => `${name}님, 안녕하세요. 브로큰에그입니다.`,
    helloNoName: '안녕하세요. 브로큰에그입니다.',
    paidHead: '결제가 완료되었습니다',
    paidBody: '결제해 주셔서 감사합니다. 납품물(3D 뷰어 URL·QR)은 담당자가 따로 전달드립니다.',
    fullHead: '환불이 완료되었습니다',
    fullBody: '결제 금액이 모두 환불되었습니다. 카드사에 따라 환불 반영까지 영업일 기준 며칠이 걸릴 수 있습니다.',
    partHead: '일부 금액이 환불되었습니다',
    partBody: '결제 금액 중 일부가 환불되었습니다. 카드사에 따라 환불 반영까지 영업일 기준 며칠이 걸릴 수 있습니다.',
    item: '결제 항목',
    requestNo: '결제 요청 번호',
    paidAmount: '결제 금액',
    paidAt: '결제일',
    refundAmount: '환불 금액',
    refundTotal: '누적 환불 금액',
    link: '결제 내역·카드 영수증 보기',
    contact: (email: string) => `결제·환불 문의는 결제 요청 번호와 함께 이 메일에 답장해 주세요. (${email})`,
    test: '테스트 결제입니다. 실제 금액은 청구되거나 환불되지 않습니다.',
    testTag: '[테스트] ',
    brand: '[브로큰에그] ',
  },
  en: {
    hello: (name: string) => `Hello ${name}, this is Broken Egg.`,
    helloNoName: 'Hello, this is Broken Egg.',
    paidHead: 'Payment complete',
    paidBody: 'Thank you for your payment. We will send the deliverable (3D viewer URL and QR code) separately.',
    fullHead: 'Your payment was refunded',
    fullBody: 'The full amount has been refunded. Depending on your card issuer, it can take a few business days to appear.',
    partHead: 'Your payment was partly refunded',
    partBody: 'Part of the amount has been refunded. Depending on your card issuer, it can take a few business days to appear.',
    item: 'Item',
    requestNo: 'Request number',
    paidAmount: 'Amount paid',
    paidAt: 'Paid on',
    refundAmount: 'Refunded',
    refundTotal: 'Total refunded',
    link: 'View payment and card receipt',
    contact: (email: string) => `Questions? Reply to this email or write to ${email} with your request number.`,
    test: 'This is a test payment. No money was charged or refunded.',
    testTag: '[Test] ',
    brand: '[Broken Egg] ',
  },
} as const;

/** 24시간 표기, 한국 시각. 영어 메일에는 시간대를 밝힌다(결제 페이지와 같은 규칙). */
function formatKst(iso: string, ko: boolean): string {
  const text = new Date(iso).toLocaleString(ko ? 'ko-KR' : 'en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Seoul',
  });
  return ko ? text : `${text} KST`;
}

/**
 * 고객 메일 1통. 같은 변화는 항상 같은 본문·같은 키여야 한다(현재 시각을 넣지 않는다).
 * 환불 사유는 관리자가 내부용으로 적은 글이라 넣지 않는다.
 */
export function buildCustomerMail(n: CustomerNotice, c: CustomerMailContext) {
  const ko = c.locale !== 'en';
  const t = ko ? COPY.ko : COPY.en;
  const money = (v: number) => formatMoney(v, c.currency);
  const rows: [string, string][] = [
    [t.item, c.title],
    [t.requestNo, c.requestNo],
  ];
  let head: string;
  let body: string;
  let key: string;
  if (n.kind === 'paid') {
    head = t.paidHead;
    body = t.paidBody;
    key = 'paid';
    rows.push([t.paidAmount, money(n.amount)], [t.paidAt, formatKst(n.at, ko)]);
  } else {
    head = n.full ? t.fullHead : t.partHead;
    body = n.full ? t.fullBody : t.partBody;
    key = `refunded-${n.totalCancelled}`;
    rows.push([t.refundAmount, money(n.amount)]);
    if (n.totalCancelled !== n.amount) rows.push([t.refundTotal, money(n.totalCancelled)]);
  }

  const name = c.payerName?.trim();
  const p = (html: string) => `<p style="margin:0 0 16px;line-height:1.6;color:#111">${html}</p>`;
  const intro = p(escapeHtml(name ? t.hello(name) : t.helloNoName)) + p(escapeHtml(body));
  const extra =
    '<div style="height:16px"></div>' +
    (c.test ? p(`<strong>${escapeHtml(t.test)}</strong>`) : '') +
    p(`<a href="${escapeHtml(c.payUrl)}" style="color:#111;font-weight:700">${escapeHtml(t.link)}</a>`) +
    `<p style="margin:0;line-height:1.6;color:#666;font-size:14px">${escapeHtml(t.contact(c.contactEmail))}</p>`;

  return {
    subject: `${c.test ? t.testTag : ''}${t.brand}${head}`,
    html: mailTable(head, rows, extra, intro),
    replyTo: c.contactEmail,
    idempotencyKey: `customer-${key}/${c.paymentId}`,
  };
}
