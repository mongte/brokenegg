import 'server-only';
import { PaymentError, type Payment, type PaymentCancellation } from '@portone/server-sdk/payment';
import { createSupabaseAdmin, type AdminSupabase } from '@/shared/api/supabase-admin';
import { siteConfig } from '@/shared/config/site';
import { SITE_URL } from '@/shared/seo';
import type { Currency } from '../model/types';
import { planRefundSettlements, type CancellationInfo } from '../lib/reconcile-refunds';
import type { CustomerNotice } from '../lib/customer-mail';
import type { PaymentNotice } from '../lib/payment-mail';
import { buildPaymentLinkUrl } from '../lib/status';
import { requestNumber } from '../lib/token';
import { notifyAdmin, notifyCustomer } from './notify';
import { getPortOneConfig, portonePayments } from './portone';

/**
 * 포트원 결제 1건의 **현재 상태를 포트원에서 다시 조회해** DB 에 반영한다.
 * 브라우저 응답·웹훅 본문은 「무엇을 다시 볼지」만 알려 줄 뿐, 상태와 금액은 항상 이 조회 결과로 정한다.
 *
 * 부르는 곳 (모두 같은 함수 → 같은 결과, 여러 번 불려도 안전):
 *   - 결제창이 끝난 뒤 브라우저 (completeCheckoutAction)
 *   - 모바일 리다이렉트로 돌아온 결제 페이지
 *   - 포트원 웹훅 (/api/portone/webhook)
 *   - 관리자 환불 뒤, 그리고 상세 화면의 「포트원에서 다시 조회」
 *
 * 멱등: 상태 변경은 「바뀌기 전 상태」를 조건으로 건 update 로만 하고,
 * 실제로 바뀐 행이 있을 때만 이벤트를 남기고 관리자·결제자에게 메일로 알린다. 그래서 웹훅과 브라우저가 동시에 와도 기록이 한 번만 남는다.
 */
/** 처리 기록(payment_events.actor)에 남는 주체. 관리자 환불 뒤 확인은 `admin:<이메일>`. */
export type SyncActor = 'customer' | 'webhook' | 'redirect' | `admin:${string}`;

export type SyncResult =
  | { ok: true; paymentStatus: string; requestStatus: string; cancelledAmount?: number }
  | { ok: false; error: 'not_configured' | 'unknown_payment' | 'portone' | 'db' };

const PAID_LIKE = ['paid', 'partial_cancelled', 'cancelled'] as const;

export async function syncPaymentFromPortOne(paymentId: string, actor: SyncActor): Promise<SyncResult> {
  const config = getPortOneConfig();
  if (!config) return { ok: false, error: 'not_configured' };
  const db = createSupabaseAdmin();

  const { data: row, error: rowError } = await db
    .from('payments')
    .select(
      'id, request_id, status, amount, currency, cancelled_amount, payer_name, payer_email, payment_requests!inner(id, status, client_company, title, locale, token)'
    )
    .eq('portone_payment_id', paymentId)
    .maybeSingle();
  if (rowError) {
    console.error('[checkout] payment row lookup failed', rowError.message);
    return { ok: false, error: 'db' };
  }
  if (!row) return { ok: false, error: 'unknown_payment' };
  const request = row.payment_requests;

  let payment: Payment;
  try {
    payment = await portonePayments(config).getPayment({ paymentId, storeId: config.storeId });
  } catch (e) {
    // 결제창을 열자마자 닫으면 포트원에 결제 건이 없을 수 있다 → 아무것도 바꾸지 않는다.
    if (e instanceof PaymentError && e.data.type === 'PAYMENT_NOT_FOUND') {
      return { ok: true, paymentStatus: row.status, requestStatus: request.status };
    }
    console.error('[checkout] portone getPayment failed', e instanceof Error ? e.message : e);
    return { ok: false, error: 'portone' };
  }

  const event = (type: string, payload: Record<string, unknown>) =>
    db.from('payment_events').insert({
      request_id: row.request_id,
      type,
      actor,
      payload: { paymentId, ...payload },
    });

  const isTest = 'channel' in payment && payment.channel?.type === 'TEST';
  const notify = (notice: PaymentNotice) =>
    notifyAdmin(notice, {
      requestId: row.request_id,
      paymentId,
      company: request.client_company,
      title: request.title,
      requestAmount: row.amount,
      currency: row.currency as Currency,
      test: isTest,
      siteUrl: SITE_URL,
    });
  const notifyPayer = (notice: CustomerNotice) => {
    if (!row.payer_email) return;
    notifyCustomer(row.payer_email, notice, {
      paymentId,
      locale: request.locale,
      payerName: row.payer_name,
      title: request.title,
      requestNo: requestNumber(row.request_id),
      currency: row.currency as Currency,
      test: isTest,
      payUrl: buildPaymentLinkUrl(SITE_URL, request.locale, request.token),
      contactEmail: siteConfig.contact.email,
    });
  };

  switch (payment.status) {
    case 'PAID': {
      // 금액·통화·상점이 DB 와 다르면 결제 완료로 인정하지 않는다 (위변조·설정 실수 방어).
      const mismatch =
        payment.amount.total !== row.amount ||
        payment.currency !== row.currency ||
        payment.storeId !== config.storeId;
      if (mismatch) {
        const changed = await markFailed(db, row.id, 'amount_mismatch');
        if (changed) {
          await event('payment.mismatch', {
            expected: { amount: row.amount, currency: row.currency },
            actual: { amount: payment.amount.total, currency: payment.currency, storeId: payment.storeId },
          });
          notify({ kind: 'mismatch' });
        }
        console.error('[checkout] PAID payment does not match request', paymentId);
        return { ok: true, paymentStatus: 'failed', requestStatus: request.status };
      }

      const { data: updated, error } = await db
        .from('payments')
        .update({
          status: 'paid',
          paid_at: payment.paidAt,
          pg_provider: payment.channel.pgProvider,
          method: methodName(payment.method?.type),
          receipt_url: payment.receiptUrl ?? null,
          failure_reason: null,
        })
        .eq('id', row.id)
        .in('status', ['ready', 'failed'])
        .select('id');
      if (error) {
        // 같은 요청에 이미 성공한 결제가 있다(두 창에서 동시에 결제) → 이 결제는 관리자가 환불해야 한다.
        if (error.code === '23505') {
          await event('payment.duplicate', { amount: payment.amount.total, currency: payment.currency });
          notify({ kind: 'duplicate', amount: payment.amount.total });
          console.error('[checkout] duplicate successful payment for request', row.request_id, paymentId);
          return { ok: true, paymentStatus: row.status, requestStatus: request.status };
        }
        console.error('[checkout] payments update failed', error.message);
        return { ok: false, error: 'db' };
      }

      let requestStatus = request.status;
      if (updated.length > 0) {
        const { data: req } = await db
          .from('payment_requests')
          .update({ status: 'paid', paid_at: payment.paidAt })
          .eq('id', row.request_id)
          .eq('status', 'pending')
          .select('status');
        if (req && req.length > 0) requestStatus = 'paid';
        await event('payment.paid', {
          amount: payment.amount.total,
          currency: payment.currency,
          pgProvider: payment.channel.pgProvider,
          method: methodName(payment.method?.type),
          // 결제 중에 링크가 취소·만료 처리됐다면 관리자가 확인해야 한다.
          requestWasOpen: requestStatus === 'paid',
        });
        notify({
          kind: 'paid',
          amount: payment.amount.total,
          at: payment.paidAt,
          method: methodName(payment.method?.type),
          requestWasOpen: requestStatus === 'paid',
        });
        // 취소한 링크로 들어온 결제는 관리자가 먼저 확인한다 → 고객에게 「완료」라고 보내지 않는다.
        if (requestStatus === 'paid') notifyPayer({ kind: 'paid', amount: payment.amount.total, at: payment.paidAt });
      }
      await settleOpenRefunds(db, row.id, payment.cancellations, event, notify);
      return { ok: true, paymentStatus: 'paid', requestStatus, cancelledAmount: 0 };
    }

    case 'FAILED': {
      const reason = payment.failure?.reason ?? payment.failure?.pgCode ?? 'failed';
      const changed = await markFailed(db, row.id, reason);
      if (changed) await event('payment.failed', { reason });
      return { ok: true, paymentStatus: changed ? 'failed' : row.status, requestStatus: request.status };
    }

    case 'CANCELLED':
    case 'PARTIAL_CANCELLED': {
      const full = payment.status === 'CANCELLED';
      const cancelled = payment.amount.cancelled;
      const nextPayment = full ? 'cancelled' : 'partial_cancelled';
      const { data: updated, error } = await db
        .from('payments')
        .update({ status: nextPayment, cancelled_amount: cancelled, paid_at: payment.paidAt ?? undefined })
        .eq('id', row.id)
        .in('status', [...PAID_LIKE])
        .lt('cancelled_amount', cancelled)
        .select('id');
      if (error) {
        console.error('[checkout] cancel sync failed', error.message);
        return { ok: false, error: 'db' };
      }
      await settleOpenRefunds(db, row.id, payment.cancellations, event, notify);
      let requestStatus = request.status;
      if (updated.length > 0) {
        const nextRequest = full ? 'refunded' : 'partially_refunded';
        const { data: req } = await db
          .from('payment_requests')
          .update({ status: nextRequest })
          .eq('id', row.request_id)
          .in('status', ['paid', 'partially_refunded'])
          .select('status');
        if (req && req.length > 0) requestStatus = nextRequest;
        await event(full ? 'payment.cancelled' : 'payment.partial_cancelled', {
          cancelledAmount: cancelled,
          currency: payment.currency,
        });
        const refunded = { kind: 'refunded', amount: cancelled - row.cancelled_amount, totalCancelled: cancelled, full } as const;
        notify(refunded);
        notifyPayer(refunded);
      }
      return {
        ok: true,
        paymentStatus: updated.length > 0 ? nextPayment : row.status,
        requestStatus,
        cancelledAmount: cancelled,
      };
    }

    default:
      // READY·PAY_PENDING 등: 아직 끝나지 않았다. 웹훅이 다시 알려 준다.
      return { ok: true, paymentStatus: row.status, requestStatus: request.status };
  }
}

/** 「처리 중」으로 남은 환불 기록을 포트원 취소 내역에 맞춰 닫는다. 규칙은 lib/reconcile-refunds. */
async function settleOpenRefunds(
  db: AdminSupabase,
  paymentRowId: string,
  cancellations: readonly PaymentCancellation[] | undefined,
  event: (type: string, payload: Record<string, unknown>) => PromiseLike<unknown>,
  notify: (notice: PaymentNotice) => void
): Promise<void> {
  const { data: rows, error } = await db
    .from('payment_refunds')
    .select('id, amount, status, portone_cancellation_id, created_at')
    .eq('payment_id', paymentRowId)
    .order('created_at', { ascending: true });
  if (error) {
    console.error('[refund] open refunds lookup failed', error.message);
    return;
  }
  const open = rows.filter((r) => r.status === 'requested');
  if (open.length === 0) return;

  const known = (cancellations ?? []).filter(
    (c): c is Extract<PaymentCancellation, { id: string }> => typeof c.status === 'string' && 'id' in c
  );
  const infos: CancellationInfo[] = known.map((c) => ({
    id: c.id,
    status: c.status,
    totalAmount: c.totalAmount,
    requestedAt: c.requestedAt,
  }));
  const claimed = rows
    .filter((r) => r.status !== 'requested')
    .map((r) => r.portone_cancellation_id)
    .filter((id): id is string => id !== null);

  for (const s of planRefundSettlements(open, infos, claimed, Date.now())) {
    const { data: changed, error: updateError } = await db
      .from('payment_refunds')
      .update({
        status: s.status,
        completed_at: new Date().toISOString(),
        ...(s.cancellationId ? { portone_cancellation_id: s.cancellationId } : {}),
        ...(s.failureReason ? { failure_reason: s.failureReason } : {}),
      })
      .eq('id', s.refundId)
      .eq('status', 'requested')
      .select('id, amount');
    if (updateError) {
      console.error('[refund] settle failed', updateError.message);
      continue;
    }
    if (changed.length > 0) {
      await event(s.status === 'succeeded' ? 'refund.succeeded' : 'refund.failed', {
        refundId: s.refundId,
        amount: changed[0].amount,
        cancellationId: s.cancellationId,
        reason: s.failureReason,
      });
      // 성공은 결제 상태가 바뀔 때 「환불」로 알린다. 뒤늦은 실패는 아무도 화면을 보고 있지 않을 수 있어 여기서 알린다.
      if (s.status === 'failed') {
        notify({ kind: 'refund_failed', amount: changed[0].amount, refundId: s.refundId, reason: s.failureReason ?? null });
      }
    }
  }
}

async function markFailed(db: AdminSupabase, paymentRowId: string, reason: string): Promise<boolean> {
  const { data, error } = await db
    .from('payments')
    .update({ status: 'failed', failure_reason: reason.slice(0, 500) })
    .eq('id', paymentRowId)
    .eq('status', 'ready')
    .select('id');
  if (error) {
    console.error('[checkout] mark failed error', error.message);
    return false;
  }
  return data.length > 0;
}

/** 'PaymentMethodCard' → 'card'. SDK 가 모르는 새 결제수단(Unrecognized 심볼)은 null. */
function methodName(type: unknown): string | null {
  return typeof type === 'string' ? type.replace(/^PaymentMethod/, '').toLowerCase() : null;
}
