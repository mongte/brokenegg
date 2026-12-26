import { useLocale, useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Logo } from '@/shared/ui/logo';
import { siteConfig } from '@/shared/config';
import { SiteFooter } from '@/widgets/site-footer';
import { formatMoney } from '@/entities/payment-request';
import { CheckoutForm } from '@/features/checkout';
import type { CheckoutLookup, CheckoutView } from '@/features/checkout/model/get-checkout';
import styles from './pay-page.module.css';

interface Props {
  token: string;
  lookup: CheckoutLookup;
  /** 모바일 결제에서 돌아왔는데 결제가 안 됐을 때의 PG 메시지 ('' = 메시지 없이 실패). */
  initialFailure?: string | null;
}

/** 결제 기한·결제일 표시. 기준 시간대는 한국(KST)이며, 영어 화면에는 시간대를 밝힌다. */
function formatDateTime(iso: string, locale: string): string {
  const text = new Intl.DateTimeFormat(locale === 'ko' ? 'ko-KR' : 'en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Seoul',
  }).format(new Date(iso));
  return locale === 'ko' ? text : `${text} KST`;
}

/**
 * 고객 결제 페이지 `/[locale]/pay/[token]`.
 * 결제 가능(pending)하면 청구 내용 + 결제 폼, 아니면 청구 내용 + 상태 안내를 보여 준다.
 * 사이트 헤더(메뉴·상담 신청)는 결제에 집중하도록 빼고 로고만 둔다.
 */
export function PayPage({ token, lookup, initialFailure = null }: Props) {
  const t = useTranslations('pay');
  const contactEmail = siteConfig.contact.email;

  return (
    <>
      <div className="grid-bg" />
      <div className="canvas">
        <header className={styles.header}>
          <Link href="/" aria-label="Broken Egg">
            <Logo height={24} />
          </Link>
          <span className="badge active">{t('badge')}</span>
        </header>

        <main className={styles.main}>
          {lookup.kind === 'found' ? (
            <div className={styles.grid}>
              <Bill view={lookup.view} />
              <div className={styles.side}>
                {lookup.view.status === 'pending' ? (
                  <CheckoutForm
                    token={token}
                    defaultName={lookup.view.clientName ?? ''}
                    defaultEmail={lookup.view.clientEmail ?? ''}
                    amountLabel={formatMoney(lookup.view.amount, lookup.view.currency)}
                    contactEmail={contactEmail}
                    initialFailure={initialFailure}
                  />
                ) : (
                  <StatusPanel view={lookup.view} />
                )}
              </div>
            </div>
          ) : (
            <MissingPanel kind={lookup.kind} />
          )}

          <aside className={styles.contact} aria-label={t('contact.label')}>
            <span className={styles.contactLabel}>{t('contact.label')}</span>
            <p>
              {t('contact.body')}{' '}
              <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
            </p>
          </aside>
        </main>

        <SiteFooter />
      </div>
    </>
  );
}

function Bill({ view }: { view: CheckoutView }) {
  const t = useTranslations('pay');
  const locale = useLocale();
  const pending = view.status === 'pending';

  return (
    <section className={styles.bill} aria-labelledby="pay-title">
      <span className={styles.billTag}>{t('bill.tag')}</span>
      <p className={styles.company}>{view.clientCompany}</p>
      <h1 id="pay-title" className={styles.title}>
        {view.title}
      </h1>

      <div className={styles.amountBox}>
        <span className={styles.amountLabel}>{t('bill.amount')}</span>
        <strong className={styles.amount}>{formatMoney(view.amount, view.currency)}</strong>
        {view.currency === 'KRW' ? <span className={styles.vat}>{t('bill.vatIncluded')}</span> : null}
      </div>

      <dl className={styles.meta}>
        <div>
          <dt>{t('bill.requestNo')}</dt>
          <dd className={styles.mono}>{view.requestNumber}</dd>
        </div>
        <div>
          <dt>{t('bill.client')}</dt>
          <dd>{view.clientCompany}</dd>
        </div>
        {pending ? (
          <div>
            <dt>{t('bill.expires')}</dt>
            <dd>
              <time dateTime={view.expiresAt}>{formatDateTime(view.expiresAt, locale)}</time>
            </dd>
          </div>
        ) : null}
      </dl>

      {view.description ? (
        <div className={styles.scope}>
          <h2 className={styles.scopeLabel}>{t('bill.scope')}</h2>
          <p>{view.description}</p>
        </div>
      ) : null}

      {pending ? <p className={styles.fixed}>{t('bill.fixedNote')}</p> : null}
    </section>
  );
}

function StatusPanel({ view }: { view: CheckoutView }) {
  const t = useTranslations('pay');
  const locale = useLocale();
  // pending 은 폼을 보여 주므로 여기 오지 않는다.
  const key = view.status as Exclude<CheckoutView['status'], 'pending'>;
  const paidLike = key === 'paid' || key === 'partially_refunded' || key === 'refunded';

  return (
    <section className={styles.status} aria-labelledby="pay-status-title" aria-live="polite">
      <span className="badge active">{t(`status.${key}.badge`)}</span>
      <h2 id="pay-status-title" className={styles.statusTitle}>
        {t(`status.${key}.title`)}
      </h2>
      <p className={styles.statusBody}>{t(`status.${key}.body`)}</p>

      {paidLike ? (
        <dl className={styles.meta}>
          {view.paidAt ? (
            <div>
              <dt>{t('status.paidAt')}</dt>
              <dd>
                <time dateTime={view.paidAt}>{formatDateTime(view.paidAt, locale)}</time>
              </dd>
            </div>
          ) : null}
          <div>
            <dt>{t('status.paidAmount')}</dt>
            <dd>{formatMoney(view.amount, view.currency)}</dd>
          </div>
          {view.refundedAmount > 0 ? (
            <div>
              <dt>{t('status.refundedAmount')}</dt>
              <dd>{formatMoney(view.refundedAmount, view.currency)}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      {paidLike && view.receiptUrl ? (
        <a className="btn btn-secondary" href={view.receiptUrl} target="_blank" rel="noopener noreferrer">
          {t('status.receipt')}
          <ExternalLink size={14} aria-hidden="true" />
        </a>
      ) : null}
    </section>
  );
}

function MissingPanel({ kind }: { kind: 'not_found' | 'error' }) {
  const t = useTranslations('pay');
  const key = kind === 'not_found' ? 'notFound' : 'error';
  return (
    <section className={`${styles.status} ${styles.missing}`} aria-labelledby="pay-status-title">
      <span className="badge active">{t(`status.${key}.badge`)}</span>
      <h1 id="pay-status-title" className={styles.statusTitle}>
        {t(`status.${key}.title`)}
      </h1>
      <p className={styles.statusBody}>{t(`status.${key}.body`)}</p>
    </section>
  );
}
