import 'server-only';
import { after } from 'next/server';
import { sendAdminMail, sendMail, type Mail, type SendMailResult } from '@/shared/api/send-mail';
import { buildCustomerMail, type CustomerMailContext, type CustomerNotice } from '../lib/customer-mail';
import { buildPaymentMail, type PaymentMailContext, type PaymentNotice } from '../lib/payment-mail';

const RETRY_DELAY_MS = 2_000;

/** 결제 변화를 관리자 수신함으로 알린다. */
export function notifyAdmin(notice: PaymentNotice, context: PaymentMailContext): void {
  deliver(buildPaymentMail(notice, context), sendAdminMail);
}

/** 결제 완료·환불을 결제자가 결제할 때 입력한 이메일로 알린다. */
export function notifyCustomer(to: string, notice: CustomerNotice, context: CustomerMailContext): void {
  deliver(buildCustomerMail(notice, context), (mail) => sendMail(to, mail));
}

/**
 * 응답을 보낸 뒤(after) 발송해 고객 화면과 웹훅 응답을 늦추지 않는다.
 * 메일이 실패해도 결제·환불 처리에는 영향이 없다(로그만 남긴다). 일시 오류는 한 번 더 보낸다 — 같은 키라 두 통이 되지 않는다.
 */
function deliver(mail: Mail, send: (mail: Mail) => Promise<SendMailResult>): void {
  after(async () => {
    let res = await send(mail);
    if (!res.ok && isTemporary(res)) {
      await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
      res = await send(mail);
    }
    // 받는 주소는 개인정보라 로그에 남기지 않는다.
    if (res.ok) console.info('[payment-mail] sent', mail.idempotencyKey);
    else console.error('[payment-mail] failed', mail.idempotencyKey, res.error, 'status' in res ? res.status : '');
  });
}

function isTemporary(f: Extract<SendMailResult, { ok: false }>): boolean {
  if (f.error === 'timeout' || f.error === 'network') return true;
  return f.error === 'rejected' && (f.status === 409 || f.status === 429 || f.status >= 500);
}
