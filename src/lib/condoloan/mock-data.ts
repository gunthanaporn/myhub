import { trLocale, type Locale } from '../i18n/types.ts';
import { calculateSuggestedMonthlyPayment } from './engine.ts';
import type {
  CondoLoanState,
  InterestRateTier,
  LoanConfig,
  SubLoanAccount,
  SubLoanCategory,
} from './types.ts';

export interface RatePreset {
  id: string;
  name: string;
  description: string;
  tiers: InterestRateTier[];
}

export function getRatePresets(locale: Locale = 'th'): RatePreset[] {
  return [
    {
      id: 'stepped-3y',
      name: trLocale(
        locale,
        'โปรขั้นบันได 3 ปี (2.5% / 3.0% / 3.5%)',
        '3-Year Stepped Promo (2.5% / 3.0% / 3.5%)',
        '3年阶梯优惠 (2.5% / 3.0% / 3.5%)'
      ),
      description: trLocale(
        locale,
        'ปี 1: 2.50%, ปี 2: 3.00%, ปี 3: 3.50%, ปี 4+: 5.00%',
        'Yr 1: 2.50%, Yr 2: 3.00%, Yr 3: 3.50%, Yr 4+: 5.00%',
        '第1年: 2.50%，第2年: 3.00%，第3年: 3.50%，第4年+: 5.00%'
      ),
      tiers: [
        { id: 'tier-1', label: trLocale(locale, 'ปีที่ 1', 'Year 1', '第1年'), fromMonth: 1, toMonth: 12, annualRate: 2.5 },
        { id: 'tier-2', label: trLocale(locale, 'ปีที่ 2', 'Year 2', '第2年'), fromMonth: 13, toMonth: 24, annualRate: 3.0 },
        { id: 'tier-3', label: trLocale(locale, 'ปีที่ 3', 'Year 3', '第3年'), fromMonth: 25, toMonth: 36, annualRate: 3.5 },
        { id: 'tier-4', label: trLocale(locale, 'ปีที่ 4 เป็นต้นไป', 'Year 4+', '第4年及以后'), fromMonth: 37, toMonth: null, annualRate: 5.0 },
      ],
    },
    {
      id: 'fixed-3y',
      name: trLocale(
        locale,
        'คงที่ 3 ปี (2.85%)',
        '3-Year Fixed (2.85%)',
        '3年固定利率 (2.85%)'
      ),
      description: trLocale(
        locale,
        'ปี 1–3: 2.85% คงที่, ปี 4+: 5.25%',
        'Yrs 1–3: 2.85% fixed, Yr 4+: 5.25%',
        '第1–3年: 固定 2.85%，第4年+: 5.25%'
      ),
      tiers: [
        { id: 'tier-f1', label: trLocale(locale, 'ปีที่ 1–3 (คงที่)', 'Years 1–3 (Fixed)', '第1–3年（固定）'), fromMonth: 1, toMonth: 36, annualRate: 2.85 },
        { id: 'tier-f2', label: trLocale(locale, 'ปีที่ 4 เป็นต้นไป', 'Year 4+', '第4年及以后'), fromMonth: 37, toMonth: null, annualRate: 5.25 },
      ],
    },
    {
      id: 'low-promo-3y',
      name: trLocale(
        locale,
        'โปรดอกเบี้ยต่ำ 3 ปี (2.25% / 2.75% / 3.25%)',
        '3-Year Low Promo (2.25% / 2.75% / 3.25%)',
        '3年低息优惠 (2.25% / 2.75% / 3.25%)'
      ),
      description: trLocale(
        locale,
        'ปี 1: 2.25%, ปี 2: 2.75%, ปี 3: 3.25%, ปี 4+: 4.95%',
        'Yr 1: 2.25%, Yr 2: 2.75%, Yr 3: 3.25%, Yr 4+: 4.95%',
        '第1年: 2.25%，第2年: 2.75%，第3年: 3.25%，第4年+: 4.95%'
      ),
      tiers: [
        { id: 'tier-l1', label: trLocale(locale, 'ปีที่ 1', 'Year 1', '第1年'), fromMonth: 1, toMonth: 12, annualRate: 2.25 },
        { id: 'tier-l2', label: trLocale(locale, 'ปีที่ 2', 'Year 2', '第2年'), fromMonth: 13, toMonth: 24, annualRate: 2.75 },
        { id: 'tier-l3', label: trLocale(locale, 'ปีที่ 3', 'Year 3', '第3年'), fromMonth: 25, toMonth: 36, annualRate: 3.25 },
        { id: 'tier-l4', label: trLocale(locale, 'ปีที่ 4 เป็นต้นไป', 'Year 4+', '第4年及以后'), fromMonth: 37, toMonth: null, annualRate: 4.95 },
      ],
    },
  ];
}

export function getDecorationRatePresets(locale: Locale = 'th'): RatePreset[] {
  return [
    {
      id: 'deco-stepped-3y',
      name: trLocale(
        locale,
        'กู้ตกแต่ง โปร 3 ปี (3.5% / 4.0% / 4.5%)',
        'Decoration 3-Yr Promo (3.5% / 4.0% / 4.5%)',
        '装修贷 3年优惠 (3.5% / 4.0% / 4.5%)'
      ),
      description: trLocale(
        locale,
        'ปี 1: 3.50%, ปี 2: 4.00%, ปี 3: 4.50%, ปี 4+: 6.25%',
        'Yr 1: 3.50%, Yr 2: 4.00%, Yr 3: 4.50%, Yr 4+: 6.25%',
        '第1年: 3.50%，第2年: 4.00%，第3年: 4.50%，第4年+: 6.25%'
      ),
      tiers: [
        { id: 'dt-1', label: trLocale(locale, 'ปีที่ 1', 'Year 1', '第1年'), fromMonth: 1, toMonth: 12, annualRate: 3.5 },
        { id: 'dt-2', label: trLocale(locale, 'ปีที่ 2', 'Year 2', '第2年'), fromMonth: 13, toMonth: 24, annualRate: 4.0 },
        { id: 'dt-3', label: trLocale(locale, 'ปีที่ 3', 'Year 3', '第3年'), fromMonth: 25, toMonth: 36, annualRate: 4.5 },
        { id: 'dt-4', label: trLocale(locale, 'ปีที่ 4 เป็นต้นไป', 'Year 4+', '第4年及以后'), fromMonth: 37, toMonth: null, annualRate: 6.25 },
      ],
    },
    {
      id: 'deco-mrr',
      name: trLocale(
        locale,
        'กู้ตกแต่ง MRR ลอยตัว (5.75%)',
        'Decoration MRR Floating (5.75%)',
        '装修贷 MRR 浮动利率 (5.75%)'
      ),
      description: trLocale(
        locale,
        'ปี 1–3: 5.25%, ปี 4+: 6.50%',
        'Yrs 1–3: 5.25%, Yr 4+: 6.50%',
        '第1–3年: 5.25%，第4年+: 6.50%'
      ),
      tiers: [
        { id: 'dm-1', label: trLocale(locale, 'ปีที่ 1–3', 'Years 1–3', '第1–3年'), fromMonth: 1, toMonth: 36, annualRate: 5.25 },
        { id: 'dm-2', label: trLocale(locale, 'ปีที่ 4 เป็นต้นไป', 'Year 4+', '第4年及以后'), fromMonth: 37, toMonth: null, annualRate: 6.5 },
      ],
    },
  ];
}

export function getInsuranceRatePresets(locale: Locale = 'th'): RatePreset[] {
  return [
    {
      id: 'mrta-same-promo',
      name: trLocale(
        locale,
        'กู้ประกัน MRTA คงที่ 3 ปี (3.25%)',
        'MRTA 3-Yr Fixed (3.25%)',
        'MRTA 保险贷 3年固定 (3.25%)'
      ),
      description: trLocale(
        locale,
        'ปี 1–3: 3.25% คงที่, ปี 4+: 5.50%',
        'Yrs 1–3: 3.25% fixed, Yr 4+: 5.50%',
        '第1–3年: 固定 3.25%，第4年+: 5.50%'
      ),
      tiers: [
        { id: 'mt-1', label: trLocale(locale, 'ปีที่ 1–3 (คงที่)', 'Years 1–3 (Fixed)', '第1–3年（固定）'), fromMonth: 1, toMonth: 36, annualRate: 3.25 },
        { id: 'mt-2', label: trLocale(locale, 'ปีที่ 4 เป็นต้นไป', 'Year 4+', '第4年及以后'), fromMonth: 37, toMonth: null, annualRate: 5.5 },
      ],
    },
    {
      id: 'mrta-mrr',
      name: trLocale(
        locale,
        'กู้ประกัน MRTA เรตปกติ (4.50% / 5.75%)',
        'MRTA Standard Rate (4.50% / 5.75%)',
        'MRTA 保险贷标准利率 (4.50% / 5.75%)'
      ),
      description: trLocale(
        locale,
        'ปี 1–3: 4.50%, ปี 4+: 5.75%',
        'Yrs 1–3: 4.50%, Yr 4+: 5.75%',
        '第1–3年: 4.50%，第4年+: 5.75%'
      ),
      tiers: [
        { id: 'mm-1', label: trLocale(locale, 'ปีที่ 1–3', 'Years 1–3', '第1–3年'), fromMonth: 1, toMonth: 36, annualRate: 4.5 },
        { id: 'mm-2', label: trLocale(locale, 'ปีที่ 4 เป็นต้นไป', 'Year 4+', '第4年及以后'), fromMonth: 37, toMonth: null, annualRate: 5.75 },
      ],
    },
  ];
}

export function getSubLoanRatePresets(
  locale: Locale = 'th'
): Record<SubLoanCategory, RatePreset[]> {
  return {
    decoration: getDecorationRatePresets(locale),
    insurance: getInsuranceRatePresets(locale),
  };
}

export const RATE_PRESETS: RatePreset[] = getRatePresets('th');

export const SUB_LOAN_RATE_PRESETS: Record<SubLoanCategory, RatePreset[]> =
  getSubLoanRatePresets('th');

export function createSubLoanTemplate(
  category: SubLoanCategory,
  mainConfig: LoanConfig,
  existingSubLoans: SubLoanAccount[] = [],
  locale: Locale = 'th'
): SubLoanAccount {
  const existingSameCat = existingSubLoans.filter((s) => s.category === category).length;
  const suffix = existingSameCat > 0 ? ` (${existingSameCat + 1})` : '';
  const id = `sub-${category}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const presets = getSubLoanRatePresets(locale);

  if (category === 'decoration') {
    const defaultAmount = Math.max(
      50_000,
      Math.round((mainConfig.initialLoanAmount * 0.1) / 10_000) * 10_000
    );
    const termMonths = Math.min(mainConfig.termMonths, 360);
    const tiers = presets.decoration[0].tiers.map((t, idx) => ({
      ...t,
      id: `${id}-tier-${idx + 1}`,
    }));
    const postRate = tiers[tiers.length - 1]?.annualRate ?? 6.25;
    const suggested = calculateSuggestedMonthlyPayment(defaultAmount, postRate, termMonths);

    return {
      id,
      category: 'decoration',
      name: `${trLocale(locale, 'สินเชื่อตกแต่งเพิ่มเติม', 'Decoration Loan', '装修贷款')}${suffix}`,
      taxDeductible: false,
      config: {
        condoName: mainConfig.condoName,
        initialLoanAmount: defaultAmount,
        startDate: mainConfig.startDate,
        ...(mainConfig.firstDueDate ? { firstDueDate: mainConfig.firstDueDate } : {}),
        termMonths,
        scheduledPayment: Math.max(500, suggested.roundedUp100),
        dueDay: mainConfig.dueDay,
        refinanceMilestoneMonths: mainConfig.refinanceMilestoneMonths,
        dayCountBasis: mainConfig.dayCountBasis ?? '365',
        rateSchedule: tiers,
      },
      scheduledPayments: {},
      adHocPayments: [],
    };
  }

  // category === 'insurance' (MRTA)
  const defaultAmount = 100_000;
  const termMonths = Math.min(mainConfig.termMonths, 360);
  const tiers = presets.insurance[0].tiers.map((t, idx) => ({
    ...t,
    id: `${id}-tier-${idx + 1}`,
  }));
  const postRate = tiers[tiers.length - 1]?.annualRate ?? 5.5;
  const suggested = calculateSuggestedMonthlyPayment(defaultAmount, postRate, termMonths);

  return {
    id,
    category: 'insurance',
    name: `${trLocale(locale, 'สินเชื่อซื้อประกัน (MRTA)', 'MRTA Insurance Loan', 'MRTA 房贷保险贷款')}${suffix}`,
    taxDeductible: false,
    config: {
      condoName: mainConfig.condoName,
      initialLoanAmount: defaultAmount,
      startDate: mainConfig.startDate,
      ...(mainConfig.firstDueDate ? { firstDueDate: mainConfig.firstDueDate } : {}),
      termMonths,
      scheduledPayment: Math.max(200, suggested.roundedUp100),
      dueDay: mainConfig.dueDay,
      refinanceMilestoneMonths: mainConfig.refinanceMilestoneMonths,
      dayCountBasis: mainConfig.dayCountBasis ?? '365',
      rateSchedule: tiers,
    },
    scheduledPayments: {},
    adHocPayments: [],
  };
}

export function createDefaultMockState(locale: Locale = 'th'): CondoLoanState {
  const presets = getRatePresets(locale);
  return {
    version: 1,
    config: {
      condoName: 'Life Asoke Hype · ห้อง 1809',
      initialLoanAmount: 2_000_000,
      startDate: '2026-07-25',
      termMonths: 360,
      scheduledPayment: 11_000,
      dueDay: 25,
      refinanceMilestoneMonths: 36,
      dayCountBasis: '365',
      rateSchedule: presets[0].tiers.map((tier) => ({ ...tier })),
    },
    scheduledPayments: {
      1: {
        installmentNumber: 1,
        isPaid: true,
        paidDate: '2026-08-25',
        totalPaid: 11_000,
        note: trLocale(locale, 'หักบัญชีอัตโนมัติงวดแรก', 'First auto-debit installment', '首期自动扣款'),
      },
      2: {
        installmentNumber: 2,
        isPaid: true,
        paidDate: '2026-09-25',
        totalPaid: 11_000,
        note: trLocale(locale, 'ชำระตรงกำหนด', 'Paid on time', '按时还款'),
      },
      3: {
        installmentNumber: 3,
        isPaid: true,
        paidDate: '2026-10-25',
        totalPaid: 31_000,
        note: trLocale(locale, 'โปะเพิ่มจากโบนัสไตรมาส (+20,000 บ.)', 'Extra from quarterly bonus (+฿20,000)', '季度奖金提前还款 (+฿20,000)'),
      },
      4: {
        installmentNumber: 4,
        isPaid: true,
        paidDate: '2026-11-25',
        totalPaid: 11_000,
        note: trLocale(locale, 'ชำระปกติ หลังโปะกลางเดือนดอกเบี้ยลดลง', 'Regular payment — lower interest after mid-month prepayment', '常规还款 — 月中提前还款后利息下降'),
      },
    },
    adHocPayments: [
      {
        id: 'adhoc-sample-1',
        paidDate: '2026-11-10',
        amount: 30_000,
        note: trLocale(locale, 'โปะกลางเดือน ตัดต้นเพิ่ม', 'Mid-month extra principal payment', '月中提前还款冲抵本金'),
      },
    ],
    housingBenefit: {
      enabled: true,
      rateHistory: [
        {
          id: 'baac-rate-initial',
          effectiveMonth: '2026-07',
          monthlyAmount: 3_300,
          note: trLocale(locale, 'อัตราเริ่มต้น', 'Initial Rate', '初始额度'),
        },
      ],
      monthlyClaimOverrides: {},
    },
    expenses: [
      {
        id: 'exp-sample-1',
        date: '2026-07-25',
        category: 'common_fee',
        title: trLocale(
          locale,
          'ค่าส่วนกลางรายปี (45 ตร.ม. × 55 บ.)',
          'Annual Common Area Fee (45 sqm × ฿55)',
          '年度物业费（45㎡ × ฿55）'
        ),
        amount: 29_700,
        note: trLocale(locale, 'ชำระล่วงหน้า 12 เดือน', 'Prepaid 12 months', '预付12个月'),
        recurrenceMonths: 12,
        nextDueDate: '2027-07-25',
      },
      {
        id: 'exp-sample-2',
        date: '2026-07-25',
        category: 'fire_insurance',
        title: trLocale(
          locale,
          'ประกันอัคคีภัยคอนโด (คุ้มครอง 3 ปี)',
          'Condo Fire Insurance (3-year coverage)',
          '公寓火灾保险（3年保障）'
        ),
        amount: 3_850,
        note: trLocale(locale, 'ตามเงื่อนไขสินเชื่อธนาคาร', 'Required by mortgage contract', '按银行贷款合同要求'),
        recurrenceMonths: 36,
        nextDueDate: '2029-07-25',
      },
      {
        id: 'exp-sample-3',
        date: '2026-08-15',
        category: 'renovation',
        title: trLocale(
          locale,
          'ติดผ้าม่านกันยูวีและฟิล์มกรองแสง',
          'UV curtains and window tint film',
          '防紫外线窗帘与隔热膜'
        ),
        amount: 18_500,
        note: trLocale(locale, 'ห้องนอนและห้องนั่งเล่น', 'Bedroom and living room', '卧室与客厅'),
      },
    ],
    updatedAt: '2026-11-25T10:00:00.000Z',
  };
}
