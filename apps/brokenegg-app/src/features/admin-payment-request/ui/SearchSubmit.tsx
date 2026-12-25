'use client';

import { useFormStatus } from 'react-dom';
import { Loader2, Search } from 'lucide-react';
import styles from './payment-request.module.css';

/** 검색 버튼. 결과가 올 때까지 도는 표시로 바뀌고, 목록은 CSS 로 흐려진다. */
export function SearchSubmit() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={`${styles.copyBtn} ${pending ? styles.searchPending : ''}`}
      aria-label={pending ? '검색 중' : '검색'}
    >
      {pending ? <Loader2 size={15} className={styles.spin} /> : <Search size={15} />}
    </button>
  );
}
