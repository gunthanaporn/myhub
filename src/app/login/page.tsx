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
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { useLanguage } from '@/components/LanguageProvider';
import { ThemeToggle } from '@/components/ThemeToggle';
import { getPageTitle } from '@/lib/i18n/messages/common';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { isSupabaseConfigured } from '@/lib/supabase/config';

type AuthView = 'signin' | 'signup' | 'forgot' | 'reset';

export default function LoginPage() {
  const router = useRouter();
  const { locale, tr } = useLanguage();
  const configured = isSupabaseConfigured();
  const allowSignup = process.env.NEXT_PUBLIC_ALLOW_SIGNUP !== 'false';

  const [tab, setTab] = useState<AuthView>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [urlErrorCode, setUrlErrorCode] = useState<'forbidden' | 'auth_network' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    document.title = getPageTitle('/login', locale);
  }, [locale]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = window.requestAnimationFrame(() => {
      if (params.get('mode') === 'reset') {
        setTab('reset');
      } else if (params.get('error') === 'forbidden') {
        setUrlErrorCode('forbidden');
      } else if (params.get('error') === 'auth_network') {
        setUrlErrorCode('auth_network');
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
        setUrlErrorCode(null);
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

  const displayedErrorMsg =
    errorMsg ??
    (urlErrorCode === 'forbidden'
      ? tr(
          'บัญชีอีเมลนี้ไม่ได้รับอนุญาตให้เข้าใช้งาน MyHub (ตรวจสอบ MYHUB_OWNER_EMAIL)',
          'This email account is not authorized to access MyHub (check MYHUB_OWNER_EMAIL).',
          '该邮箱账号无权访问 MyHub（请检查 MYHUB_OWNER_EMAIL）。'
        )
      : urlErrorCode === 'auth_network'
        ? tr(
            'เข้าสู่ระบบฝั่งเบราว์เซอร์ได้แล้ว แต่ Server เชื่อมต่อ Supabase Auth ไม่สำเร็จ (มักเกิดจาก Certificate/Proxy ในเครื่อง — กรุณารีสตาร์ท npm run dev)',
            'Signed in on the browser, but the server failed to reach Supabase Auth (often caused by a local certificate/proxy — please restart npm run dev).',
            '浏览器已完成登录，但服务端无法连接 Supabase Auth（通常由本地证书/代理导致，请重启 npm run dev）。'
          )
        : null);

  const switchTab = (next: AuthView) => {
    setTab(next);
    setUrlErrorCode(null);
    setErrorMsg(null);
    setInfoMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUrlErrorCode(null);
    setErrorMsg(null);
    setInfoMsg(null);

    const client = getSupabaseBrowserClient();
    if (!client) {
      setErrorMsg(
        tr(
          'ยังไม่ได้ตั้งค่า Supabase ในไฟล์ .env.local',
          'Supabase is not configured in .env.local yet.',
          '尚未在 .env.local 中配置 Supabase。'
        )
      );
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
            tr(
              'อีเมลนี้มีบัญชีอยู่แล้ว! สามารถกรอกรหัสผ่านในแท็บ "เข้าสู่ระบบ" ได้เลย (หรือกด "ลืมรหัสผ่าน?" เพื่อตั้งรหัสใหม่)',
              'An account already exists for this email. Enter your password on the Sign In tab (or click "Forgot password?" to reset it).',
              '该邮箱已注册账号，请切换到“登录”输入密码（或点击“忘记密码？”重置密码）。'
            )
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
          tr(
            'สร้างบัญชีเรียบร้อย! หากเปิดยืนยันอีเมลไว้ กรุณากดยืนยันในกล่องจดหมายแล้วเข้าสู่ระบบ',
            'Account created! If email confirmation is enabled, please confirm via your inbox before signing in.',
            '账号已创建！如果已开启邮箱验证，请先前往收件箱确认后再登录。'
          )
        );
        setTab('signin');
      } else if (tab === 'forgot') {
        const redirectTo = `${window.location.origin}/login?mode=reset`;
        const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
          redirectTo,
        });
        if (error) throw error;
        setInfoMsg(
          tr(
            'ส่งลิงก์รีเซ็ตรหัสผ่านไปยังอีเมลของคุณแล้ว',
            'A password reset link has been sent to your email.',
            '密码重置链接已发送至您的邮箱。'
          )
        );
      } else {
        if (password.length < 6) {
          setErrorMsg(
            tr(
              'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร',
              'New password must be at least 6 characters.',
              '新密码至少需要 6 个字符。'
            )
          );
          return;
        }
        if (password !== confirmPassword) {
          setErrorMsg(
            tr(
              'รหัสผ่านทั้งสองช่องไม่ตรงกัน',
              'Passwords do not match.',
              '两次输入的密码不一致。'
            )
          );
          return;
        }
        const { error } = await client.auth.updateUser({ password });
        if (error) throw error;
        router.replace('/');
        router.refresh();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tr(
              'เกิดข้อผิดพลาดในการดำเนินการ',
              'An error occurred while processing your request.',
              '操作时发生错误。'
            )
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      {/* Subtle decorative ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-indigo-500/15 blur-3xl dark:bg-indigo-500/20"
      />

      <div className="fixed top-4 right-4 z-10 flex items-center gap-1.5">
        <LanguageSwitcher variant="compact" />
        <ThemeToggle />
      </div>

      <div className="animate-page-enter relative w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="animate-gradient-subtle mx-auto flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-sky-500 text-white shadow-xl shadow-indigo-500/30">
            <Grid2x2 className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            MyHub
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {tab === 'forgot'
              ? tr(
                  'กรอกอีเมลเพื่อรับลิงก์ตั้งรหัสผ่านใหม่',
                  'Enter your email to receive a password reset link',
                  '输入邮箱以获取重置密码链接'
                )
              : tab === 'reset'
                ? tr(
                    'กำหนดรหัสผ่านใหม่สำหรับบัญชีของคุณ',
                    'Set a new password for your account',
                    '为您的账号设置新密码'
                  )
                : tr(
                    'เข้าสู่ระบบศูนย์รวมเว็บแอปส่วนตัวของคุณ',
                    'Sign in to your personal web app hub',
                    '登录您的个人应用中心'
                  )}
          </p>
        </div>

        {!configured && (
          <div className="animate-fade-in flex items-start gap-2.5 rounded-2xl border border-amber-200/90 bg-amber-50/90 p-4 text-xs text-amber-900 shadow-2xs dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="font-semibold">
                {tr(
                  'ยังไม่ได้ตั้งค่า Supabase กลาง',
                  'Central Supabase is not configured yet',
                  '尚未配置中心 Supabase'
                )}
              </p>
              <p className="mt-0.5 opacity-90">
                {tr(
                  'สามารถกลับไปใช้งานในโหมดพรีวิวได้ทันที และดูคู่มือในหน้าตั้งค่าเมื่อพร้อมเชื่อมต่อ DB',
                  'You can continue in Preview Mode right away and follow the Settings guide when ready to connect your database.',
                  '您现在可以直接进入预览模式体验，准备好连接数据库时可查看设置页指引。'
                )}
              </p>
            </div>
          </div>
        )}

        <div className="surface-card surface-glass rounded-3xl p-6 sm:p-7 shadow-xl shadow-slate-900/6 dark:shadow-black/40">
          {(tab === 'signin' || tab === 'signup') && allowSignup && (
            <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100/90 p-1 text-xs font-semibold dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => switchTab('signin')}
                className={`btn-interactive rounded-lg py-2 ${
                  tab === 'signin'
                    ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-700 dark:text-indigo-200'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tr('เข้าสู่ระบบ', 'Sign In', '登录')}
              </button>
              <button
                type="button"
                onClick={() => switchTab('signup')}
                className={`btn-interactive rounded-lg py-2 ${
                  tab === 'signup'
                    ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-700 dark:text-indigo-200'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tr('สมัครบัญชีเจ้าของ', 'Create Owner Account', '注册所有者账号')}
              </button>
            </div>
          )}

          {(tab === 'forgot' || tab === 'reset') && (
            <div className="animate-fade-in mb-4 flex items-center gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
              <KeyRound className="h-4 w-4" />
              {tab === 'forgot'
                ? tr('ลืมรหัสผ่าน', 'Forgot Password', '忘记密码')
                : tr('ตั้งรหัสผ่านใหม่', 'Reset Password', '重置密码')}
            </div>
          )}

          <form key={tab} onSubmit={handleSubmit} className="animate-fade-in space-y-4">
            {tab !== 'reset' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {tr('อีเมล', 'Email', '邮箱')}
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="input-smooth w-full rounded-xl border border-slate-200 bg-white/90 py-2.5 pr-3.5 pl-10 text-sm outline-none focus:border-indigo-500 focus:ring-3 focus:ring-indigo-500/15 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-100 dark:focus:ring-indigo-500/25"
                  />
                </div>
              </div>
            )}

            {tab !== 'forgot' && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {tab === 'reset'
                      ? tr('รหัสผ่านใหม่', 'New Password', '新密码')
                      : tr('รหัสผ่าน', 'Password', '密码')}
                  </label>
                  {tab === 'signin' && (
                    <button
                      type="button"
                      onClick={() => switchTab('forgot')}
                      className="text-xs font-medium text-indigo-600 transition-colors hover:text-indigo-700 hover:underline dark:text-indigo-400"
                    >
                      {tr('ลืมรหัสผ่าน?', 'Forgot password?', '忘记密码？')}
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
                    placeholder={tr(
                      'อย่างน้อย 6 ตัวอักษร',
                      'At least 6 characters',
                      '至少 6 个字符'
                    )}
                    className="input-smooth w-full rounded-xl border border-slate-200 bg-white/90 py-2.5 pr-3.5 pl-10 text-sm outline-none focus:border-indigo-500 focus:ring-3 focus:ring-indigo-500/15 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-100 dark:focus:ring-indigo-500/25"
                  />
                </div>
              </div>
            )}

            {tab === 'reset' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {tr('ยืนยันรหัสผ่านใหม่', 'Confirm New Password', '确认新密码')}
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={tr(
                      'กรอกซ้ำอีกครั้ง',
                      'Re-enter password',
                      '再次输入新密码'
                    )}
                    className="input-smooth w-full rounded-xl border border-slate-200 bg-white/90 py-2.5 pr-3.5 pl-10 text-sm outline-none focus:border-indigo-500 focus:ring-3 focus:ring-indigo-500/15 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-100 dark:focus:ring-indigo-500/25"
                  />
                </div>
              </div>
            )}

            {displayedErrorMsg && (
              <div className="animate-fade-in rounded-xl border border-rose-200/80 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300">
                {displayedErrorMsg}
              </div>
            )}

            {infoMsg && (
              <div className="animate-fade-in flex items-start gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{infoMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !configured}
              className="btn-interactive w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-500/25 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting
                ? tr('กำลังดำเนินการ...', 'Processing...', '处理中...')
                : tab === 'signin'
                  ? tr('เข้าสู่ระบบ', 'Sign In', '登录')
                  : tab === 'signup'
                    ? tr('สร้างบัญชีใหม่', 'Create Account', '创建账号')
                    : tab === 'forgot'
                      ? tr('ส่งลิงก์รีเซ็ตรหัสผ่าน', 'Send Reset Link', '发送重置链接')
                      : tr('บันทึกรหัสผ่านใหม่', 'Save New Password', '保存新密码')}
            </button>

            {(tab === 'forgot' || tab === 'reset') && (
              <button
                type="button"
                onClick={() => switchTab('signin')}
                className="btn-interactive w-full rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {tr('กลับหน้าเข้าสู่ระบบ', 'Back to Sign In', '返回登录')}
              </button>
            )}
          </form>

          {!configured && (
            <div className="mt-5 border-t border-slate-100 pt-4 text-center dark:border-slate-800">
              <Link
                href="/"
                className="group inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 transition-colors hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300"
              >
                <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
                {tr(
                  'เข้าดูหน้า MyHub โหมดพรีวิว',
                  'Open MyHub in Preview Mode',
                  '进入 MyHub 预览模式'
                )}
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
