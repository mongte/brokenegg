import 'server-only';
import { after } from 'next/server';
import { sendAdminMail } from '@/shared/api/send-mail';
import { buildPaymentMail, type PaymentMailContext, type PaymentNotice } from '../lib/payment-mail';

const RETRY_DELAY_MS = 2_000;

/**
 * 결제 변화를 관리자 메일로 알린다. 응답을 보낸 뒤(after) 실행해 고객 화면과 웹훅 응답을 늦추지 않는다.
 * 메일이 실패해도 결제·환불 처리에는 영향이 없다(로그만 남긴다). 일시 오류는 한 번 더 보낸다 — 같은 키라 두 통이 되지 않는다.
 */
export function notifyAdmin(notice: PaymentNotice, context: PaymentMailContext): void {
  after(async () => {
    const mail = buildPaymentMail(notice, context);
    let res = await sendAdminMail(mail);
    if (!res.ok && isTemporary(res)) {
      await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
      res = await sendAdminMail(mail);
    }
    if (res.ok) console.info('[payment-mail] sent', mail.idempotencyKey);
    else console.error('[payment-mail] failed', mail.idempotencyKey, res.error, 'status' in res ? res.status : '');
  });
}

type Failure = Extract<Awaited<ReturnType<typeof sendAdminMail>>, { ok: false }>;

function isTemporary(f: Failure): boolean {
  if (f.error === 'timeout' || f.error === 'network') return true;
  return f.error === 'rejected' && (f.status === 409 || f.status === 429 || f.status >= 500);
}
