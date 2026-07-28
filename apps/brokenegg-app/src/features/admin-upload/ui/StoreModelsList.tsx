import { Box, Boxes, ExternalLink, FileBox, QrCode } from 'lucide-react';
import type { ListStoreModelsResult } from '../lib/list-store-models';
import { buildViewerUrl } from '@/shared/config/admin';
import styles from './store-models-list.module.css';

function formatBytes(n?: number): string {
  if (n === undefined || !Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface StoreModelsListProps {
  result: ListStoreModelsResult;
  locale: string;
  siteUrl: string;
}

export function StoreModelsList({ result, locale, siteUrl }: StoreModelsListProps) {
  if (!result.ok) {
    return (
      <div className={styles.banner} role="status">
        <p className={styles.bannerTitle}>
          {result.r2 ? '목록을 불러오지 못했습니다' : '스토어 연결 불가'}
        </p>
        <p className={styles.bannerBody}>{result.error}</p>
        {!result.r2 && (
          <p className={styles.bannerHint}>
            R2_ACCOUNT_ID · R2_ACCESS_KEY_ID · R2_SECRET_ACCESS_KEY 환경변수를 확인하세요.
          </p>
        )}
      </div>
    );
  }

  const { shared, models } = result;

  return (
    <div className={styles.stack}>
      <section className={styles.section} aria-labelledby="shared-heading">
        <header className={styles.sectionHead}>
          <span className={styles.sectionIcon} aria-hidden>
            <Boxes size={18} />
          </span>
          <div>
            <h2 id="shared-heading" className={styles.sectionTitle}>
              공통 (_shared)
            </h2>
            <p className={styles.sectionSub}>
              모든 뷰어가 공유하는 엔진 파일 · {shared.length}개
            </p>
          </div>
        </header>

        {shared.length === 0 ? (
          <p className={styles.empty}>아직 공통 엔진 파일이 없습니다. 「업로드 → 공통」에서 올리세요.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>파일</th>
                  <th>키</th>
                  <th>크기</th>
                  <th>수정</th>
                </tr>
              </thead>
              <tbody>
                {shared.map((f) => (
                  <tr key={f.key}>
                    <td className={styles.mono}>{f.name}</td>
                    <td className={styles.mutedMono}>{f.key}</td>
                    <td>{formatBytes(f.size)}</td>
                    <td>{formatDate(f.lastModified)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={styles.section} aria-labelledby="models-heading">
        <header className={styles.sectionHead}>
          <span className={styles.sectionIcon} aria-hidden>
            <FileBox size={18} />
          </span>
          <div>
            <h2 id="models-heading" className={styles.sectionTitle}>
              개별 모델
            </h2>
            <p className={styles.sectionSub}>
              R2 에 올라간 뷰어 id · {models.length}개
            </p>
          </div>
        </header>

        {models.length === 0 ? (
          <p className={styles.empty}>아직 개별 모델이 없습니다. 「업로드 → 개별」에서 올리세요.</p>
        ) : (
          <ul className={styles.modelList}>
            {models.map((m) => {
              // 업로드 폼 QR 과 동일: /<locale>/viewer/<id>
              const viewerUrl = buildViewerUrl(siteUrl, locale, m.id);
              return (
                <li key={m.id} className={styles.modelCard}>
                  <div className={styles.modelHead}>
                    <span className={styles.modelIcon} aria-hidden>
                      <Box size={16} />
                    </span>
                    <div className={styles.modelMeta}>
                      <span className={styles.modelId}>{m.id}</span>
                      <span className={styles.modelStats}>
                        파일 {m.files.length} · {formatBytes(m.totalSize)}
                      </span>
                    </div>
                    <a
                      href={viewerUrl}
                      className={styles.viewerLink}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      뷰어 열기
                      <ExternalLink size={13} aria-hidden />
                    </a>
                  </div>
                  <div className={styles.qrRow}>
                    <span className={styles.qrLabel}>
                      <QrCode size={14} aria-hidden />
                      QR 링크
                    </span>
                    <a
                      href={viewerUrl}
                      className={styles.qrUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="이 URL 이 QR 코드가 가리키는 공개 뷰어 주소입니다"
                    >
                      {viewerUrl}
                    </a>
                  </div>
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>파일</th>
                          <th>키</th>
                          <th>크기</th>
                          <th>수정</th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.files.map((f) => (
                          <tr key={f.key}>
                            <td className={styles.mono}>{f.name}</td>
                            <td className={styles.mutedMono}>{f.key}</td>
                            <td>{formatBytes(f.size)}</td>
                            <td>{formatDate(f.lastModified)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
