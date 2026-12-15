import { useTranslations } from 'next-intl';
import styles from './trust.module.css';

/**
 * 신뢰 지표 섹션 — 회사소개서(특허·인증·NVIDIA Inception).
 * 카피는 `messages` 의 `trust.*`.
 */
export function Trust() {
  const t = useTranslations('trust');
  const stats = t.raw('stats') as { value: string; label: string }[];

  return (
    <section className="trust" id="credentials">
      <div className={`about-section-head ${styles['head']}`}>
        <span className="section-tag">{t('tag')}</span>
        <h2>{t('title')}</h2>
        <p>{t('sub')}</p>
      </div>

      <div className={styles['stats']}>
        {stats.map((s) => (
          <div key={s.value} className={styles['stat']}>
            <strong>{s.value}</strong>
            <span>{s.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
