'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { adminNav, adminHref } from '@/shared/config/admin';
import { logoutAction } from '@/features/admin-auth';
import styles from './admin-sidebar.module.css';

interface AdminSidebarProps {
  locale: string;
  username: string;
}

export function AdminSidebar({ locale, username }: AdminSidebarProps) {
  const pathname = usePathname();

  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <span className={styles.dot} aria-hidden />
        <span className={styles.brandText}>Broken Egg</span>
        <span className={styles.brandTag}>ADMIN</span>
      </div>

      <nav className={styles.nav}>
        {adminNav.map((item) => {
          const Icon = item.icon;

          if (item.children) {
            // 하위 메뉴 그룹: 형제 중 가장 긴 prefix 매칭 하나만 활성 (upload 가 upload/shared 를 삼키지 않게)
            const childHrefs = item.children.map((c) => adminHref(locale, c.segment));
            const activeHref = childHrefs
              .filter((h) => pathname === h || pathname.startsWith(`${h}/`))
              .sort((a, b) => b.length - a.length)[0];
            return (
              <div key={item.segment} className={styles.group}>
                <span className={styles.groupLabel}>
                  <Icon size={17} />
                  <span>{item.label}</span>
                </span>
                <div className={styles.subNav}>
                  {item.children.map((child, i) => {
                    const href = childHrefs[i];
                    const active = href === activeHref;
                    return (
                      <Link
                        key={child.segment}
                        href={href}
                        className={`${styles.subLink} ${active ? styles.linkActive : ''}`}
                      >
                        <span>{child.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          }

          const href = adminHref(locale, item.segment);
          // 정확 매칭(대시보드) + 하위 경로 매칭
          const active = item.segment
            ? pathname.startsWith(href)
            : pathname === href;
          return (
            <Link
              key={item.segment || 'root'}
              href={href}
              className={`${styles.link} ${active ? styles.linkActive : ''}`}
            >
              <Icon size={17} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className={styles.footer}>
        <div className={styles.user}>
          <span className={styles.avatar} aria-hidden>
            {username.slice(0, 1).toUpperCase()}
          </span>
          <span className={styles.userName}>{username}</span>
        </div>
        <form action={logoutAction}>
          <input type="hidden" name="locale" value={locale} />
          <button type="submit" className={styles.logout}>
            <LogOut size={15} />
            <span>로그아웃</span>
          </button>
        </form>
      </div>
    </aside>
  );
}
