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
import type { HubApp } from '@/lib/registry';
import { AppIcon } from './AppIcon';
import { usePwa } from './PwaProvider';
import { ThemeToggle } from './ThemeToggle';

interface AppShellProps {
  mode: 'preview' | 'authenticated';
  userEmail: string | null;
  switcherApps: HubApp[];
  children: React.ReactNode;
}

export function AppShell({ mode, userEmail, switcherApps, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { canInstall, promptInstall } = usePwa();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);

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
    { href: '/', label: 'หน้าหลัก', icon: Home },
    { href: '/apps/condo-loan', label: 'ผ่อนคอนโด', icon: Landmark },
    { href: '/apps/notes', label: 'โน้ตด่วน', icon: StickyNote },
    { href: '/settings', label: 'ตั้งค่า & DB', icon: Settings },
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
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="group flex items-center gap-2.5 shrink-0 font-bold tracking-tight text-slate-900 dark:text-slate-100"
            >
              <span className="animate-gradient-subtle flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 via-violet-600 to-indigo-500 text-white shadow-md shadow-indigo-500/25 transition-transform duration-200 ease-out group-hover:scale-105 group-active:scale-95">
                <Grid2x2 className="h-4.5 w-4.5 transition-transform duration-300 group-hover:rotate-12" />
              </span>
              <span className="text-base sm:text-lg bg-gradient-to-r from-slate-900 to-slate-700 bg-clip-text text-transparent dark:from-white dark:to-slate-300">
                MyHub
              </span>
            </Link>

            <nav className="hidden md:flex items-center gap-1 ml-4 rounded-2xl border border-slate-200/60 bg-slate-100/60 p-1 dark:border-slate-800/70 dark:bg-slate-900/60">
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
                    className={`btn-interactive group inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                      active
                        ? 'bg-white text-indigo-700 shadow-xs ring-1 ring-slate-200/70 dark:bg-slate-800 dark:text-indigo-300 dark:ring-slate-700/80'
                        : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon
                      className={`h-3.5 w-3.5 transition-transform duration-200 ${
                        active ? 'text-indigo-600 dark:text-indigo-300' : 'group-hover:scale-110'
                      }`}
                    />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {canInstall && (
              <button
                type="button"
                onClick={() => void promptInstall()}
                title="ติดตั้งแอป MyHub"
                className="btn-interactive inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3 text-xs font-semibold text-white shadow-sm shadow-indigo-500/25 hover:brightness-110"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">ติดตั้งแอป</span>
              </button>
            )}

            {/* App Switcher Dropdown */}
            <div ref={switcherRef} className="relative">
              <button
                type="button"
                onClick={() => setSwitcherOpen((prev) => !prev)}
                aria-expanded={switcherOpen}
                aria-label="สลับเว็บแอป"
                className={`btn-interactive inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold shadow-2xs ${
                  switcherOpen
                    ? 'border-indigo-300 bg-indigo-50/70 text-indigo-700 dark:border-indigo-500/50 dark:bg-indigo-500/15 dark:text-indigo-300'
                    : 'border-slate-200/90 bg-white/85 text-slate-700 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700/90 dark:bg-slate-900/85 dark:text-slate-200 dark:hover:border-indigo-500/50'
                }`}
              >
                <Grid2x2 className="h-4 w-4" />
                <span className="hidden sm:inline">สลับแอป</span>
                <ChevronDown
                  className={`hidden h-3.5 w-3.5 opacity-60 transition-transform duration-200 sm:inline ${
                    switcherOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {switcherOpen && (
                <div className="animate-popover-enter surface-glass absolute right-0 mt-2 w-72 rounded-2xl border border-slate-200/90 p-2 shadow-2xl shadow-slate-900/15 dark:border-slate-800 dark:shadow-black/50">
                  <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    แอปทั้งหมดใน Hub ({activeSwitcherApps.length})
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
                              {app.kind === 'internal'
                                ? app.url
                                : app.url || 'ยังไม่ตั้งค่า URL'}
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

            <ThemeToggle />

            {mode === 'preview' ? (
              <Link
                href="/settings"
                className="btn-interactive inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-200/90 bg-amber-50/90 px-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-100/80 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                โหมดพรีวิว
              </Link>
            ) : (
              <div className="flex items-center gap-2">
                {userEmail && (
                  <span className="hidden lg:inline max-w-[160px] truncate rounded-lg bg-slate-100/80 px-2.5 py-1 text-[11px] font-medium text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
                    {userEmail}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={signingOut}
                  title="ออกจากระบบ"
                  className="btn-interactive inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/85 px-2.5 text-xs font-semibold text-slate-600 shadow-2xs hover:border-rose-300 hover:bg-rose-50/70 hover:text-rose-600 disabled:opacity-50 dark:border-slate-700/90 dark:bg-slate-900/85 dark:text-slate-300 dark:hover:border-rose-500/50 dark:hover:bg-rose-500/10 dark:hover:text-rose-400"
                >
                  <LogOut className="h-4 w-4" />
                  <span className="hidden sm:inline">ออก</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Mobile sub-nav */}
        <div className="no-scrollbar flex md:hidden items-center gap-1 border-t border-slate-200/60 px-3 py-1.5 dark:border-slate-800/60 overflow-x-auto">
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
                className={`btn-interactive inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  active
                    ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30'
                    : 'text-slate-600 hover:bg-slate-100/80 dark:text-slate-400 dark:hover:bg-slate-800/60'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </Link>
            );
          })}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8 print:max-w-none print:p-0">
        <div key={pathname} className="animate-page-enter print:animate-none">
          {children}
        </div>
      </main>

      <footer className="print:hidden border-t border-slate-200/60 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-center text-xs text-slate-500/90 dark:border-slate-800/60 dark:text-slate-400">
        MyHub · 1 Supabase Project · Multi-Schema Architecture (`hub`, `gunkey`, `subtrack`, `condoloan`, ...)
      </footer>
    </div>
  );
}
