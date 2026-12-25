'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import { resyncPaymentAction } from '../model/manage-actions';
import base from './payment-request.module.css';
import styles from './payment-detail.module.css';

/** 포트원 콘솔에서 직접 환불했거나 환불이 「처리 중」에 머물 때, 화면을 포트원 기준으로 맞춘다. */
export function ResyncButton({ paymentId }: { paymentId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();

  function run() {
    setMessage(undefined);
    startTransition(async () => {
      const res = await resyncPaymentAction(paymentId);
      setMessage(res.ok ? { ok: true, text: '포트원의 최신 상태로 맞췄습니다.' } : { ok: false, text: res.error });
      router.refresh();
    });
  }

  return (
    <div>
      <button type="button" className={styles.linkBtn} onClick={run} disabled={pending}>
        <RefreshCw size={13} aria-hidden className={pending ? base.spin : undefined} />
        {pending ? '조회하는 중…' : '포트원에서 다시 조회'}
      </button>
      {message ? (
        <p className={message.ok ? base.hint : base.formError} role={message.ok ? 'status' : 'alert'}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
