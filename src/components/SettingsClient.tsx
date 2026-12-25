'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Database,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

import { PwaPushCard } from './PwaPushCard';
import { Reveal } from './ui/MotionPrimitives';

interface SchemaHealth {
  schema: string;
  table: string;
  status: 'ok' | 'unconfigured' | 'error';
  message: string;
}

interface HealthResponse {
  checkedAt: string;
  mode: 'preview' | 'supabase';
  env: {
    supabaseConfigured: boolean;
    serviceRoleConfigured: boolean;
    ownerEmailConfigured: boolean;
    cronSecretConfigured: boolean;
    vapidConfigured: boolean;
    gunkeyUrlConfigured: boolean;
    subtrackUrlConfigured: boolean;
  };
  schemas: SchemaHealth[];
}

interface SettingsClientProps {
  mode: 'preview' | 'authenticated';
  hubSchema: string;
  gunkeySchema: string;
  subtrackSchema: string;
  condoloanSchema: string;
  gunkeyUrl: string;
  subtrackUrl: string;
}

export function SettingsClient({
  mode,
  hubSchema,
  gunkeySchema,
  subtrackSchema,
  condoloanSchema,
  gunkeyUrl,
  subtrackUrl,
}: SettingsClientProps) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<HealthResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runHealthCheck = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as HealthResponse;
      setResult(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ตรวจสอบสถานะไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/"
          className="group inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 transition-colors hover:text-indigo-700 dark:text-indigo-400"
        >
          <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-150 group-hover:-translate-x-0.5" />
          กลับหน้า MyHub
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          ตั้งค่า &amp; ตรวจสอบ Supabase กลาง
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          เช็กการเชื่อมต่อทั้ง 4 Schema (`{hubSchema}`, `{gunkeySchema}`, `{subtrackSchema}`, `{condoloanSchema}`), ติดตั้งแอป PWA และเปิดการแจ้งเตือน
        </p>
      </div>

      {/* PWA & Central Push Notifications panel */}
      <PwaPushCard mode={mode} />

      {/* Health check panel */}
      <Reveal delay={40}>
        <section className="surface-card rounded-2xl p-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-100/90 text-indigo-700 shadow-2xs dark:bg-indigo-500/15 dark:text-indigo-300">
                <Database className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  ทดสอบการเชื่อมต่อทุก Schema
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  เรียก `/api/health` เพื่อตรวจสอบ Environment Variables และสิทธิ์เข้าถึงตารางจริง
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={runHealthCheck}
              disabled={loading}
              className="btn-interactive inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-indigo-500/20 hover:brightness-110 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'กำลังตรวจสอบ...' : 'ทดสอบการเชื่อมต่อ'}
            </button>
          </div>

          {errorMsg && (
            <div className="animate-fade-in rounded-xl border border-rose-200/80 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {loading && !result && (
            <div className="grid gap-3 pt-2 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="rounded-xl border border-slate-200/70 p-4 space-y-2 dark:border-slate-800"
                >
                  <div className="skeleton-shimmer h-4 w-32 rounded-lg" />
                  <div className="skeleton-shimmer h-3 w-48 rounded-lg" />
                </div>
              ))}
            </div>
          )}

          {result && (
            <div className="animate-fade-in space-y-4 pt-2">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {result.schemas.map((s, idx) => (
                  <div
                    key={`${s.schema}.${s.table}`}
                    style={{ '--stagger-index': Math.min(idx, 5) } as React.CSSProperties}
                    className="stagger-item hover-lift rounded-xl border border-slate-200/85 bg-white/80 p-4 transition dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                        {s.schema}.{s.table}
                      </span>
                      {s.status === 'ok' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      ) : s.status === 'unconfigured' ? (
                        <AlertTriangle className="h-4 w-4 text-amber-500" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-500" />
                      )}
                    </div>
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 break-words">
                      {s.message}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                {[
                  { label: 'NEXT_PUBLIC_SUPABASE_URL & ANON_KEY', ok: result.env.supabaseConfigured },
                  { label: 'SUPABASE_SERVICE_ROLE_KEY', ok: result.env.serviceRoleConfigured },
                  { label: 'MYHUB_OWNER_EMAIL (ล็อกสิทธิ์เจ้าของ)', ok: result.env.ownerEmailConfigured },
                  { label: 'CRON_SECRET (Keepalive & Push)', ok: result.env.cronSecretConfigured },
                  { label: 'VAPID_PUBLIC/PRIVATE_KEY (Push)', ok: result.env.vapidConfigured },
                  { label: 'NEXT_PUBLIC_GUNKEY_URL', ok: result.env.gunkeyUrlConfigured },
                  { label: 'NEXT_PUBLIC_SUBTRACK_URL', ok: result.env.subtrackUrlConfigured },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded-xl bg-slate-50/90 px-3 py-2 dark:bg-slate-800/60"
                  >
                    <span className="truncate font-mono text-[11px] text-slate-700 dark:text-slate-300">
                      {item.label}
                    </span>
                    <span
                      className={`ml-2 shrink-0 text-[11px] font-bold ${
                        item.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {item.ok ? 'ตั้งค่าแล้ว' : 'ยังไม่ตั้ง'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </Reveal>

      {/* Current schema & URL mapping */}
      <Reveal delay={80}>
        <section className="grid gap-4 md:grid-cols-2">
          <div className="surface-card hover-lift rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
              Schema &amp; URL ปัจจุบัน
            </div>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Hub Schema</dt>
                <dd className="font-mono font-semibold">{hubSchema}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">GunKey Schema</dt>
                <dd className="font-mono font-semibold">{gunkeySchema}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">SubTrack Schema</dt>
                <dd className="font-mono font-semibold">{subtrackSchema}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">CondoLoan Schema</dt>
                <dd className="font-mono font-semibold">{condoloanSchema}</dd>
              </div>
              <div className="flex justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                <dt className="text-slate-500">CondoLoan Route</dt>
                <dd className="truncate font-mono text-teal-600 dark:text-teal-300">
                  /apps/condo-loan
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">GunKey URL</dt>
                <dd className="truncate font-mono text-indigo-600 dark:text-indigo-300">
                  {gunkeyUrl || '(ยังไม่ตั้งค่า)'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">SubTrack URL</dt>
                <dd className="truncate font-mono text-indigo-600 dark:text-indigo-300">
                  {subtrackUrl || '(ยังไม่ตั้งค่า)'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="surface-card hover-lift rounded-2xl p-6 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              ลำดับไฟล์ SQL สำหรับ Supabase กลาง
            </h2>
            <ol className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 list-decimal list-inside">
              <li>
                <code className="font-mono">supabase/00_schemas_and_grants.sql</code>
              </li>
              <li>
                <code className="font-mono">supabase/01_hub_schema.sql</code>
              </li>
              <li>
                <code className="font-mono">supabase/02_gunkey_schema.sql</code>
              </li>
              <li>
                <code className="font-mono">supabase/03_subtrack_schema.sql</code>
              </li>
              <li>
                <code className="font-mono">supabase/04_condoloan_schema.sql</code>
              </li>
              <li>
                <code className="font-mono">supabase/05_push_notifications_schema.sql</code>
              </li>
            </ol>
            <p className="rounded-xl bg-indigo-50/90 p-3 text-[11px] leading-relaxed text-indigo-800 dark:bg-indigo-500/10 dark:text-indigo-200">
              หลังรันเสร็จ อย่าลืมไปที่ <strong>Settings → Data API → Exposed schemas</strong> แล้วเพิ่ม:{' '}
              <code className="font-mono font-bold">public, hub, gunkey, subtrack, condoloan</code>
              <br />
              รายละเอียดครบทุกขั้นตอนอยู่ใน <code>SUPABASE_MIGRATION_GUIDE.md</code> และวิธีเพิ่มแอปใหม่อยู่ใน{' '}
              <code>NEW_APP_GUIDE.md</code>
            </p>
          </div>
        </section>
      </Reveal>
    </div>
  );
}
