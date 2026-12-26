import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { LEGAL_EFFECTIVE_DATE } from '@/shared/config/legal';
import { buildMetadata } from '@/shared/seo';
import { LegalPage, termsDocument } from '@/views/legal';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return {
    ...(await buildMetadata(locale, 'terms', '/terms')),
    // 확정 전 초안은 색인하지 않는다.
    ...(LEGAL_EFFECTIVE_DATE ? {} : { robots: { index: false, follow: true } }),
  };
}

export default async function Terms({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <LegalPage tag="Terms" documents={termsDocument} />;
}
