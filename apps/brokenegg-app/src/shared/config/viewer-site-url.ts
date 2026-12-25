/**
 * 어드민 QR/뷰어 링크용 사이트 베이스 URL — 환경별로 다르게.
 * SEO canonical 과 분리: 로컬에서 unset 일 때 prod 로 폴백하지 않는다.
 */

export const PROD_VIEWER_SITE_URL = 'https://www.brokenegg.co.kr';
export const LOCAL_VIEWER_SITE_URL = 'http://localhost:3000';

export interface ViewerSiteBaseEnv {
  /** 명시 설정 시 항상 최우선 (로컬/dev/prod 각각 Vercel·.env 에 맞게). */
  NEXT_PUBLIC_SITE_URL?: string | null;
  /** Vercel: production | preview | development */
  VERCEL_ENV?: string | null;
  /** Vercel 배포 호스트 (프로토콜 없이, 예: my-app-xxx.vercel.app) */
  VERCEL_URL?: string | null;
  NODE_ENV?: string | null;
  /**
   * 요청/브라우저 오리진 (예: http://localhost:3000, https://preview.vercel.app).
   * 명시 SITE_URL 이 없을 때 로컬·미리보기 탭과 링크를 맞춘다.
   */
  requestOrigin?: string | null;
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/$/, '');
}

function normalizeHostUrl(hostOrUrl: string): string {
  const trimmed = hostOrUrl.trim().replace(/\/$/, '');
  if (/^https?:\/\//i.test(trimmed)) return stripTrailingSlash(trimmed);
  return `https://${trimmed}`;
}

/**
 * 환경 신호 → 뷰어/QR 베이스 URL.
 * 우선순위:
 * 1. NEXT_PUBLIC_SITE_URL (있으면 무조건)
 * 2. requestOrigin (브라우저 origin / 요청 Host)
 * 3. Vercel production → prod 도메인
 * 4. Vercel preview/development → https://VERCEL_URL
 * 5. NODE_ENV !== production → localhost
 * 6. 그 외 → prod 도메인
 */
export function resolveViewerSiteBase(env: ViewerSiteBaseEnv = {}): string {
  const explicit = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return stripTrailingSlash(explicit);

  const origin = env.requestOrigin?.trim();
  if (origin) return stripTrailingSlash(origin);

  const vercelEnv = env.VERCEL_ENV?.trim();
  if (vercelEnv === 'production') {
    return PROD_VIEWER_SITE_URL;
  }
  if (
    (vercelEnv === 'preview' || vercelEnv === 'development') &&
    env.VERCEL_URL?.trim()
  ) {
    return normalizeHostUrl(env.VERCEL_URL);
  }

  // 로컬 next dev 등: unset 을 prod 로 쓰지 않음
  if (env.NODE_ENV !== 'production') {
    return LOCAL_VIEWER_SITE_URL;
  }

  return PROD_VIEWER_SITE_URL;
}

/** process.env 스냅샷으로 서버/클라이언트 공용 해석 (requestOrigin 선택). */
export function getViewerSiteUrl(requestOrigin?: string | null): string {
  return resolveViewerSiteBase({
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_URL: process.env.VERCEL_URL,
    NODE_ENV: process.env.NODE_ENV,
    requestOrigin,
  });
}

/** /<locale>/viewer/<id> — 베이스만 환경별로 바뀌고 경로 규약은 고정. */
export function buildViewerUrl(base: string, locale: string, id: string): string {
  return `${stripTrailingSlash(base)}/${locale}/viewer/${id}`;
}
