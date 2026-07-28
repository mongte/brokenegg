import { StoreModelsList } from '@/features/admin-upload';
import { listStoreModelsAction } from '@/features/admin-upload/model/list-actions';
import { getViewerSiteUrlFromRequest } from '@/shared/config/viewer-site-url-server';
import styles from '../upload/upload-page.module.css';

export const dynamic = 'force-dynamic';

export default async function AdminStoreModelsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const result = await listStoreModelsAction();
  const siteUrl = await getViewerSiteUrlFromRequest();

  return (
    <div>
      <header className={styles.header}>
        <h1 className={styles.title}>스토어 목록</h1>
        <p className={styles.sub}>
          Cloudflare R2 에 이미 올라간 공통 엔진(_shared)과 개별 3D 모델(뷰어 id)을
          확인합니다. 업로드·삭제는 좌측 「업로드」 메뉴를 사용하세요.
        </p>
      </header>

      <StoreModelsList result={result} locale={locale} siteUrl={siteUrl} />
    </div>
  );
}
