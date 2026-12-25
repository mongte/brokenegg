'use server';

import { CancelPaymentError } from '@portone/server-sdk/payment';
import { getAdminUser } from '@/features/admin-auth/model/session';
import { createSupabaseAdmin, hasSupabaseAdminEnv } from '@/shared/api/supabase-admin';
import type { Currency } from '@/entities/payment-request';
import { getPortOneConfig, portonePayments } from '@/entities/payment-request/api/portone';
import { syncPaymentFromPortOne } from '@/entities/payment-request/api/sync-payment';
import {
  validateCancelReason,
  validateRefund,
  type RefundErrors,
  type RefundInput,
} from '../lib/validate-refund';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_EXPIRED = '세션이 만료되었습니다. 다시 로그인하세요.';
const NO_DB = '서버 설정 누락: SUPABASE_SERVICE_ROLE_KEY 가 없습니다.';

// ─────────────────────────────────────────────────────────────
// 링크 취소 (결제 전)
// ─────────────────────────────────────────────────────────────

export type CancelRequestResult = { ok: true } | { ok: false; error: string };

/**
 * 미결제(pending) 결제 요청을 취소한다. 돈은 움직이지 않는다.
 * 고객이 그 링크를 열면 「취소된 결제 요청」 화면이 나오고, 새 결제 시작은 서버가 막는다.
 * 고객이 이미 결제창을 열어 둔 채였다면 결제가 뒤늦게 들어올 수 있다 → 상세 화면이 「취소 후 결제됨」 경고를 띄우고, 관리자가 환불한다.
 */
export async function cancelPaymentRequestAction(
  requestId: string,
  rawReason: string
): Promise<CancelRequestResult> {
  const user = await getAdminUser();
  if (!user) return { ok: false, error: SESSION_EXPIRED };
  if (!hasSupabaseAdminEnv()) return { ok: false, error: NO_DB };
  if (!UUID.test(requestId)) return { ok: false, error: '결제 요청을 찾을 수 없습니다.' };

  const { error: reasonError, reason } = validateCancelReason(rawReason);
  if (!reason) return { ok: false, error: reasonError ?? '취소 사유를 입력해 주세요.' };

  const db = createSupabaseAdmin();
  const { data, error } = await db
    .from('payment_requests')
    .update({ status: 'canceled', canceled_at: new Date().toISOString(), cancel_reason: reason })
    .eq('id', requestId)
    .eq('status', 'pending')
    .select('id');
  if (error) {
    console.error('[payment-request] cancel failed', error.code, error.message);
    return { ok: false, error: '취소하지 못했습니다. 잠시 후 다시 시도하세요.' };
  }
  if (data.length === 0) {
    return { ok: false, error: '이미 결제되었거나 취소된 요청입니다. 화면을 새로 고쳐 확인하세요.' };
  }

  const { error: eventError } = await db.from('payment_events').insert({
    request_id: requestId,
    type: 'request.canceled',
    actor: adminActor(user),
    payload: { reason },
  });
  if (eventError) console.error('[payment-request] cancel event failed', eventError.message);
  return { ok: true };
}

// ─────────────────────────────────────────────────────────────
// 환불 (결제 후, 전액·부분)
// ─────────────────────────────────────────────────────────────

export type RefundResult =
  | { ok: true; status: 'succeeded' | 'requested' }
  | { ok: false; error: string; errors?: RefundErrors };

/**
 * 결제 1건을 전액 또는 일부 환불한다(포트원 결제 취소).
 * 1) 관리자·입력 확인 → 2) 진행 중인 환불이 없는지 → 3) payment_refunds 에 requested 로 먼저 기록
 * → 4) 포트원 cancelPayment(currentCancellableAmount = 우리 기록의 잔액. 포트원 잔액과 다르면 취소되지 않아 이중 환불이 없다)
 * → 5) 결과를 환불 행에 남기고, 포트원에 다시 조회해 결제·요청 상태를 맞춘다(웹훅이 와도 같은 함수라 한 번만 반영).
 */
export async function refundPaymentAction(paymentRowId: string, input: RefundInput): Promise<RefundResult> {
  const user = await getAdminUser();
  if (!user) return { ok: false, error: SESSION_EXPIRED };
  if (!hasSupabaseAdminEnv()) return { ok: false, error: NO_DB };
  if (!UUID.test(paymentRowId)) return { ok: false, error: '결제를 찾을 수 없습니다.' };
  const config = getPortOneConfig();
  if (!config) return { ok: false, error: '서버에 포트원 설정이 없어 환불할 수 없습니다.' };

  const db = createSupabaseAdmin();
  const { data: pay, error: payError } = await db
    .from('payments')
    .select('id, request_id, portone_payment_id, status, amount, currency, cancelled_amount')
    .eq('id', paymentRowId)
    .maybeSingle();
  if (payError) {
    console.error('[refund] payment lookup failed', payError.message);
    return { ok: false, error: '결제를 불러오지 못했습니다.' };
  }
  if (!pay) return { ok: false, error: '결제를 찾을 수 없습니다.' };
  if (pay.status !== 'paid' && pay.status !== 'partial_cancelled') {
    return { ok: false, error: '환불할 수 있는 결제가 아닙니다. 화면을 새로 고쳐 확인하세요.' };
  }

  const { count: pendingCount, error: pendingError } = await db
    .from('payment_refunds')
    .select('id', { count: 'exact', head: true })
    .eq('payment_id', pay.id)
    .eq('status', 'requested');
  if (pendingError) {
    console.error('[refund] pending lookup failed', pendingError.message);
    return { ok: false, error: '환불 내역을 확인하지 못했습니다.' };
  }
  if ((pendingCount ?? 0) > 0) {
    return { ok: false, error: '처리 중인 환불이 있습니다. 끝난 뒤 다시 시도하세요.' };
  }

  const currency = pay.currency as Currency;
  const cancellable = pay.amount - pay.cancelled_amount;
  const { errors, value } = validateRefund(input, currency, cancellable);
  if (!value) return { ok: false, error: '입력한 내용을 확인해 주세요.', errors };

  const actor = adminActor(user);
  const paymentId = pay.portone_payment_id;
  const { data: refund, error: refundError } = await db
    .from('payment_refunds')
    .insert({ payment_id: pay.id, amount: value.amount, reason: value.reason, requested_by: user.id })
    .select('id')
    .single();
  if (refundError || !refund) {
    console.error('[refund] insert failed', refundError?.message);
    return { ok: false, error: '환불 기록을 남기지 못해 진행하지 않았습니다.' };
  }

  const event = (type: string, payload: Record<string, unknown>) =>
    db.from('payment_events').insert({
      request_id: pay.request_id,
      type,
      actor,
      payload: { paymentId, refundId: refund.id, amount: value.amount, currency, ...payload },
    });
  /** 환불 기록을 닫고, 실제로 바뀌었을 때만 이벤트를 남긴다(웹훅이 먼저 닫았으면 중복 기록하지 않는다). */
  const finish = async (
    status: 'succeeded' | 'failed',
    extra: { portone_cancellation_id?: string; failure_reason?: string },
    payload: Record<string, unknown>
  ) => {
    const { data: changed, error } = await db
      .from('payment_refunds')
      .update({ status, completed_at: new Date().toISOString(), ...extra })
      .eq('id', refund.id)
      .eq('status', 'requested')
      .select('id');
    if (error) console.error('[refund] finish failed', error.message);
    else if (changed.length > 0) await event(`refund.${status}`, payload);
  };

  await event('refund.requested', { reason: value.reason });

  try {
    const res = await portonePayments(config).cancelPayment({
      paymentId,
      storeId: config.storeId,
      amount: value.amount,
      reason: value.reason,
      requester: 'ADMIN',
      currentCancellableAmount: cancellable,
    });
    const c = res.cancellation;
    if (c.status === 'SUCCEEDED') {
      await finish('succeeded', { portone_cancellation_id: c.id }, { cancellationId: c.id });
      await syncPaymentFromPortOne(paymentId, actor);
      return { ok: true, status: 'succeeded' };
    }
    if (c.status === 'FAILED') {
      const reason = 'PG 에서 취소가 거절되었습니다.';
      await finish(
        'failed',
        { portone_cancellation_id: c.id, failure_reason: reason },
        { cancellationId: c.id, reason }
      );
      return { ok: false, error: `환불하지 못했습니다: ${reason}` };
    }
    // REQUESTED 등: PG 가 비동기로 처리 중. 취소 번호만 남기고, 결과는 웹훅·재조회로 결제 상태에 반영된다.
    const cancellationId = typeof c.status === 'string' && 'id' in c ? c.id : undefined;
    if (cancellationId) {
      await db.from('payment_refunds').update({ portone_cancellation_id: cancellationId }).eq('id', refund.id);
    }
    await syncPaymentFromPortOne(paymentId, actor);
    return { ok: true, status: 'requested' };
  } catch (e) {
    if (e instanceof CancelPaymentError) {
      const type = typeof e.data.type === 'string' ? e.data.type : 'UNRECOGNIZED';
      const pgMessage = 'pgMessage' in e.data && typeof e.data.pgMessage === 'string' ? e.data.pgMessage : undefined;
      const message = pgMessage || ('message' in e.data && e.data.message) || type;
      await finish('failed', { failure_reason: `[${type}] ${message}`.slice(0, 500) }, { type, reason: message });
      if (type === 'CANCELLABLE_AMOUNT_CONSISTENCY_BROKEN') {
        // 포트원 콘솔 등 다른 곳에서 이미 환불됐다 → 우리 기록을 포트원에 맞춘다.
        await syncPaymentFromPortOne(paymentId, actor);
        return {
          ok: false,
          error: '포트원과 우리 기록의 환불 가능 금액이 달라 진행하지 않았습니다. 최신 상태로 맞췄으니 화면을 새로 고친 뒤 다시 확인하세요.',
        };
      }
      return { ok: false, error: `환불하지 못했습니다: ${message}` };
    }

    // 응답을 못 받았다(네트워크 등): 실제로 취소됐는지 포트원에 다시 물어 판단한다.
    console.error('[refund] cancelPayment threw', e instanceof Error ? e.message : e);
    const sync = await syncPaymentFromPortOne(paymentId, actor);
    const after = sync.ok ? sync.cancelledAmount : undefined;
    if (after !== undefined && after >= pay.cancelled_amount + value.amount) {
      await finish('succeeded', {}, { note: 'confirmed_by_lookup' });
      return { ok: true, status: 'succeeded' };
    }
    // 됐는지 안 됐는지 모른다 → 실패로 단정하지 않고 「처리 중」으로 둔다. 웹훅이나 「포트원에서 다시 조회」가 결론을 낸다.
    return {
      ok: false,
      error:
        '포트원 응답을 받지 못해 환불 여부를 아직 모릅니다. 10분쯤 뒤 「포트원에서 다시 조회」를 눌러 확인하세요.',
    };
  }
}

// ─────────────────────────────────────────────────────────────
// 포트원에서 다시 조회
// ─────────────────────────────────────────────────────────────

export type ResyncResult = { ok: true } | { ok: false; error: string };

/** 결제 1건의 상태와 처리 중인 환불을 포트원 기준으로 다시 맞춘다. 돈은 움직이지 않는다. */
export async function resyncPaymentAction(paymentRowId: string): Promise<ResyncResult> {
  const user = await getAdminUser();
  if (!user) return { ok: false, error: SESSION_EXPIRED };
  if (!hasSupabaseAdminEnv()) return { ok: false, error: NO_DB };
  if (!UUID.test(paymentRowId)) return { ok: false, error: '결제를 찾을 수 없습니다.' };

  const { data, error } = await createSupabaseAdmin()
    .from('payments')
    .select('portone_payment_id')
    .eq('id', paymentRowId)
    .maybeSingle();
  if (error) {
    console.error('[payment-request] resync lookup failed', error.message);
    return { ok: false, error: '결제를 불러오지 못했습니다.' };
  }
  if (!data) return { ok: false, error: '결제를 찾을 수 없습니다.' };

  const sync = await syncPaymentFromPortOne(data.portone_payment_id, adminActor(user));
  return sync.ok ? { ok: true } : { ok: false, error: '포트원에서 조회하지 못했습니다. 잠시 후 다시 시도하세요.' };
}

/** payment_events.actor 는 200자 제한: 접두사를 빼고 194자까지만 남긴다. */
function adminActor(user: { email?: string | null; id: string }): `admin:${string}` {
  return `admin:${(user.email ?? user.id).slice(0, 194)}`;
}
