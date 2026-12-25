import { notFound } from 'next/navigation';
import { PaymentRequestDetailView } from '@/features/admin-payment-request';
import { getPaymentRequestDetail } from '@/features/admin-payment-request/model/queries';
import { adminHref } from '@/shared/config/admin';
import { getViewerSiteUrlFromRequest } from '@/shared/config/viewer-site-url-server';
import base from '@/features/admin-payment-request/ui/payment-request.module.css';

export const dynamic = 'force-dynamic';

/** 관리자 결제 요청 상세: 정보·결제 시도·처리 기록, 링크 취소(결제 전), 환불(결제 후, 전액·부분). */
export default async function AdminPaymentRequestDetailPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const [result, siteUrl] = await Promise.all([getPaymentRequestDetail(id), getViewerSiteUrlFromRequest()]);

  if (!result.ok) {
    if (result.notFound) notFound();
    return (
      <p className={base.formError} role="alert">
        {result.error}
      </p>
    );
  }

  return (
    <PaymentRequestDetailView
      detail={result.detail}
      siteUrl={siteUrl}
      listHref={adminHref(locale, 'payments')}
    />
  );
}
