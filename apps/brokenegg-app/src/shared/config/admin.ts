import { LayoutDashboard, Upload, type LucideIcon } from 'lucide-react';

/** 어드민 좌측 사이드바 메뉴. href 는 런타임에 locale 을 끼워 만든다. */
export interface AdminNavChild {
  label: string;
  /** dashboard 레이아웃 기준 하위 경로 (예: 'upload', 'upload/shared'). */
  segment: string;
}

export interface AdminNavItem {
  label: string;
  /** dashboard 레이아웃 기준 하위 경로 (예: '', 'upload'). */
  segment: string;
  icon: LucideIcon;
  /** 있으면 이 항목은 링크가 아니라 그룹 라벨이 되고, 하위 링크들이 렌더된다. */
  children?: AdminNavChild[];
}

export const adminNav: AdminNavItem[] = [
  { label: '대시보드', segment: '', icon: LayoutDashboard },
  {
    label: '업로드',
    segment: 'upload',
    icon: Upload,
    children: [
      { label: '공통 (뷰어 엔진)', segment: 'upload/shared' },
      { label: '개별 (모델)', segment: 'upload' },
    ],
  },
];

export function adminHref(locale: string, segment: string): string {
  const base = `/${locale}/admin/dashboard`;
  return segment ? `${base}/${segment}` : base;
}

/**
 * QR 이 가리킬 뷰어 URL 의 베이스.
 * 서버: NEXT_PUBLIC_SITE_URL → 폴백 prod 도메인. 클라이언트는 window.origin 우선.
 */
export const VIEWER_SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? 'https://brokenegg.co.kr'
).replace(/\/$/, '');

/** /<locale>/viewer/<id> 형식의 공개 뷰어 URL 을 만든다. */
export function buildViewerUrl(base: string, locale: string, id: string): string {
  return `${base.replace(/\/$/, '')}/${locale}/viewer/${id}`;
}
