import createMiddleware from 'next-intl/middleware';
import { type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { routing } from './i18n/routing';

const intlMiddleware = createMiddleware(routing);

/**
 * next-intl 로케일 처리 + (어드민 경로에 한해) Supabase 세션 갱신.
 * Supabase 토큰 refresh 결과를 next-intl 응답 쿠키에 얹는다.
 */
export default async function proxy(request: NextRequest) {
  const response = intlMiddleware(request);

  const { pathname } = request.nextUrl;
  const isAdmin = /^\/(ko|en)\/admin(\/|$)/.test(pathname);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (isAdmin && url && key) {
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    });
    // 만료된 토큰만 refresh → response 쿠키 갱신. 권한 판단은 하지 않는다(서버 검증은 getAdminUser).
    // getUser() 는 이동·프리패치마다 Supabase 를 왕복해 화면이 느려지므로 여기서는 쓰지 않는다.
    await supabase.auth.getSession();
  }

  return response;
}

export const config = {
  // api·내부 경로·정적 파일(.확장자 포함)은 제외하고 모든 경로에 로케일 적용
  matcher: ['/((?!api|_next|_vercel|.*\\..*).*)'],
};
