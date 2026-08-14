import {
  formatStorageBytes,
  type R2StorageUsageView,
} from '../lib/r2-storage-usage';
import styles from './r2-storage-capacity.module.css';

export type R2StorageCapacityProps =
  | { status: 'ok'; usage: R2StorageUsageView }
  | { status: 'unavailable'; message: string };

/**
 * Admin dashboard: R2 free-tier (10 GB) used vs limit + progress bar.
 */
export function R2StorageCapacity(props: R2StorageCapacityProps) {
  if (props.status !== 'ok') {
    return (
      <section className={styles.card} aria-label="R2 스토리지 용량">
        <header className={styles.header}>
          <h2 className={styles.title}>R2 스토리지 (무료 한도)</h2>
        </header>
        <p className={styles.unavailable} role="status">
          {props.message}
        </p>
        <p className={styles.hint}>
          사용량은 버킷 객체 목록 합산 기준입니다. R2 연결 후 목록을 불러오면 표시됩니다.
        </p>
      </section>
    );
  }

  const { usage } = props;
  const fillPct = `${(usage.ratioClamped * 100).toFixed(2)}%`;

  return (
    <section className={styles.card} aria-label="R2 스토리지 용량">
      <header className={styles.header}>
        <h2 className={styles.title}>R2 스토리지 (무료 한도)</h2>
        <span className={styles.badge} data-over={usage.overLimit ? 'true' : 'false'}>
          {usage.overLimit ? '한도 초과' : '무료 티어 10 GB'}
        </span>
      </header>

      <div className={styles.figures}>
        <div>
          <span className={styles.figureLabel}>사용</span>
          <span className={styles.figureValue}>{usage.usedLabel}</span>
        </div>
        <div>
          <span className={styles.figureLabel}>한도</span>
          <span className={styles.figureValue}>{usage.limitLabel}</span>
        </div>
        <div>
          <span className={styles.figureLabel}>
            {usage.overLimit ? '초과' : '남음'}
          </span>
          <span className={styles.figureValue}>
            {usage.overLimit
              ? `+${formatStorageBytes(usage.usedBytes - usage.limitBytes)}`
              : usage.remainingLabel}
          </span>
        </div>
        <div>
          <span className={styles.figureLabel}>비율</span>
          <span className={styles.figureValue}>{usage.percentLabel}</span>
        </div>
      </div>

      <div
        className={styles.track}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(usage.ratio * 100))}
        aria-label={`R2 사용 ${usage.usedLabel} / ${usage.limitLabel}`}
      >
        <div
          className={styles.fill}
          data-over={usage.overLimit ? 'true' : 'false'}
          style={{ width: fillPct }}
        />
      </div>

      <p className={styles.hint}>
        Cloudflare R2 무료 스토리지 10 GB 대비 현재 버킷 목록 합산입니다. 객체 수가
        목록 상한을 넘으면 근사치일 수 있습니다.
      </p>
    </section>
  );
}
