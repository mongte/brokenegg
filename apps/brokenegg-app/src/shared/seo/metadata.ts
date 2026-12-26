import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { siteConfig } from '@/shared/config/site';

/** 운영 도메인(canonical·OG 절대 URL 기준). 배포 도메인이 다르면 NEXT_PUBLIC_SITE_URL로 덮어쓴다. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.brokenegg.co.kr').replace(
  /\/$/,
  '',
);
export const SITE_NAME = 'Broken Egg';
export const OG_IMAGE = '/og.png';
/** 이전 홈페이지에서 발급받은 네이버 서치어드바이저 사이트 인증코드(재사용). */
export const NAVER_SITE_VERIFICATION = '43f621b651200f20111fe3fa0bceac86f7b7652d';

/** meta.json의 페이지별 키. ''(빈 문자열)이면 홈(meta.title/description). */
export type MetaKey = '' | 'cases' | 'about' | 'privacy' | 'terms';

const OG_LOCALE: Record<string, string> = { ko: 'ko_KR', en: 'en_US' };

/**
 * 페이지별 메타데이터 생성 — 제목·설명·canonical·hreflang(ko/en/x-default)·OpenGraph·Twitter.
 * @param path 로케일 뒤 경로 (예: '' | '/about' | '/cases')
 */
export async function buildMetadata(
  locale: string,
  metaKey: MetaKey,
  path: string,
): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'meta' });
  const title = metaKey ? t(`${metaKey}.title`) : t('title');
  const description = metaKey ? t(`${metaKey}.description`) : t('description');
  const canonical = `${SITE_URL}/${locale}${path}`;

  // 검색 키워드: 공통(base) + 페이지별. 중복 제거.
  const baseKeywords = (t.raw('keywords') as string[] | undefined) ?? [];
  const pageKeywords = metaKey
    ? ((t.raw(`${metaKey}.keywords`) as string[] | undefined) ?? [])
    : [];
  const keywords = Array.from(new Set([...baseKeywords, ...pageKeywords]));

  const languages: Record<string, string> = {};
  for (const loc of routing.locales) languages[loc] = `${SITE_URL}/${loc}${path}`;
  languages['x-default'] = `${SITE_URL}/${routing.defaultLocale}${path}`;

  return {
    title,
    description,
    keywords,
    alternates: { canonical, languages },
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      title,
      description,
      url: canonical,
      locale: OG_LOCALE[locale] ?? locale,
      images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: SITE_NAME }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [OG_IMAGE],
    },
  };
}

/**
 * 사이트 공통 구조화 데이터(JSON-LD) — 조직(Organization) + 사이트(WebSite).
 * 한글 상호로 검색해도 같은 회사로 인식되도록 alternateName 을 넣는다.
 * 연락처·사업자번호는 푸터에 공개된 값과 같은 출처(siteConfig)를 쓴다.
 */
export async function siteJsonLd(locale: string) {
  const t = await getTranslations({ locale, namespace: 'meta' });
  const organizationId = `${SITE_URL}/#organization`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': organizationId,
        name: SITE_NAME,
        alternateName: ['브로큰에그', 'Broken Egg Inc.'],
        legalName: '주식회사 브로큰에그',
        url: SITE_URL,
        logo: `${SITE_URL}${OG_IMAGE}`,
        description: t('description'),
        foundingDate: '2023-07-20',
        founder: { '@type': 'Person', name: '이상문' },
        taxID: siteConfig.contact.businessNumber,
        email: siteConfig.contact.email,
        telephone: siteConfig.contact.phone.replace(/^0/, '+82-'),
        address: {
          '@type': 'PostalAddress',
          addressCountry: 'KR',
          postalCode: '15455',
          addressRegion: '경기도',
          addressLocality: '안산시 단원구',
          streetAddress: '원포공원1로 59, A동 5층 초지캠프 16호',
        },
        knowsAbout: (t.raw('keywords') as string[]).filter(
          (keyword) => keyword !== SITE_NAME && keyword !== '브로큰에그',
        ),
      },
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        url: SITE_URL,
        name: SITE_NAME,
        alternateName: '브로큰에그',
        inLanguage: [...routing.locales],
        publisher: { '@id': organizationId },
      },
    ],
  };
}
