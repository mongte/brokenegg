import { redirect } from 'next/navigation';
import { ResetPasswordForm } from '@/features/admin-auth';
import { getAdminUser } from '@/features/admin-auth/model/session';
import styles from '../admin-entry.module.css';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: '새 비밀번호 설정 · Broken Egg Admin',
  robots: { index: false, follow: false },
  // 레이아웃의 홈 canonical 을 물려받지 않게 한다(noindex 와 신호가 충돌).
  alternates: { canonical: null },
};

/**
 * 재설정 메일 링크 → /admin/auth/confirm 이 세션을 만든 뒤 여기로 온다.
 * 세션이 없으면(링크 없이 직접 들어옴·만료) 재설정 요청 화면으로 보낸다.
 */
export default async function AdminResetPasswordPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const user = await getAdminUser();
  if (!user) redirect(`/${locale}/admin/forgot-password?error=link`);

  return (
    <main className={styles.screen}>
      <ResetPasswordForm locale={locale} email={user.email} />
    </main>
  );
}
