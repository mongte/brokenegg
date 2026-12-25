'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { REASON_MAX, validateCancelReason } from '../lib/validate-refund';
import { cancelPaymentRequestAction } from '../model/manage-actions';
import base from './payment-request.module.css';
import styles from './payment-detail.module.css';

/** 미결제 결제 링크 취소: 사유 입력 → 확인 → 취소. 돈은 움직이지 않는다. */
export function CancelRequestForm({ requestId, clientCompany }: { requestId: string; clientCompany: string }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  function review(e: React.FormEvent) {
    e.preventDefault();
    const v = validateCancelReason(reason);
    if (v.error) {
      setError(v.error);
      reasonRef.current?.focus();
      return;
    }
    setError(undefined);
    setConfirming(true);
  }

  function submit() {
    startTransition(async () => {
      const res = await cancelPaymentRequestAction(requestId, reason);
      if (!res.ok) {
        setError(res.error);
        setConfirming(false);
        return;
      }
      router.refresh();
    });
  }

  return (
    <form className={styles.form} onSubmit={review} noValidate>
      <div className={base.field}>
        <label htmlFor="cancel-reason" className={base.label}>
          취소 사유<span className={base.req}>*</span>
        </label>
        <textarea
          id="cancel-reason"
          ref={reasonRef}
          className={`${base.textarea} ${error ? base.invalid : ''}`}
          rows={2}
          maxLength={REASON_MAX}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            if (confirming) setConfirming(false);
          }}
          placeholder="예: 금액 변경으로 재발급"
          aria-invalid={!!error}
          aria-describedby={error ? 'cancel-error' : 'cancel-hint'}
          disabled={pending}
        />
        {error ? (
          <p id="cancel-error" className={base.fieldError} role="alert">
            {error}
          </p>
        ) : (
          <p id="cancel-hint" className={base.hint}>
            취소하면 이 링크로는 결제할 수 없습니다. 금액을 바꾸려면 취소 후 새로 발급하세요.
          </p>
        )}
      </div>

      {confirming ? (
        <div className={styles.confirm} role="group" aria-labelledby="cancel-confirm-title">
          <p id="cancel-confirm-title" className={styles.confirmTitle}>
            {clientCompany}의 결제 링크를 취소할까요?
          </p>
          <p className={base.hint}>되돌릴 수 없습니다. 고객이 링크를 열면 「취소된 결제 요청」이 보입니다.</p>
          <div className={base.actions}>
            <button type="button" className={`${base.primary} ${styles.danger}`} onClick={submit} disabled={pending}>
              {pending ? '취소하는 중…' : '링크 취소'}
            </button>
            <button type="button" className={base.secondary} onClick={() => setConfirming(false)} disabled={pending}>
              돌아가기
            </button>
          </div>
        </div>
      ) : (
        <div className={base.actions}>
          <button type="submit" className={base.secondary}>
            링크 취소…
          </button>
        </div>
      )}
    </form>
  );
}
