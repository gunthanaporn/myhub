'use client';

import React, { useMemo, useState } from 'react';
import {
  BellRing,
  Download,
  Paperclip,
  Pencil,
  Plus,
  Receipt,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import {
  addMonthsToIso,
  daysBetween,
  formatDisplayYearLabel,
  formatThaiDate,
  isValidIsoDate,
} from '@/lib/condoloan/dates';
import type { CondoDocument, CondoExpense, ExpenseCategory } from '@/lib/condoloan/types';
import { AnimatedNumber, Reveal } from '@/components/ui/MotionPrimitives';
import { formatThb, getExpenseCategoryMeta } from './formatters';

interface ExpensesTabProps {
  expenses: CondoExpense[];
  totalLoanPaid: number;
  housingBenefitEnabled?: boolean;
  cumulativeBenefit?: number;
  documents?: CondoDocument[];
  todayIso: string;
  onAddOrUpdateExpense: (expense: Omit<CondoExpense, 'id'> & { id?: string }) => void;
  onDeleteExpense: (id: string) => void;
  onExportExpensesCsv: () => void;
  onAttachExpenseDocument?: (expense: CondoExpense, file: File) => Promise<void>;
  onPreviewDocument?: (doc: CondoDocument) => void;
}

const CATEGORIES: ExpenseCategory[] = [
  'common_fee',
  'fire_insurance',
  'renovation',
  'other',
];



export function ExpensesTab({
  expenses,
  totalLoanPaid,
  housingBenefitEnabled = false,
  cumulativeBenefit = 0,
  documents = [],
  todayIso,
  onAddOrUpdateExpense,
  onDeleteExpense,
  onExportExpensesCsv,
  onAttachExpenseDocument,
  onPreviewDocument,
}: ExpensesTabProps) {
  const { locale, tr } = useLanguage();
  const expenseMetaMap = getExpenseCategoryMeta(locale);
  const recurrenceOptions: Array<{ value: string; label: string }> = [
    { value: '', label: tr('จ่ายครั้งเดียว (ไม่แจ้งเตือนซ้ำ)', 'One-time (no repeat reminder)', '单次支出（不重复提醒）') },
    { value: '6', label: tr('ทุก 6 เดือน', 'Every 6 months', '每 6 个月') },
    { value: '12', label: tr('รายปี (ทุก 12 เดือน)', 'Annual (every 12 months)', '每年（每 12 个月）') },
    { value: '36', label: tr('ทุก 3 ปี (เช่น ประกันอัคคีภัย)', 'Every 3 years (e.g. fire insurance)', '每 3 年（如火灾保险）') },
  ];
  const [filterCategory, setFilterCategory] = useState<'all' | ExpenseCategory>('all');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [uploadingExpId, setUploadingExpId] = useState<string | null>(null);

  const [date, setDate] = useState(todayIso);
  const [category, setCategory] = useState<ExpenseCategory>('common_fee');
  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [recurrenceMonths, setRecurrenceMonths] = useState<string>('');
  const [nextDueDate, setNextDueDate] = useState<string>('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    for (const exp of expenses) {
      const y = exp.date.slice(0, 4);
      if (y) set.add(y);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [expenses]);

  const yearScopedExpenses = useMemo(() => {
    if (selectedYear === 'all') return expenses;
    return expenses.filter((e) => e.date.startsWith(selectedYear));
  }, [expenses, selectedYear]);

  const totals = useMemo(() => {
    const byCategory: Record<ExpenseCategory, number> = {
      common_fee: 0,
      fire_insurance: 0,
      renovation: 0,
      other: 0,
    };
    let grandTotal = 0;
    for (const exp of yearScopedExpenses) {
      byCategory[exp.category] = (byCategory[exp.category] ?? 0) + exp.amount;
      grandTotal += exp.amount;
    }
    return { byCategory, grandTotal };
  }, [yearScopedExpenses]);

  const allTimeExpensesTotal = useMemo(
    () => expenses.reduce((sum, e) => sum + e.amount, 0),
    [expenses]
  );

  const upcomingRenewals = useMemo(() => {
    return expenses
      .filter((e) => e.nextDueDate && isValidIsoDate(e.nextDueDate))
      .map((exp) => ({
        exp,
        daysUntil: daysBetween(todayIso, exp.nextDueDate!),
      }))
      .filter((item) => item.daysUntil <= 60)
      .sort((a, b) => a.daysUntil - b.daysUntil);
  }, [expenses, todayIso]);

  const filteredExpenses = useMemo(() => {
    const sorted = [...yearScopedExpenses].sort((a, b) =>
      b.date.localeCompare(a.date)
    );
    if (filterCategory === 'all') return sorted;
    return sorted.filter((e) => e.category === filterCategory);
  }, [yearScopedExpenses, filterCategory]);

  const resetForm = () => {
    setEditingId(null);
    setDate(todayIso);
    setCategory('common_fee');
    setTitle('');
    setAmountInput('');
    setRecurrenceMonths('');
    setNextDueDate('');
    setNote('');
    setFormError(null);
  };

  const startEdit = (exp: CondoExpense) => {
    setEditingId(exp.id);
    setDate(exp.date);
    setCategory(exp.category);
    setTitle(exp.title);
    setAmountInput(String(exp.amount));
    setRecurrenceMonths(exp.recurrenceMonths ? String(exp.recurrenceMonths) : '');
    setNextDueDate(exp.nextDueDate ?? '');
    setNote(exp.note);
    setFormError(null);
  };

  const handleRecurrenceChange = (nextVal: string) => {
    setRecurrenceMonths(nextVal);
    if (nextVal && isValidIsoDate(date)) {
      const months = Number(nextVal);
      if (Number.isFinite(months) && months > 0) {
        setNextDueDate(addMonthsToIso(date, months));
      }
    } else if (!nextVal) {
      setNextDueDate('');
    }
  };

  const handleDateChange = (nextDate: string) => {
    setDate(nextDate);
    if (recurrenceMonths && isValidIsoDate(nextDate)) {
      const months = Number(recurrenceMonths);
      if (Number.isFinite(months) && months > 0) {
        setNextDueDate(addMonthsToIso(nextDate, months));
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsedAmount = Number(amountInput);
    if (!isValidIsoDate(date)) {
      setFormError(tr('กรุณาเลือกวันที่ให้ถูกต้อง', 'Please choose a valid date.', '请选择有效日期。'));
      return;
    }
    if (!title.trim()) {
      setFormError(tr('กรุณากรอกชื่อรายการค่าใช้จ่าย', 'Please enter an expense title.', '请输入支出名称。'));
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError(tr('กรุณาระบุจำนวนเงินที่มากกว่า 0 บาท', 'Please enter an amount greater than 0 THB.', '请输入大于 0 的金额。'));
      return;
    }
    const trimmedNextDue = nextDueDate.trim();
    if (trimmedNextDue && !isValidIsoDate(trimmedNextDue)) {
      setFormError(tr('รูปแบบวันครบกำหนดรอบถัดไปไม่ถูกต้อง', 'Invalid next renewal date.', '下次到期日格式无效。'));
      return;
    }

    const parsedRecurrence = recurrenceMonths ? Math.round(Number(recurrenceMonths)) : null;

    onAddOrUpdateExpense({
      id: editingId ?? undefined,
      date,
      category,
      title: title.trim(),
      amount: Math.round(parsedAmount * 100) / 100,
      note: note.trim(),
      ...(parsedRecurrence && parsedRecurrence > 0
        ? { recurrenceMonths: parsedRecurrence }
        : { recurrenceMonths: null }),
      ...(trimmedNextDue ? { nextDueDate: trimmedNextDue } : { nextDueDate: null }),
    });
    resetForm();
  };

  return (
    <div className="space-y-6">
      {/* Upcoming Expense Renewals Callout */}
      {upcomingRenewals.length > 0 && (
        <section className="animate-fade-in rounded-2xl border border-amber-200/90 bg-amber-50/75 p-4 shadow-xs dark:border-amber-800/60 dark:bg-amber-950/30">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
            <BellRing className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            {tr('รายการค่าใช้จ่ายคอนโดที่ใกล้ครบกำหนดต่ออายุ (ใน 60 วัน)', 'Upcoming Condo Expense Renewals (within 60 days)', '即将到期的公寓支出（60 天内）')}
          </div>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
            {upcomingRenewals.map(({ exp, daysUntil }) => (
              <div
                key={exp.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-amber-100/80 bg-white/90 px-3 py-2 text-xs transition hover:bg-white dark:border-amber-900/40 dark:bg-slate-900/80 dark:hover:bg-slate-900"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-stone-900 dark:text-slate-100">
                    {exp.title}
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-slate-400">
                    {tr('กำหนด', 'Due', '到期')} {formatThaiDate(exp.nextDueDate ?? null, locale)} · {tr('รอบก่อน', 'Last', '上次')} ฿{formatThb(exp.amount, 0, locale)}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                    daysUntil <= 0
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200'
                  }`}
                >
                  {daysUntil < 0
                    ? tr(`เลยมา ${Math.abs(daysUntil)} วัน`, `${Math.abs(daysUntil)}d overdue`, `已逾期 ${Math.abs(daysUntil)} 天`)
                    : daysUntil === 0
                      ? tr('ครบกำหนดวันนี้', 'Due today', '今日到期')
                      : tr(`อีก ${daysUntil} วัน`, `In ${daysUntil}d`, `${daysUntil} 天后`)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Summary Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article
          style={{ '--stagger-index': 0 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
        >
          <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
            {selectedYear === 'all' ? tr('ค่าใช้จ่ายคอนโดอื่นๆ รวม', 'Total Other Condo Expenses', '其他公寓支出合计') : tr(`ค่าใช้จ่ายคอนโดอื่นๆ ปี ${formatDisplayYearLabel(Number(selectedYear), 'th')}`, `Other Expenses (${formatDisplayYearLabel(Number(selectedYear), locale)})`, `${formatDisplayYearLabel(Number(selectedYear), locale)} 其他支出`)}
          </span>
          <div className="mt-2.5 text-xl font-bold tabular-nums text-stone-900 dark:text-slate-100">
            <AnimatedNumber
              value={totals.grandTotal}
              prefix="฿"
              format={(v) => formatThb(v)}
            />
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            {tr(`ทั้งหมด ${yearScopedExpenses.length} รายการ`, `${yearScopedExpenses.length} total items`, `共 ${yearScopedExpenses.length} 笔`)}
          </p>
        </article>

        <article
          style={{ '--stagger-index': 1 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
        >
          <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
            {tr('ค่าส่วนกลางสะสม', 'Common Area Fees', '累计物业费')}
          </span>
          <div className="mt-2.5 text-xl font-bold tabular-nums text-[#3f7660] dark:text-emerald-400">
            <AnimatedNumber
              value={totals.byCategory.common_fee}
              prefix="฿"
              format={(v) => formatThb(v)}
            />
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            {tr('ประกันอัคคีภัย', 'Fire Insurance', '火灾保险')} ฿{formatThb(totals.byCategory.fire_insurance, 0, locale)}
          </p>
        </article>

        <article
          style={{ '--stagger-index': 2 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item rounded-2xl p-5"
        >
          <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
            {tr('ตกแต่ง / ซ่อมแซม', 'Renovation / Repairs', '装修与维修')}
          </span>
          <div className="mt-2.5 text-xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
            <AnimatedNumber
              value={totals.byCategory.renovation}
              prefix="฿"
              format={(v) => formatThb(v)}
            />
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            {tr('อื่นๆ', 'Other', '其他')} ฿{formatThb(totals.byCategory.other, 0, locale)}
          </p>
        </article>

        <article
          style={{ '--stagger-index': 3 } as React.CSSProperties}
          className="surface-card-warm hover-lift stagger-item rounded-2xl bg-gradient-to-br from-stone-50/90 via-white to-emerald-50/40 p-5 dark:from-slate-900 dark:via-slate-900 dark:to-emerald-950/20"
        >
          <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
            {tr('ต้นทุนคอนโดรวมที่จ่ายไปแล้ว', 'All-in Condo Spend to Date', '公寓累计总支出')}
          </span>
          <div className="mt-2.5 text-xl font-bold tabular-nums text-stone-900 dark:text-slate-100">
            <AnimatedNumber
              value={totalLoanPaid + allTimeExpensesTotal}
              prefix="฿"
              format={(v) => formatThb(v)}
            />
          </div>
          <p className="mt-1 text-[11px] text-stone-500 tabular-nums dark:text-slate-400">
            {tr('ค่างวด', 'Loan', '房贷')} ฿{formatThb(totalLoanPaid, 0, locale)} + {tr('อื่นๆ', 'Other', '其他')} ฿{formatThb(allTimeExpensesTotal, 0, locale)}
          </p>
          {housingBenefitEnabled && cumulativeBenefit > 0 && (
            <div className="mt-2 rounded-xl border border-teal-200/75 bg-teal-50/65 px-2.5 py-1.5 text-[11px] tabular-nums dark:border-teal-800/60 dark:bg-teal-950/35">
              <div className="flex items-center justify-between gap-2 text-teal-800 dark:text-teal-300">
                <span>{tr('หักสวัสดิการ ธ.ก.ส.', 'Less BAAC Benefit', '扣除 BAAC 补贴')}</span>
                <span className="font-semibold">-฿{formatThb(cumulativeBenefit, 0, locale)}</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2 font-bold text-stone-900 dark:text-slate-100">
                <span>{tr('จ่ายเองสุทธิรวม', 'Net Out-of-Pocket', '实际自付合计')}</span>
                <span>
                  ฿{formatThb(Math.max(0, totalLoanPaid - cumulativeBenefit) + allTimeExpensesTotal, 0, locale)}
                </span>
              </div>
            </div>
          )}
        </article>
      </section>

      {/* Proportional Category Breakdown Bar */}
      {totals.grandTotal > 0 && (
        <section className="surface-card-warm animate-fade-in rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-700 dark:text-slate-200">
            <span>{tr('สัดส่วนค่าใช้จ่ายตามหมวดหมู่', 'Expense Breakdown by Category', '各类支出占比')}</span>
            <span className="tabular-nums text-stone-500 dark:text-slate-400">
              {tr('รวม', 'Total', '合计')} ฿{formatThb(totals.grandTotal, 0, locale)}
            </span>
          </div>
          <div className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-slate-800">
            {CATEGORIES.map((cat) => {
              const amount = totals.byCategory[cat];
              if (amount <= 0) return null;
              const pct = (amount / totals.grandTotal) * 100;
              return (
                <div
                  key={cat}
                  className="transition-all duration-500 ease-out"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: expenseMetaMap[cat].dotColor,
                  }}
                  title={`${expenseMetaMap[cat].label}: ฿${formatThb(amount, 0, locale)} (${Math.round(pct)}%)`}
                />
              );
            })}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] tabular-nums text-stone-600 dark:text-slate-300">
            {CATEGORIES.map((cat) => {
              const amount = totals.byCategory[cat];
              const pct = totals.grandTotal > 0 ? Math.round((amount / totals.grandTotal) * 100) : 0;
              return (
                <span key={cat} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: expenseMetaMap[cat].dotColor }}
                  />
                  <span>{expenseMetaMap[cat].shortLabel}</span>
                  <strong className="text-stone-900 dark:text-slate-100">{pct}%</strong>
                </span>
              );
            })}
          </div>
        </section>
      )}

      <Reveal delay={40}>
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Add / Edit Form */}
          <section className="surface-card-warm rounded-2xl p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-stone-900 dark:text-slate-100">
                {editingId ? tr('แก้ไขค่าใช้จ่ายคอนโด', 'Edit Condo Expense', '编辑公寓支出') : tr('เพิ่มรายการค่าใช้จ่ายคอนโด', 'Add Condo Expense', '添加公寓支出')}
              </h2>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="btn-interactive inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  <X className="h-3.5 w-3.5" />
                  {tr('ยกเลิก', 'Cancel', '取消')}
                </button>
              )}
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              <div>
                <label
                  htmlFor="exp-date"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  {tr('วันที่ชำระ', 'Payment Date', '支出日期')}
                </label>
                <input
                  id="exp-date"
                  type="date"
                  required
                  value={date}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="exp-category"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  {tr('หมวดหมู่', 'Category', '类别')}
                </label>
                <select
                  id="exp-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {expenseMetaMap[cat].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="exp-title"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  {tr('ชื่อรายการ', 'Title', '项目名称')}
                </label>
                <input
                  id="exp-title"
                  type="text"
                  required
                  maxLength={150}
                  placeholder={tr('เช่น ค่าส่วนกลางปี 2570, ล้างแอร์, ประกันอัคคีภัย', 'e.g. 2027 Common fee, AC cleaning, fire insurance', '例如：2027年物业费、空调清洗、火灾保险')}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="exp-amount"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  {tr('จำนวนเงิน (บาท)', 'Amount (THB)', '金额（泰铢）')}
                </label>
                <input
                  id="exp-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="0.00"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {/* Recurring / Next Renewal Reminder */}
              <div className="rounded-xl border border-stone-200/70 bg-stone-50/60 p-3 space-y-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                <div>
                  <label
                    htmlFor="exp-recurrence"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-slate-300"
                  >
                    <Repeat className="h-3.5 w-3.5 text-[#3f7660] dark:text-emerald-400" />
                    {tr('รอบการจ่ายซ้ำ / แจ้งเตือนต่ออายุ', 'Recurrence / Renewal Reminder', '重复周期 / 续费提醒')}
                  </label>
                  <select
                    id="exp-recurrence"
                    value={recurrenceMonths}
                    onChange={(e) => handleRecurrenceChange(e.target.value)}
                    className="input-smooth mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {recurrenceOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {(recurrenceMonths !== '' || nextDueDate !== '') && (
                  <div className="animate-fade-in">
                    <label
                      htmlFor="exp-next-due"
                      className="block text-[11px] font-medium text-stone-500 dark:text-slate-400"
                    >
                      {tr('วันครบกำหนดรอบถัดไป (แจ้งเตือนผ่าน Push ล่วงหน้า 30 / 7 / 0 วัน)', 'Next due date (push alerts at 30 / 7 / 0 days before)', '下次到期日（提前 30 / 7 / 0 天推送提醒）')}
                    </label>
                    <input
                      id="exp-next-due"
                      type="date"
                      value={nextDueDate}
                      onChange={(e) => setNextDueDate(e.target.value)}
                      className="input-smooth mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="exp-note"
                  className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
                >
                  {tr('หมายเหตุ (ไม่บังคับ)', 'Note (Optional)', '备注（选填）')}
                </label>
                <input
                  id="exp-note"
                  type="text"
                  maxLength={300}
                  placeholder={tr('รายละเอียดเพิ่มเติม...', 'Additional details...', '更多备注详情...')}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="input-smooth mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] focus:ring-2 focus:ring-emerald-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {formError && (
                <div className="animate-fade-in rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                id="exp-submit-btn"
                className="btn-interactive inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#3f7660] to-[#2e624d] px-4 py-2.5 text-xs font-semibold text-white shadow-md shadow-emerald-900/15 hover:brightness-105 dark:from-emerald-600 dark:to-teal-600"
              >
                <Plus className="h-4 w-4" />
                {editingId ? tr('บันทึกการแก้ไข', 'Save Changes', '保存修改') : tr('เพิ่มค่าใช้จ่าย', 'Add Expense', '添加支出')}
              </button>
            </form>
          </section>

          {/* Expense Log List */}
          <section className="surface-card-warm rounded-2xl p-5 sm:p-6 lg:col-span-2">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Receipt className="h-4.5 w-4.5 text-stone-400" />
                <h2 className="text-sm font-bold text-stone-900 dark:text-slate-100">
                  {tr(`ประวัติค่าใช้จ่ายคอนโด (${filteredExpenses.length})`, `Expense History (${filteredExpenses.length})`, `公寓支出记录（${filteredExpenses.length}）`)}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={tr('กรองตามปี พ.ศ.', 'Filter by year', '按年份筛选')}
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="input-smooth rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <option value="all">{tr('ทุกปี', 'All Years', '全部年份')}</option>
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {locale === 'th' ? `${formatDisplayYearLabel(Number(y), 'th')} (${y})` : formatDisplayYearLabel(Number(y), locale)}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={onExportExpensesCsv}
                  className="btn-interactive inline-flex items-center gap-1.5 rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  {tr('ส่งออก CSV', 'Export CSV', '导出 CSV')}
                </button>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setFilterCategory('all')}
                className={`btn-interactive rounded-xl px-3 py-1.5 text-xs font-medium ${
                  filterCategory === 'all'
                    ? 'bg-stone-900 text-white shadow-xs dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {tr('ทั้งหมด', 'All', '全部')}
              </button>
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilterCategory(cat)}
                  className={`btn-interactive rounded-xl px-3 py-1.5 text-xs font-medium ${
                    filterCategory === cat
                      ? 'bg-stone-900 text-white shadow-xs dark:bg-slate-100 dark:text-slate-900'
                      : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {expenseMetaMap[cat].shortLabel}
                </button>
              ))}
            </div>

            <div
              key={`${filterCategory}-${selectedYear}`}
              className="animate-fade-in mt-4 divide-y divide-stone-100 dark:divide-slate-800"
            >
              {filteredExpenses.length === 0 ? (
                <div className="py-12 text-center text-sm text-stone-400 dark:text-slate-500">
                  {tr('ยังไม่มีรายการค่าใช้จ่ายตามตัวกรองที่เลือก', 'No expenses match your filter.', '暂无符合筛选条件的支出记录。')}
                </div>
              ) : (
                filteredExpenses.map((exp) => {
                  const meta = expenseMetaMap[exp.category];
                  const isConfirming = confirmDeleteId === exp.id;
                  const attachedDocs = documents.filter((d) => d.linkedExpenseId === exp.id);
                  const isUploading = uploadingExpId === exp.id;
                  return (
                    <div
                      key={exp.id}
                      className="flex flex-col gap-2 rounded-xl px-2 py-3.5 -mx-2 transition-colors hover:bg-stone-50/75 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-slate-800/35"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
                          >
                            {meta.shortLabel}
                          </span>
                          <span className="text-xs tabular-nums text-stone-500 dark:text-slate-400">
                            {formatThaiDate(exp.date, locale)}
                          </span>
                          {exp.nextDueDate && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                              <Repeat className="h-2.5 w-2.5" />
                              {tr('รอบถัดไป', 'Next', '下次')} {formatThaiDate(exp.nextDueDate, locale)}
                            </span>
                          )}
                          {attachedDocs.map((doc) => (
                            <button
                              key={doc.id}
                              type="button"
                              onClick={() => onPreviewDocument?.(doc)}
                              className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-800 transition hover:bg-sky-100 dark:bg-sky-950/50 dark:text-sky-300"
                            >
                              <Paperclip className="h-2.5 w-2.5" />
                              {tr('ใบเสร็จแนบ', 'Receipt', '附件收据')}
                            </button>
                          ))}
                        </div>
                        <div className="text-sm font-semibold text-stone-900 dark:text-slate-100">
                          {exp.title}
                        </div>
                        {exp.note && (
                          <p className="text-xs text-stone-500 dark:text-slate-400">
                            {exp.note}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-3 sm:justify-end">
                        <span className="text-sm font-bold tabular-nums text-stone-900 dark:text-slate-100">
                          ฿{formatThb(exp.amount, 2, locale)}
                        </span>
                        {isConfirming ? (
                          <div className="animate-fade-in flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteExpense(exp.id);
                                setConfirmDeleteId(null);
                                if (editingId === exp.id) resetForm();
                              }}
                              className="btn-interactive rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                            >
                              {tr('ยืนยันลบ', 'Confirm', '确认删除')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="btn-interactive rounded-lg border border-stone-200 px-2 py-1 text-[11px] text-stone-600 hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              {tr('ยกเลิก', 'Cancel', '取消')}
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            {onAttachExpenseDocument && (
                              <label
                                title={tr('แนบใบเสร็จ / กรมธรรม์', 'Attach receipt / policy', '附加收据 / 保单')}
                                className={`btn-interactive inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-stone-400 hover:bg-sky-50 hover:text-sky-700 dark:hover:bg-sky-950/50 dark:hover:text-sky-300 ${
                                  isUploading ? 'animate-pulse opacity-60 pointer-events-none' : ''
                                }`}
                              >
                                <Paperclip className="h-3.5 w-3.5" />
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
                                  className="hidden"
                                  onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = '';
                                    if (!file) return;
                                    setUploadingExpId(exp.id);
                                    try {
                                      await onAttachExpenseDocument(exp, file);
                                    } finally {
                                      setUploadingExpId(null);
                                    }
                                  }}
                                />
                              </label>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                startEdit(exp);
                              }}
                              aria-label={tr(`แก้ไข ${exp.title}`, `Edit ${exp.title}`, `编辑 ${exp.title}`)}
                              className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(exp.id)}
                              aria-label={tr(`ลบ ${exp.title}`, `Delete ${exp.title}`, `删除 ${exp.title}`)}
                              className="btn-interactive inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </Reveal>
    </div>
  );
}
