import { CONSENT_KEYS, type ConsentKey, type Consents } from './terms';

/**
 * 고객 결제 폼 검증 — 클라이언트(UX)와 서버 액션(실제 방어선)이 같은 함수를 쓴다.
 * 에러 값은 로케일과 무관한 코드이고, 화면은 `pay.errors.<code>` 로 번역한다.
 */
export interface CheckoutInput {
  payerName: string;
  payerEmail: string;
  consents: Consents;
}

export type CheckoutField = 'payerName' | 'payerEmail' | `consent_${ConsentKey}`;
export type CheckoutErrors = Partial<Record<CheckoutField, string>>;

export interface CheckoutValue {
  payerName: string;
  payerEmail: string;
}

/** 화면 순서 = 첫 오류로 포커스를 옮길 순서. */
export const CHECKOUT_FIELD_ORDER: readonly CheckoutField[] = [
  'payerName',
  'payerEmail',
  ...CONSENT_KEYS.map((k) => `consent_${k}` as const),
];

/** payments.payer_name / payer_email 에 저장. PG 마다 이름 길이 제한이 있어 짧게 잡는다. */
export const CHECKOUT_LIMITS = { payerName: 50, payerEmail: 254 } as const;

// 이메일은 과하게 막지 않는다: @ 앞뒤와 도메인의 점만 본다 (관리자 폼·DB check 와 같은 규칙).
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const codePoints = (s: string) => Array.from(s).length;

export function validateCheckout(input: CheckoutInput): {
  errors: CheckoutErrors;
  value: CheckoutValue | null;
} {
  const errors: CheckoutErrors = {};
  // 연속 공백은 하나로 — 붙여넣은 이름의 줄바꿈·탭도 정리된다.
  const payerName = input.payerName.replace(/\s+/g, ' ').trim();
  const payerEmail = input.payerEmail.trim().toLowerCase();

  if (!payerName) errors.payerName = 'name_required';
  else if (codePoints(payerName) > CHECKOUT_LIMITS.payerName) errors.payerName = 'name_max';

  if (!payerEmail) errors.payerEmail = 'email_required';
  else if (payerEmail.length > CHECKOUT_LIMITS.payerEmail) errors.payerEmail = 'email_max';
  else if (!EMAIL_RE.test(payerEmail)) errors.payerEmail = 'email_invalid';

  for (const key of CONSENT_KEYS) {
    // 서버에서는 임의의 값이 올 수 있으므로 정확히 true 만 동의로 본다.
    if (input.consents?.[key] !== true) errors[`consent_${key}`] = 'consent_required';
  }

  const ok = Object.keys(errors).length === 0;
  return { errors, value: ok ? { payerName, payerEmail } : null };
}
