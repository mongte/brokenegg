import type { Currency } from '../model/types';

/**
 * 금액은 DB·포트원 모두 **통화 최소 단위 정수**로 다룬다 (KRW 1원, USD 1센트: $1.50 → 150).
 * 입력은 사람이 읽는 단위(원, 달러)이므로 여기서만 변환한다. 부동소수 곱셈을 쓰지 않고 문자열로 나눈다.
 */
export interface CurrencySpec {
  /** 소수 자릿수 (최소 단위 = 10^-scale). */
  scale: number;
  /** 최소·최대 금액 (최소 단위). */
  minMinor: number;
  maxMinor: number;
  intlLocale: string;
}

export const CURRENCY_SPEC: Record<Currency, CurrencySpec> = {
  // 카드 결제 최소 금액은 PG 마다 다르다 — 100원 미만은 받지 않는다.
  KRW: { scale: 0, minMinor: 100, maxMinor: 1_000_000_000, intlLocale: 'ko-KR' },
  USD: { scale: 2, minMinor: 100, maxMinor: 1_000_000_000, intlLocale: 'en-US' },
};

/** 사람이 읽는 금액 표시: ₩3,300,000 / $2,500.00 */
export function formatMoney(minor: number, currency: Currency): string {
  const { scale, intlLocale } = CURRENCY_SPEC[currency];
  return new Intl.NumberFormat(intlLocale, {
    style: 'currency',
    currency,
    minimumFractionDigits: scale,
    maximumFractionDigits: scale,
  }).format(minor / 10 ** scale);
}

/**
 * 입력칸에서 허용하지 않는 문자를 즉시 지운다 (붙여넣기·자동완성 포함, onChange 에서 호출).
 * KRW: 숫자만. USD: 숫자와 소수점 하나, 소수 둘째 자리까지.
 */
export function sanitizeAmountInput(raw: string, currency: Currency): string {
  if (CURRENCY_SPEC[currency].scale === 0) return raw.replace(/\D/g, '');
  const cleaned = raw.replace(/[^\d.]/g, '');
  const dot = cleaned.indexOf('.');
  if (dot < 0) return cleaned;
  const int = cleaned.slice(0, dot);
  const frac = cleaned.slice(dot + 1).replace(/\./g, '').slice(0, 2);
  return `${int}.${frac}`;
}

/**
 * "3,300,000" → 3300000 (KRW), "2500.5" → 250050 (USD).
 * 형식이 틀리거나 안전한 정수 범위를 넘으면 null.
 */
export function parseAmountToMinor(input: string, currency: Currency): number | null {
  const s = input.replace(/[,\s]/g, '');
  const { scale } = CURRENCY_SPEC[currency];
  const pattern = scale === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${scale}})?$`);
  if (!pattern.test(s)) return null;

  const [intPart, fracPart = ''] = s.split('.');
  const minor = Number(intPart) * 10 ** scale + (scale ? Number(fracPart.padEnd(scale, '0')) : 0);
  return Number.isSafeInteger(minor) ? minor : null;
}
