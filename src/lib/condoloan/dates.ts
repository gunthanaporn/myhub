import type { Locale } from '../i18n/types.ts';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export const THAI_SHORT_MONTHS = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
] as const;

export const THAI_FULL_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
] as const;

export const EN_SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const EN_FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const ZH_SHORT_MONTHS = [
  '1月',
  '2月',
  '3月',
  '4月',
  '5月',
  '6月',
  '7月',
  '8月',
  '9月',
  '10月',
  '11月',
  '12月',
] as const;

export const ZH_FULL_MONTHS = [
  '1月',
  '2月',
  '3月',
  '4月',
  '5月',
  '6月',
  '7月',
  '8月',
  '9月',
  '10月',
  '11月',
  '12月',
] as const;

export function getShortMonths(locale: Locale = 'th'): readonly string[] {
  if (locale === 'en') return EN_SHORT_MONTHS;
  if (locale === 'zh') return ZH_SHORT_MONTHS;
  return THAI_SHORT_MONTHS;
}

export function getFullMonths(locale: Locale = 'th'): readonly string[] {
  if (locale === 'en') return EN_FULL_MONTHS;
  if (locale === 'zh') return ZH_FULL_MONTHS;
  return THAI_FULL_MONTHS;
}

export function formatDisplayYear(ceYear: number, locale: Locale = 'th'): number {
  return locale === 'th' ? ceYear + 543 : ceYear;
}

export function formatDisplayYearLabel(ceYear: number, locale: Locale = 'th'): string {
  if (locale === 'en') return String(ceYear);
  if (locale === 'zh') return `${ceYear}年`;
  return `พ.ศ. ${ceYear + 543}`;
}

export function formatDisplayShortYearLabel(ceYear: number, locale: Locale = 'th'): string {
  if (locale === 'en') return String(ceYear);
  if (locale === 'zh') return `${ceYear}年`;
  return `พ.ศ. ${String(ceYear + 543).slice(-2)}`;
}

export function isValidIsoDate(str: string): boolean {
  if (typeof str !== 'string') return false;
  const match = ISO_DATE_RE.exec(str.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInYear(year: number): number {
  return isLeapYear(year) ? 366 : 365;
}

export function parseIsoDate(iso: string): Date {
  const match = ISO_DATE_RE.exec(iso.trim());
  if (!match) {
    return new Date(Date.UTC(2026, 0, 1));
  }
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

export function getIsoParts(iso: string): { year: number; month: number; day: number } {
  const d = parseIsoDate(iso);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

export function formatIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysBetween(fromIso: string, toIso: string): number {
  const fromMs = parseIsoDate(fromIso).getTime();
  const toMs = parseIsoDate(toIso).getTime();
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

export function daysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function addMonthsClamped(
  year: number,
  month1Based: number,
  day: number,
  addMonths: number
): string {
  const totalMonths = year * 12 + (month1Based - 1) + addMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const maxDay = daysInMonth(targetYear, targetMonth);
  const clampedDay = Math.min(Math.max(1, day), maxDay);
  return formatIsoDate(new Date(Date.UTC(targetYear, targetMonth - 1, clampedDay)));
}

export function addMonthsToIso(iso: string, addMonths: number): string {
  const { year, month, day } = getIsoParts(iso);
  return addMonthsClamped(year, month, day, addMonths);
}

export function getFirstDueDate(
  startDate: string,
  dueDay: number,
  firstDueDateOverride?: string | null
): string {
  if (
    firstDueDateOverride &&
    isValidIsoDate(firstDueDateOverride) &&
    firstDueDateOverride >= startDate
  ) {
    return firstDueDateOverride;
  }
  const { year, month } = getIsoParts(startDate);
  const clampedDue = Math.min(Math.max(1, Math.round(dueDay)), 31);
  const sameMonthDue = addMonthsClamped(year, month, clampedDue, 0);
  if (daysBetween(startDate, sameMonthDue) >= 15) {
    return sameMonthDue;
  }
  return addMonthsClamped(year, month, clampedDue, 1);
}

export function getInstallmentDueDate(
  startDate: string,
  dueDay: number,
  installmentNumber: number,
  firstDueDateOverride?: string | null
): string {
  const firstDue = getFirstDueDate(startDate, dueDay, firstDueDateOverride);
  if (installmentNumber <= 1) {
    return firstDue;
  }
  const { year, month } = getIsoParts(firstDue);
  const clampedDue = Math.min(Math.max(1, Math.round(dueDay)), 31);
  return addMonthsClamped(year, month, clampedDue, Math.max(0, installmentNumber - 1));
}

export function getBangkokTodayIso(now?: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now ?? new Date());
}

export function formatThaiDate(iso: string | null, locale: Locale = 'th'): string {
  if (!iso || !isValidIsoDate(iso)) return '-';
  const { year, month, day } = getIsoParts(iso);
  if (locale === 'en') {
    return `${day} ${EN_SHORT_MONTHS[month - 1]} ${year}`;
  }
  if (locale === 'zh') {
    return `${year}年${month}月${day}日`;
  }
  const beYear = year + 543;
  return `${day} ${THAI_SHORT_MONTHS[month - 1]} ${beYear}`;
}

export function formatThaiMonthYear(iso: string, locale: Locale = 'th'): string {
  if (!isValidIsoDate(iso)) return '-';
  const { year, month } = getIsoParts(iso);
  if (locale === 'en') {
    return `${EN_SHORT_MONTHS[month - 1]} ${year}`;
  }
  if (locale === 'zh') {
    return `${year}年${month}月`;
  }
  const beYear = year + 543;
  return `${THAI_SHORT_MONTHS[month - 1]} ${beYear}`;
}

const YEAR_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isValidYearMonth(str: string): boolean {
  if (typeof str !== 'string') return false;
  const match = YEAR_MONTH_RE.exec(str.trim());
  if (!match) return false;
  const year = Number(match[1]);
  return year >= 1900 && year <= 2200;
}

export function parseYearMonth(ym: string): { year: number; month: number } | null {
  const match = YEAR_MONTH_RE.exec(ym.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1900 || year > 2200 || month < 1 || month > 12) return null;
  return { year, month };
}

export function formatThaiMonthYearFromYm(
  ym: string | null | undefined,
  locale: Locale = 'th'
): string {
  if (!ym) return '-';
  const parsed = parseYearMonth(ym);
  if (!parsed) return '-';
  if (locale === 'en') {
    return `${EN_SHORT_MONTHS[parsed.month - 1]} ${parsed.year}`;
  }
  if (locale === 'zh') {
    return `${parsed.year}年${parsed.month}月`;
  }
  return `${THAI_SHORT_MONTHS[parsed.month - 1]} ${parsed.year + 543}`;
}

export function formatThaiFullMonthYearFromYm(
  ym: string | null | undefined,
  locale: Locale = 'th'
): string {
  if (!ym) return '-';
  const parsed = parseYearMonth(ym);
  if (!parsed) return '-';
  if (locale === 'en') {
    return `${EN_FULL_MONTHS[parsed.month - 1]} ${parsed.year}`;
  }
  if (locale === 'zh') {
    return `${parsed.year}年${parsed.month}月`;
  }
  return `${THAI_FULL_MONTHS[parsed.month - 1]} ${parsed.year + 543}`;
}

export function formatThaiShortYear(iso: string, locale: Locale = 'th'): string {
  if (!isValidIsoDate(iso)) return '-';
  const { year } = getIsoParts(iso);
  if (locale === 'en' || locale === 'zh') {
    return `${String(year).slice(-2)}`;
  }
  return `${String(year + 543).slice(-2)}`;
}

export function formatMonthsToThaiDuration(
  totalMonths: number,
  locale: Locale = 'th'
): string {
  const safe = Math.max(0, Math.round(totalMonths));
  const years = Math.floor(safe / 12);
  const months = safe % 12;
  if (locale === 'en') {
    const yLabel = `${years} yr${years === 1 ? '' : 's'}`;
    const mLabel = `${months} mo${months === 1 ? '' : 's'}`;
    if (years > 0 && months > 0) return `${yLabel} ${mLabel}`;
    if (years > 0) return yLabel;
    return mLabel;
  }
  if (locale === 'zh') {
    if (years > 0 && months > 0) return `${years}年${months}个月`;
    if (years > 0) return `${years}年`;
    return `${months}个月`;
  }
  if (years > 0 && months > 0) return `${years} ปี ${months} เดือน`;
  if (years > 0) return `${years} ปี`;
  return `${months} เดือน`;
}

export function formatMilestoneLabel(
  milestoneMonths: number,
  locale: Locale = 'th'
): string {
  const safe = Math.max(1, Math.round(milestoneMonths));
  const years = Math.floor(safe / 12);
  const months = safe % 12;
  if (locale === 'en') {
    if (months === 0) return `${years} yr${years === 1 ? '' : 's'}`;
    if (years > 0) {
      return `${years} yr${years === 1 ? '' : 's'} ${months} mo${months === 1 ? '' : 's'}`;
    }
    return `${safe} mo${safe === 1 ? '' : 's'}`;
  }
  if (locale === 'zh') {
    if (months === 0) return `${years}年`;
    if (years > 0) return `${years}年${months}个月`;
    return `${safe}个月`;
  }
  if (months === 0) {
    return `${years} ปี`;
  }
  if (years > 0) {
    return `${years} ปี ${months} เดือน`;
  }
  return `${safe} เดือน`;
}

export const formatLocaleDate = formatThaiDate;
export const formatLocaleMonthYear = formatThaiMonthYear;
export const formatLocaleMonthYearFromYm = formatThaiMonthYearFromYm;
export const formatLocaleFullMonthYearFromYm = formatThaiFullMonthYearFromYm;
export const formatMonthsDuration = formatMonthsToThaiDuration;
