import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { siteConfig } from '@/shared/config/site';
import styles from './site-footer.module.css';

export function SiteFooter() {
  const t = useTranslations('footer');
  const { email, phone, businessNumber } = siteConfig.contact;
  return (
    <footer>
      {/* 사업자 정보: PG·카드사 심사에서 확인하는 항목. 통신판매업 신고번호는 확정되면 추가한다. */}
      <address className={styles.business} aria-label={t('business.label')}>
        <strong>{t('business.company')}</strong>
        <span>
          {t('business.ceoLabel')} {t('business.ceo')}
        </span>
        <span>
          {t('business.bizNoLabel')} {businessNumber}
        </span>
        <span>
          {t('business.addressLabel')} {t('business.address')}
        </span>
        <span>
          {t('business.phoneLabel')} <a href={`tel:${phone}`}>{phone}</a>
        </span>
        <span>
          {t('business.emailLabel')} <a href={`mailto:${email}`}>{email}</a>
        </span>
      </address>
      <div>{t('copyright')}</div>
      <div style={{ display: 'flex', gap: '24px' }}>
        <Link href="/privacy" className={styles.legalLink}>
          <strong>{t('privacy')}</strong>
        </Link>
        <Link href="/terms" className={styles.legalLink}>
          {t('terms')}
        </Link>
        <span>{t('contact')}</span>
      </div>
      <div>{t('ref')}</div>
    </footer>
  );
}
