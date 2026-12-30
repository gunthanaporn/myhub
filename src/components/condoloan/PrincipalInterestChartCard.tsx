'use client';

import React, { useEffect, useState } from 'react';
import { Award, BarChart3, Percent, Sparkles } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useLanguage } from '@/components/LanguageProvider';
import { useTheme } from '@/components/ThemeProvider';
import { Reveal, usePrefersReducedMotion } from '@/components/ui/MotionPrimitives';
import {
  formatDisplayYearLabel,
  formatThaiMonthYear,
} from '@/lib/condoloan/dates';
import type {
  AmortizationBreakdownResult,
  YearlyAmortizationPoint,
} from '@/lib/condoloan/types';
import type { Locale } from '@/lib/i18n/types';
import {
  formatPercent,
  formatThb,
  formatThbCompact,
  getChartPalette,
} from './formatters';

interface PrincipalInterestChartCardProps {
  breakdown: AmortizationBreakdownResult;
  isCombinedView: boolean;
}

type BreakdownChartMode = 'amount' | 'percent';

function BreakdownTooltip({
  active,
  payload,
  locale,
  tr,
}: {
  active?: boolean;
  payload?: Array<{ payload?: YearlyAmortizationPoint }>;
  locale: Locale;
  tr: (th: string, en: string, zh: string) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-xl border border-stone-200 bg-white/95 p-3 shadow-lg shadow-stone-900/5 backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-bold text-stone-900 dark:text-slate-100">
          {locale === 'th'
            ? `ปี พ.ศ. ${pt.beYear} (${pt.year})`
            : formatDisplayYearLabel(pt.year, locale)}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            pt.isPrincipalAhead
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
          }`}
        >
          {pt.isPrincipalAhead
            ? tr('ตัดต้นชนะดอกแล้ว', 'Principal > Interest', '本金已超利息')
            : tr('ดอกเบี้ยมากกว่าต้น', 'Interest > Principal', '利息高于本金')}
        </span>
      </div>

      <div className="mt-2 space-y-1 text-xs tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-[#3f7660] dark:bg-emerald-400" />
            {tr('ตัดเงินต้น', 'Principal', '偿还本金')} ({formatPercent(pt.principalSharePercent, 1)})
          </span>
          <span className="font-bold text-emerald-800 dark:text-emerald-300">
            ฿{formatThb(pt.principalPaid, 0, locale)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
            <span className="h-2 w-2 rounded-full bg-amber-500 dark:bg-amber-400" />
            {tr('จ่ายดอกเบี้ย', 'Interest', '支付利息')} ({formatPercent(pt.interestSharePercent, 1)})
          </span>
          <span className="font-semibold text-amber-700 dark:text-amber-300">
            ฿{formatThb(pt.interestPaid, 0, locale)}
          </span>
        </div>
        {pt.extraPaid > 0 && (
          <div className="flex items-center justify-between gap-4 text-[11px] text-sky-700 dark:text-sky-300">
            <span>{tr('รวมยอดโปะเพิ่มในปีนี้', 'Extra paid this year', '本年提前还款合计')}</span>
            <span className="font-semibold">+฿{formatThb(pt.extraPaid, 0, locale)}</span>
          </div>
        )}
        <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-stone-100 pt-1.5 text-[11px] dark:border-slate-800">
          <span className="text-stone-500 dark:text-slate-400">
            {tr('เงินต้นคงเหลือปลายปี', 'Year-end Principal', '年末剩余本金')}
          </span>
          <span className="font-bold text-stone-900 dark:text-slate-100">
            ฿{formatThb(pt.endingPrincipal, 0, locale)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function PrincipalInterestChartCard({
  breakdown,
  isCombinedView,
}: PrincipalInterestChartCardProps) {
  const { locale, tr } = useLanguage();
  const { theme } = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [mode, setMode] = useState<BreakdownChartMode>('amount');
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setIsMounted(true));
    return () => window.cancelAnimationFrame(id);
  }, []);

  if (breakdown.yearlyPoints.length === 0) return null;

  const isDark = theme === 'dark';
  const palette = getChartPalette(isDark);
  const principalColor = isDark ? '#34d399' : '#3f7660';
  const interestColor = isDark ? '#f59e0b' : '#d97706';

  const { crossoverYear, crossoverInstallment, alreadyPrincipalAheadFromStart } = breakdown;
  const crossoverLabel = crossoverYear
    ? formatDisplayYearLabel(crossoverYear.year, locale)
    : '';

  return (
    <Reveal delay={90}>
      <section
        aria-label={tr(
          'กราฟจุดตัดเงินต้นชนะดอกเบี้ย',
          'Principal vs interest crossover chart',
          '本金超过利息交叉点图表'
        )}
        className="surface-card-warm rounded-2xl p-5 sm:p-6"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#3f7660] dark:bg-emerald-950/60 dark:text-emerald-300">
              {mode === 'percent' ? (
                <Percent className="h-4 w-4" />
              ) : (
                <BarChart3 className="h-4 w-4" />
              )}
            </span>
            <div>
              <h3 className="text-sm font-bold text-stone-900 sm:text-base dark:text-slate-100">
                {tr(
                  'สัดส่วนตัดเงินต้น vs จ่ายดอกเบี้ยรายปี (จุดตัดเงินต้นชนะดอกเบี้ย)',
                  'Annual Principal vs Interest (Crossover Point)',
                  '年度本金与利息比例（本金超越利息交叉点）'
                )}
              </h3>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
                {isCombinedView
                  ? tr(
                      'ภาพรวมรายปีทุกบัญชี เพื่อดูจุดเปลี่ยนที่เงินค่างวดเริ่มตัดเงินต้นได้มากกว่าดอกเบี้ย',
                      'Yearly overview across all accounts showing when principal overtakes interest.',
                      '全部账户年度汇总，直观查看月供本金开始超过利息的转折点。'
                    )
                  : tr(
                      'แสดงสัดส่วนตัดเงินต้นเทียบกับดอกเบี้ยตลอดสัญญา เพื่อติดตามจุดเปลี่ยนเงินต้นชนะดอกเบี้ย',
                      'Yearly breakdown of principal vs interest across the loan term.',
                      '展示整个贷款周期内每年本金与利息占比，追踪本金反超利息的节点。'
                    )}
              </p>
            </div>
          </div>

          <div className="inline-flex self-start rounded-xl bg-stone-100/90 p-1 text-xs font-medium dark:bg-slate-800">
            <button
              type="button"
              id="pi-chart-mode-amount"
              onClick={() => setMode('amount')}
              className={`btn-interactive rounded-lg px-3 py-1.5 ${
                mode === 'amount'
                  ? 'bg-white text-stone-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                  : 'text-stone-500 hover:text-stone-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tr('ยอดรายปี (บาท)', 'Yearly (THB)', '年度金额（泰铢）')}
            </button>
            <button
              type="button"
              id="pi-chart-mode-percent"
              onClick={() => setMode('percent')}
              className={`btn-interactive rounded-lg px-3 py-1.5 ${
                mode === 'percent'
                  ? 'bg-white text-stone-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                  : 'text-stone-500 hover:text-stone-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tr('สัดส่วน 100%', '100% Share', '100% 占比')}
            </button>
          </div>
        </div>

        {/* Crossover Milestone Callout */}
        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-emerald-200/75 bg-gradient-to-r from-emerald-50/75 via-white to-amber-50/35 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between dark:border-emerald-900/50 dark:from-emerald-950/30 dark:via-slate-900/70 dark:to-amber-950/20">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-100/90 text-[#3f7660] dark:bg-emerald-900/60 dark:text-emerald-300">
              {alreadyPrincipalAheadFromStart ? (
                <Sparkles className="h-3.5 w-3.5" />
              ) : (
                <Award className="h-3.5 w-3.5" />
              )}
            </span>
            <div>
              {crossoverYear ? (
                <>
                  <div className="font-bold text-stone-900 dark:text-slate-100">
                    {alreadyPrincipalAheadFromStart
                      ? tr(
                          `ยอดเยี่ยม! ตัดเงินต้นชนะดอกเบี้ยตั้งแต่ปีแรก (${crossoverLabel})`,
                          `Great! Principal beats interest from year one (${crossoverLabel})`,
                          `太棒了！从第一年（${crossoverLabel}）起本金就超过了利息`
                        )
                      : tr(
                          `จุดตัดเงินต้นชนะดอกเบี้ย: ปี ${crossoverLabel} (${crossoverYear.year})`,
                          `Principal overtakes interest in ${crossoverLabel}`,
                          `本金超越利息年份：${crossoverLabel}`
                        )}
                  </div>
                  <p className="mt-0.5 text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
                    {tr(`ในปี ${crossoverLabel} ตัดต้น `, `In ${crossoverLabel}: principal `, `${crossoverLabel} 偿还本金 `)}
                    <strong className="text-[#3f7660] dark:text-emerald-400">
                      {formatPercent(crossoverYear.principalSharePercent, 1)}
                    </strong>{' '}
                    (฿{formatThb(crossoverYear.principalPaid, 0, locale)}){' '}
                    {tr('vs ดอกเบี้ย', 'vs interest', '对比利息')} ฿
                    {formatThb(crossoverYear.interestPaid, 0, locale)}
                    {crossoverInstallment && (
                      <>
                        {' '}
                        ·{' '}
                        {tr(
                          `งวดแรกที่ต้นชนะดอก: งวดที่ ${crossoverInstallment.installmentNumber} (${formatThaiMonthYear(crossoverInstallment.effectiveDate, locale)})`,
                          `First month ahead: #${crossoverInstallment.installmentNumber} (${formatThaiMonthYear(crossoverInstallment.effectiveDate, locale)})`,
                          `首次本金超利息：第 ${crossoverInstallment.installmentNumber} 期（${formatThaiMonthYear(crossoverInstallment.effectiveDate, locale)}）`
                        )}
                      </>
                    )}
                  </p>
                </>
              ) : (
                <div className="font-semibold text-amber-800 dark:text-amber-300">
                  {tr(
                    'ยังไม่พบจุดตัดเงินต้นชนะดอกเบี้ยในช่วงสัญญานี้ ลองเพิ่มยอดโปะในหน้า Simulator',
                    'No principal crossover found in this term. Try simulating extra payments in the Simulator tab.',
                    '当前贷款期限内尚未出现本金超越利息的交叉点，可在“模拟器”中试算提前还款。'
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="shrink-0 text-left sm:text-right text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
            <div>
              {tr('ตลอดสัญญาตัดต้น', 'Lifetime principal', '全期本金占比')}{' '}
              {formatPercent(breakdown.lifetimePrincipalPercent, 1)}
            </div>
            <div className="text-amber-700 dark:text-amber-400">
              {tr('ดอกเบี้ยรวม', 'Total interest', '总利息')}{' '}
              {formatPercent(breakdown.lifetimeInterestPercent, 1)} (฿
              {formatThb(breakdown.totalLifetimeInterest, 0, locale)})
            </div>
          </div>
        </div>

        {/* Legend */}
        <div className="mt-3.5 flex flex-wrap items-center gap-4 text-xs text-stone-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
            <span
              className="h-2.5 w-2.5 rounded-xs"
              style={{ backgroundColor: principalColor }}
            />
            {tr('ตัดเงินต้น (Principal)', 'Principal', '偿还本金')}
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
            <span
              className="h-2.5 w-2.5 rounded-xs"
              style={{ backgroundColor: interestColor }}
            />
            {tr('จ่ายดอกเบี้ย (Interest)', 'Interest', '支付利息')}
          </span>
          {crossoverYear && !alreadyPrincipalAheadFromStart && (
            <span className="inline-flex items-center gap-1.5 text-[#3f7660] dark:text-emerald-400">
              <span className="h-0.5 w-4 border-t-2 border-dashed border-[#3f7660] dark:border-emerald-400" />
              {tr(`เส้นจุดตัด ${crossoverLabel}`, `Crossover ${crossoverLabel}`, `交叉点 ${crossoverLabel}`)}
            </span>
          )}
        </div>

        {/* Bar Chart */}
        <div className="mt-4 h-[270px] w-full">
          {isMounted ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={breakdown.yearlyPoints}
                margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={palette.grid}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: palette.axis }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={18}
                />
                <YAxis
                  domain={mode === 'percent' ? [0, 100] : ['auto', 'auto']}
                  tickFormatter={(v: number) =>
                    mode === 'percent' ? `${v}%` : `฿${formatThbCompact(v, locale)}`
                  }
                  tick={{ fontSize: 11, fill: palette.axis }}
                  tickLine={false}
                  axisLine={false}
                  width={mode === 'percent' ? 44 : 68}
                />
                <Tooltip content={<BreakdownTooltip locale={locale} tr={tr} />} />
                {mode === 'percent' && (
                  <ReferenceLine
                    y={50}
                    stroke={palette.axis}
                    strokeDasharray="4 4"
                    label={{
                      value: tr('50% ต้น = ดอก', '50% Equal', '50% 均等线'),
                      position: 'insideTopRight',
                      fill: palette.axis,
                      fontSize: 10,
                    }}
                  />
                )}
                {crossoverYear && !alreadyPrincipalAheadFromStart && (
                  <ReferenceLine
                    x={crossoverYear.label}
                    stroke={principalColor}
                    strokeDasharray="4 4"
                    label={{
                      value: tr(`จุดตัด ${crossoverLabel}`, `Crossover ${crossoverLabel}`, `交叉 ${crossoverLabel}`),
                      position: 'top',
                      fill: principalColor,
                      fontSize: 10,
                    }}
                  />
                )}
                <Bar
                  dataKey={mode === 'percent' ? 'principalSharePercent' : 'principalPaid'}
                  stackId="pi"
                  name={tr('ตัดเงินต้น', 'Principal', '偿还本金')}
                  fill={principalColor}
                  radius={[0, 0, 3, 3]}
                  isAnimationActive={!reducedMotion}
                  animationDuration={360}
                />
                <Bar
                  dataKey={mode === 'percent' ? 'interestSharePercent' : 'interestPaid'}
                  stackId="pi"
                  name={tr('จ่ายดอกเบี้ย', 'Interest', '支付利息')}
                  fill={interestColor}
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={!reducedMotion}
                  animationDuration={380}
                />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="skeleton-shimmer h-full w-full rounded-xl" />
          )}
        </div>
      </section>
    </Reveal>
  );
}
