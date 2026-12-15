/**
 * 결제 요청 생성 입력 규칙 — 클라이언트(UX)와 서버 액션(실제 방어)이 같은 함수를 쓴다.
 * 클라이언트 검사는 편의일 뿐이고, 서버 액션이 다시 검사해야 막힌다. (password-rules.ts 와 같은 방식)
 * DB 에도 같은 범위의 check 제약이 있다(supabase/migrations/20261206105544_payments.sql).
 */
import {
  CURRENCIES,
  CURRENCY_SPEC,
  PAY_LOCALES,
  formatMoney,
  parseAmountToMinor,
  type Currency,
  type PayLocale,
} from '@/entities/payment-request';

/** 폼이 보내는 원본 값(모두 문자열). */
export interface PaymentRequestInput {
  clientCompany: string;
  clientName: string;
  clientEmail: string;
  title: string;
  description: string;
  currency: string;
  amount: string;
  locale: string;
  expiresInDays: string;
  memo: string;
}

export type PaymentRequestField = keyof PaymentRequestInput;
export type PaymentRequestErrors = Partial<Record<PaymentRequestField, string>>;

/** 검증·정리를 통과한 값 (DB 에 넣을 모양). */
export interface PaymentRequestValue {
  client_company: string;
  client_name: string | null;
  client_email: string | null;
  title: string;
  description: string | null;
  currency: Currency;
  /** 최소 단위 정수. */
  amount: number;
  locale: PayLocale;
  expiresInDays: number;
  memo: string | null;
}

/** 오류가 있을 때 포커스를 옮길 순서 = 화면 순서. */
export const PAYMENT_REQUEST_FIELD_ORDER: PaymentRequestField[] = [
  'clientCompany',
  'clientName',
  'clientEmail',
  'title',
  'description',
  'currency',
  'amount',
  'locale',
  'expiresInDays',
  'memo',
];

export const EXPIRES_MIN_DAYS = 1;
export const EXPIRES_MAX_DAYS = 90;
/** 기본 유효 기간(제안값, 위키 「결제 - 개요」 결정할 것). */
export const EXPIRES_DEFAULT_DAYS = 14;

export const LIMITS = {
  clientCompany: 200,
  clientName: 100,
  clientEmail: 254,
  title: 200,
  description: 2000,
  memo: 1000,
} as const;

/** 길이는 코드 포인트로 센다(한글·이모지가 2로 세지지 않게). */
const len = (s: string) => [...s].length;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const EMPTY_PAYMENT_REQUEST_INPUT: PaymentRequestInput = {
  clientCompany: '',
  clientName: '',
  clientEmail: '',
  title: '',
  description: '',
  currency: 'KRW',
  amount: '',
  locale: 'ko',
  expiresInDays: String(EXPIRES_DEFAULT_DAYS),
  memo: '',
};

export function validatePaymentRequest(input: PaymentRequestInput): {
  errors: PaymentRequestErrors;
  value: PaymentRequestValue | null;
} {
  const errors: PaymentRequestErrors = {};

  const clientCompany = input.clientCompany.trim();
  if (!clientCompany) errors.clientCompany = '고객사를 입력해 주세요.';
  else if (len(clientCompany) > LIMITS.clientCompany)
    errors.clientCompany = `${LIMITS.clientCompany}자 이하로 입력해 주세요.`;

  const clientName = input.clientName.trim();
  if (len(clientName) > LIMITS.clientName)
    errors.clientName = `${LIMITS.clientName}자 이하로 입력해 주세요.`;

  // 선택 항목: 비어 있으면 형식 검사를 건너뛴다.
  const clientEmail = input.clientEmail.trim().toLowerCase();
  if (clientEmail) {
    if (len(clientEmail) > LIMITS.clientEmail || !EMAIL_RE.test(clientEmail))
      errors.clientEmail = '이메일 형식이 올바르지 않습니다. 예: name@company.com';
  }

  const title = input.title.trim();
  if (!title) errors.title = '결제 항목을 입력해 주세요. 고객 결제 화면에 그대로 보입니다.';
  else if (len(title) > LIMITS.title) errors.title = `${LIMITS.title}자 이하로 입력해 주세요.`;

  const description = input.description.trim();
  if (len(description) > LIMITS.description)
    errors.description = `${LIMITS.description}자 이하로 입력해 주세요.`;

  const currency = (CURRENCIES as readonly string[]).includes(input.currency)
    ? (input.currency as Currency)
    : null;
  if (!currency) errors.currency = '통화를 선택해 주세요.';

  let amount: number | null = null;
  if (currency) {
    const spec = CURRENCY_SPEC[currency];
    if (!input.amount.trim()) {
      errors.amount = '금액을 입력해 주세요.';
    } else {
      amount = parseAmountToMinor(input.amount, currency);
      if (amount === null) {
        errors.amount =
          spec.scale === 0
            ? '원 단위 숫자만 입력해 주세요.'
            : '숫자와 소수점 둘째 자리까지 입력해 주세요. 예: 2500.50';
      } else if (amount < spec.minMinor) {
        errors.amount = `${formatMoney(spec.minMinor, currency)} 이상 입력해 주세요.`;
      } else if (amount > spec.maxMinor) {
        errors.amount = `${formatMoney(spec.maxMinor, currency)} 이하로 입력해 주세요.`;
      }
    }
  }

  const locale = (PAY_LOCALES as readonly string[]).includes(input.locale)
    ? (input.locale as PayLocale)
    : null;
  if (!locale) errors.locale = '결제 페이지 언어를 선택해 주세요.';

  const daysRaw = input.expiresInDays.trim();
  const days = /^\d+$/.test(daysRaw) ? Number(daysRaw) : NaN;
  if (!daysRaw) errors.expiresInDays = '유효 기간을 입력해 주세요.';
  else if (!Number.isInteger(days) || days < EXPIRES_MIN_DAYS || days > EXPIRES_MAX_DAYS)
    errors.expiresInDays = `${EXPIRES_MIN_DAYS}~${EXPIRES_MAX_DAYS}일 사이로 입력해 주세요.`;

  const memo = input.memo.trim();
  if (len(memo) > LIMITS.memo) errors.memo = `${LIMITS.memo}자 이하로 입력해 주세요.`;

  if (Object.keys(errors).length > 0 || !currency || !locale || amount === null) {
    return { errors, value: null };
  }

  return {
    errors,
    value: {
      client_company: clientCompany,
      client_name: clientName || null,
      client_email: clientEmail || null,
      title,
      description: description || null,
      currency,
      amount,
      locale,
      expiresInDays: days,
      memo: memo || null,
    },
  };
}
