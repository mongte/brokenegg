import type { Database } from '@/shared/api/database.types';

/** DB 행 (supabase/migrations/20261206105544_payments.sql). */
export type PaymentRequestRow = Database['public']['Tables']['payment_requests']['Row'];

export const CURRENCIES = ['KRW', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const PAY_LOCALES = ['ko', 'en'] as const;
export type PayLocale = (typeof PAY_LOCALES)[number];

/** DB 에 저장되는 상태. */
export const PAYMENT_REQUEST_STATUSES = [
  'pending',
  'paid',
  'partially_refunded',
  'refunded',
  'canceled',
] as const;
export type PaymentRequestStatus = (typeof PAYMENT_REQUEST_STATUSES)[number];

/** 화면에 보이는 상태. 만료(expired)는 저장하지 않고 pending + expires_at 경과로 계산한다. */
export type EffectivePaymentRequestStatus = PaymentRequestStatus | 'expired';

export const EFFECTIVE_STATUSES: readonly EffectivePaymentRequestStatus[] = [
  'pending',
  'paid',
  'partially_refunded',
  'refunded',
  'canceled',
  'expired',
];

export const STATUS_LABEL: Record<EffectivePaymentRequestStatus, string> = {
  pending: '대기',
  paid: '결제완료',
  partially_refunded: '부분환불',
  refunded: '환불완료',
  canceled: '취소',
  expired: '만료',
};
