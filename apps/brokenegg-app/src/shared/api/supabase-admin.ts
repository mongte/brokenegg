import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

/**
 * service role Supabase 클라이언트 (서버 전용, RLS 우회).
 *
 * 결제 테이블은 RLS on + 정책 없음 + anon/authenticated 권한 회수라 브라우저 세션으로는 못 읽는다.
 * 그래서 서버(Server Action·Route Handler)에서만 이 클라이언트로 접근하고,
 * **권한 확인은 호출하는 쪽이 반드시 먼저 한다.** 이 클라이언트 자체는 권한을 보지 않는다.
 *   - 관리자 화면: getAdminUser
 *   - 고객 결제 페이지: 결제 링크 토큰과 정확히 일치하는 행 하나만, 보여 줄 필드만 읽는다
 *     (features/checkout/model/get-checkout.ts)
 *
 * 타입: `supabase gen types typescript --linked --schema public > src/shared/api/database.types.ts`
 */
export type AdminSupabase = SupabaseClient<Database>;

export function hasSupabaseAdminEnv(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

let cached: AdminSupabase | null = null;

export function createSupabaseAdmin(): AdminSupabase {
  if (cached) return cached;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Supabase admin env missing (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)');
  }
  cached = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return cached;
}
