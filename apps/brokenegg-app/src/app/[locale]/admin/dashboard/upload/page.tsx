import { UploadForm } from '@/features/admin-upload';
import { getViewerSiteUrlFromRequest } from '@/shared/config/viewer-site-url-server';
import styles from './upload-page.module.css';

export const dynamic = 'force-dynamic';

export default async function AdminUploadPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const siteUrl = await getViewerSiteUrlFromRequest();

  return (
    <div>
      <header className={styles.header}>
        <h1 className={styles.title}>업로드 — 개별 (모델)</h1>
        <p className={styles.sub}>
          3D 모델 파일과 정보를 입력하면 뷰어 URL 과 QR 코드를 생성합니다. 엔진
          파일(viewer.js · viewer.wasm)은 선택 — 없으면 「공통」에 올린 엔진을 사용합니다.
        </p>
      </header>

      <UploadForm locale={locale} siteUrl={siteUrl} />
    </div>
  );
}
