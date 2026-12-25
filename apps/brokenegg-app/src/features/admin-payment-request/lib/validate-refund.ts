import { formatMoney, parseAmountToMinor, type Currency } from '@/entities/payment-request';

/**
 * 관리자 환불·링크 취소 입력 검사. 화면(즉시 안내)과 서버 액션(실제 방어)이 같은 함수를 쓴다.
 * 금액은 사람이 읽는 단위로 받아 통화 최소 단위 정수로 바꾼다.
 */
export const REASON_MAX = 500;

export interface RefundInput {
  amount: string;
  reason: string;
}

export type RefundErrors = Partial<Record<keyof RefundInput, string>>;

export interface RefundValue {
  /** 통화 최소 단위 */
  amount: number;
  reason: string;
}

/** 공백을 하나로 모으고 앞뒤를 자른다. 길이는 코드 포인트로 센다. */
export function normalizeReason(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function reasonError(reason: string, what: string): string | undefined {
  if (!reason) return `${what} 사유를 입력해 주세요.`;
  if ([...reason].length > REASON_MAX) return `사유는 ${REASON_MAX}자 이내로 입력해 주세요.`;
  return undefined;
}

/**
 * @param cancellable 지금 환불할 수 있는 잔액 (최소 단위) = 결제액 − 이미 환불된 금액
 */
export function validateRefund(
  input: RefundInput,
  currency: Currency,
  cancellable: number
): { errors: RefundErrors; value?: RefundValue } {
  const errors: RefundErrors = {};

  let amount: number | null = null;
  if (cancellable <= 0) {
    errors.amount = '환불할 수 있는 금액이 남아 있지 않습니다.';
  } else if (!input.amount.trim()) {
    errors.amount = '환불 금액을 입력해 주세요.';
  } else {
    amount = parseAmountToMinor(input.amount, currency);
    if (amount === null) errors.amount = '금액 형식이 올바르지 않습니다.';
    else if (amount <= 0) errors.amount = '0보다 큰 금액을 입력해 주세요.';
    else if (amount > cancellable)
      errors.amount = `환불 가능 금액(${formatMoney(cancellable, currency)})을 넘을 수 없습니다.`;
  }

  const reason = normalizeReason(input.reason);
  const rErr = reasonError(reason, '환불');
  if (rErr) errors.reason = rErr;

  if (Object.keys(errors).length > 0 || amount === null) return { errors };
  return { errors, value: { amount, reason } };
}

/** 링크 취소 사유 검사. 통과하면 정리된 사유를, 아니면 오류 문구를 돌려준다. */
export function validateCancelReason(raw: string): { error?: string; reason?: string } {
  const reason = normalizeReason(raw);
  const error = reasonError(reason, '취소');
  return error ? { error } : { reason };
}
