import { CreditCard, LayoutDashboard, Library, Upload, type LucideIcon } from 'lucide-react';
import {
  buildViewerUrl,
  getViewerSiteUrl,
  resolveViewerSiteBase,
  PROD_VIEWER_SITE_URL,
  LOCAL_VIEWER_SITE_URL,
} from './viewer-site-url';

export {
  buildViewerUrl,
  getViewerSiteUrl,
  resolveViewerSiteBase,
  PROD_VIEWER_SITE_URL,
  LOCAL_VIEWER_SITE_URL,
};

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
  { label: '스토어 목록', segment: 'models', icon: Library },
  {
    label: '업로드',
    segment: 'upload',
    icon: Upload,
    children: [
      { label: '공통 (뷰어 엔진)', segment: 'upload/shared' },
      { label: '개별 (모델)', segment: 'upload' },
    ],
  },
  {
    label: '결제',
    segment: 'payments',
    icon: CreditCard,
    children: [
      { label: '결제 요청 목록', segment: 'payments' },
      { label: '새 결제 요청', segment: 'payments/new' },
    ],
  },
];

export function adminHref(locale: string, segment: string): string {
  const base = `/${locale}/admin/dashboard`;
  return segment ? `${base}/${segment}` : base;
}

/**
 * 모듈 로드 시점 스냅샷. 페이지에서는 getViewerSiteUrl(requestOrigin) 권장.
 * 로컬 unset → localhost (더 이상 prod 고정 아님).
 */
export const VIEWER_SITE_URL = getViewerSiteUrl();
