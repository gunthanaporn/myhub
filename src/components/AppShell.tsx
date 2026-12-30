'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ChevronDown,
  Download,
  ExternalLink,
  Grid2x2,
  Home,
  Landmark,
  LogOut,
  Settings,
  StickyNote,
} from 'lucide-react';
import type { HubAlertsBundle } from '@/lib/hub-alerts';
import {
  getLocalizedAppDescription,
  getPageTitle,
} from '@/lib/i18n/messages/common';
import type { Locale } from '@/lib/i18n/types';
import { trLocale } from '@/lib/i18n/types';
import type { HubApp } from '@/lib/registry';
import { AppIcon } from './AppIcon';
import { useLanguage } from './LanguageProvider';
import { LanguageSwitcher } from './LanguageSwitcher';
import { NotificationBell } from './NotificationBell';
import { PrivacyToggle } from './PrivacyToggle';
import { usePwa } from './PwaProvider';
import { ThemeToggle } from './ThemeToggle';

interface AppShellProps {
  mode: 'preview' | 'authenticated';
  userEmail: string | null;
  switcherApps: HubApp[];
  initialAlerts?: HubAlertsBundle;
  userId?: string | null;
  children: React.ReactNode;
}

function getSwitcherSubtitle(app: HubApp, locale: Locale): string {
  if (app.kind === 'internal') {
    const desc = getLocalizedAppDescription(app, locale).trim();
    return desc || trLocale(locale, 'แอปใน MyHub', 'Built-in MyHub app', 'MyHub 内置应用');
  }
  if (!app.url) {
    return trLocale(locale, 'ยังไม่ตั้งค่าลิงก์', 'URL not configured', '尚未配置链接');
  }
  try {
    return new URL(app.url).hostname.replace(/^www\./, '');
  } catch {
    return app.url;
  }
}

export function AppShell({
  mode,
  userEmail,
  switcherApps,
  initialAlerts,
  userId,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { locale, tr } = useLanguage();
  const { canInstall, promptInstall } = usePwa();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.title = getPageTitle(pathname, locale);
  }, [pathname, locale]);

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(event.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSwitcherOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await fetch('/api/auth/signout', { method: 'POST' });
      router.push('/login');
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  const navItems = [
    { href: '/', label: tr('หน้าหลัก', 'Home', '首页'), icon: Home },
    { href: '/apps/condo-loan', label: tr('ผ่อนคอนโด', 'CondoLoan', '房贷追踪'), icon: Landmark },
    { href: '/apps/notes', label: tr('โน้ตด่วน', 'Notes', '快捷笔记'), icon: StickyNote },
    { href: '/settings', label: tr('ตั้งค่า', 'Settings', '设置'), icon: Settings },
  ];

  const activeSwitcherApps = switcherApps.filter((a) => !a.isArchived);

  return (
    <div className="min-h-screen flex flex-col">
      <header
        className={`surface-glass print:hidden sticky top-0 z-30 border-b pt-[env(safe-area-inset-top)] transition-all duration-200 ${
          scrolled
            ? 'border-slate-200/90 shadow-[0_6px_24px_-12px_rgba(15,23,42,0.12)] dark:border-slate-800/90 dark:shadow-[0_10px_28px_-12px_rgba(0,0,0,0.6)]'
            : 'border-slate-200/65 dark:border-slate-800/65'
        }`}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:px-5 lg:px-6">
          <div className="flex shrink-0 items-center gap-2 lg:gap-3.5">
            <Link
              href="/"
              className="group flex items-center gap-2 shrink-0 whitespace-nowrap font-bold tracking-tight text-slate-900 dark:text-slate-100"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm transition-transform duration-200 ease-out group-hover:scale-105 group-active:scale-95 dark:bg-slate-100 dark:text-slate-950">
                <Grid2x2 className="h-4.5 w-4.5 transition-transform duration-300 group-hover:rotate-12" />
              </span>
              <span className="text-base sm:text-lg tracking-tight text-slate-900 dark:text-slate-50">
                MyHub
              </span>
            </Link>

            <nav className="hidden md:flex shrink-0 items-center gap-0.5 lg:gap-1 rounded-2xl border border-slate-200/60 bg-slate-100/60 p-1 dark:border-slate-800/70 dark:bg-slate-900/60">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === '/'
                    ? pathname === '/'
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`btn-interactive group inline-flex shrink-0 whitespace-nowrap items-center gap-1 lg:gap-1.5 rounded-xl px-2 lg:px-2.5 py-1.5 text-xs font-semibold ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/70 dark:bg-slate-800 dark:text-white dark:ring-slate-700/80'
                        : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                        active ? 'text-teal-600 dark:text-teal-400' : 'group-hover:scale-110'
                      }`}
                    />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1 lg:gap-1.5">
            {canInstall && (
              <button
                type="button"
                onClick={() => void promptInstall()}
                aria-label={tr('ติดตั้งแอป MyHub', 'Install MyHub app', '安装 MyHub 应用')}
                title={tr('ติดตั้งแอป MyHub', 'Install MyHub app', '安装 MyHub 应用')}
                className="btn-interactive inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
              </button>
            )}

            {/* App Switcher Dropdown */}
            <div ref={switcherRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setSwitcherOpen((prev) => !prev)}
                aria-expanded={switcherOpen}
                aria-label={tr('สลับเว็บแอป', 'Switch web app', '切换应用')}
                title={tr('สลับแอป', 'Apps', '应用')}
                className={`btn-interactive inline-flex h-9 w-9 shrink-0 whitespace-nowrap items-center justify-center gap-1.5 rounded-xl border px-0 text-xs font-semibold shadow-2xs lg:w-auto lg:px-2.5 ${
                  switcherOpen
                    ? 'border-slate-300 bg-slate-100 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100'
                    : 'border-slate-200/90 bg-white/85 text-slate-700 hover:border-slate-300 hover:text-slate-950 dark:border-slate-700/90 dark:bg-slate-900/85 dark:text-slate-200 dark:hover:border-slate-600'
                }`}
              >
                <Grid2x2 className="h-4 w-4 shrink-0" />
                <span className="hidden lg:inline">{tr('สลับแอป', 'Apps', '应用')}</span>
                <ChevronDown
                  className={`hidden h-3.5 w-3.5 shrink-0 opacity-60 transition-transform duration-200 lg:inline ${
                    switcherOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {switcherOpen && (
                <div className="animate-popover-enter surface-glass absolute right-0 mt-2 w-72 rounded-2xl border border-slate-200/90 p-2 shadow-2xl shadow-slate-900/15 dark:border-slate-800 dark:shadow-black/50">
                  <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400">
                    {tr(
                      `แอปของคุณ (${activeSwitcherApps.length})`,
                      `Your Apps (${activeSwitcherApps.length})`,
                      `我的应用 (${activeSwitcherApps.length})`
                    )}
                  </div>
                  <div className="space-y-1">
                    {activeSwitcherApps.map((app, idx) => {
                      const content = (
                        <div
                          className="stagger-item group flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition-colors duration-150 hover:bg-slate-100/90 dark:hover:bg-slate-800/80"
                          style={{ '--stagger-index': Math.min(idx, 6) } as React.CSSProperties}
                        >
                          <span
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white shadow-xs transition-transform duration-200 group-hover:scale-105"
                            style={{ backgroundColor: app.accentColor }}
                          >
                            <AppIcon icon={app.icon} className="h-4 w-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1 text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              <span>{app.name}</span>
                              {app.kind === 'external' && (
                                <ExternalLink className="h-3 w-3 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {getSwitcherSubtitle(app, locale)}
                            </div>
                          </div>
                        </div>
                      );

                      if (app.kind === 'internal') {
                        return (
                          <Link
                            key={app.id}
                            href={app.url || '/'}
                            onClick={() => setSwitcherOpen(false)}
                          >
                            {content}
                          </Link>
                        );
                      }

                      if (!app.url) {
                        return (
                          <Link
                            key={app.id}
                            href="/settings"
                            onClick={() => setSwitcherOpen(false)}
                            className="opacity-70"
                          >
                            {content}
                          </Link>
                        );
                      }

                      return (
                        <a
                          key={app.id}
                          href={app.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => setSwitcherOpen(false)}
                        >
                          {content}
                        </a>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <NotificationBell
              mode={mode}
              initialAlerts={initialAlerts}
              userId={userId}
            />
            <LanguageSwitcher variant="compact" />
            <PrivacyToggle />
            <ThemeToggle />

            {mode === 'preview' ? (
              <Link
                href="/settings"
                className="btn-interactive inline-flex h-9 shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl border border-amber-200/90 bg-amber-50/90 px-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-100/80 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                {tr('ทดลองใช้', 'Preview', '预览')}
              </Link>
            ) : (
              <div className="flex shrink-0 items-center gap-1 lg:gap-1.5">
                {userEmail && (
                  <span
                    title={userEmail}
                    className="hidden xl:inline max-w-[124px] truncate rounded-lg bg-slate-100/80 px-2.5 py-1 text-[11px] font-medium text-slate-500 dark:bg-slate-800/70 dark:text-slate-400"
                  >
                    {userEmail}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={signingOut}
                  aria-label={tr('ออกจากระบบ', 'Sign out', '退出登录')}
                  title={tr('ออกจากระบบ', 'Sign out', '退出登录')}
                  className="btn-interactive inline-flex h-9 w-9 shrink-0 whitespace-nowrap items-center justify-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/85 px-0 text-xs font-semibold text-slate-600 shadow-2xs hover:border-rose-300 hover:bg-rose-50/70 hover:text-rose-600 disabled:opacity-50 lg:w-auto lg:px-2.5 dark:border-slate-700/90 dark:bg-slate-900/85 dark:text-slate-300 dark:hover:border-rose-500/50 dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
                >
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span className="hidden lg:inline">{tr('ออก', 'Sign out', '退出')}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 sm:px-6 sm:py-8 print:max-w-none print:p-0">
        <div key={pathname} className="animate-page-enter print:animate-none">
          {children}
        </div>
      </main>

      <footer className="print:hidden border-t border-slate-200/60 pt-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-[calc(1rem+env(safe-area-inset-bottom))] dark:border-slate-800/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-slate-400 sm:px-6 dark:text-slate-500">
          <span>{tr('MyHub · พื้นที่จัดการส่วนตัว', 'MyHub · Personal Workspace', 'MyHub · 个人工作空间')}</span>
          <Link
            href="/settings"
            className="transition-colors hover:text-slate-700 dark:hover:text-slate-300"
          >
            {tr('ตั้งค่า & สถานะระบบ', 'Settings & System Status', '设置与系统状态')}
          </Link>
        </div>
      </footer>

      {/* Mobile PWA Bottom Navigation Bar */}
      <nav
        id="myhub-mobile-bottom-nav"
        aria-label={tr('เมนูหลักบนมือถือ', 'Mobile primary navigation', '移动端主导航')}
        className="surface-glass print:hidden fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/85 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-12px_rgba(15,23,42,0.12)] md:hidden dark:border-slate-800/90 dark:shadow-[0_-10px_28px_-12px_rgba(0,0,0,0.65)]"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 px-2 py-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/'
                ? pathname === '/'
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`btn-interactive flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <span
                  className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                    active
                      ? 'bg-slate-900 text-white shadow-xs dark:bg-slate-100 dark:text-slate-950'
                      : 'bg-transparent'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
