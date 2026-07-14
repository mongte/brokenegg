import 'server-only';
import type { User } from '@supabase/supabase-js';
import { createSupabaseServer, hasSupabaseEnv } from '@/shared/api/supabase-server';

/**
 * 현재 요청의 Supabase Auth 사용자. 로그인 안 됐거나 환경 미설정이면 null.
 * 어드민 페이지/레이아웃의 접근 가드에서 사용.
 */
export async function getAdminUser(): Promise<User | null> {
  if (!hasSupabaseEnv()) return null;
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}
