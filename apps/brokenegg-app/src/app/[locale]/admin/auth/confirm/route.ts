import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { createSupabaseServer, hasSupabaseEnv } from '@/shared/api/supabase-server';
import { routing } from '@/i18n/routing';

/**
 * Supabase Auth 메일 링크(비밀번호 재설정 등)의 착지점.
 * 링크의 토큰을 세션 쿠키로 바꾼 뒤 next(어드민 경로만 허용)로 보낸다.
 *
 * 두 형태를 모두 받는다.
 * redirectTo 는 요청이 들어온 환경의 `origin/{locale}/admin/auth/confirm` 이라 로컬·Vercel Preview·운영이
 * 각자 자기 주소로 돌아온다(Supabase Redirect URLs 허용 목록에 환경별 주소가 있어야 한다).
 * - ?code=…                       — 지금 쓰는 형태. 기본 메일 템플릿 → Supabase /verify → 여기(PKCE).
 *                                    재설정을 요청한 같은 브라우저에서만 된다.
 * - ?token_hash=…&type=recovery  — 커스텀 SMTP 를 붙이고 템플릿을
 *     `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery` 로 바꾸면 이 형태. 어느 브라우저에서도 된다.
 */
const OTP_TYPES: readonly EmailOtpType[] = ['recovery', 'invite', 'magiclink', 'email', 'email_change', 'signup'];

/** type 별 기본 도착지. recovery 면 새 비밀번호 화면. */
function defaultNext(locale: string, type: string | null): string {
  return type === 'recovery' || type === null
    ? `/${locale}/admin/reset-password`
    : `/${locale}/admin/dashboard`;
}

/** 열린 리다이렉트 방지: 이 사이트의 /{locale}/admin 아래 경로만 허용. */
function safeNext(raw: string | null, locale: string, type: string | null): string {
  if (raw && raw.startsWith(`/${locale}/admin`) && !raw.startsWith('//') && !raw.includes('\\')) {
    return raw;
  }
  return defaultNext(locale, type);
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ locale: string }> }
) {
  const { locale: rawLocale } = await params;
  const locale = (routing.locales as readonly string[]).includes(rawLocale)
    ? rawLocale
    : routing.defaultLocale;

  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get('token_hash');
  const typeParam = searchParams.get('type');
  const code = searchParams.get('code');
  const next = safeNext(searchParams.get('next'), locale, typeParam);

  if (hasSupabaseEnv()) {
    const supabase = await createSupabaseServer();

    if (tokenHash && typeParam && (OTP_TYPES as readonly string[]).includes(typeParam)) {
      const { error } = await supabase.auth.verifyOtp({
        type: typeParam as EmailOtpType,
        token_hash: tokenHash,
      });
      if (!error) return NextResponse.redirect(new URL(next, request.url));
      console.error('[admin-auth] verifyOtp failed', error.code ?? error.message);
    } else if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) return NextResponse.redirect(new URL(next, request.url));
      console.error('[admin-auth] exchangeCodeForSession failed', error.code ?? error.message);
    }
  }

  // 만료·재사용·다른 브라우저(PKCE) 등 → 재설정 요청 화면에서 안내.
  return NextResponse.redirect(new URL(`/${locale}/admin/forgot-password?error=link`, request.url));
}
