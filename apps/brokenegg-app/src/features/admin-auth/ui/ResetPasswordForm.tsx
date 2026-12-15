'use client';

import { startTransition, useActionState, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { updatePasswordAction, type UpdatePasswordState } from '../model/actions';
import {
  PASSWORD_MIN_LENGTH,
  validateNewPassword,
  type NewPasswordErrors,
  type NewPasswordField,
} from '../model/password-rules';
import { cx } from '@/shared/lib';
import styles from './admin-login.module.css';

const initialState: UpdatePasswordState = {};
const FIELD_ORDER: NewPasswordField[] = ['password', 'confirm'];

export function ResetPasswordForm({ locale, email }: { locale: string; email?: string }) {
  const [state, formAction, pending] = useActionState(updatePasswordAction, initialState);
  const [clientErrors, setClientErrors] = useState<NewPasswordErrors | null>(null);
  const [visible, setVisible] = useState(false);
  const refs = {
    password: useRef<HTMLInputElement>(null),
    confirm: useRef<HTMLInputElement>(null),
  };

  // 제출 직후에는 서버 결과를, 고치는 중에는 클라이언트 검사 결과를 보인다.
  const errors: NewPasswordErrors = clientErrors ?? state.fieldErrors ?? {};

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const next = validateNewPassword(
      String(formData.get('password') ?? ''),
      String(formData.get('confirm') ?? '')
    );
    const first = FIELD_ORDER.find((k) => next[k]);
    if (first) {
      setClientErrors(next);
      refs[first].current?.focus();
      return;
    }
    setClientErrors(null);
    startTransition(() => formAction(formData));
  };

  // 이미 에러가 난 칸은 고치는 즉시 다시 검사해 에러를 지운다.
  const revalidate = () => {
    if (!clientErrors && !state.fieldErrors) return;
    setClientErrors(
      validateNewPassword(refs.password.current?.value ?? '', refs.confirm.current?.value ?? '')
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className={styles.card}>
      <div className={styles.brand}>
        <span className={styles.lockIcon} aria-hidden>
          <KeyRound size={18} />
        </span>
        <div>
          <h1 className={styles.title}>새 비밀번호 설정</h1>
          <p className={styles.subtitle}>{email ?? '관리자 계정'}</p>
        </div>
      </div>

      <input type="hidden" name="locale" value={locale} />
      {/* 비밀번호 관리자가 어느 계정의 비밀번호인지 알 수 있게. */}
      {email ? (
        <input type="email" name="username" value={email} autoComplete="username" readOnly hidden />
      ) : null}

      <label className={styles.field}>
        <span className={styles.label}>새 비밀번호</span>
        <span className={styles.inputWrap}>
          <input
            ref={refs.password}
            name="password"
            type={visible ? 'text' : 'password'}
            autoComplete="new-password"
            required
            className={cx(styles.input, styles.inputWithToggle)}
            aria-invalid={!!errors.password}
            aria-describedby="new-password-help"
            onChange={revalidate}
          />
          <button
            type="button"
            className={styles.toggle}
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? '비밀번호 숨기기' : '비밀번호 보기'}
            aria-pressed={visible}
          >
            {visible ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </span>
        {errors.password ? (
          <span id="new-password-help" className={styles.fieldError} role="alert">
            {errors.password}
          </span>
        ) : (
          <span id="new-password-help" className={styles.help}>
            영문과 숫자를 함께, {PASSWORD_MIN_LENGTH}자 이상 · 공백 없이
          </span>
        )}
      </label>

      <label className={styles.field}>
        <span className={styles.label}>새 비밀번호 확인</span>
        <input
          ref={refs.confirm}
          name="confirm"
          type={visible ? 'text' : 'password'}
          autoComplete="new-password"
          required
          className={styles.input}
          aria-invalid={!!errors.confirm}
          aria-describedby={errors.confirm ? 'confirm-password-error' : undefined}
          onChange={revalidate}
        />
        {errors.confirm ? (
          <span id="confirm-password-error" className={styles.fieldError} role="alert">
            {errors.confirm}
          </span>
        ) : null}
      </label>

      {state.error ? (
        <p className={styles.error} role="alert">
          {state.error}
        </p>
      ) : null}

      <button type="submit" className={styles.submit} disabled={pending}>
        {pending ? <Loader2 size={16} className={styles.spin} /> : null}
        {pending ? '저장 중…' : '비밀번호 변경'}
      </button>
    </form>
  );
}
