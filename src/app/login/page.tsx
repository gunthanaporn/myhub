'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Grid2x2,
  KeyRound,
  Lock,
  Mail,
} from 'lucide-react';
import { ThemeToggle } from '@/components/ThemeToggle';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { isSupabaseConfigured } from '@/lib/supabase/config';

type AuthView = 'signin' | 'signup' | 'forgot' | 'reset';

export default function LoginPage() {
  const router = useRouter();
  const configured = isSupabaseConfigured();
  const allowSignup = process.env.NEXT_PUBLIC_ALLOW_SIGNUP !== 'false';

  const [tab, setTab] = useState<AuthView>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = window.requestAnimationFrame(() => {
      if (params.get('mode') === 'reset') {
        setTab('reset');
      } else if (params.get('error') === 'forbidden') {
        setErrorMsg('บัญชีอีเมลนี้ไม่ได้รับอนุญาตให้เข้าใช้งาน MyHub (ตรวจสอบ MYHUB_OWNER_EMAIL)');
      } else if (params.get('error') === 'auth_network') {
        setErrorMsg(
          'เข้าสู่ระบบฝั่งเบราว์เซอร์ได้แล้ว แต่ Server เชื่อมต่อ Supabase Auth ไม่สำเร็จ (มักเกิดจาก Certificate/Proxy ในเครื่อง — กรุณารีสตาร์ท npm run dev)'
        );
      }
    });

    const client = getSupabaseBrowserClient();
    if (!client) {
      return () => window.cancelAnimationFrame(id);
    }

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setErrorMsg(null);
        setInfoMsg(null);
        setTab('reset');
      }
    });

    return () => {
      window.cancelAnimationFrame(id);
      subscription.unsubscribe();
    };
  }, []);

  const switchTab = (next: AuthView) => {
    setTab(next);
    setErrorMsg(null);
    setInfoMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const client = getSupabaseBrowserClient();
    if (!client) {
      setErrorMsg('ยังไม่ได้ตั้งค่า Supabase ในไฟล์ .env.local');
      return;
    }

    setSubmitting(true);
    try {
      if (tab === 'signin') {
        const { error } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        router.replace('/');
        router.refresh();
      } else if (tab === 'signup') {
        const { data, error } = await client.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/login`,
          },
        });
        if (error) throw error;
        if (
          data.user &&
          Array.isArray(data.user.identities) &&
          data.user.identities.length === 0
        ) {
          setInfoMsg(
            'อีเมลนี้มีบัญชีอยู่แล้ว! สามารถกรอกรหัสผ่านในแท็บ "เข้าสู่ระบบ" ได้เลย (หรือกด "ลืมรหัสผ่าน?" เพื่อตั้งรหัสใหม่)'
          );
          setTab('signin');
          return;
        }
        if (data.session) {
          router.replace('/');
          router.refresh();
          return;
        }
        setInfoMsg(
          'สร้างบัญชีเรียบร้อย! หากเปิดยืนยันอีเมลไว้ กรุณากดยืนยันในกล่องจดหมายแล้วเข้าสู่ระบบ'
        );
        setTab('signin');
      } else if (tab === 'forgot') {
        const redirectTo = `${window.location.origin}/login?mode=reset`;
        const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
          redirectTo,
        });
        if (error) throw error;
        setInfoMsg('ส่งลิงก์รีเซ็ตรหัสผ่านไปยังอีเมลของคุณแล้ว');
      } else {
        if (password.length < 6) {
          setErrorMsg('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
          return;
        }
        if (password !== confirmPassword) {
          setErrorMsg('รหัสผ่านทั้งสองช่องไม่ตรงกัน');
          return;
        }
        const { error } = await client.auth.updateUser({ password });
        if (error) throw error;
        router.replace('/');
        router.refresh();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการดำเนินการ');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center px-4 py-10">
      <div className="fixed top-4 right-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-500/25">
            <Grid2x2 className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-2xl font-bold text-slate-900 dark:text-slate-100">
            MyHub
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {tab === 'forgot'
              ? 'กรอกอีเมลเพื่อรับลิงก์ตั้งรหัสผ่านใหม่'
              : tab === 'reset'
                ? 'กำหนดรหัสผ่านใหม่สำหรับบัญชีของคุณ'
                : 'เข้าสู่ระบบศูนย์รวมเว็บแอปส่วนตัวของคุณ'}
          </p>
        </div>

        {!configured && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="font-semibold">ยังไม่ได้ตั้งค่า Supabase กลาง</p>
              <p className="mt-0.5 opacity-90">
                สามารถกลับไปใช้งานในโหมดพรีวิวได้ทันที และดูคู่มือในหน้าตั้งค่าเมื่อพร้อมเชื่อมต่อ DB
              </p>
            </div>
          </div>
        )}

        <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          {(tab === 'signin' || tab === 'signup') && allowSignup && (
            <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800">
              <button
                type="button"
                onClick={() => switchTab('signin')}
                className={`rounded-lg py-2 transition ${
                  tab === 'signin'
                    ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-700 dark:text-indigo-200'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                เข้าสู่ระบบ
              </button>
              <button
                type="button"
                onClick={() => switchTab('signup')}
                className={`rounded-lg py-2 transition ${
                  tab === 'signup'
                    ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-700 dark:text-indigo-200'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                สมัครบัญชีเจ้าของ
              </button>
            </div>
          )}

          {(tab === 'forgot' || tab === 'reset') && (
            <div className="mb-4 flex items-center gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
              <KeyRound className="h-4 w-4" />
              {tab === 'forgot' ? 'ลืมรหัสผ่าน' : 'ตั้งรหัสผ่านใหม่'}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {tab !== 'reset' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  อีเมล
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-3.5 pl-10 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-indigo-500/20"
                  />
                </div>
              </div>
            )}

            {tab !== 'forgot' && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {tab === 'reset' ? 'รหัสผ่านใหม่' : 'รหัสผ่าน'}
                  </label>
                  {tab === 'signin' && (
                    <button
                      type="button"
                      onClick={() => switchTab('forgot')}
                      className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      ลืมรหัสผ่าน?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="อย่างน้อย 6 ตัวอักษร"
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-3.5 pl-10 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-indigo-500/20"
                  />
                </div>
              </div>
            )}

            {tab === 'reset' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  ยืนยันรหัสผ่านใหม่
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="กรอกซ้ำอีกครั้ง"
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pr-3.5 pl-10 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:ring-indigo-500/20"
                  />
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            {infoMsg && (
              <div className="flex items-start gap-2 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{infoMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !configured}
              className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting
                ? 'กำลังดำเนินการ...'
                : tab === 'signin'
                  ? 'เข้าสู่ระบบ'
                  : tab === 'signup'
                    ? 'สร้างบัญชีใหม่'
                    : tab === 'forgot'
                      ? 'ส่งลิงก์รีเซ็ตรหัสผ่าน'
                      : 'บันทึกรหัสผ่านใหม่'}
            </button>

            {(tab === 'forgot' || tab === 'reset') && (
              <button
                type="button"
                onClick={() => switchTab('signin')}
                className="w-full rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                กลับหน้าเข้าสู่ระบบ
              </button>
            )}
          </form>

          {!configured && (
            <div className="mt-5 border-t border-slate-100 pt-4 text-center dark:border-slate-800">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                เข้าดูหน้า MyHub โหมดพรีวิว
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
