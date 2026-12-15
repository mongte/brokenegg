import 'server-only';
import { getAdminUser } from '@/features/admin-auth/model/session';
import { createSupabaseAdmin, hasSupabaseAdminEnv } from '@/shared/api/supabase-admin';
import type { EffectivePaymentRequestStatus, PaymentRequestRow } from '@/entities/payment-request';
import { sanitizeSearch } from '../lib/list-filter';

export type PaymentRequestListRow = Pick<
  PaymentRequestRow,
  | 'id'
  | 'created_at'
  | 'client_company'
  | 'client_name'
  | 'client_email'
  | 'title'
  | 'amount'
  | 'currency'
  | 'locale'
  | 'status'
  | 'expires_at'
  | 'paid_at'
  | 'token'
>;

export interface PaymentRequestListFilter {
  status?: EffectivePaymentRequestStatus;
  q?: string;
}

export type ListPaymentRequestsResult =
  | { ok: true; rows: PaymentRequestListRow[]; truncated: boolean }
  | { ok: false; error: string };

export const LIST_LIMIT = 200;

/** 관리자 결제 요청 목록. 최근 발급순, 최대 LIST_LIMIT 건. */
export async function listPaymentRequests(
  filter: PaymentRequestListFilter
): Promise<ListPaymentRequestsResult> {
  const user = await getAdminUser();
  if (!user) return { ok: false, error: '세션이 만료되었습니다. 다시 로그인하세요.' };
  if (!hasSupabaseAdminEnv()) {
    return { ok: false, error: '서버 설정 누락: SUPABASE_SERVICE_ROLE_KEY 가 없습니다.' };
  }

  const nowIso = new Date().toISOString();
  let query = createSupabaseAdmin()
    .from('payment_requests')
    .select(
      'id, created_at, client_company, client_name, client_email, title, amount, currency, locale, status, expires_at, paid_at, token'
    )
    .order('created_at', { ascending: false })
    .limit(LIST_LIMIT + 1);

  if (filter.status === 'expired') {
    query = query.eq('status', 'pending').lte('expires_at', nowIso);
  } else if (filter.status === 'pending') {
    query = query.eq('status', 'pending').gt('expires_at', nowIso);
  } else if (filter.status) {
    query = query.eq('status', filter.status);
  }

  const q = sanitizeSearch(filter.q);
  if (q) {
    const p = `%${q}%`;
    query = query.or(
      `client_company.ilike.${p},title.ilike.${p},client_email.ilike.${p},client_name.ilike.${p}`
    );
  }

  const { data, error } = await query;
  if (error) {
    console.error('[payment-request] list failed', error.code, error.message);
    return { ok: false, error: '목록을 불러오지 못했습니다.' };
  }
  return {
    ok: true,
    rows: data.slice(0, LIST_LIMIT),
    truncated: data.length > LIST_LIMIT,
  };
}
