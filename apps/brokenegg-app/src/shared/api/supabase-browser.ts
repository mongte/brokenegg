import { createBrowserClient } from '@supabase/ssr';

/** 브라우저용 Supabase 클라이언트 (cookie-aware). 클라이언트 컴포넌트에서 사용. */
export function createSupabaseBrowser() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
