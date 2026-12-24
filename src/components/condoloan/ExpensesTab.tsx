'use client';

import React, { useMemo, useState } from 'react';
import {
  Download,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  X,
} from 'lucide-react';
import { formatThaiDate, getBangkokTodayIso, isValidIsoDate } from '@/lib/condoloan/dates';
import type { CondoExpense, ExpenseCategory } from '@/lib/condoloan/types';
import { EXPENSE_CATEGORY_META, formatThb } from './formatters';

interface ExpensesTabProps {
  expenses: CondoExpense[];
  totalLoanPaid: number;
  onAddOrUpdateExpense: (expense: Omit<CondoExpense, 'id'> & { id?: string }) => void;
  onDeleteExpense: (id: string) => void;
  onExportExpensesCsv: () => void;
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
  onAddOrUpdateExpense,
  onDeleteExpense,
  onExportExpensesCsv,
}: ExpensesTabProps) {
  const [filterCategory, setFilterCategory] = useState<'all' | ExpenseCategory>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [date, setDate] = useState(() => getBangkokTodayIso());
  const [category, setCategory] = useState<ExpenseCategory>('common_fee');
  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const totals = useMemo(() => {
    const byCategory: Record<ExpenseCategory, number> = {
      common_fee: 0,
      fire_insurance: 0,
      renovation: 0,
      other: 0,
    };
    let grandTotal = 0;
    for (const exp of expenses) {
      byCategory[exp.category] = (byCategory[exp.category] ?? 0) + exp.amount;
      grandTotal += exp.amount;
    }
    return { byCategory, grandTotal };
  }, [expenses]);

  const filteredExpenses = useMemo(() => {
    const sorted = [...expenses].sort((a, b) => (a.date < b.date ? 1 : -1));
    if (filterCategory === 'all') return sorted;
    return sorted.filter((e) => e.category === filterCategory);
  }, [expenses, filterCategory]);

  const resetForm = () => {
    setEditingId(null);
    setDate(getBangkokTodayIso());
    setCategory('common_fee');
    setTitle('');
    setAmountInput('');
    setNote('');
    setFormError(null);
  };

  const startEdit = (exp: CondoExpense) => {
    setEditingId(exp.id);
    setDate(exp.date);
    setCategory(exp.category);
    setTitle(exp.title);
    setAmountInput(String(exp.amount));
    setNote(exp.note);
    setFormError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsedAmount = Number(amountInput);
    if (!isValidIsoDate(date)) {
      setFormError('กรุณาเลือกวันที่ให้ถูกต้อง');
      return;
    }
    if (!title.trim()) {
      setFormError('กรุณากรอกชื่อรายการค่าใช้จ่าย');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('กรุณาระบุจำนวนเงินที่มากกว่า 0 บาท');
      return;
    }

    onAddOrUpdateExpense({
      id: editingId ?? undefined,
      date,
      category,
      title: title.trim(),
      amount: Math.round(parsedAmount * 100) / 100,
      note: note.trim(),
    });
    resetForm();
  };

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
            ค่าใช้จ่ายคอนโดอื่นๆ รวม
          </span>
          <div className="mt-2.5 text-xl font-bold tabular-nums text-stone-900 dark:text-slate-100">
            ฿{formatThb(totals.grandTotal)}
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            ทั้งหมด {expenses.length} รายการ
          </p>
        </article>

        <article className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
            ค่าส่วนกลางสะสม
          </span>
          <div className="mt-2.5 text-xl font-bold tabular-nums text-[#3f7660] dark:text-emerald-400">
            ฿{formatThb(totals.byCategory.common_fee)}
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            ประกันอัคคีภัย ฿{formatThb(totals.byCategory.fire_insurance)}
          </p>
        </article>

        <article className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
            ตกแต่ง / ซ่อมแซม
          </span>
          <div className="mt-2.5 text-xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
            ฿{formatThb(totals.byCategory.renovation)}
          </div>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
            อื่นๆ ฿{formatThb(totals.byCategory.other)}
          </p>
        </article>

        <article className="rounded-2xl border border-stone-200/80 bg-stone-50/80 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900/70">
          <span className="text-xs font-medium text-stone-500 dark:text-slate-400">
            ต้นทุนคอนโดรวมที่จ่ายไปแล้ว
          </span>
          <div className="mt-2.5 text-xl font-bold tabular-nums text-stone-900 dark:text-slate-100">
            ฿{formatThb(totalLoanPaid + totals.grandTotal)}
          </div>
          <p className="mt-1 text-[11px] text-stone-500 tabular-nums dark:text-slate-400">
            ค่างวด ฿{formatThb(totalLoanPaid)} + อื่นๆ ฿{formatThb(totals.grandTotal)}
          </p>
        </article>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Add / Edit Form */}
        <section className="rounded-2xl border border-stone-200/80 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-stone-900 dark:text-slate-100">
              {editingId ? 'แก้ไขค่าใช้จ่ายคอนโด' : 'เพิ่มรายการค่าใช้จ่ายคอนโด'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800 dark:text-slate-400"
              >
                <X className="h-3.5 w-3.5" />
                ยกเลิก
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            <div>
              <label
                htmlFor="exp-date"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                วันที่ชำระ
              </label>
              <input
                id="exp-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="exp-category"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                หมวดหมู่
              </label>
              <select
                id="exp-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {EXPENSE_CATEGORY_META[cat].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="exp-title"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                ชื่อรายการ
              </label>
              <input
                id="exp-title"
                type="text"
                required
                maxLength={150}
                placeholder="เช่น ค่าส่วนกลางปี 2570, ล้างแอร์, ประกันอัคคีภัย"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="exp-amount"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                จำนวนเงิน (บาท)
              </label>
              <input
                id="exp-amount"
                type="number"
                step="0.01"
                min="1"
                required
                placeholder="0.00"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="exp-note"
                className="block text-xs font-semibold text-stone-700 dark:text-slate-300"
              >
                หมายเหตุ (ไม่บังคับ)
              </label>
              <input
                id="exp-note"
                type="text"
                maxLength={300}
                placeholder="รายละเอียดเพิ่มเติม..."
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#3f7660] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            {formError && (
              <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                {formError}
              </div>
            )}

            <button
              type="submit"
              id="exp-submit-btn"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#3f7660] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#346451] dark:bg-emerald-700 dark:hover:bg-emerald-600"
            >
              <Plus className="h-4 w-4" />
              {editingId ? 'บันทึกการแก้ไข' : 'เพิ่มค่าใช้จ่าย'}
            </button>
          </form>
        </section>

        {/* Expense Log List */}
        <section className="rounded-2xl border border-stone-200/80 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Receipt className="h-4.5 w-4.5 text-stone-400" />
              <h2 className="text-sm font-bold text-stone-900 dark:text-slate-100">
                ประวัติค่าใช้จ่ายคอนโด ({filteredExpenses.length})
              </h2>
            </div>

            <button
              type="button"
              onClick={onExportExpensesCsv}
              className="inline-flex items-center gap-1.5 self-start rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-600 transition hover:bg-stone-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              ส่งออก CSV
            </button>
          </div>

          <div className="mt-4 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setFilterCategory('all')}
              className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                filterCategory === 'all'
                  ? 'bg-stone-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              ทั้งหมด
            </button>
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCategory(cat)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                  filterCategory === cat
                    ? 'bg-stone-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {EXPENSE_CATEGORY_META[cat].shortLabel}
              </button>
            ))}
          </div>

          <div className="mt-4 divide-y divide-stone-100 dark:divide-slate-800">
            {filteredExpenses.length === 0 ? (
              <div className="py-12 text-center text-sm text-stone-400 dark:text-slate-500">
                ยังไม่มีรายการค่าใช้จ่ายในหมวดนี้
              </div>
            ) : (
              filteredExpenses.map((exp) => {
                const meta = EXPENSE_CATEGORY_META[exp.category];
                return (
                  <div
                    key={exp.id}
                    className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
                        >
                          {meta.shortLabel}
                        </span>
                        <span className="text-xs tabular-nums text-stone-500 dark:text-slate-400">
                          {formatThaiDate(exp.date)}
                        </span>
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
                        ฿{formatThb(exp.amount, 2)}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEdit(exp)}
                          aria-label={`แก้ไข ${exp.title}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 transition hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteExpense(exp.id)}
                          aria-label={`ลบ ${exp.title}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
