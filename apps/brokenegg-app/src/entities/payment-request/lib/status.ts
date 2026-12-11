import type {
  EffectivePaymentRequestStatus,
  PaymentRequestStatus,
} from '../model/types';

/** 대기 상태인데 만료일이 지났으면 「만료」로 보여 준다(DB 에는 pending 그대로). */
export function effectiveStatus(
  row: { status: string; expires_at: string },
  now: number = Date.now()
): EffectivePaymentRequestStatus {
  const status = row.status as PaymentRequestStatus;
  if (status === 'pending' && Date.parse(row.expires_at) <= now) return 'expired';
  return status;
}

/** 고객 결제 링크: <site>/<locale>/pay/<token> */
export function buildPaymentLinkUrl(siteBase: string, locale: string, token: string): string {
  return `${siteBase.replace(/\/+$/, '')}/${locale}/pay/${token}`;
}
