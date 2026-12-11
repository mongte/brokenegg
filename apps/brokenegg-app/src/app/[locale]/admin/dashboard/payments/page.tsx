import Link from 'next/link';
import { Plus } from 'lucide-react';
import { PaymentRequestTable, parseStatusParam } from '@/features/admin-payment-request';
import { listPaymentRequests } from '@/features/admin-payment-request/model/queries';
import { adminHref } from '@/shared/config/admin';
import { getViewerSiteUrlFromRequest } from '@/shared/config/viewer-site-url-server';
import styles from '../upload/upload-page.module.css';
import page from './payments-page.module.css';

export const dynamic = 'force-dynamic';

export default async function AdminPaymentRequestsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const { locale } = await params;
  const sp = await searchParams;
  const status = parseStatusParam(sp.status);
  const q = sp.q?.trim() || undefined;

  const [result, siteUrl] = await Promise.all([
    listPaymentRequests({ status, q }),
    getViewerSiteUrlFromRequest(),
  ]);

  return (
    <div>
      <header className={`${styles.header} ${page.head}`}>
        <div>
          <h1 className={styles.title}>결제 요청</h1>
          <p className={styles.sub}>
            미팅에서 합의한 금액으로 고객 전용 결제 링크를 발급하고 상태를 봅니다. 고객은 가입 없이 링크로 결제합니다.
          </p>
        </div>
        <Link href={adminHref(locale, 'payments/new')} className={page.newBtn}>
          <Plus size={16} />새 결제 요청
        </Link>
      </header>

      <PaymentRequestTable
        result={result}
        basePath={adminHref(locale, 'payments')}
        siteUrl={siteUrl}
        status={status}
        q={q}
      />
    </div>
  );
}
