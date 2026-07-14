'use server';

import { redirect } from 'next/navigation';
import { createSupabaseServer, hasSupabaseEnv } from '@/shared/api/supabase-server';

export interface LoginState {
  error?: string;
}

/** Supabase Auth(이메일/비밀번호) 로그인. 사용자는 Supabase 대시보드 Auth > Users 에서 생성. */
export async function loginAction(
  _prev: LoginState,
  formData: FormData
): Promise<LoginState> {
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const locale = String(formData.get('locale') ?? 'ko');

  if (!email || !password) {
    return { error: '이메일과 비밀번호를 입력하세요.' };
  }
  if (!hasSupabaseEnv()) {
    return {
      error:
        'Supabase 환경변수가 설정되지 않았습니다. NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY 를 설정하세요.',
    };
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
  const locale = String(formData.get('locale') ?? 'ko');
  if (hasSupabaseEnv()) {
    const supabase = await createSupabaseServer();
    await supabase.auth.signOut();
  }
  redirect(`/${locale}/admin`);
}
