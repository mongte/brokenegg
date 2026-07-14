import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

/** Supabase 환경변수가 설정돼 있는지. */
export function hasSupabaseEnv(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

/**
 * 서버용 Supabase 클라이언트 (cookie-aware).
 * 서버 컴포넌트/서버 액션/라우트 핸들러에서 사용. 세션 쿠키를 읽고(가능하면) 쓴다.
 */
export async function createSupabaseServer() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // 서버 컴포넌트 렌더 중에는 쿠키를 못 쓴다 → 미들웨어(updateSession)가 갱신 담당.
          }
        },
      },
    }
  );
}
