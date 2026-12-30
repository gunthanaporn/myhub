import type {
  CondoDocumentCategory,
  ExpenseCategory,
  ExtraIncomeFrequency,
  LoanAccountCategory,
  PayoffGoalPriority,
  ScheduleRow,
} from '../../condoloan/types.ts';
import type { Locale } from '../types.ts';
import { pickLocale, trLocale } from '../types.ts';

export interface DocumentCategoryLabel {
  label: string;
  shortLabel: string;
}

export function getDocumentCategoryLabels(
  locale: Locale
): Record<CondoDocumentCategory, DocumentCategoryLabel> {
  return {
    receipt: pickLocale(locale, {
      th: { label: 'ใบเสร็จชำระค่างวด / สลิปโปะ', shortLabel: 'ใบเสร็จค่างวด' },
      en: { label: 'Installment Receipt / Prepayment Slip', shortLabel: 'Loan Receipt' },
      zh: { label: '月供收据 / 提前还款凭证', shortLabel: '还款凭证' },
    }),
    baac_claim: pickLocale(locale, {
      th: { label: 'หลักฐานเบิกสวัสดิการ ธ.ก.ส.', shortLabel: 'เบิก ธ.ก.ส.' },
      en: { label: 'BAAC Housing Benefit Claim', shortLabel: 'BAAC Claim' },
      zh: { label: 'BAAC 购房补贴报销凭证', shortLabel: 'BAAC 报销' },
    }),
    loan_contract: pickLocale(locale, {
      th: { label: 'สัญญาเงินกู้ / รีไฟแนนซ์', shortLabel: 'สัญญาเงินกู้' },
      en: { label: 'Loan Contract / Refinance', shortLabel: 'Loan Contract' },
      zh: { label: '贷款合同 / 转贷协议', shortLabel: '贷款合同' },
    }),
    title_deed: pickLocale(locale, {
      th: { label: 'โฉนด / หนังสือกรรมสิทธิ์ห้องชุด (อช.2)', shortLabel: 'โฉนด / อช.2' },
      en: { label: 'Title Deed / Condo Ownership (Or.Chor.2)', shortLabel: 'Title Deed' },
      zh: { label: '房产证 / 公寓产权证 (Or.Chor.2)', shortLabel: '产权证' },
    }),
    insurance: pickLocale(locale, {
      th: { label: 'กรมธรรม์อัคคีภัย / ประกัน MRTA', shortLabel: 'กรมธรรม์ประกัน' },
      en: { label: 'Fire Insurance / MRTA Policy', shortLabel: 'Insurance Policy' },
      zh: { label: '火灾保险 / MRTA 保单', shortLabel: '保单' },
    }),
    tax_cert: pickLocale(locale, {
      th: { label: 'หนังสือรับรองดอกเบี้ย / ลดหย่อนภาษี', shortLabel: 'รับรองภาษี' },
      en: { label: 'Interest Certificate / Tax Deduction', shortLabel: 'Tax Cert.' },
      zh: { label: '利息证明 / 个税抵扣文件', shortLabel: '税务证明' },
    }),
    expense_receipt: pickLocale(locale, {
      th: { label: 'ใบเสร็จค่าส่วนกลาง / ซ่อมแซม', shortLabel: 'ใบเสร็จค่าใช้จ่าย' },
      en: { label: 'Common Fee / Repair Receipt', shortLabel: 'Expense Receipt' },
      zh: { label: '物业费 / 维修收据', shortLabel: '支出收据' },
    }),
    other: pickLocale(locale, {
      th: { label: 'เอกสารคอนโดอื่นๆ', shortLabel: 'อื่นๆ' },
      en: { label: 'Other Condo Documents', shortLabel: 'Other' },
      zh: { label: '其他公寓文档', shortLabel: '其他' },
    }),
  };
}

export interface LoanAccountLabel {
  label: string;
  shortLabel: string;
  description: string;
}

export function getLoanAccountLabels(
  locale: Locale
): Record<LoanAccountCategory, LoanAccountLabel> {
  return {
    main: pickLocale(locale, {
      th: {
        label: 'สินเชื่อคอนโดหลัก',
        shortLabel: 'คอนโดหลัก',
        description: 'วงเงินหลักซื้อที่อยู่อาศัย (ลดหย่อนภาษีดอกเบี้ยบ้านได้)',
      },
      en: {
        label: 'Main Condo Loan',
        shortLabel: 'Main Loan',
        description: 'Primary residential mortgage (eligible for mortgage interest tax deduction)',
      },
      zh: {
        label: '主房贷账户',
        shortLabel: '主房贷',
        description: '主要购房贷款额度（符合房贷利息个税抵扣条件）',
      },
    }),
    decoration: pickLocale(locale, {
      th: {
        label: 'สินเชื่อตกแต่งเพิ่มเติม',
        shortLabel: 'ตกแต่งเพิ่ม',
        description: 'วงเงินกู้ตกแต่ง / เฟอร์นิเจอร์ แยกสัญญาและอัตราดอกเบี้ย',
      },
      en: {
        label: 'Decoration Loan',
        shortLabel: 'Decoration',
        description: 'Interior & furniture loan under a separate contract and interest rate',
      },
      zh: {
        label: '装修贷款',
        shortLabel: '装修贷',
        description: '装修及家具专项贷款，独立合同与利率',
      },
    }),
    insurance: pickLocale(locale, {
      th: {
        label: 'สินเชื่อซื้อประกัน (MRTA)',
        shortLabel: 'ประกัน MRTA',
        description: 'วงเงินกู้เบี้ยประกันชีวิตคุ้มครองสินเชื่อ แยกสัญญาผ่อนชำระ',
      },
      en: {
        label: 'MRTA Insurance Loan',
        shortLabel: 'MRTA Loan',
        description: 'Mortgage reducing term assurance loan financed separately',
      },
      zh: {
        label: 'MRTA 房贷保险贷款',
        shortLabel: 'MRTA 保险贷',
        description: '房贷寿险保费专项贷款，单独分期还款',
      },
    }),
  };
}

export interface ExpenseCategoryLabel {
  label: string;
  shortLabel: string;
}

export function getExpenseCategoryLabels(
  locale: Locale
): Record<ExpenseCategory, ExpenseCategoryLabel> {
  return {
    common_fee: pickLocale(locale, {
      th: { label: 'ค่าส่วนกลาง', shortLabel: 'ส่วนกลาง' },
      en: { label: 'Common Area Fee', shortLabel: 'Common Fee' },
      zh: { label: '物业费', shortLabel: '物业费' },
    }),
    fire_insurance: pickLocale(locale, {
      th: { label: 'ประกันอัคคีภัย', shortLabel: 'ประกันอัคคีภัย' },
      en: { label: 'Fire Insurance', shortLabel: 'Fire Ins.' },
      zh: { label: '火灾保险', shortLabel: '火灾保险' },
    }),
    renovation: pickLocale(locale, {
      th: { label: 'ค่าตกแต่ง / ซ่อมแซม', shortLabel: 'ตกแต่ง/ซ่อมแซม' },
      en: { label: 'Renovation / Repairs', shortLabel: 'Renovation' },
      zh: { label: '装修与维修', shortLabel: '装修维修' },
    }),
    other: pickLocale(locale, {
      th: { label: 'ค่าใช้จ่ายอื่นๆ', shortLabel: 'อื่นๆ' },
      en: { label: 'Other Expenses', shortLabel: 'Other' },
      zh: { label: '其他支出', shortLabel: '其他' },
    }),
  };
}

export function getPaymentStatusLabel(
  status: ScheduleRow['status'],
  locale: Locale
): string {
  if (status === 'paid') return trLocale(locale, 'ชำระแล้ว', 'Paid', '已支付');
  if (status === 'overdue') return trLocale(locale, 'เลยกำหนด', 'Overdue', '已逾期');
  return trLocale(locale, 'รอชำระ', 'Upcoming', '待支付');
}

export function getGoalOptionLabels(
  locale: Locale
): Record<PayoffGoalPriority, { label: string; desc: string }> {
  return {
    balanced: pickLocale(locale, {
      th: { label: 'สมดุล', desc: 'ลดดอกเบี้ยไว + เหลือสภาพคล่อง' },
      en: { label: 'Balanced', desc: 'Cut interest while keeping liquidity' },
      zh: { label: '均衡策略', desc: '兼顾节省利息与流动性' },
    }),
    fastest_payoff: pickLocale(locale, {
      th: { label: 'ปิดหนี้เร็วสุด', desc: 'เร่งลดต้นเต็มเพดานปลอดภัย' },
      en: { label: 'Fastest Payoff', desc: 'Maximize safe principal paydown' },
      zh: { label: '最快还清', desc: '在安全上限内最大化本金提前还款' },
    }),
    cashflow_first: pickLocale(locale, {
      th: { label: 'เน้นเงินสดอุ่นใจ', desc: 'คงสภาพคล่องรายเดือนสูง' },
      en: { label: 'Cashflow First', desc: 'Prioritize monthly cash buffer' },
      zh: { label: '现金流优先', desc: '保持充裕的月度流动资金' },
    }),
    wealth_max: pickLocale(locale, {
      th: { label: 'ความมั่งคั่งสูงสุด', desc: 'เทียบโปะบ้าน vs ลงทุน' },
      en: { label: 'Max Wealth', desc: 'Compare payoff vs investing' },
      zh: { label: '财富最大化', desc: '对比提前还款与投资收益' },
    }),
  };
}

export function getExtraIncomeFrequencyLabel(
  freq: ExtraIncomeFrequency,
  locale: Locale
): string {
  if (freq === 'monthly') return trLocale(locale, 'ทุกเดือน', 'Monthly', '每月');
  if (freq === 'annual') {
    return trLocale(locale, 'รายปี (ทุกปี)', 'Annual (Yearly)', '每年一次');
  }
  return trLocale(locale, 'ก้อนเดียวครั้งเดียว', 'One-time', '一次性');
}

export function getPriorityLabel(
  priority: 'high' | 'medium' | 'low',
  locale: Locale
): string {
  if (priority === 'high') return trLocale(locale, 'สำคัญมาก', 'High', '高优先级');
  if (priority === 'medium') return trLocale(locale, 'แนะนำ', 'Recommended', '建议');
  return trLocale(locale, 'เสริม', 'Optional', '补充');
}

const KNOWN_DEFAULT_TEXTS: Record<string, { en: string; zh: string }> = {
  'สินเชื่อคอนโดหลัก': { en: 'Main Condo Loan', zh: '主房贷账户' },
  'สินเชื่อตกแต่งเพิ่มเติม': { en: 'Decoration Loan', zh: '装修贷款' },
  'สินเชื่อตกแต่งเพิ่ม': { en: 'Decoration Loan', zh: '装修贷款' },
  'สินเชื่อซื้อประกัน (MRTA)': { en: 'MRTA Insurance Loan', zh: 'MRTA 房贷保险贷款' },
  'สินเชื่อประกัน (MRTA)': { en: 'MRTA Insurance Loan', zh: 'MRTA 房贷保险贷款' },
  'คอนโดของฉัน': { en: 'My Condo', zh: '我的公寓' },
  'คอนโดของคุณ': { en: 'Your Condo', zh: '您的公寓' },
  'ปีที่ 1': { en: 'Year 1', zh: '第1年' },
  'ปีที่ 2': { en: 'Year 2', zh: '第2年' },
  'ปีที่ 3': { en: 'Year 3', zh: '第3年' },
  'ปีที่ 4 เป็นต้นไป': { en: 'Year 4+', zh: '第4年及以后' },
  'ปีที่ 1–3 (คงที่)': { en: 'Years 1–3 (Fixed)', zh: '第1–3年（固定）' },
  'ปีที่ 1-3 (คงที่)': { en: 'Years 1–3 (Fixed)', zh: '第1–3年（固定）' },
  'ปีที่ 1–3': { en: 'Years 1–3', zh: '第1–3年' },
  'ปีที่ 1-3': { en: 'Years 1–3', zh: '第1–3年' },
  'ปี 1': { en: 'Year 1', zh: '第1年' },
  'ปี 2': { en: 'Year 2', zh: '第2年' },
  'ปี 3': { en: 'Year 3', zh: '第3年' },
  'ปี 4+': { en: 'Year 4+', zh: '第4年+' },
  'ปี 1–3': { en: 'Years 1–3', zh: '第1–3年' },
  'ปี 1-3': { en: 'Years 1–3', zh: '第1–3年' },
  'อัตราดอกเบี้ยปกติ': { en: 'Standard Rate', zh: '标准利率' },
  'อัตราเริ่มต้น': { en: 'Initial Rate', zh: '初始额度' },
  'ปรับอัตราเงินสวัสดิการ': { en: 'Benefit Rate Adjustment', zh: '补贴额度调整' },
};

/**
 * Translates well-known built-in default Thai labels when displayed in EN or ZH,
 * while preserving any custom user-entered names/notes untouched.
 */
export function localizeKnownDefaultLabel(text: string, locale: Locale): string {
  if (locale === 'th') return text;
  const trimmed = text.trim();
  const exact = KNOWN_DEFAULT_TEXTS[trimmed];
  if (exact) return exact[locale];

  // Handle numbered sub-loan defaults such as "สินเชื่อตกแต่งเพิ่มเติม (2)"
  const numbered = /^(สินเชื่อตกแต่งเพิ่มเติม|สินเชื่อซื้อประกัน \(MRTA\))\s*(\(\d+\))$/.exec(trimmed);
  if (numbered) {
    const base = KNOWN_DEFAULT_TEXTS[numbered[1]];
    if (base) return `${base[locale]} ${numbered[2]}`;
  }

  // Handle "ช่วงที่ N"
  const tierMatch = /^ช่วงที่\s*(\d+)$/.exec(trimmed);
  if (tierMatch) {
    return locale === 'en' ? `Tier ${tierMatch[1]}` : `第${tierMatch[1]}阶段`;
  }

  // Handle "โบนัสรอบที่ N"
  const bonusMatch = /^โบนัสรอบที่\s*(\d+)$/.exec(trimmed);
  if (bonusMatch) {
    return locale === 'en' ? `Bonus #${bonusMatch[1]}` : `第${bonusMatch[1]}笔奖金`;
  }

  // Handle "รายได้พิเศษ N"
  const extraIncomeMatch = /^รายได้พิเศษ\s*(\d+)$/.exec(trimmed);
  if (extraIncomeMatch) {
    return locale === 'en' ? `Extra Income #${extraIncomeMatch[1]}` : `额外收入 #${extraIncomeMatch[1]}`;
  }

  return text;
}
