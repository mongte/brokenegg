import Link from 'next/link';
import { Upload, QrCode, FileBox, ArrowRight } from 'lucide-react';
import { getAdminUser } from '@/features/admin-auth/model/session';
import { adminHref } from '@/shared/config/admin';
import styles from './dashboard.module.css';

export const dynamic = 'force-dynamic';

export default async function AdminDashboardPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const user = await getAdminUser();
  const uploadHref = adminHref(locale, 'upload');

  return (
    <div>
      <header className={styles.header}>
        <h1 className={styles.title}>대시보드</h1>
        <p className={styles.sub}>
          {user?.email}님, 환영합니다. 좌측 메뉴에서 작업을 선택하세요.
        </p>
      </header>

      <section className={styles.stats}>
        <div className={styles.stat}>
          <FileBox size={18} />
          <div>
            <span className={styles.statValue}>—</span>
            <span className={styles.statLabel}>업로드된 모델</span>
          </div>
        </div>
        <div className={styles.stat}>
          <QrCode size={18} />
          <div>
            <span className={styles.statValue}>—</span>
            <span className={styles.statLabel}>생성된 QR</span>
          </div>
        </div>
        <div className={styles.stat}>
          <Upload size={18} />
          <div>
            <span className={styles.statValue}>준비됨</span>
            <span className={styles.statLabel}>업로드 도구</span>
          </div>
        </div>
      </section>

      <Link href={uploadHref} className={styles.cta}>
        <span className={styles.ctaIcon}>
          <Upload size={18} />
        </span>
        <span className={styles.ctaBody}>
          <span className={styles.ctaTitle}>새 모델 업로드 & QR 생성</span>
          <span className={styles.ctaDesc}>
            파일·이름을 입력하면 뷰어 URL 과 QR 코드를 자동 생성합니다.
          </span>
        </span>
        <ArrowRight size={18} className={styles.ctaArrow} />
      </Link>

      <p className={styles.note}>
        ℹ️ 통계 수치와 실제 Cloudflare R2 업로드 연동은 다음 단계입니다(현재는 화면·준비 작업).
      </p>
    </div>
  );
}
