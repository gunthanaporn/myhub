'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Database,
  Languages,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

import { useLanguage } from './LanguageProvider';
import { LanguageSwitcher } from './LanguageSwitcher';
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
    carfleetUrlConfigured: boolean;
  };
  schemas: SchemaHealth[];
}

interface SettingsClientProps {
  mode: 'preview' | 'authenticated';
  hubSchema: string;
  gunkeySchema: string;
  subtrackSchema: string;
  condoloanSchema: string;
  carfleetSchema: string;
  gunkeyUrl: string;
  subtrackUrl: string;
  carfleetUrl: string;
}

export function SettingsClient({
  mode,
  hubSchema,
  gunkeySchema,
  subtrackSchema,
  condoloanSchema,
  carfleetSchema,
  gunkeyUrl,
  subtrackUrl,
  carfleetUrl,
}: SettingsClientProps) {
  const { tr } = useLanguage();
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
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tr('ตรวจสอบสถานะไม่สำเร็จ', 'Failed to check system status', '检查系统状态失败')
      );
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
          {tr('กลับหน้า MyHub', 'Back to MyHub', '返回 MyHub')}
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {tr(
            'ตั้งค่า & ตรวจสอบ Supabase กลาง',
            'Settings & Central Supabase Diagnostics',
            '设置与中心 Supabase 诊断'
          )}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {tr(
            `เช็กการเชื่อมต่อทั้ง 5 Schema (\`${hubSchema}\`, \`${gunkeySchema}\`, \`${carfleetSchema}\`, \`${subtrackSchema}\`, \`${condoloanSchema}\`), ภาษาของระบบ, ติดตั้งแอป PWA และเปิดการแจ้งเตือน`,
            `Manage interface language, check all 5 schemas (\`${hubSchema}\`, \`${gunkeySchema}\`, \`${carfleetSchema}\`, \`${subtrackSchema}\`, \`${condoloanSchema}\`), install the PWA, and enable notifications.`,
            `管理界面语言、检查 5 个 Schema（\`${hubSchema}\`, \`${gunkeySchema}\`, \`${carfleetSchema}\`, \`${subtrackSchema}\`, \`${condoloanSchema}\`）、安装 PWA 并开启通知。`
          )}
        </p>
      </div>

      {/* Language selector */}
      <Reveal delay={20}>
        <section className="surface-card rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-100/90 text-violet-700 shadow-2xs dark:bg-violet-500/15 dark:text-violet-300">
              <Languages className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {tr('ภาษาของระบบ', 'Display Language', '界面语言')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tr(
                  'ภาษาไทยแสดงปี พ.ศ. ส่วนภาษาอังกฤษและภาษาจีนแสดงปี ค.ศ. และ AI Payoff Advisor จะตอบตามภาษาที่เลือก',
                  'Thai uses Buddhist Era (BE) years; English and Chinese use Gregorian (CE) years. The AI Payoff Advisor responds in your selected language.',
                  '泰语显示佛历年份，英语与简体中文显示公历年份；AI 还款顾问也会使用所选语言回复。'
                )}
              </p>
            </div>
          </div>
          <LanguageSwitcher variant="segmented" />
        </section>
      </Reveal>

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
                  {tr(
                    'ทดสอบการเชื่อมต่อทุก Schema',
                    'Test All Schema Connections',
                    '测试所有 Schema 连接'
                  )}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tr(
                    'เรียก `/api/health` เพื่อตรวจสอบ Environment Variables และสิทธิ์เข้าถึงตารางจริง',
                    'Calls `/api/health` to verify environment variables and live table access.',
                    '调用 `/api/health` 检查环境变量与数据表访问权限。'
                  )}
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
              {loading
                ? tr('กำลังตรวจสอบ...', 'Checking...', '检查中...')
                : tr('ทดสอบการเชื่อมต่อ', 'Run Health Check', '测试连接')}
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
                  {
                    label: tr(
                      'MYHUB_OWNER_EMAIL (ล็อกสิทธิ์เจ้าของ)',
                      'MYHUB_OWNER_EMAIL (Owner lock)',
                      'MYHUB_OWNER_EMAIL（所有者限制）'
                    ),
                    ok: result.env.ownerEmailConfigured,
                  },
                  { label: 'CRON_SECRET (Keepalive & Push)', ok: result.env.cronSecretConfigured },
                  { label: 'VAPID_PUBLIC/PRIVATE_KEY (Push)', ok: result.env.vapidConfigured },
                  { label: 'NEXT_PUBLIC_GUNKEY_URL', ok: result.env.gunkeyUrlConfigured },
                  { label: 'NEXT_PUBLIC_CARFLEET_URL', ok: result.env.carfleetUrlConfigured },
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
                      {item.ok
                        ? tr('ตั้งค่าแล้ว', 'Configured', '已配置')
                        : tr('ยังไม่ตั้ง', 'Not set', '未配置')}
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
              {tr('Schema & URL ปัจจุบัน', 'Current Schema & URL Mapping', '当前 Schema 与 URL 映射')}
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
                <dt className="text-slate-500">CarFleet Schema</dt>
                <dd className="font-mono font-semibold">{carfleetSchema}</dd>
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
                  {gunkeyUrl || tr('(ยังไม่ตั้งค่า)', '(Not set)', '（未配置）')}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">CarFleet URL</dt>
                <dd className="truncate font-mono text-sky-600 dark:text-sky-300">
                  {carfleetUrl || tr('(ยังไม่ตั้งค่า)', '(Not set)', '（未配置）')}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">SubTrack URL</dt>
                <dd className="truncate font-mono text-indigo-600 dark:text-indigo-300">
                  {subtrackUrl || tr('(ยังไม่ตั้งค่า)', '(Not set)', '（未配置）')}
                </dd>
              </div>
            </dl>
          </div>

          <div className="surface-card hover-lift rounded-2xl p-6 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {tr(
                'ลำดับไฟล์ SQL สำหรับ Supabase กลาง',
                'SQL Setup Order for Central Supabase',
                '中心 Supabase SQL 初始化顺序'
              )}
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
              <li>
                <code className="font-mono">supabase/07_carfleet_schema.sql</code>
              </li>
            </ol>
            <p className="rounded-xl bg-indigo-50/90 p-3 text-[11px] leading-relaxed text-indigo-800 dark:bg-indigo-500/10 dark:text-indigo-200">
              {tr(
                'หลังรันเสร็จ อย่าลืมไปที่',
                'After running the SQL files, go to',
                '执行完 SQL 后，请前往'
              )}{' '}
              <strong>Settings → Data API → Exposed schemas</strong>{' '}
              {tr('แล้วเพิ่ม:', 'and add:', '并添加：')}{' '}
              <code className="font-mono font-bold">public, hub, gunkey, subtrack, condoloan, carfleet</code>
              <br />
              {tr(
                'รายละเอียดครบทุกขั้นตอนอยู่ใน',
                'Full instructions are in',
                '完整步骤见'
              )}{' '}
              <code>SUPABASE_MIGRATION_GUIDE.md</code>{' '}
              {tr('และวิธีเพิ่มแอปใหม่อยู่ใน', 'and adding new apps is documented in', '，新增应用说明见')}{' '}
              <code>NEW_APP_GUIDE.md</code>
            </p>
          </div>
        </section>
      </Reveal>
    </div>
  );
}
