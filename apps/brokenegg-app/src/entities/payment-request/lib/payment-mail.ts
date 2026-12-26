import { escapeHtml, mailTable } from '../../../shared/lib/mail-table';
import type { Currency } from '../model/types';
import { formatMoney } from './money';

/** 관리자에게 알릴 결제 변화. 금액은 통화 최소 단위. */
export type PaymentNotice =
  | { kind: 'paid'; amount: number; at: string; method: string | null; requestWasOpen: boolean }
  | { kind: 'refunded'; amount: number; totalCancelled: number; full: boolean }
  | { kind: 'refund_failed'; amount: number; refundId: string; reason: string | null }
  | { kind: 'duplicate'; amount: number }
  | { kind: 'mismatch' };

export interface PaymentMailContext {
  requestId: string;
  paymentId: string;
  company: string;
  title: string;
  /** 요청 금액 */
  requestAmount: number;
  currency: Currency;
  /** 포트원 테스트 채널 결제면 true — 실제 돈이 움직이지 않았음을 제목에 밝힌다. */
  test: boolean;
  siteUrl: string;
}

const METHOD_LABEL: Record<string, string> = { card: '카드', easy_pay: '간편결제', easypay: '간편결제' };

/** 24시간 표기: 오전·오후 표기는 Node 버전에 따라 「PM」으로 나온다. */
const fmtKst = (iso: string) =>
  new Date(iso).toLocaleString('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Seoul',
  });

/**
 * 결제·환불 알림 메일 1통. 같은 변화는 항상 같은 본문과 같은 키가 되어야 한다
 * (웹훅과 브라우저가 같은 일을 두 번 알려도 Resend 가 한 통만 보낸다) → 현재 시각을 넣지 않는다.
 * 고객 이름·이메일은 넣지 않고 관리자 상세 화면 링크로 대신한다.
 */
export function buildPaymentMail(n: PaymentNotice, c: PaymentMailContext) {
  const money = (v: number) => formatMoney(v, c.currency);
  const rows: [string, string][] = [
    ['고객사', c.company],
    ['항목', c.title],
  ];
  let head: string;
  let subjectTail = c.company;
  let notice = '';
  let key: string = n.kind;

  switch (n.kind) {
    case 'paid':
      head = n.requestWasOpen ? '결제 완료' : '확인 필요: 닫힌 링크로 결제됨';
      subjectTail = `${c.company} ${money(n.amount)}`;
      rows.push(['결제 금액', money(n.amount)], ['결제 시각', fmtKst(n.at)]);
      if (n.method) rows.push(['결제 수단', METHOD_LABEL[n.method] ?? n.method]);
      if (!n.requestWasOpen) notice = '링크를 취소한 뒤에 결제가 들어왔습니다. 고객과 확인한 뒤 필요하면 환불하세요.';
      break;
    case 'refunded':
      head = n.full ? '환불 완료' : '부분 환불';
      subjectTail = `${c.company} ${money(n.amount)}`;
      rows.push(
        ['이번 환불', money(n.amount)],
        ['누적 환불', `${money(n.totalCancelled)} / 결제 ${money(c.requestAmount)}`]
      );
      key = `refunded-${n.totalCancelled}`;
      break;
    case 'refund_failed':
      head = '확인 필요: 환불 실패';
      subjectTail = `${c.company} ${money(n.amount)}`;
      rows.push(['환불하려던 금액', money(n.amount)]);
      if (n.reason) rows.push(['사유', n.reason]);
      notice = '환불이 되지 않았습니다. 관리자 화면에서 확인한 뒤 다시 환불하세요.';
      key = `refund-failed-${n.refundId}`;
      break;
    case 'duplicate':
      head = '확인 필요: 중복 결제';
      subjectTail = `${c.company} ${money(n.amount)}`;
      rows.push(['중복 결제 금액', money(n.amount)]);
      notice = '같은 요청에 결제가 한 번 더 들어왔습니다. 두 번째 결제는 포트원 콘솔 「결제 내역」에서 아래 결제 ID 를 찾아 취소하세요.';
      break;
    case 'mismatch':
      head = '확인 필요: 금액이 다른 결제';
      rows.push(['요청 금액', money(c.requestAmount)]);
      notice = '요청과 금액·통화가 다른 결제라 완료로 처리하지 않았습니다. 포트원 콘솔에서 아래 결제 ID 를 확인하세요.';
      break;
  }
  rows.push(['결제 ID', c.paymentId]);

  const url = `${c.siteUrl.replace(/\/+$/, '')}/ko/admin/dashboard/payments/${c.requestId}`;
  const p = (text: string) => `<p style="margin:16px 0 0;line-height:1.6">${text}</p>`;
  const extra =
    (notice ? p(`<strong>${escapeHtml(notice)}</strong>`) : '') +
    (c.test ? p('테스트 결제입니다. 실제 돈은 움직이지 않았습니다.') : '') +
    p(`<a href="${escapeHtml(url)}" style="color:#111;font-weight:700">관리자 화면에서 보기</a>`);

  return {
    subject: `${c.test ? '[테스트] ' : ''}[${head}] ${subjectTail}`.replace(/\s+/g, ' '),
    html: mailTable(head, rows, extra),
    idempotencyKey: `payment-${key}/${c.paymentId}`,
  };
}
