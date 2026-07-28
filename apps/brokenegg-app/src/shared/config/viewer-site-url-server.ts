import 'server-only';
import { headers } from 'next/headers';
import { getViewerSiteUrl } from './viewer-site-url';

/**
 * 서버 컴포넌트용: 요청 Host 를 반영해 로컬/프리뷰 포트를 맞춘다.
 * NEXT_PUBLIC_SITE_URL 이 있으면 그게 이긴다.
 */
export async function getViewerSiteUrlFromRequest(): Promise<string> {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  const proto =
    h.get('x-forwarded-proto') ??
    (host?.startsWith('localhost') || host?.startsWith('127.0.0.1') ? 'http' : 'https');
  const requestOrigin = host ? `${proto}://${host}` : undefined;
  return getViewerSiteUrl(requestOrigin);
}
