import { redirect } from 'next/navigation';
import { AdminLoginForm } from '@/features/admin-auth';
import { getAdminUser } from '@/features/admin-auth/model/session';
import styles from './admin-entry.module.css';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Admin · Broken Egg',
  robots: { index: false, follow: false },
  // 레이아웃의 홈 canonical 을 물려받지 않게 한다(noindex 와 신호가 충돌).
  alternates: { canonical: null },
};

export default async function AdminLoginPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  // 이미 로그인돼 있으면 대시보드로.
  if (await getAdminUser()) {
    redirect(`/${locale}/admin/dashboard`);
  }

  return (
    <main className={styles.screen}>
      <AdminLoginForm locale={locale} />
    </main>
  );
}
