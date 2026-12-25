import 'server-only';
import { cache } from 'react';
import type { User } from '@supabase/supabase-js';
import { createSupabaseServer, hasSupabaseEnv } from '@/shared/api/supabase-server';

/**
 * 현재 요청의 Supabase Auth 사용자. 로그인 안 됐거나 환경 미설정이면 null.
 * 어드민 페이지/레이아웃의 접근 가드에서 사용.
 * Supabase 에 물어 확인하므로 왕복이 있다. 한 번의 렌더 안에서는 레이아웃·페이지·조회가 결과를 함께 쓴다(cache).
 */
export const getAdminUser = cache(async (): Promise<User | null> => {
  if (!hasSupabaseEnv()) return null;
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});
