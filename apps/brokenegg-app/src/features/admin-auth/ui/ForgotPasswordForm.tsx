'use client';

import { startTransition, useActionState, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { KeyRound, Loader2, MailCheck } from 'lucide-react';
import { requestPasswordResetAction, type ResetRequestState } from '../model/actions';
import { validateEmail } from '../model/password-rules';
import styles from './admin-login.module.css';

const initialState: ResetRequestState = {};

export function ForgotPasswordForm({
  locale,
  linkError = false,
}: {
  locale: string;
  /** 메일 링크가 만료·재사용돼 confirm 라우트에서 돌아온 경우. */
  linkError?: boolean;
}) {
  const [state, formAction, pending] = useActionState(requestPasswordResetAction, initialState);
  const [emailError, setEmailError] = useState<string>();
  const emailRef = useRef<HTMLInputElement>(null);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const err = validateEmail(String(formData.get('email') ?? '').trim());
    setEmailError(err);
    if (err) {
      emailRef.current?.focus();
      return;
    }
    startTransition(() => formAction(formData));
  };

  const loginHref = `/${locale}/admin`;

  if (state.sent) {
    return (
      <div className={styles.card}>
        <div className={styles.brand}>
          <span className={styles.lockIcon} aria-hidden>
            <MailCheck size={18} />
          </span>
          <div>
            <h1 className={styles.title}>메일을 확인하세요</h1>
            <p className={styles.subtitle}>비밀번호 재설정</p>
          </div>
        </div>
        <p className={styles.notice} role="status">
          등록된 관리자 이메일이면 재설정 링크를 보냈습니다. 메일의 링크를 <strong>지금 이 브라우저에서</strong> 열어
          새 비밀번호를 정해 주세요. 링크는 한 번만 쓸 수 있고, 1시간 뒤 만료됩니다.
        </p>
        <Link href={loginHref} className={styles.textLink}>
          로그인으로 돌아가기
        </Link>
      </div>
    );
  }

  const shownError = emailError ?? state.error;

  return (
    <form onSubmit={onSubmit} noValidate className={styles.card}>
      <div className={styles.brand}>
        <span className={styles.lockIcon} aria-hidden>
          <KeyRound size={18} />
        </span>
        <div>
          <h1 className={styles.title}>비밀번호 재설정</h1>
          <p className={styles.subtitle}>관리자 이메일로 재설정 링크를 보냅니다</p>
        </div>
      </div>

      {linkError ? (
        <p className={styles.error} role="alert">
          재설정 링크가 만료되었거나 이미 사용되었습니다. 또는 요청한 브라우저가 아닌 곳에서 열었을 수 있습니다.
          이 브라우저에서 메일을 다시 받아 주세요.
        </p>
      ) : null}

      <input type="hidden" name="locale" value={locale} />

      <label className={styles.field}>
        <span className={styles.label}>이메일</span>
        <input
          ref={emailRef}
          name="email"
          type="email"
          autoComplete="email"
          required
          className={styles.input}
          placeholder="admin@brokenegg.co.kr"
          aria-invalid={!!shownError}
          aria-describedby={shownError ? 'forgot-email-error' : undefined}
        />
      </label>

      {shownError ? (
        <p id="forgot-email-error" className={styles.error} role="alert">
          {shownError}
        </p>
      ) : null}

      <button type="submit" className={styles.submit} disabled={pending}>
        {pending ? <Loader2 size={16} className={styles.spin} /> : null}
        {pending ? '보내는 중…' : '재설정 링크 보내기'}
      </button>

      <Link href={loginHref} className={styles.textLink}>
        로그인으로 돌아가기
      </Link>
    </form>
  );
}
