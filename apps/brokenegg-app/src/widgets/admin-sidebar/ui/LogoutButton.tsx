'use client';

import { useFormStatus } from 'react-dom';
import { Loader2, LogOut } from 'lucide-react';
import styles from './admin-sidebar.module.css';

export function LogoutButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={styles.logout} disabled={pending}>
      {pending ? <Loader2 size={15} className={styles.spin} /> : <LogOut size={15} />}
      <span>{pending ? '로그아웃 중…' : '로그아웃'}</span>
    </button>
  );
}
