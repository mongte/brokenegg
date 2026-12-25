'use client';

import { useLinkStatus } from 'next/link';
import styles from './payment-request.module.css';

/**
 * 상태 필터를 누른 뒤 목록이 올 때까지 칩 아래에 흐르는 표시(칩의 자식으로 둔다).
 * 쿼리만 바뀌는 이동에는 loading.tsx 가 뜨지 않아, 없으면 누른 것이 안 먹은 듯 보인다.
 */
export function FilterPending() {
  const { pending } = useLinkStatus();
  return <span aria-hidden className={`${styles.chipPending} ${pending ? styles.chipPendingOn : ''}`} />;
}
