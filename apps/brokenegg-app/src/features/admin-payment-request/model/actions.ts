'use server';

import { getAdminUser } from '@/features/admin-auth/model/session';
import { createSupabaseAdmin, hasSupabaseAdminEnv } from '@/shared/api/supabase-admin';
import { getViewerSiteUrlFromRequest } from '@/shared/config/viewer-site-url-server';
import { buildPaymentLinkUrl } from '@/entities/payment-request';
import {
  validatePaymentRequest,
  type PaymentRequestErrors,
  type PaymentRequestInput,
} from '../lib/validate-payment-request';
import { generatePaymentToken } from '../lib/payment-token';

export type CreatePaymentRequestResult =
  | {
      ok: true;
      id: string;
      payUrl: string;
      expiresAt: string;
      /** 생성 이벤트 기록 실패 시 false (요청 자체는 저장됨). */
      eventLogged: boolean;
    }
  | { ok: false; errors?: PaymentRequestErrors; error?: string };

/**
 * 결제 요청(의뢰 1건)을 만들고 고객 결제 링크를 돌려준다.
 * 1) 관리자 세션 확인 → 2) 같은 규칙으로 서버 재검증 → 3) service role 로 저장 → 4) 감사 로그.
 * 금액·통화·토큰은 저장 후 바꿀 수 없다(DB 트리거). 바꾸려면 취소 후 새로 발급.
 */
export async function createPaymentRequestAction(
  input: PaymentRequestInput
): Promise<CreatePaymentRequestResult> {
  const user = await getAdminUser();
  if (!user) return { ok: false, error: '세션이 만료되었습니다. 다시 로그인하세요.' };
  if (!hasSupabaseAdminEnv()) {
    return { ok: false, error: '서버 설정 누락: SUPABASE_SERVICE_ROLE_KEY 가 없습니다.' };
  }

  const { errors, value } = validatePaymentRequest(input);
  if (!value) return { ok: false, errors };

  const db = createSupabaseAdmin();
  const expiresAt = new Date(Date.now() + value.expiresInDays * 86_400_000).toISOString();

  const { data, error } = await db
    .from('payment_requests')
    .insert({
      token: generatePaymentToken(),
      client_company: value.client_company,
      client_name: value.client_name,
      client_email: value.client_email,
      title: value.title,
      description: value.description,
      amount: value.amount,
      currency: value.currency,
      locale: value.locale,
      expires_at: expiresAt,
      memo: value.memo,
      created_by: user.id,
    })
    .select('id, token, locale, expires_at')
    .single();

  if (error || !data) {
    console.error('[payment-request] insert failed', error?.code, error?.message);
    return { ok: false, error: '저장하지 못했습니다. 잠시 후 다시 시도하세요.' };
  }

  // 토큰은 결제 링크 그 자체라 로그 payload 에 남기지 않는다.
  const { error: eventError } = await db.from('payment_events').insert({
    request_id: data.id,
    type: 'request.created',
    actor: `admin:${user.email ?? user.id}`,
    payload: {
      amount: value.amount,
      currency: value.currency,
      expires_at: data.expires_at,
    },
  });
  if (eventError) {
    console.error('[payment-request] event insert failed', eventError.code, eventError.message);
  }

  const siteUrl = await getViewerSiteUrlFromRequest();
  return {
    ok: true,
    id: data.id,
    payUrl: buildPaymentLinkUrl(siteUrl, data.locale, data.token),
    expiresAt: data.expires_at,
    eventLogged: !eventError,
  };
}
