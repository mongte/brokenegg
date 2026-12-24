import type { Currency } from '@/entities/payment-request/model/types';

/**
 * 결제창에 보내는 값을 PG 한도에 맞춘다. 고객 입력은 막지 않고, DB 에는 원래 값이 남는다.
 * - KRW → 이지페이(KICC): 주문명 50바이트, 이름 20바이트(EUC-KR 기준), 이메일 50자.
 *   이메일은 자르면 다른 주소가 되므로 넘으면 보내지 않는다.
 * - USD → 엑심베이: 주문명만 100자로 자른다.
 */
const KICC = { orderNameBytes: 50, fullNameBytes: 20, emailLength: 50 } as const;
const DEFAULT_ORDER_NAME_MAX = 100;

export interface PgText {
  orderName: string;
  customer: { fullName: string; email?: string };
}

/** EUC-KR 바이트 수로 자른다: ASCII 1바이트, 그 밖은 UTF-16 단위당 2바이트. 글자 중간은 자르지 않는다. */
export function truncateEucKr(text: string, maxBytes: number): string {
  let bytes = 0;
  let out = '';
  for (const ch of text) {
    bytes += ch.charCodeAt(0) < 0x80 ? 1 : ch.length * 2;
    if (bytes > maxBytes) break;
    out += ch;
  }
  return out.trimEnd();
}

export function toPgText(
  currency: Currency,
  input: { title: string; payerName: string; payerEmail: string }
): PgText {
  if (currency !== 'KRW') {
    return {
      orderName: Array.from(input.title).slice(0, DEFAULT_ORDER_NAME_MAX).join(''),
      customer: { fullName: input.payerName, email: input.payerEmail },
    };
  }
  return {
    orderName: truncateEucKr(input.title, KICC.orderNameBytes),
    customer: {
      fullName: truncateEucKr(input.payerName, KICC.fullNameBytes),
      ...(input.payerEmail.length <= KICC.emailLength ? { email: input.payerEmail } : {}),
    },
  };
}
