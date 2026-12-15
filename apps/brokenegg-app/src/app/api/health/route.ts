/**
 * Supabase 활동 유지(keepalive) 헬스체크 엔드포인트.
 * Vercel Cron(vercel.json)이 매일 오전(KST 09:00) 호출해 keepalive 테이블에 실제 쓰기를
 * 발생시킨다 — 무료 티어는 7일 무활동 시 프로젝트가 일시정지되므로 DB 활동을 남겨 방지한다.
 * (단순 HTTP 핑이 아니라 DB 쓰기여야 활동으로 확실히 집계된다.)
 *
 * keepalive 테이블은 RLS on + 정책 없음 → anon 접근 불가, service role만 갱신 가능.
 *
 * 필요 환경변수
 * - NEXT_PUBLIC_SUPABASE_URL   : Supabase 프로젝트 URL
 * - SUPABASE_SERVICE_ROLE_KEY  : service role 키(서버 전용, RLS 우회)
 * - CRON_SECRET                : (선택) 설정 시 Vercel Cron 외 호출 차단.
 *                               Vercel이 cron 요청에 Authorization: Bearer <CRON_SECRET>를 자동 첨부.
 */
const UPSTREAM_TIMEOUT_MS = 10_000;

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return Response.json({ ok: false, error: 'supabase env missing' }, { status: 500 });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(`${url}/rest/v1/keepalive?id=eq.1`, {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({ pinged_at: new Date().toISOString() }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return Response.json({ ok: false, error: `supabase ${res.status}` }, { status: 502 });
    }
    const [row] = (await res.json()) as { pinged_at: string }[];
    return Response.json({ ok: true, pingedAt: row?.pinged_at ?? null });
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === 'AbortError';
    return Response.json({ ok: false, error: timedOut ? 'timeout' : 'fetch failed' }, { status: 502 });
  } finally {
    clearTimeout(timer);
  }
}
