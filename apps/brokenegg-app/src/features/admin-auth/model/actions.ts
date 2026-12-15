'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { createSupabaseServer, hasSupabaseEnv } from '@/shared/api/supabase-server';
import { routing } from '@/i18n/routing';
import {
  hasErrors,
  validateEmail,
  validateNewPassword,
  type NewPasswordErrors,
} from './password-rules';

export interface LoginState {
  error?: string;
}

const ENV_MISSING_MESSAGE =
  'Supabase 환경변수가 설정되지 않았습니다. NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY 를 설정하세요.';

function readLocale(formData: FormData): string {
  const locale = String(formData.get('locale') ?? '');
  return (routing.locales as readonly string[]).includes(locale) ? locale : routing.defaultLocale;
}

/** Supabase Auth(이메일/비밀번호) 로그인. 사용자는 Supabase 대시보드 Auth > Users 에서 생성. */
export async function loginAction(
  _prev: LoginState,
  formData: FormData
): Promise<LoginState> {
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const locale = readLocale(formData);

  if (!email || !password) {
    return { error: '이메일과 비밀번호를 입력하세요.' };
  }
  if (!hasSupabaseEnv()) {
    return { error: ENV_MISSING_MESSAGE };
  }

  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    const msg =
      error.message === 'Invalid login credentials'
        ? '이메일 또는 비밀번호가 올바르지 않습니다.'
        : error.message;
    return { error: msg };
  }

  redirect(`/${locale}/admin/dashboard`);
}

export async function logoutAction(formData: FormData): Promise<void> {
  const locale = readLocale(formData);
  if (hasSupabaseEnv()) {
    const supabase = await createSupabaseServer();
    await supabase.auth.signOut();
  }
  redirect(`/${locale}/admin`);
}

// ─────────────────────────────────────────────────────────────
// 비밀번호 재설정
//   1) requestPasswordResetAction — 재설정 메일 발송 (/admin/forgot-password)
//   2) 메일 링크 → /[locale]/admin/auth/confirm (route.ts) 가 token_hash 를 세션으로 바꿈
//   3) updatePasswordAction — 새 비밀번호 저장 (/admin/reset-password)
// ─────────────────────────────────────────────────────────────

export interface ResetRequestState {
  error?: string;
  /** 발송 요청을 받았음. 등록 여부는 드러내지 않는다. */
  sent?: boolean;
}

/** 이 요청이 들어온 사이트 주소(로컬·미리보기·운영 각각). 메일 링크가 같은 곳으로 돌아오게 한다. */
async function requestOrigin(): Promise<string> {
  const h = await headers();
  const origin = h.get('origin');
  if (origin) return origin;
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export async function requestPasswordResetAction(
  _prev: ResetRequestState,
  formData: FormData
): Promise<ResetRequestState> {
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const locale = readLocale(formData);

  const emailError = validateEmail(email);
  if (emailError) return { error: emailError };
  if (!hasSupabaseEnv()) return { error: ENV_MISSING_MESSAGE };

  // 메일 링크가 "요청이 들어온 환경"(로컬·Vercel Preview·운영)의 confirm 라우트로 돌아오게 한다.
  // 쿼리는 붙이지 않는다 — confirm 라우트가 recovery 를 새 비밀번호 화면으로 보낸다.
  //  - 지금(기본 메일 템플릿): Supabase /verify 를 거쳐 `<redirectTo>?code=…` 로 온다(PKCE, 요청한 같은 브라우저만).
  //  - 커스텀 SMTP 후 템플릿을 `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery` 로 바꾸면
  //    어느 브라우저에서도 된다(무료 요금제 + 기본 메일 발송은 템플릿 수정이 막혀 있다).
  // 이 주소가 Supabase Redirect URLs 허용 목록에 없으면 Supabase 가 Site URL 로 바꿔 넣으니 목록을 환경별로 유지한다.
  const origin = await requestOrigin();
  const redirectTo = `${origin}/${locale}/admin/auth/confirm`;

  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });

  if (error) {
    if (error.code === 'over_email_send_rate_limit' || error.status === 429) {
      return { error: '요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요.' };
    }
    // 그 밖의 실패는 서버 로그에만 남기고, 화면에는 등록 여부를 드러내지 않는 같은 안내를 보인다.
    console.error('[admin-auth] resetPasswordForEmail failed', error.code ?? error.message);
  }
  return { sent: true };
}

export interface UpdatePasswordState {
  error?: string;
  fieldErrors?: NewPasswordErrors;
}

export async function updatePasswordAction(
  _prev: UpdatePasswordState,
  formData: FormData
): Promise<UpdatePasswordState> {
  const password = String(formData.get('password') ?? '');
  const confirm = String(formData.get('confirm') ?? '');
  const locale = readLocale(formData);

  const fieldErrors = validateNewPassword(password, confirm);
  if (hasErrors(fieldErrors)) return { fieldErrors };
  if (!hasSupabaseEnv()) return { error: ENV_MISSING_MESSAGE };

  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: '재설정 링크가 만료되었습니다. 재설정 메일을 다시 받아 주세요.' };
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    switch (error.code) {
      case 'same_password':
        return { fieldErrors: { password: '이전과 다른 비밀번호를 입력해 주세요.' } };
      case 'weak_password':
        return { fieldErrors: { password: '더 강한 비밀번호를 입력해 주세요.' } };
      case 'reauthentication_needed':
        return { error: '보안 확인이 필요합니다. 재설정 메일을 다시 받아 주세요.' };
      default:
        return { error: `비밀번호를 바꾸지 못했습니다. (${error.message})` };
    }
  }

  // 다른 기기·브라우저에 남은 세션은 끊는다(비밀번호가 새어 재설정한 경우 대비).
  await supabase.auth.signOut({ scope: 'others' });

  redirect(`/${locale}/admin/dashboard`);
}
