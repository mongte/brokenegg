import { SharedUploadForm } from '@/features/admin-upload';
import styles from '../upload-page.module.css';

export const dynamic = 'force-dynamic';

export default function AdminSharedUploadPage() {
  return (
    <div>
      <header className={styles.header}>
        <h1 className={styles.title}>업로드 — 공통 (뷰어 엔진)</h1>
        <p className={styles.sub}>
          모든 3D 뷰어가 공유하는 엔진 파일(viewer.js · viewer.wasm)을 R2 _shared/ 로
          업로드합니다. 개별 모델에 엔진 파일이 없으면 여기 올린 공통본이 사용됩니다.
        </p>
      </header>

      <SharedUploadForm />
    </div>
  );
}
