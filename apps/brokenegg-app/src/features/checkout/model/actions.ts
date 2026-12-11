'use server';

import type { Currency } from '@/entities/payment-request';
import { createSupabaseAdmin } from '@/shared/api/supabase-admin';
import { getCheckoutByToken, paymentBelongsToToken } from './get-checkout';
import { getPortOneConfig, newPortOnePaymentId } from './portone';
import { syncPaymentFromPortOne } from './sync-payment';
import { validateCheckout, type CheckoutErrors, type CheckoutInput } from '../lib/validate-checkout';
import { TERMS_VERSION } from '../lib/terms';

/**
 * 「결제하기」 → 서버 확인 → 결제 시도 기록 → 브라우저가 포트원 결제창을 연다.
 * 서버 액션은 누구나 직접 호출할 수 있는 공개 엔드포인트라, 화면에서 한 검사를 여기서 전부 다시 한다:
 * 토큰 → 현재 상태(pending 이고 만료 전) → 결제자 정보·필수 동의.
 * 금액·통화·주문명은 고객 입력을 받지 않고 항상 DB 값을 쓴다.
 */
export interface PortOneLaunch {
  storeId: string;
  channelKey: string;
  paymentId: string;
  orderName: string;
  /** 통화 최소 단위 정수 (KRW 원, USD 센트) — 포트원 totalAmount 규칙과 같다. */
  totalAmount: number;
  currency: Currency;
  customer: { fullName: string; email: string };
}

export type StartCheckoutResult =
  | { ok: true; launch: PortOneLaunch }
  | {
      ok: false;
      /** not_found·not_payable 이면 화면이 새로고침해 상태 화면을 보여 준다. */
      error: 'invalid' | 'not_found' | 'not_payable' | 'not_ready' | 'server';
      errors?: CheckoutErrors;
    };

/** 토스페이먼츠 orderName 최대 100자. */
const ORDER_NAME_MAX = 100;

export async function startCheckoutAction(
  token: string,
  input: CheckoutInput
): Promise<StartCheckoutResult> {
  if (typeof token !== 'string' || !input || typeof input !== 'object') {
    return { ok: false, error: 'invalid' };
  }

  const { errors, value } = validateCheckout({
    payerName: String(input.payerName ?? ''),
    payerEmail: String(input.payerEmail ?? ''),
    consents: input.consents,
  });
  if (!value) return { ok: false, error: 'invalid', errors };

  const lookup = await getCheckoutByToken(token);
  if (lookup.kind === 'error') return { ok: false, error: 'server' };
  if (lookup.kind === 'not_found') return { ok: false, error: 'not_found' };
  if (lookup.view.status !== 'pending') return { ok: false, error: 'not_payable' };

  const config = getPortOneConfig();
  if (!config) return { ok: false, error: 'not_ready' };

  const db = createSupabaseAdmin();
  const { data: request, error: reqError } = await db
    .from('payment_requests')
    .select('id, title, amount, currency')
    .eq('token', token)
    .single();
  if (reqError || !request) return { ok: false, error: 'server' };

  const currency = request.currency as Currency;
  const paymentId = newPortOnePaymentId();
  const agreedAt = new Date().toISOString();

  // 결제 시도 기록: 결제창을 열기 전에 남겨 두어야, 웹훅이 먼저 와도 어느 요청의 결제인지 안다.
  const { error: insertError } = await db.from('payments').insert({
    request_id: request.id,
    portone_payment_id: paymentId,
    status: 'ready',
    amount: request.amount,
    currency,
    payer_name: value.payerName,
    payer_email: value.payerEmail,
    terms_version: TERMS_VERSION,
    agreed_at: agreedAt,
  });
  if (insertError) {
    console.error('[checkout] payments insert failed', insertError.message);
    return { ok: false, error: 'server' };
  }

  await db.from('payment_events').insert({
    request_id: request.id,
    type: 'checkout.started',
    actor: 'customer',
    // 개인정보(이름·이메일)는 payments 행에만 둔다.
    payload: { paymentId, termsVersion: TERMS_VERSION, agreedAt },
  });

  return {
    ok: true,
    launch: {
      storeId: config.storeId,
      channelKey: config.channelKeys[currency],
      paymentId,
      orderName: Array.from(request.title).slice(0, ORDER_NAME_MAX).join(''),
      totalAmount: request.amount,
      currency,
      customer: { fullName: value.payerName, email: value.payerEmail },
    },
  };
}

export type CompleteCheckoutResult =
  | { ok: true; paid: boolean; failed: boolean }
  | { ok: false; error: 'invalid' | 'server' };

/**
 * 결제창이 끝난 뒤(성공·실패·닫힘 모두) 브라우저가 부른다.
 * 브라우저가 말하는 결과는 믿지 않고, 포트원에서 다시 조회해 DB 에 반영한 결과만 돌려준다.
 * 토큰과 결제가 같은 결제 요청에 속하는지 먼저 확인한다.
 */
export async function completeCheckoutAction(
  token: string,
  paymentId: string
): Promise<CompleteCheckoutResult> {
  if (typeof token !== 'string' || typeof paymentId !== 'string') return { ok: false, error: 'invalid' };
  if (!(await paymentBelongsToToken(token, paymentId))) return { ok: false, error: 'invalid' };

  const result = await syncPaymentFromPortOne(paymentId, 'customer');
  if (!result.ok) return { ok: false, error: 'server' };
  return { ok: true, paid: result.paymentStatus === 'paid', failed: result.paymentStatus === 'failed' };
}
