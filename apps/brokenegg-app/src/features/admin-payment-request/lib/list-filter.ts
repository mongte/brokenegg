import { EFFECTIVE_STATUSES, type EffectivePaymentRequestStatus } from '@/entities/payment-request';

/** URL ?status= 값 → 알려진 상태만, 아니면 undefined(전체). */
export function parseStatusParam(v: string | undefined): EffectivePaymentRequestStatus | undefined {
  return EFFECTIVE_STATUSES.find((s) => s === v);
}

/**
 * 검색어 정리. PostgREST or() 필터 문법을 깨는 문자(쉼표·괄호·따옴표·와일드카드·역슬래시)는 공백으로 바꾼다.
 * 점(.)과 @ 는 남긴다(이메일 검색).
 */
export function sanitizeSearch(q: string | undefined): string {
  return (q ?? '').replace(/[,()*%\\"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}
