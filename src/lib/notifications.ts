import { localizeKnownDefaultLabel } from './i18n/messages/condoloan.ts';
import { trLocale, type Locale } from './i18n/types.ts';
import {
  getEffectiveBenefitRateForMonth,
  getEffectiveHousingBenefitConfig,
  sortHousingBenefitRates,
} from './condoloan/benefit.ts';
import {
  addMonthsClamped,
  daysBetween,
  formatMilestoneLabel,
  formatThaiDate,
  formatThaiMonthYearFromYm,
  getIsoParts,
  isValidIsoDate,
} from './condoloan/dates.ts';
import {
  calculateLoanProjection,
  getAllLoanAccounts,
  MAIN_LOAN_ACCOUNT_ID,
  toAccountLoanState,
} from './condoloan/engine.ts';
import type { CondoLoanState } from './condoloan/types.ts';

export interface PushNotificationPreferences {
  notifyCondoLoanDue: boolean;
  notifyCondoLoanDueDaysBefore: number;
  notifyCondoLoanRefinance: boolean;
}

export const DEFAULT_PUSH_PREFERENCES: PushNotificationPreferences = {
  notifyCondoLoanDue: true,
  notifyCondoLoanDueDaysBefore: 3,
  notifyCondoLoanRefinance: true,
};

export interface PendingPushNotification {
  appSlug: string;
  dedupKey: string;
  title: string;
  body: string;
  url: string;
  tag: string;
  icon: string;
}

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  deviceLabel: string;
  enabled: boolean;
  notifyCondoLoanDue: boolean;
  notifyCondoLoanDueDaysBefore: number;
  notifyCondoLoanRefinance: boolean;
  lastNotifiedAt: string | null;
  createdAt: string;
}

export const REFINANCE_MILESTONE_DAYS = [90, 60, 30, 7, 0] as const;
export const EXPENSE_RENEWAL_REMINDER_DAYS = [30, 7, 0] as const;
export const RATE_STEP_REMINDER_DAYS = [30, 7] as const;
export const BENEFIT_RATE_REMINDER_DAYS = [7, 0] as const;

const formatThb = (amount: number) =>
  new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 }).format(
    Math.round(amount)
  );

export function clampDueDaysBefore(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_PUSH_PREFERENCES.notifyCondoLoanDueDaysBefore;
  return Math.min(14, Math.max(0, Math.round(num)));
}

export function isValidPushEndpoint(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function detectDeviceLabel(userAgent: string, locale: Locale = 'th'): string {
  const ua = userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Linux/i.test(ua)) return 'Linux';
  return trLocale(locale, 'อุปกรณ์เว็บ', 'Web Browser', '网页浏览器');
}

export function evaluateCondoLoanReminders(
  state: CondoLoanState,
  todayIso: string,
  prefs: PushNotificationPreferences = DEFAULT_PUSH_PREFERENCES,
  locale: Locale = 'th'
): PendingPushNotification[] {
  const accounts = getAllLoanAccounts(state, locale);
  const hasMultipleAccounts = accounts.length > 1;
  const reminders: PendingPushNotification[] = [];
  const rawCondoName = state.config.condoName.trim();
  const condoName = rawCondoName
    ? localizeKnownDefaultLabel(rawCondoName, locale)
    : trLocale(locale, 'คอนโดของฉัน', 'My Condo', '我的公寓');
  const dueDaysBefore = clampDueDaysBefore(prefs.notifyCondoLoanDueDaysBefore);

  const benefitConfig = getEffectiveHousingBenefitConfig(state, locale);
  const sortedBenefitRates = sortHousingBenefitRates(benefitConfig.rateHistory);

  const getMainBenefitNote = (yearMonth: string, totalPaid: number): {
    benefitAmount: number;
    suffix: string;
  } => {
    if (!benefitConfig.enabled || benefitConfig.monthlyClaimOverrides[yearMonth] === false) {
      return { benefitAmount: 0, suffix: '' };
    }
    const { rate } = getEffectiveBenefitRateForMonth(sortedBenefitRates, yearMonth);
    if (rate <= 0) return { benefitAmount: 0, suffix: '' };
    const benefitAmount = Math.min(rate, totalPaid);
    if (benefitAmount <= 0) return { benefitAmount: 0, suffix: '' };
    const netOutOfPocket = Math.max(0, totalPaid - benefitAmount);
    return {
      benefitAmount,
      suffix: trLocale(
        locale,
        ` · ธ.ก.ส. ช่วย ฿${formatThb(benefitAmount)} (จ่ายเอง ฿${formatThb(netOutOfPocket)})`,
        ` · BAAC covers ฿${formatThb(benefitAmount)} (Out-of-pocket ฿${formatThb(netOutOfPocket)})`,
        ` · BAAC 补贴 ฿${formatThb(benefitAmount)}（自付 ฿${formatThb(netOutOfPocket)}）`
      ),
    };
  };

  for (const account of accounts) {
    const accountState = toAccountLoanState(state, account.id);
    if (!accountState) continue;

    const projection = calculateLoanProjection(accountState, todayIso, locale);
    const isMain = account.id === MAIN_LOAN_ACCOUNT_ID;
    const dedupAccountPrefix = isMain ? '' : `${account.id}:`;
    const accountSuffix = hasMultipleAccounts ? ` (${account.name})` : '';
    const scheduleUrl = isMain
      ? '/apps/condo-loan?tab=schedule'
      : `/apps/condo-loan?tab=schedule&account=${encodeURIComponent(account.id)}`;
    const simulatorUrl = isMain
      ? '/apps/condo-loan?tab=simulator'
      : `/apps/condo-loan?tab=simulator&account=${encodeURIComponent(account.id)}`;

    if (prefs.notifyCondoLoanDue) {
      const unpaidRows = projection.rows.filter(
        (row) => row.kind === 'scheduled' && row.status !== 'paid' && row.dueDate
      );

      for (const row of unpaidRows) {
        if (!row.dueDate || row.installmentNumber === null) continue;
        const daysUntil = daysBetween(todayIso, row.dueDate);
        const amountLabel = `฿${formatThb(row.totalPaid)}`;
        const dueDateLabel = formatThaiDate(row.dueDate, locale);
        const benefitMonth = row.dueDate.slice(0, 7);
        const baac = isMain
          ? getMainBenefitNote(benefitMonth, row.totalPaid)
          : { benefitAmount: 0, suffix: '' };

        if (dueDaysBefore > 0 && daysUntil === dueDaysBefore) {
          reminders.push({
            appSlug: 'condo-loan',
            dedupKey: `condo-loan:due:${dedupAccountPrefix}${row.installmentNumber}:${row.dueDate}:pre-${dueDaysBefore}d`,
            title: trLocale(
              locale,
              `CondoLoan · อีก ${daysUntil} วันครบกำหนดจ่ายงวดที่ ${row.installmentNumber}${accountSuffix}`,
              `CondoLoan · Installment #${row.installmentNumber} due in ${daysUntil} day${daysUntil > 1 ? 's' : ''}${accountSuffix}`,
              `CondoLoan · 第${row.installmentNumber}期将在 ${daysUntil} 天后到期${accountSuffix}`
            ),
            body: trLocale(
              locale,
              `${condoName} · ครบกำหนด ${dueDateLabel} ยอดผ่อน ${amountLabel}${baac.suffix}`,
              `${condoName} · Due ${dueDateLabel}, payment ${amountLabel}${baac.suffix}`,
              `${condoName} · 到期日 ${dueDateLabel}，应还 ${amountLabel}${baac.suffix}`
            ),
            url: scheduleUrl,
            tag: `condoloan-due-${account.id}-${row.installmentNumber}`,
            icon: '/icons/shortcut-condoloan.png',
          });
        } else if (daysUntil === 0) {
          reminders.push({
            appSlug: 'condo-loan',
            dedupKey: `condo-loan:due:${dedupAccountPrefix}${row.installmentNumber}:${row.dueDate}:today`,
            title: trLocale(
              locale,
              `CondoLoan · วันนี้ครบกำหนดจ่ายงวดที่ ${row.installmentNumber}${accountSuffix}`,
              `CondoLoan · Installment #${row.installmentNumber} is due today${accountSuffix}`,
              `CondoLoan · 第${row.installmentNumber}期今日到期${accountSuffix}`
            ),
            body: trLocale(
              locale,
              `${condoName} · ยอดผ่อน ${amountLabel}${baac.suffix} แตะเพื่อบันทึกการจ่าย`,
              `${condoName} · Payment ${amountLabel}${baac.suffix}. Tap to record payment.`,
              `${condoName} · 应还 ${amountLabel}${baac.suffix}，点击记录还款。`
            ),
            url: scheduleUrl,
            tag: `condoloan-due-${account.id}-${row.installmentNumber}`,
            icon: '/icons/shortcut-condoloan.png',
          });
        } else if (daysUntil === -1) {
          reminders.push({
            appSlug: 'condo-loan',
            dedupKey: `condo-loan:due:${dedupAccountPrefix}${row.installmentNumber}:${row.dueDate}:overdue-1d`,
            title: trLocale(
              locale,
              `CondoLoan · เลยกำหนดจ่ายงวดที่ ${row.installmentNumber} แล้ว 1 วัน${accountSuffix}`,
              `CondoLoan · Installment #${row.installmentNumber} is 1 day overdue${accountSuffix}`,
              `CondoLoan · 第${row.installmentNumber}期已逾期 1 天${accountSuffix}`
            ),
            body: trLocale(
              locale,
              `${condoName} · ครบกำหนดเมื่อ ${dueDateLabel} ยอด ${amountLabel}${baac.suffix}`,
              `${condoName} · Was due ${dueDateLabel}, amount ${amountLabel}${baac.suffix}`,
              `${condoName} · 原到期日 ${dueDateLabel}，金额 ${amountLabel}${baac.suffix}`
            ),
            url: scheduleUrl,
            tag: `condoloan-overdue-${account.id}-${row.installmentNumber}`,
            icon: '/icons/shortcut-condoloan.png',
          });
        }
      }

      // Monthly BAAC claim receipt reminder (1 day after a main-loan installment is paid)
      if (isMain && benefitConfig.enabled) {
        const paidMainScheduled = projection.rows.filter(
          (row) => row.kind === 'scheduled' && row.status === 'paid' && row.paidDate
        );
        for (const row of paidMainScheduled) {
          if (!row.paidDate || row.installmentNumber === null) continue;
          if (daysBetween(row.paidDate, todayIso) !== 1) continue;
          const benefitMonth = (row.dueDate ?? row.paidDate).slice(0, 7);
          const { benefitAmount } = getMainBenefitNote(benefitMonth, row.totalPaid);
          if (benefitAmount <= 0) continue;

          const ymLabel = formatThaiMonthYearFromYm(benefitMonth, locale);
          reminders.push({
            appSlug: 'condo-loan',
            dedupKey: `condo-loan:baac-claim:${benefitMonth}`,
            title: trLocale(
              locale,
              `CondoLoan · อย่าลืมส่งใบเสร็จเบิกสวัสดิการ ธ.ก.ส. (${ymLabel})`,
              `CondoLoan · Submit BAAC Housing Benefit Receipt (${ymLabel})`,
              `CondoLoan · 请记得提交 BAAC 购房补贴收据（${ymLabel}）`
            ),
            body: trLocale(
              locale,
              `${condoName} · ชำระงวดที่ ${row.installmentNumber} แล้ว เบิกสิทธิ์ได้ ฿${formatThb(benefitAmount)} แตะเพื่อแนบใบเสร็จ`,
              `${condoName} · Installment #${row.installmentNumber} paid. Claim ฿${formatThb(benefitAmount)} — tap to attach receipt.`,
              `${condoName} · 第${row.installmentNumber}期已支付，可申领 ฿${formatThb(benefitAmount)}，点击上传收据。`
            ),
            url: '/apps/condo-loan?tab=documents',
            tag: `condoloan-baac-claim-${benefitMonth}`,
            icon: '/icons/shortcut-condoloan.png',
          });
        }
      }
    }

    if (prefs.notifyCondoLoanRefinance && projection.summary.remainingPrincipal > 0) {
      const { targetDate, daysRemaining, milestoneMonths } = projection.summary.refinance;
      if ((REFINANCE_MILESTONE_DAYS as readonly number[]).includes(daysRemaining)) {
        const milestoneLabel = formatMilestoneLabel(milestoneMonths, locale);
        const balanceLabel = `฿${formatThb(projection.summary.remainingPrincipal)}`;
        const title =
          daysRemaining === 0
            ? trLocale(
                locale,
                `CondoLoan · ครบกำหนด ${milestoneLabel} Refinance / Retention แล้ววันนี้${accountSuffix}`,
                `CondoLoan · ${milestoneLabel} Refinance / Retention Milestone Today${accountSuffix}`,
                `CondoLoan · 今日到达 ${milestoneLabel} 转贷 / 续约节点${accountSuffix}`
              )
            : trLocale(
                locale,
                `CondoLoan · อีก ${daysRemaining} วันครบกำหนด ${milestoneLabel} Refinance${accountSuffix}`,
                `CondoLoan · ${daysRemaining} days until ${milestoneLabel} Refinance${accountSuffix}`,
                `CondoLoan · 距离 ${milestoneLabel} 转贷节点还有 ${daysRemaining} 天${accountSuffix}`
              );

        reminders.push({
          appSlug: 'condo-loan',
          dedupKey: `condo-loan:refinance:${dedupAccountPrefix}${targetDate}:${daysRemaining}d`,
          title,
          body: trLocale(
            locale,
            `${condoName} · เงินต้นคงเหลือ ${balanceLabel} (เป้าหมาย ${formatThaiDate(targetDate, locale)})`,
            `${condoName} · Remaining principal ${balanceLabel} (Target ${formatThaiDate(targetDate, locale)})`,
            `${condoName} · 剩余本金 ${balanceLabel}（目标日期 ${formatThaiDate(targetDate, locale)}）`
          ),
          url: simulatorUrl,
          tag: `condoloan-refinance-${account.id}-${targetDate}`,
          icon: '/icons/shortcut-condoloan.png',
        });
      }

      // Rate tier step-up alerts (30d / 7d before an interest tier changes, avoiding duplicate alerts on exact refinance milestone date)
      const sortedTiers = [...account.config.rateSchedule].sort(
        (a, b) => a.fromMonth - b.fromMonth
      );
      const { year: startY, month: startM, day: startD } = getIsoParts(
        account.config.startDate
      );
      for (let idx = 1; idx < sortedTiers.length; idx += 1) {
        const prevTier = sortedTiers[idx - 1];
        const tier = sortedTiers[idx];
        if (Math.abs(tier.annualRate - prevTier.annualRate) < 0.001) continue;
        const effectiveDate = addMonthsClamped(
          startY,
          startM,
          startD,
          Math.max(0, Math.round(tier.fromMonth) - 1)
        );
        if (effectiveDate === targetDate) continue;
        const daysUntil = daysBetween(todayIso, effectiveDate);
        if ((RATE_STEP_REMINDER_DAYS as readonly number[]).includes(daysUntil)) {
          reminders.push({
            appSlug: 'condo-loan',
            dedupKey: `condo-loan:rate-step:${dedupAccountPrefix}${tier.fromMonth}:${effectiveDate}:${daysUntil}d`,
            title: trLocale(
              locale,
              `CondoLoan · อีก ${daysUntil} วันดอกเบี้ยปรับเป็น ${tier.annualRate.toFixed(2)}%${accountSuffix}`,
              `CondoLoan · Interest rate steps to ${tier.annualRate.toFixed(2)}% in ${daysUntil}d${accountSuffix}`,
              `CondoLoan · ${daysUntil} 天后利率将调整为 ${tier.annualRate.toFixed(2)}%${accountSuffix}`
            ),
            body: trLocale(
              locale,
              `${condoName} · ${tier.label} (${prevTier.annualRate.toFixed(2)}% → ${tier.annualRate.toFixed(2)}%) เริ่ม ${formatThaiDate(effectiveDate, locale)}`,
              `${condoName} · ${tier.label} (${prevTier.annualRate.toFixed(2)}% → ${tier.annualRate.toFixed(2)}%) starting ${formatThaiDate(effectiveDate, locale)}`,
              `${condoName} · ${tier.label}（${prevTier.annualRate.toFixed(2)}% → ${tier.annualRate.toFixed(2)}%）自 ${formatThaiDate(effectiveDate, locale)} 起生效`
            ),
            url: simulatorUrl,
            tag: `condoloan-rate-step-${account.id}-${tier.fromMonth}`,
            icon: '/icons/shortcut-condoloan.png',
          });
        }
      }
    }
  }

  // BAAC housing benefit rate adjustment alerts (7d before & on effective 1st of month)
  if (prefs.notifyCondoLoanDue && benefitConfig.enabled && sortedBenefitRates.length > 1) {
    for (let idx = 1; idx < sortedBenefitRates.length; idx += 1) {
      const entry = sortedBenefitRates[idx];
      const effectiveIso = `${entry.effectiveMonth}-01`;
      if (!isValidIsoDate(effectiveIso)) continue;
      const daysUntil = daysBetween(todayIso, effectiveIso);
      if ((BENEFIT_RATE_REMINDER_DAYS as readonly number[]).includes(daysUntil)) {
        const ymLabel = formatThaiMonthYearFromYm(entry.effectiveMonth, locale);
        const rateLabel = trLocale(
          locale,
          `฿${formatThb(entry.monthlyAmount)}/ด.`,
          `฿${formatThb(entry.monthlyAmount)}/mo`,
          `฿${formatThb(entry.monthlyAmount)}/月`
        );
        const title =
          daysUntil === 0
            ? trLocale(
                locale,
                `CondoLoan · สวัสดิการ ธ.ก.ส. ปรับเป็น ${rateLabel} เริ่มเดือนนี้`,
                `CondoLoan · BAAC benefit updates to ${rateLabel} this month`,
                `CondoLoan · BAAC 购房补贴本月起调整为 ${rateLabel}`
              )
            : trLocale(
                locale,
                `CondoLoan · อีก ${daysUntil} วันสวัสดิการ ธ.ก.ส. ปรับเป็น ${rateLabel}`,
                `CondoLoan · BAAC benefit updates to ${rateLabel} in ${daysUntil}d`,
                `CondoLoan · ${daysUntil} 天后 BAAC 购房补贴调整为 ${rateLabel}`
              );
        reminders.push({
          appSlug: 'condo-loan',
          dedupKey: `condo-loan:baac-rate:${entry.effectiveMonth}:${daysUntil}d`,
          title,
          body: trLocale(
            locale,
            `${condoName} · มีผลตั้งแต่ ${ymLabel}${entry.note ? ` (${entry.note})` : ''}`,
            `${condoName} · Effective from ${ymLabel}${entry.note ? ` (${entry.note})` : ''}`,
            `${condoName} · 自 ${ymLabel} 起生效${entry.note ? `（${entry.note}）` : ''}`
          ),
          url: '/apps/condo-loan?tab=dashboard',
          tag: `condoloan-baac-rate-${entry.effectiveMonth}`,
          icon: '/icons/shortcut-condoloan.png',
        });
      }
    }
  }

  // Recurring condo expense renewals (property-level, e.g., annual common fee, 3-year fire insurance)
  if (prefs.notifyCondoLoanDue) {
    for (const exp of state.expenses) {
      if (!exp.nextDueDate || !isValidIsoDate(exp.nextDueDate)) continue;
      const daysUntil = daysBetween(todayIso, exp.nextDueDate);
      if ((EXPENSE_RENEWAL_REMINDER_DAYS as readonly number[]).includes(daysUntil)) {
        const dueLabel = formatThaiDate(exp.nextDueDate, locale);
        const amountLabel = `฿${formatThb(exp.amount)}`;
        const title =
          daysUntil === 0
            ? trLocale(
                locale,
                `CondoLoan · วันนี้ครบกำหนด ${exp.title}`,
                `CondoLoan · ${exp.title} is due today`,
                `CondoLoan · ${exp.title} 今日到期`
              )
            : trLocale(
                locale,
                `CondoLoan · อีก ${daysUntil} วันครบกำหนด ${exp.title}`,
                `CondoLoan · ${exp.title} due in ${daysUntil}d`,
                `CondoLoan · ${exp.title} 将于 ${daysUntil} 天后到期`
              );
        reminders.push({
          appSlug: 'condo-loan',
          dedupKey: `condo-loan:expense:${exp.id}:${exp.nextDueDate}:${daysUntil}d`,
          title,
          body: trLocale(
            locale,
            `${condoName} · กำหนด ${dueLabel} (รอบก่อน ${amountLabel})`,
            `${condoName} · Due ${dueLabel} (Last paid ${amountLabel})`,
            `${condoName} · 到期日 ${dueLabel}（上次金额 ${amountLabel}）`
          ),
          url: '/apps/condo-loan?tab=expenses',
          tag: `condoloan-exp-${exp.id}`,
          icon: '/icons/shortcut-condoloan.png',
        });
      }
    }
  }

  return reminders;
}
