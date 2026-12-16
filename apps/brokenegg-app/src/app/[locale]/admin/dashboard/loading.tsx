import { Loader2 } from 'lucide-react';
import styles from './admin-loading.module.css';

/**
 * 관리자 화면 공통 로딩. 사이드 메뉴(레이아웃)는 그대로 두고 본문 자리만 바꾼다.
 * 결제 목록처럼 서버에서 DB 를 읽는 화면은 응답까지 시간이 걸려, 누르자마자 이 화면을 보여 준다.
 */
export default function AdminLoading() {
  return (
    <div className={styles.wrap} role="status" aria-live="polite">
      <div className={styles.head}>
        <Loader2 size={18} className={styles.spin} aria-hidden />
        <span>불러오는 중…</span>
      </div>
      <div className={styles.skeleton} aria-hidden>
        <span className={styles.barTitle} />
        <span className={styles.barSub} />
        <span className={styles.block} />
      </div>
    </div>
  );
}
