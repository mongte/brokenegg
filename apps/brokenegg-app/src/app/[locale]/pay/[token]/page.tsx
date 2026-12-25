import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PayPage } from '@/views/pay';
import { getCheckoutByToken, paymentBelongsToToken } from '@/features/checkout/model/get-checkout';
import { syncPaymentFromPortOne } from '@/entities/payment-request/api/sync-payment';

/**
 * 고객 결제 페이지 — 관리자가 발급한 링크 `<site>/<locale>/pay/<token>`.
 * 고객 계정 없이 토큰이 곧 권한이다. 기획: brokenegg-doc/wiki/결제 - 개요 (견적 결제 링크).md
 *
 * - 검색엔진에 노출하지 않는다(robots.txt 로 막지 않는 이유는 viewer 페이지와 같다).
 * - 상태(결제·취소·만료)가 바로 보여야 하므로 매 요청 새로 읽는다.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'pay' });
  return {
    title: `${t('metaTitle')} | Broken Egg`,
    robots: { index: false, follow: false },
    // 공유 미리보기에 토큰 URL 이 정식 주소로 퍼지지 않게 한다.
    alternates: { canonical: null },
    openGraph: null,
  };
}

export default async function Pay({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; token: string }>;
  searchParams: Promise<{ paymentId?: string | string[]; code?: string | string[]; message?: string | string[] }>;
}) {
  const { locale, token } = await params;
  setRequestLocale(locale);

  // 모바일 결제는 PG 페이지에 갔다가 `?paymentId=…(&code=…&message=…)` 를 붙여 이 주소로 돌아온다.
  // 쿼리의 성공·실패는 믿지 않고, 이 토큰의 결제가 맞을 때만 포트원에서 다시 조회해 반영한다.
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const paymentId = one(sp.paymentId);
  let initialFailure: string | null = null;
  if (paymentId && (await paymentBelongsToToken(token, paymentId))) {
    const synced = await syncPaymentFromPortOne(paymentId, 'redirect');
    const failed = one(sp.code) !== undefined || (synced.ok && synced.paymentStatus === 'failed');
    if (failed && !(synced.ok && synced.paymentStatus === 'paid')) {
      initialFailure = (one(sp.message) ?? '').slice(0, 200);
    }
  }

  const lookup = await getCheckoutByToken(token);
  return <PayPage token={token} lookup={lookup} initialFailure={initialFailure} />;
}
