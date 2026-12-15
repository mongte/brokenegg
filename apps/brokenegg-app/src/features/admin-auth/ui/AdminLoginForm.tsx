'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { Lock, Loader2 } from 'lucide-react';
import { loginAction, type LoginState } from '../model/actions';
import styles from './admin-login.module.css';

const initialState: LoginState = {};

export function AdminLoginForm({ locale }: { locale: string }) {
  const [state, formAction, pending] = useActionState(loginAction, initialState);

  return (
    <form action={formAction} className={styles.card}>
      <div className={styles.brand}>
        <span className={styles.lockIcon} aria-hidden>
          <Lock size={18} />
        </span>
        <div>
          <h1 className={styles.title}>Broken Egg Admin</h1>
          <p className={styles.subtitle}>관리자 로그인</p>
        </div>
      </div>

      <input type="hidden" name="locale" value={locale} />

      <label className={styles.field}>
        <span className={styles.label}>이메일</span>
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          className={styles.input}
          placeholder="admin@brokenegg.co.kr"
        />
      </label>

      <label className={styles.field}>
        <span className={styles.label}>비밀번호</span>
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className={styles.input}
          placeholder="••••••••"
        />
      </label>

      {state.error ? (
        <p className={styles.error} role="alert">
          {state.error}
        </p>
      ) : null}

      <button type="submit" className={styles.submit} disabled={pending}>
        {pending ? <Loader2 size={16} className={styles.spin} /> : null}
        {pending ? '확인 중…' : '로그인'}
      </button>

      <Link href={`/${locale}/admin/forgot-password`} className={styles.textLink}>
        비밀번호를 잊으셨나요?
      </Link>

      <p className={styles.hint}>승인된 관리자만 접근할 수 있습니다.</p>
    </form>
  );
}
