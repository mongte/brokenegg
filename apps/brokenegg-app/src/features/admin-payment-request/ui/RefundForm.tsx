'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CURRENCY_SPEC, formatMoney, sanitizeAmountInput, type Currency } from '@/entities/payment-request';
import { REASON_MAX, validateRefund, type RefundErrors, type RefundValue } from '../lib/validate-refund';
import { refundPaymentAction } from '../model/manage-actions';
import base from './payment-request.module.css';
import styles from './payment-detail.module.css';

interface Props {
  paymentId: string;
  currency: Currency;
  /** 환불 가능 잔액 (최소 단위) */
  cancellable: number;
  clientCompany: string;
}

/** 최소 단위 → 입력칸 문자열 (KRW 1000 → "1000", USD 1050 → "10.50"). */
function minorToInput(minor: number, currency: Currency): string {
  const { scale } = CURRENCY_SPEC[currency];
  if (scale === 0) return String(minor);
  const unit = 10 ** scale;
  return `${Math.floor(minor / unit)}.${String(minor % unit).padStart(scale, '0')}`;
}

/**
 * 결제 1건 환불: 금액(기본 = 남은 전액, 일부 가능)·사유 → 확인(금액·통화·고객사) → 실행.
 * 같은 검사를 서버가 다시 하고, 포트원에는 취소 가능 잔액을 함께 보내 이중 환불을 막는다.
 */
export function RefundForm({ paymentId, currency, cancellable, clientCompany }: Props) {
  const router = useRouter();
  const [amount, setAmount] = useState(() => minorToInput(cancellable, currency));
  // 환불 뒤 화면을 새로 그리면 잔액이 바뀐다 → 입력칸 기본값도 새 잔액으로.
  const [seenCancellable, setSeenCancellable] = useState(cancellable);
  if (seenCancellable !== cancellable) {
    setSeenCancellable(cancellable);
    setAmount(minorToInput(cancellable, currency));
  }
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<RefundErrors>({});
  const [formError, setFormError] = useState<string>();
  const [done, setDone] = useState<string>();
  const [confirm, setConfirm] = useState<RefundValue>();
  const [pending, startTransition] = useTransition();
  const amountRef = useRef<HTMLInputElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const ids = { amount: `refund-amount-${paymentId}`, reason: `refund-reason-${paymentId}` };

  function edit() {
    if (confirm) setConfirm(undefined);
    setFormError(undefined);
    setDone(undefined);
  }

  function review(e: React.FormEvent) {
    e.preventDefault();
    const { errors: next, value } = validateRefund({ amount, reason }, currency, cancellable);
    setErrors(next);
    if (!value) {
      (next.amount ? amountRef : reasonRef).current?.focus();
      return;
    }
    setConfirm(value);
  }

  function submit() {
    startTransition(async () => {
      const res = await refundPaymentAction(paymentId, { amount, reason });
      setConfirm(undefined);
      if (!res.ok) {
        setErrors(res.errors ?? {});
        setFormError(res.error);
        router.refresh();
        return;
      }
      setDone(
        res.status === 'succeeded'
          ? '환불했습니다. 카드사에 따라 고객 카드에 돌아가기까지 며칠 걸릴 수 있습니다.'
          : '환불을 요청했습니다. PG 처리 결과는 잠시 뒤 이 화면에 반영됩니다.'
      );
      setReason('');
      router.refresh();
    });
  }

  const full = confirm?.amount === cancellable;

  return (
    <form className={styles.form} onSubmit={review} noValidate>
      <div className={base.field}>
        <label htmlFor={ids.amount} className={base.label}>
          환불 금액 ({currency})<span className={base.req}>*</span>
        </label>
        <div className={styles.inline}>
          <input
            id={ids.amount}
            ref={amountRef}
            className={`${base.input} ${styles.grow} ${errors.amount ? base.invalid : ''}`}
            inputMode={CURRENCY_SPEC[currency].scale ? 'decimal' : 'numeric'}
            autoComplete="off"
            value={amount}
            onChange={(e) => {
              setAmount(sanitizeAmountInput(e.target.value, currency));
              edit();
            }}
            aria-invalid={!!errors.amount}
            aria-describedby={`${ids.amount}-msg`}
            disabled={pending}
          />
          <button
            type="button"
            className={styles.linkBtn}
            onClick={() => {
              setAmount(minorToInput(cancellable, currency));
              edit();
            }}
            disabled={pending}
          >
            전액
          </button>
        </div>
        {errors.amount ? (
          <p id={`${ids.amount}-msg`} className={base.fieldError} role="alert">
            {errors.amount}
          </p>
        ) : (
          <p id={`${ids.amount}-msg`} className={base.hint}>
            환불 가능 {formatMoney(cancellable, currency)}. 일부만 돌려줄 때는 금액을 줄이세요.
          </p>
        )}
      </div>

      <div className={base.field}>
        <label htmlFor={ids.reason} className={base.label}>
          환불 사유<span className={base.req}>*</span>
        </label>
        <textarea
          id={ids.reason}
          ref={reasonRef}
          className={`${base.textarea} ${errors.reason ? base.invalid : ''}`}
          rows={2}
          maxLength={REASON_MAX}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            edit();
          }}
          placeholder="예: 작업 착수 전 고객 요청으로 전액 환불"
          aria-invalid={!!errors.reason}
          aria-describedby={errors.reason ? `${ids.reason}-msg` : undefined}
          disabled={pending}
        />
        {errors.reason ? (
          <p id={`${ids.reason}-msg`} className={base.fieldError} role="alert">
            {errors.reason}
          </p>
        ) : null}
      </div>

      {formError ? (
        <p className={base.formError} role="alert">
          {formError}
        </p>
      ) : null}
      {done ? (
        <p className={styles.ok} role="status">
          {done}
        </p>
      ) : null}

      {confirm ? (
        <div className={styles.confirm} role="group" aria-labelledby={`${paymentId}-confirm`}>
          <p id={`${paymentId}-confirm`} className={styles.confirmTitle}>
            {clientCompany}에 {formatMoney(confirm.amount, currency)} ({currency}) {full ? '전액' : '부분'} 환불할까요?
          </p>
          <p className={base.hint}>
            실행하면 되돌릴 수 없습니다.
            {full ? '' : ` 환불 후 남는 금액 ${formatMoney(cancellable - confirm.amount, currency)}.`}
          </p>
          <div className={base.actions}>
            <button type="button" className={`${base.primary} ${styles.danger}`} onClick={submit} disabled={pending}>
              {pending ? '환불하는 중…' : '환불 실행'}
            </button>
            <button type="button" className={base.secondary} onClick={() => setConfirm(undefined)} disabled={pending}>
              돌아가기
            </button>
          </div>
        </div>
      ) : (
        <div className={base.actions}>
          <button type="submit" className={base.primary} disabled={pending}>
            환불…
          </button>
        </div>
      )}
    </form>
  );
}
