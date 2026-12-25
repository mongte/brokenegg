import { redirect } from 'next/navigation';
import { AdminSidebar } from '@/widgets/admin-sidebar';
import { getAdminUser } from '@/features/admin-auth/model/session';
import styles from './admin-shell.module.css';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Admin · Broken Egg',
  robots: { index: false, follow: false },
  // 레이아웃의 홈 canonical 을 물려받지 않게 한다(noindex 와 신호가 충돌).
  alternates: { canonical: null },
};

export default async function AdminDashboardLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const user = await getAdminUser();
  if (!user) redirect(`/${locale}/admin`);

  return (
    <div className={styles.shell}>
      <AdminSidebar locale={locale} username={user.email ?? '관리자'} />
      <main className={styles.content}>{children}</main>
    </div>
  );
}
