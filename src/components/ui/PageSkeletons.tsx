import React from 'react';

function SkeletonBlock({ className }: { className: string }) {
  return <div className={`skeleton-shimmer rounded-xl ${className}`} aria-hidden="true" />;
}

function ShellSkeletonFrame({
  children,
  spacingClass = 'space-y-6',
}: {
  children: React.ReactNode;
  spacingClass?: string;
}) {
  return (
    <div
      className="min-h-screen flex flex-col"
      role="status"
      aria-busy="true"
      aria-label="Loading..."
    >
      <header className="surface-glass sticky top-0 z-30 border-b border-slate-200/65 pt-[env(safe-area-inset-top)] dark:border-slate-800/65">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <SkeletonBlock className="h-9 w-9 rounded-xl" />
            <SkeletonBlock className="h-5 w-16 rounded-lg" />
            <div className="hidden md:flex items-center gap-1.5 ml-4">
              <SkeletonBlock className="h-8 w-20 rounded-xl" />
              <SkeletonBlock className="h-8 w-24 rounded-xl" />
              <SkeletonBlock className="h-8 w-20 rounded-xl" />
              <SkeletonBlock className="h-8 w-24 rounded-xl" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-9 w-24 rounded-xl" />
            <SkeletonBlock className="h-9 w-9 rounded-xl" />
            <SkeletonBlock className="h-9 w-9 rounded-xl" />
          </div>
        </div>
      </header>

      <main
        className={`animate-fade-in mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-24 sm:px-6 sm:py-8 md:pb-8 ${spacingClass}`}
      >
        {children}
      </main>

      <div className="surface-glass fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 pb-[env(safe-area-inset-bottom)] md:hidden dark:border-slate-800/80">
        <div className="mx-auto grid max-w-md grid-cols-4 gap-2 px-3 py-2">
          <SkeletonBlock className="h-10 w-full rounded-xl" />
          <SkeletonBlock className="h-10 w-full rounded-xl" />
          <SkeletonBlock className="h-10 w-full rounded-xl" />
          <SkeletonBlock className="h-10 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function HubDashboardSkeleton() {
  return (
    <ShellSkeletonFrame spacingClass="space-y-6">
      {/* Header skeleton */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <SkeletonBlock className="h-3.5 w-40" />
          <SkeletonBlock className="h-8 w-48" />
          <SkeletonBlock className="h-4 w-64 max-w-full" />
        </div>
        <div className="flex gap-2">
          <SkeletonBlock className="h-9 w-24" />
          <SkeletonBlock className="h-9 w-24" />
        </div>
      </div>

      {/* Filter header */}
      <div className="flex items-center justify-between gap-3">
        <SkeletonBlock className="h-4 w-32" />
        <SkeletonBlock className="h-9 w-64 rounded-xl" />
      </div>

      {/* Unified Bento Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12">
        {[
          'lg:col-span-7',
          'lg:col-span-5',
          'lg:col-span-7',
          'lg:col-span-5',
        ].map((span, i) => (
          <div key={i} className={`surface-card rounded-2xl p-6 space-y-5 ${span}`}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <SkeletonBlock className="h-10 w-10 rounded-xl" />
                <div className="space-y-1.5">
                  <SkeletonBlock className="h-4 w-32" />
                  <SkeletonBlock className="h-3 w-24" />
                </div>
              </div>
              <SkeletonBlock className="h-8 w-8 rounded-lg" />
            </div>
            <div className="space-y-2">
              <SkeletonBlock className="h-3 w-28" />
              <SkeletonBlock className="h-8 w-44" />
            </div>
            <SkeletonBlock className="h-2 w-full rounded-full" />
            <div className="grid grid-cols-3 gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
              <SkeletonBlock className="h-7 w-full" />
              <SkeletonBlock className="h-7 w-full" />
              <SkeletonBlock className="h-7 w-full" />
            </div>
          </div>
        ))}
      </div>
    </ShellSkeletonFrame>
  );
}

export function CondoLoanSkeleton() {
  return (
    <ShellSkeletonFrame>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <SkeletonBlock className="h-3.5 w-28" />
          <div className="flex items-center gap-3">
            <SkeletonBlock className="h-10 w-10 rounded-2xl" />
            <div className="space-y-1.5">
              <SkeletonBlock className="h-6 w-48" />
              <SkeletonBlock className="h-3.5 w-64" />
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <SkeletonBlock className="h-9 w-32" />
          <SkeletonBlock className="h-9 w-28" />
        </div>
      </div>

      <SkeletonBlock className="h-12 w-full rounded-2xl" />

      {/* Hero Progress Card */}
      <div className="surface-card-warm rounded-2xl p-6 space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <SkeletonBlock className="h-4 w-56" />
            <SkeletonBlock className="h-10 w-64" />
          </div>
          <div className="flex gap-2">
            <SkeletonBlock className="h-10 w-36" />
            <SkeletonBlock className="h-10 w-28" />
          </div>
        </div>
        <SkeletonBlock className="h-3 w-full rounded-full" />
      </div>

      {/* 4 KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="surface-card-warm rounded-2xl p-5 space-y-3">
            <SkeletonBlock className="h-4 w-28" />
            <SkeletonBlock className="h-7 w-32" />
            <SkeletonBlock className="h-3.5 w-40" />
          </div>
        ))}
      </div>

      {/* Chart + Next Due */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="surface-card-warm rounded-2xl p-6 lg:col-span-2 space-y-4">
          <SkeletonBlock className="h-5 w-48" />
          <SkeletonBlock className="h-[270px] w-full rounded-xl" />
        </div>
        <div className="surface-card-warm rounded-2xl p-6 space-y-4">
          <SkeletonBlock className="h-5 w-36" />
          <SkeletonBlock className="h-24 w-full rounded-xl" />
          <SkeletonBlock className="h-4 w-full" />
          <SkeletonBlock className="h-4 w-5/6" />
          <SkeletonBlock className="h-10 w-full rounded-xl" />
        </div>
      </div>
    </ShellSkeletonFrame>
  );
}

export function NotesPageSkeleton() {
  return (
    <ShellSkeletonFrame>
      <div className="space-y-2">
        <SkeletonBlock className="h-3.5 w-28" />
        <SkeletonBlock className="h-8 w-44" />
      </div>
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="surface-card rounded-2xl p-5 lg:col-span-4 space-y-3">
          <SkeletonBlock className="h-5 w-28" />
          <SkeletonBlock className="h-10 w-full" />
          <SkeletonBlock className="h-32 w-full" />
          <SkeletonBlock className="h-9 w-full" />
        </div>
        <div className="lg:col-span-8 grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="surface-card rounded-2xl p-4 space-y-2.5">
              <SkeletonBlock className="h-4 w-3/4" />
              <SkeletonBlock className="h-3.5 w-full" />
              <SkeletonBlock className="h-3.5 w-2/3" />
            </div>
          ))}
        </div>
      </div>
    </ShellSkeletonFrame>
  );
}

export function SettingsPageSkeleton() {
  return (
    <ShellSkeletonFrame>
      <div className="space-y-2">
        <SkeletonBlock className="h-3.5 w-28" />
        <SkeletonBlock className="h-8 w-64" />
        <SkeletonBlock className="h-4 w-96 max-w-full" />
      </div>
      <div className="surface-card rounded-2xl p-6 space-y-4">
        <SkeletonBlock className="h-6 w-72" />
        <SkeletonBlock className="h-24 w-full" />
        <SkeletonBlock className="h-20 w-full" />
      </div>
      <div className="surface-card rounded-2xl p-6 space-y-4">
        <SkeletonBlock className="h-6 w-56" />
        <div className="grid gap-3 sm:grid-cols-3">
          <SkeletonBlock className="h-20 w-full" />
          <SkeletonBlock className="h-20 w-full" />
          <SkeletonBlock className="h-20 w-full" />
        </div>
      </div>
    </ShellSkeletonFrame>
  );
}

export function NotificationsPageSkeleton() {
  return (
    <ShellSkeletonFrame spacingClass="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <SkeletonBlock className="h-3.5 w-28" />
          <SkeletonBlock className="h-8 w-56" />
          <SkeletonBlock className="h-4 w-72 max-w-full" />
        </div>
        <div className="flex gap-2">
          <SkeletonBlock className="h-9 w-24" />
          <SkeletonBlock className="h-9 w-28" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="surface-card rounded-2xl p-4 space-y-2">
            <SkeletonBlock className="h-3.5 w-24" />
            <SkeletonBlock className="h-8 w-16" />
          </div>
        ))}
      </div>

      <div className="space-y-3">
        <SkeletonBlock className="h-10 w-80 max-w-full rounded-xl" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="surface-card rounded-2xl p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <SkeletonBlock className="h-9 w-9 rounded-xl" />
                <div className="space-y-1.5">
                  <SkeletonBlock className="h-4 w-56" />
                  <SkeletonBlock className="h-3 w-40" />
                </div>
              </div>
              <SkeletonBlock className="h-6 w-20 rounded-full" />
            </div>
            <div className="flex justify-end gap-2">
              <SkeletonBlock className="h-8 w-24 rounded-xl" />
              <SkeletonBlock className="h-8 w-28 rounded-xl" />
            </div>
          </div>
        ))}
      </div>
    </ShellSkeletonFrame>
  );
}

