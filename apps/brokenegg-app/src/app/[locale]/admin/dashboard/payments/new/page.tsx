import { PaymentRequestForm } from '@/features/admin-payment-request';
import { adminHref } from '@/shared/config/admin';
import styles from '../../upload/upload-page.module.css';

export const dynamic = 'force-dynamic';

export default async function AdminNewPaymentRequestPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  return (
    <div>
      <header className={styles.header}>
        <h1 className={styles.title}>새 결제 요청</h1>
        <p className={styles.sub}>
          고객사와 합의한 항목·금액을 입력하면 고객 전용 결제 링크를 발급합니다. 금액과 통화는 발급 후 바꿀 수 없습니다.
        </p>
      </header>

      <PaymentRequestForm listHref={adminHref(locale, 'payments')} />
    </div>
  );
}
