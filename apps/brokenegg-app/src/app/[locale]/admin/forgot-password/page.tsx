import { ForgotPasswordForm } from '@/features/admin-auth';
import styles from '../admin-entry.module.css';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: '비밀번호 재설정 · Broken Egg Admin',
  robots: { index: false, follow: false },
  // 레이아웃의 홈 canonical 을 물려받지 않게 한다(noindex 와 신호가 충돌).
  alternates: { canonical: null },
};

export default async function AdminForgotPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { locale } = await params;
  const { error } = await searchParams;

  return (
    <main className={styles.screen}>
      <ForgotPasswordForm locale={locale} linkError={error === 'link'} />
    </main>
  );
}
