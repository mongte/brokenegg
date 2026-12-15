import Link from 'next/link';
import { Upload, Library, FileBox, ArrowRight, Boxes } from 'lucide-react';
import { getAdminUser } from '@/features/admin-auth/model/session';
import { listStoreModelsAction } from '@/features/admin-upload/model/list-actions';
import {
  buildR2StorageUsage,
  sumListingBytes,
} from '@/features/admin-upload/lib/r2-storage-usage';
import { R2StorageCapacity } from '@/features/admin-upload/ui/R2StorageCapacity';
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
  const modelsHref = adminHref(locale, 'models');
  const listing = await listStoreModelsAction();
  const modelCount = listing.ok ? listing.models.length : null;
  const sharedCount = listing.ok ? listing.shared.length : null;

  const capacity = listing.ok
    ? ({
        status: 'ok' as const,
        usage: buildR2StorageUsage(sumListingBytes(listing)),
      })
    : ({
        status: 'unavailable' as const,
        message: listing.error,
      });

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
            <span className={styles.statValue}>
              {modelCount === null ? '—' : modelCount}
            </span>
            <span className={styles.statLabel}>업로드된 모델</span>
          </div>
        </div>
        <div className={styles.stat}>
          <Boxes size={18} />
          <div>
            <span className={styles.statValue}>
              {sharedCount === null ? '—' : sharedCount}
            </span>
            <span className={styles.statLabel}>공통 엔진 파일</span>
          </div>
        </div>
        <div className={styles.stat}>
          <Upload size={18} />
          <div>
            <span className={styles.statValue}>{listing.r2 ? '연결됨' : '미설정'}</span>
            <span className={styles.statLabel}>R2 스토어</span>
          </div>
        </div>
      </section>

      <R2StorageCapacity {...capacity} />

      <div className={styles.ctaStack}>
        <Link href={modelsHref} className={styles.ctaSecondary}>
          <span className={styles.ctaIconMuted}>
            <Library size={18} />
          </span>
          <span className={styles.ctaBodyDark}>
            <span className={styles.ctaTitleDark}>스토어 목록 보기</span>
            <span className={styles.ctaDescDark}>
              공통 엔진과 개별 3D 모델(id)을 R2 에서 확인합니다.
            </span>
          </span>
          <ArrowRight size={18} className={styles.ctaArrowDark} />
        </Link>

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
      </div>

      {!listing.ok && (
        <p className={styles.note}>
          ℹ️ {listing.error}
        </p>
      )}
    </div>
  );
}
