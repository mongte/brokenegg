import 'server-only';
import { PaymentClient } from '@portone/server-sdk';
import type { Currency } from '@/entities/payment-request';

/**
 * 포트원 V2 설정 (서버 전용).
 * - Store ID·채널 키: 비밀은 아니지만 결제창 호출에 쓰이므로 서버가 결제 시작 때 함께 내려준다.
 * - API Secret: 결제 조회·취소 권한이 있는 비밀 값. 브라우저로 절대 보내지 않는다.
 * 통화마다 채널이 다르다: KRW → 국내 PG(토스페이먼츠), USD → 해외 PG(엑심베이).
 */
export interface PortOneConfig {
  storeId: string;
  channelKeys: Record<Currency, string>;
  apiSecret: string;
}

export function getPortOneConfig(): PortOneConfig | null {
  const storeId = process.env.PORTONE_STORE_ID;
  const krw = process.env.PORTONE_CHANNEL_KEY_KRW;
  const usd = process.env.PORTONE_CHANNEL_KEY_USD;
  const apiSecret = process.env.PORTONE_API_SECRET;
  if (!storeId || !krw || !usd || !apiSecret) return null;
  return { storeId, channelKeys: { KRW: krw, USD: usd }, apiSecret };
}

let client: ReturnType<typeof PaymentClient> | null = null;

export function portonePayments(config: PortOneConfig) {
  client ??= PaymentClient({ secret: config.apiSecret });
  return client;
}

/**
 * 포트원 paymentId: 영문·숫자·`-`·`_`, 6~64자 (토스페이먼츠 규칙이 가장 좁다).
 * 추측 불가 값이 필요하진 않지만 겹치면 안 되므로 UUID 를 쓴다.
 */
export function newPortOnePaymentId(): string {
  return `be-${crypto.randomUUID()}`;
}
