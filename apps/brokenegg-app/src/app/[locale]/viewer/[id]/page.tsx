import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { GodotViewer } from '@/widgets/godot-viewer';

/**
 * (선택) id → 폴더 별칭. 키 규약이 `<id>/<file>` 라 보통 id 가 곧 폴더다.
 * 폴더명이 id 와 다른 예외만 여기에 둔다. 없으면 id 를 그대로 폴더로 쓴다.
 */
const ASSET_FOLDER_ALIASES: Record<string, string> = {};

/**
 * 에셋 베이스 결정:
 * - `NEXT_PUBLIC_GODOT_CDN_BASE` 설정 시 → 그 R2 Cloudflare Worker(cross-origin)에서 서빙(프로덕션).
 *   클라이언트가 R2/Worker 에서 직접 받아 egress($0) 유지.
 * - 미설정(로컬 dev) 시 → 같은 오리진 라우트 핸들러 `/godot/<folder>` 사용.
 * 단일 출처: brokenegg-doc/wiki/핵심 기술 - 3D 웹뷰어 배포 아키텍처.md
 */
const CDN_BASE = process.env.NEXT_PUBLIC_GODOT_CDN_BASE?.replace(/\/$/, '');

/**
 * 고객 납품용 QR 뷰어는 검색에 노출하지 않는다(링크를 받은 사람만 보는 URL).
 * robots.txt 로 막지 않는 이유: 크롤링을 막으면 이 noindex 를 읽지 못해
 * 외부에 링크된 URL 이 내용 없이 색인될 수 있다.
 */
export const metadata = {
  robots: { index: false, follow: false },
  // 레이아웃의 홈 canonical 을 물려받지 않게 한다(noindex 와 신호가 충돌).
  alternates: { canonical: null },
};

// 매 요청마다 에셋 존재를 확인 → 어드민 업로드만으로 새 id 가 즉시 동작(재배포 불필요).
export const dynamic = 'force-dynamic';

/**
 * R2/CDN 에 모델이 존재하는지 HEAD 로 확인.
 * viewer.js 는 `_shared/` 폴백 때문에 모든 id 에서 200 이 뜨므로,
 * 반드시 **모델별** 파일인 viewer_function.js 로 판정한다.
 */
async function assetExists(base: string): Promise<boolean> {
  try {
    const res = await fetch(`${base}/viewer_function.js`, { method: 'HEAD', cache: 'no-store' });
    return res.ok;
  } catch {
    return false;
  }
}

export default async function ViewerPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);

  // 키 규약상 폴더 = id (별칭이 있으면 그걸로).
  const folder = ASSET_FOLDER_ALIASES[id] ?? id;
  const base = CDN_BASE ? `${CDN_BASE}/${folder}` : `/godot/${folder}`;

  // 프로덕션(R2/CDN): 실제 에셋 존재 확인 → 없으면 404.
  // 업로드된 id 면 R2 에 viewer.js 가 있어 그대로 통과 → 코드 수정/배포 없이 동적 대응.
  if (CDN_BASE && !(await assetExists(base))) {
    notFound();
  }

  return <GodotViewer base={base} />;
}
