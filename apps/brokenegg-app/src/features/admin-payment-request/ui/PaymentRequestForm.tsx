'use client';

import Link from 'next/link';
import { useEffect, useState, useTransition } from 'react';
import { Link2, Loader2, Plus } from 'lucide-react';
import {
  CURRENCY_SPEC,
  formatMoney,
  parseAmountToMinor,
  sanitizeAmountInput,
  type Currency,
} from '@/entities/payment-request';
import {
  EMPTY_PAYMENT_REQUEST_INPUT,
  EXPIRES_MAX_DAYS,
  EXPIRES_MIN_DAYS,
  LIMITS,
  PAYMENT_REQUEST_FIELD_ORDER,
  validatePaymentRequest,
  type PaymentRequestErrors,
  type PaymentRequestField,
  type PaymentRequestInput,
} from '../lib/validate-payment-request';
import { createPaymentRequestAction } from '../model/actions';
import { CopyLinkButton } from './CopyLinkButton';
import styles from './payment-request.module.css';

interface CreatedResult {
  payUrl: string;
  expiresAt: string;
  eventLogged: boolean;
  snapshot: PaymentRequestInput;
}

const fid = (f: PaymentRequestField) => `pr-${f}`;

/**
 * 결제 요청 만들기. 검증 규칙은 validatePaymentRequest 하나 — 서버 액션이 같은 함수로 다시 검사한다.
 * 오류는 칸을 떠날 때(onBlur) 보여 주고, 한 번 틀린 칸은 고치는 즉시 다시 검사한다.
 * 제출 버튼은 요청 중에만 막고, 실패하면 첫 오류 칸으로 포커스를 옮긴다.
 */
export function PaymentRequestForm({ listHref }: { listHref: string }) {
  const [values, setValues] = useState<PaymentRequestInput>(EMPTY_PAYMENT_REQUEST_INPUT);
  const [errors, setErrors] = useState<PaymentRequestErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [localeTouched, setLocaleTouched] = useState(false);
  const [result, setResult] = useState<CreatedResult | null>(null);
  const [pending, startTransition] = useTransition();
  // 만료일 미리보기는 시계가 필요해 마운트 후에만 그린다(하이드레이션 불일치 방지).
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);

  const currency = values.currency as Currency;

  function update(next: PaymentRequestInput, field: PaymentRequestField) {
    setValues(next);
    if (errors[field]) {
      const fieldError = validatePaymentRequest(next).errors[field];
      setErrors((prev) => ({ ...prev, [field]: fieldError }));
    }
  }

  function setField(field: PaymentRequestField, raw: string) {
    update({ ...values, [field]: raw }, field);
  }

  function onCurrencyChange(next: string) {
    const nextCurrency = next as Currency;
    const patch: PaymentRequestInput = {
      ...values,
      currency: next,
      amount: CURRENCY_SPEC[nextCurrency] ? sanitizeAmountInput(values.amount, nextCurrency) : values.amount,
    };
    // 언어를 직접 고르지 않았으면 통화에 맞춘다: 원화 → 한국어, 달러 → 영어.
    if (!localeTouched) patch.locale = nextCurrency === 'KRW' ? 'ko' : 'en';
    update(patch, 'currency');
    if (errors.amount) {
      setErrors((prev) => ({ ...prev, amount: validatePaymentRequest(patch).errors.amount }));
    }
  }

  function onBlur(field: PaymentRequestField) {
    if (!values[field].trim() && !errors[field]) return; // 지나가기만 한 빈 칸은 혼내지 않는다
    setErrors((prev) => ({ ...prev, [field]: validatePaymentRequest(values).errors[field] }));
  }

  function focusFirst(errs: PaymentRequestErrors) {
    const first = PAYMENT_REQUEST_FIELD_ORDER.find((f) => errs[f]);
    if (!first) return;
    const el = document.getElementById(fid(first));
    el?.focus();
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const { errors: errs, value } = validatePaymentRequest(values);
    setErrors(errs);
    if (!value) {
      focusFirst(errs);
      return;
    }
    const snapshot = values;
    startTransition(async () => {
      const res = await createPaymentRequestAction(snapshot);
      if (res.ok) {
        setResult({ payUrl: res.payUrl, expiresAt: res.expiresAt, eventLogged: res.eventLogged, snapshot });
        return;
      }
      if (res.errors) {
        setErrors(res.errors);
        focusFirst(res.errors);
      }
      setFormError(res.error ?? '입력값을 확인해 주세요.');
    });
  }

  function reset() {
    setValues(EMPTY_PAYMENT_REQUEST_INPUT);
    setErrors({});
    setFormError(null);
    setLocaleTouched(false);
    setResult(null);
    setNow(Date.now());
  }

  /** 입력칸 공통 속성: id·값·오류 연결(aria). */
  function bind(field: PaymentRequestField, hasHint = false) {
    const err = errors[field];
    const describedBy = [err ? `${fid(field)}-error` : '', hasHint ? `${fid(field)}-hint` : '']
      .filter(Boolean)
      .join(' ');
    return {
      id: fid(field),
      name: field,
      value: values[field],
      onBlur: () => onBlur(field),
      'aria-invalid': err ? true : undefined,
      'aria-describedby': describedBy || undefined,
    };
  }

  function errorOf(field: PaymentRequestField) {
    const err = errors[field];
    return err ? (
      <p id={`${fid(field)}-error`} className={styles.fieldError} role="alert">
        {err}
      </p>
    ) : null;
  }

  const cls = (base: string, field: PaymentRequestField) =>
    errors[field] ? `${base} ${styles.invalid}` : base;

  const amountMinor = CURRENCY_SPEC[currency] ? parseAmountToMinor(values.amount, currency) : null;
  const days = /^\d+$/.test(values.expiresInDays) ? Number(values.expiresInDays) : NaN;
  const expiryPreview =
    now !== null && days >= EXPIRES_MIN_DAYS && days <= EXPIRES_MAX_DAYS
      ? new Date(now + days * 86_400_000).toLocaleDateString('ko-KR', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          weekday: 'short',
        })
      : null;

  const done = result !== null;

  return (
    <div className={styles.wrap}>
      <form className={styles.card} onSubmit={onSubmit} noValidate>
        <fieldset disabled={done || pending} style={{ border: 0, padding: 0, margin: 0, display: 'contents' }}>
          <p className={styles.sectionLabel}>고객</p>
          <div className={styles.field}>
            <label className={styles.label} htmlFor={fid('clientCompany')}>
              고객사<span className={styles.req} aria-hidden>*</span>
            </label>
            <input
              {...bind('clientCompany')}
              className={cls(styles.input, 'clientCompany')}
              onChange={(e) => setField('clientCompany', e.target.value)}
              maxLength={LIMITS.clientCompany}
              autoComplete="organization"
              placeholder="예: 샘플전자(주)"
              required
            />
            {errorOf('clientCompany')}
          </div>

          <div className={styles.row2}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor={fid('clientName')}>
                담당자 <span className={styles.muted}>(선택)</span>
              </label>
              <input
                {...bind('clientName')}
                className={cls(styles.input, 'clientName')}
                onChange={(e) => setField('clientName', e.target.value)}
                maxLength={LIMITS.clientName}
                autoComplete="off"
                placeholder="홍길동"
              />
              {errorOf('clientName')}
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor={fid('clientEmail')}>
                담당자 이메일 <span className={styles.muted}>(선택)</span>
              </label>
              <input
                {...bind('clientEmail')}
                type="email"
                inputMode="email"
                className={cls(styles.input, 'clientEmail')}
                onChange={(e) => setField('clientEmail', e.target.value)}
                maxLength={LIMITS.clientEmail}
                autoComplete="off"
                placeholder="name@company.com"
              />
              {errorOf('clientEmail')}
            </div>
          </div>

          <p className={styles.sectionLabel}>청구 내용 — 고객 결제 화면에 보입니다</p>
          <div className={styles.field}>
            <label className={styles.label} htmlFor={fid('title')}>
              결제 항목<span className={styles.req} aria-hidden>*</span>
            </label>
            <input
              {...bind('title')}
              className={cls(styles.input, 'title')}
              onChange={(e) => setField('title', e.target.value)}
              maxLength={LIMITS.title}
              placeholder="예: 3D 제품 뷰어 2종 제작"
              required
            />
            {errorOf('title')}
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor={fid('description')}>
              납품 범위 <span className={styles.muted}>(선택)</span>
            </label>
            <textarea
              {...bind('description')}
              className={cls(styles.textarea, 'description')}
              onChange={(e) => setField('description', e.target.value)}
              maxLength={LIMITS.description}
              rows={3}
              placeholder="예: 모터 A·B 3D 뷰어 URL(QR) 2건, 호스팅 1년"
            />
            {errorOf('description')}
          </div>

          <div className={styles.row3}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor={fid('currency')}>
                통화<span className={styles.req} aria-hidden>*</span>
              </label>
              <select
                {...bind('currency')}
                className={cls(styles.select, 'currency')}
                onChange={(e) => onCurrencyChange(e.target.value)}
              >
                <option value="KRW">KRW 원</option>
                <option value="USD">USD 달러</option>
              </select>
              {errorOf('currency')}
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor={fid('amount')}>
                금액<span className={styles.req} aria-hidden>*</span>{' '}
                <span className={styles.muted}>(고객이 실제로 결제할 총액)</span>
              </label>
              <input
                {...bind('amount', true)}
                className={cls(styles.input, 'amount')}
                inputMode={currency === 'KRW' ? 'numeric' : 'decimal'}
                autoComplete="off"
                onChange={(e) => setField('amount', sanitizeAmountInput(e.target.value, currency))}
                placeholder={currency === 'KRW' ? '3300000' : '2500.00'}
                required
              />
              <p id={`${fid('amount')}-hint`} className={styles.amountPreview}>
                {amountMinor !== null ? (
                  <>
                    고객 화면 표시 <b>{formatMoney(amountMinor, currency)}</b>
                    {currency === 'KRW' ? ' (부가세 포함)' : ''}
                  </>
                ) : (
                  <span className={styles.muted}>
                    {currency === 'KRW' ? '원 단위 숫자만' : '달러, 소수 둘째 자리까지'} · 발급 후 변경 불가
                  </span>
                )}
              </p>
              {errorOf('amount')}
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor={fid('locale')}>
                결제 페이지 언어
              </label>
              <select
                {...bind('locale')}
                className={cls(styles.select, 'locale')}
                onChange={(e) => {
                  setLocaleTouched(true);
                  setField('locale', e.target.value);
                }}
              >
                <option value="ko">한국어</option>
                <option value="en">English</option>
              </select>
              {errorOf('locale')}
            </div>
          </div>

          <p className={styles.sectionLabel}>링크·관리</p>
          <div className={styles.row2}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor={fid('expiresInDays')}>
                링크 유효 기간 (일)<span className={styles.req} aria-hidden>*</span>
              </label>
              <input
                {...bind('expiresInDays', true)}
                className={cls(styles.input, 'expiresInDays')}
                inputMode="numeric"
                autoComplete="off"
                maxLength={2}
                onChange={(e) => setField('expiresInDays', e.target.value.replace(/\D/g, ''))}
                required
              />
              <p id={`${fid('expiresInDays')}-hint`} className={styles.hint}>
                {expiryPreview ? `${expiryPreview}까지 결제 가능` : `${EXPIRES_MIN_DAYS}~${EXPIRES_MAX_DAYS}일`}
              </p>
              {errorOf('expiresInDays')}
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor={fid('memo')}>
                관리자 메모 <span className={styles.muted}>(고객에게 안 보임)</span>
              </label>
              <input
                {...bind('memo')}
                className={cls(styles.input, 'memo')}
                onChange={(e) => setField('memo', e.target.value)}
                maxLength={LIMITS.memo}
                autoComplete="off"
                placeholder="예: 12/5 미팅 합의, 계약서 v2"
              />
              {errorOf('memo')}
            </div>
          </div>
        </fieldset>

        {formError ? (
          <p className={styles.formError} role="alert">
            {formError}
          </p>
        ) : null}

        {!done ? (
          <div className={styles.actions}>
            <button type="submit" className={styles.primary} disabled={pending}>
              {pending ? <Loader2 size={16} className={styles.spin} /> : <Link2 size={16} />}
              {pending ? '발급 중…' : '결제 링크 발급'}
            </button>
            <Link href={listHref} className={styles.secondary}>
              취소
            </Link>
          </div>
        ) : null}
      </form>

      {result ? (
        <aside className={`${styles.aside} ${styles.result}`} aria-live="polite">
          <p className={styles.asideTitle}>결제 링크가 발급되었습니다</p>
          <div className={styles.linkBox}>
            <a href={result.payUrl} target="_blank" rel="noopener noreferrer" className={styles.linkText}>
              {result.payUrl}
            </a>
            <CopyLinkButton url={result.payUrl} />
          </div>
          <dl className={styles.summary}>
            <dt>고객사</dt>
            <dd>{result.snapshot.clientCompany.trim()}</dd>
            <dt>항목</dt>
            <dd>{result.snapshot.title.trim()}</dd>
            <dt>금액</dt>
            <dd>
              {formatMoney(
                parseAmountToMinor(result.snapshot.amount, result.snapshot.currency as Currency) ?? 0,
                result.snapshot.currency as Currency
              )}
            </dd>
            <dt>만료</dt>
            <dd>{new Date(result.expiresAt).toLocaleString('ko-KR')}</dd>
          </dl>
          <p className={styles.hint}>
            링크를 고객에게 전달하세요. 잘못 만들었다면 목록에서 고객사를 눌러 링크를 취소할 수 있습니다.
          </p>
          {!result.eventLogged ? (
            <p className={styles.formError}>저장은 됐지만 처리 기록을 남기지 못했습니다. 서버 로그를 확인하세요.</p>
          ) : null}
          <div className={styles.actions}>
            <Link href={listHref} className={styles.primary}>
              목록으로
            </Link>
            <button type="button" className={styles.secondary} onClick={reset}>
              <Plus size={15} />
              하나 더
            </button>
          </div>
        </aside>
      ) : (
        <aside className={styles.aside}>
          <p className={styles.asideTitle}>발급 전에 확인하세요</p>
          <ul className={styles.asideList}>
            <li>금액·통화는 발급 후 바꿀 수 없습니다. 바꾸려면 취소하고 새로 발급합니다.</li>
            <li>링크를 아는 사람은 누구나 결제 화면을 열 수 있습니다. 고객 담당자에게만 보내세요.</li>
            <li>원화는 부가세를 포함한 최종 금액으로 입력합니다.</li>
            <li>유효 기간이 지나면 링크는 「만료」로 바뀌고 결제할 수 없습니다.</li>
          </ul>
        </aside>
      )}
    </div>
  );
}
