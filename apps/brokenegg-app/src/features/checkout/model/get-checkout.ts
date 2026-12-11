import 'server-only';
import {
  effectiveStatus,
  isPaymentTokenShape,
  requestNumber,
  type Currency,
  type EffectivePaymentRequestStatus,
  type PayLocale,
} from '@/entities/payment-request';
import { createSupabaseAdmin, hasSupabaseAdminEnv } from '@/shared/api/supabase-admin';

/**
 * 고객 결제 페이지가 보는 결제 요청 1건.
 * 고객은 계정이 없고 **링크의 토큰이 곧 권한**이다. 그래서 service role 로 읽되,
 * 토큰이 정확히 맞는 행 하나만, 고객에게 보여 줄 필드만 고른다(memo·created_by·id 는 내보내지 않는다).
 */
export interface CheckoutView {
  requestNumber: string;
  clientCompany: string;
  clientName: string | null;
  clientEmail: string | null;
  title: string;
  description: string | null;
  amount: number;
  currency: Currency;
  locale: PayLocale;
  status: EffectivePaymentRequestStatus;
  expiresAt: string;
  paidAt: string | null;
  canceledAt: string | null;
  /** 결제된 건만: PG 영수증 링크와 환불 누계(최소 단위). */
  receiptUrl: string | null;
  refundedAmount: number;
}

export type CheckoutLookup =
  | { kind: 'found'; view: CheckoutView }
  | { kind: 'not_found' }
  | { kind: 'error' };

const PAID_LIKE: readonly EffectivePaymentRequestStatus[] = ['paid', 'partially_refunded', 'refunded'];

export async function getCheckoutByToken(token: string): Promise<CheckoutLookup> {
  // 모양이 틀린 토큰은 DB 까지 가지 않는다.
  if (!isPaymentTokenShape(token)) return { kind: 'not_found' };
  if (!hasSupabaseAdminEnv()) return { kind: 'error' };

  const supabase = createSupabaseAdmin();
  const { data: row, error } = await supabase
    .from('payment_requests')
    .select(
      'id, client_company, client_name, client_email, title, description, amount, currency, locale, status, expires_at, paid_at, canceled_at'
    )
    .eq('token', token)
    .maybeSingle();

  if (error) {
    console.error('[checkout] lookup failed', error.message);
    return { kind: 'error' };
  }
  if (!row) return { kind: 'not_found' };

  const status = effectiveStatus(row);
  let receiptUrl: string | null = null;
  let refundedAmount = 0;

  if (PAID_LIKE.includes(status)) {
    // 성공한 결제는 요청당 하나 (payments_one_success_per_request_idx).
    const { data: pay, error: payError } = await supabase
      .from('payments')
      .select('receipt_url, cancelled_amount')
      .eq('request_id', row.id)
      .in('status', ['paid', 'partial_cancelled', 'cancelled'])
      .maybeSingle();
    if (payError) console.error('[checkout] payment lookup failed', payError.message);
    receiptUrl = safeHttpsUrl(pay?.receipt_url ?? null);
    refundedAmount = pay?.cancelled_amount ?? 0;
  }

  return {
    kind: 'found',
    view: {
      requestNumber: requestNumber(row.id),
      clientCompany: row.client_company,
      clientName: row.client_name,
      clientEmail: row.client_email,
      title: row.title,
      description: row.description,
      amount: row.amount,
      currency: row.currency as Currency,
      locale: row.locale as PayLocale,
      status,
      expiresAt: row.expires_at,
      paidAt: row.paid_at,
      canceledAt: row.canceled_at,
      receiptUrl,
      refundedAmount,
    },
  };
}

/** PG 가 준 영수증 주소라도 https 가 아니면 링크로 걸지 않는다(javascript: 등 차단). */
function safeHttpsUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/** 결제 페이지 토큰과 포트원 paymentId 가 같은 결제 요청의 것인지. (모바일 리다이렉트에서도 쓴다) */
export async function paymentBelongsToToken(token: string, paymentId: string): Promise<boolean> {
  if (!isPaymentTokenShape(token) || paymentId.length > 64) return false;
  const db = createSupabaseAdmin();
  const { data } = await db
    .from('payments')
    .select('id, payment_requests!inner(token)')
    .eq('portone_payment_id', paymentId)
    .eq('payment_requests.token', token)
    .maybeSingle();
  return Boolean(data);
}
