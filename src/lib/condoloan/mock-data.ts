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

export const RATE_PRESETS: RatePreset[] = [
  {
    id: 'stepped-3y',
    name: 'โปรขั้นบันได 3 ปี (2.5% / 3.0% / 3.5%)',
    description: 'ปี 1: 2.50%, ปี 2: 3.00%, ปี 3: 3.50%, ปี 4+: 5.00%',
    tiers: [
      { id: 'tier-1', label: 'ปีที่ 1', fromMonth: 1, toMonth: 12, annualRate: 2.5 },
      { id: 'tier-2', label: 'ปีที่ 2', fromMonth: 13, toMonth: 24, annualRate: 3.0 },
      { id: 'tier-3', label: 'ปีที่ 3', fromMonth: 25, toMonth: 36, annualRate: 3.5 },
      { id: 'tier-4', label: 'ปีที่ 4 เป็นต้นไป', fromMonth: 37, toMonth: null, annualRate: 5.0 },
    ],
  },
  {
    id: 'fixed-3y',
    name: 'คงที่ 3 ปี (2.85%)',
    description: 'ปี 1–3: 2.85% คงที่, ปี 4+: 5.25%',
    tiers: [
      { id: 'tier-f1', label: 'ปีที่ 1–3 (คงที่)', fromMonth: 1, toMonth: 36, annualRate: 2.85 },
      { id: 'tier-f2', label: 'ปีที่ 4 เป็นต้นไป', fromMonth: 37, toMonth: null, annualRate: 5.25 },
    ],
  },
  {
    id: 'low-promo-3y',
    name: 'โปรดอกเบี้ยต่ำ 3 ปี (2.25% / 2.75% / 3.25%)',
    description: 'ปี 1: 2.25%, ปี 2: 2.75%, ปี 3: 3.25%, ปี 4+: 4.95%',
    tiers: [
      { id: 'tier-l1', label: 'ปีที่ 1', fromMonth: 1, toMonth: 12, annualRate: 2.25 },
      { id: 'tier-l2', label: 'ปีที่ 2', fromMonth: 13, toMonth: 24, annualRate: 2.75 },
      { id: 'tier-l3', label: 'ปีที่ 3', fromMonth: 25, toMonth: 36, annualRate: 3.25 },
      { id: 'tier-l4', label: 'ปีที่ 4 เป็นต้นไป', fromMonth: 37, toMonth: null, annualRate: 4.95 },
    ],
  },
];

export const SUB_LOAN_RATE_PRESETS: Record<SubLoanCategory, RatePreset[]> = {
  decoration: [
    {
      id: 'deco-stepped-3y',
      name: 'กู้ตกแต่ง โปร 3 ปี (3.5% / 4.0% / 4.5%)',
      description: 'ปี 1: 3.50%, ปี 2: 4.00%, ปี 3: 4.50%, ปี 4+: 6.25%',
      tiers: [
        { id: 'dt-1', label: 'ปีที่ 1', fromMonth: 1, toMonth: 12, annualRate: 3.5 },
        { id: 'dt-2', label: 'ปีที่ 2', fromMonth: 13, toMonth: 24, annualRate: 4.0 },
        { id: 'dt-3', label: 'ปีที่ 3', fromMonth: 25, toMonth: 36, annualRate: 4.5 },
        { id: 'dt-4', label: 'ปีที่ 4 เป็นต้นไป', fromMonth: 37, toMonth: null, annualRate: 6.25 },
      ],
    },
    {
      id: 'deco-mrr',
      name: 'กู้ตกแต่ง MRR ลอยตัว (5.75%)',
      description: 'ปี 1–3: 5.25%, ปี 4+: 6.50%',
      tiers: [
        { id: 'dm-1', label: 'ปีที่ 1–3', fromMonth: 1, toMonth: 36, annualRate: 5.25 },
        { id: 'dm-2', label: 'ปีที่ 4 เป็นต้นไป', fromMonth: 37, toMonth: null, annualRate: 6.5 },
      ],
    },
  ],
  insurance: [
    {
      id: 'mrta-same-promo',
      name: 'กู้ประกัน MRTA คงที่ 3 ปี (3.25%)',
      description: 'ปี 1–3: 3.25% คงที่, ปี 4+: 5.50%',
      tiers: [
        { id: 'mt-1', label: 'ปีที่ 1–3 (คงที่)', fromMonth: 1, toMonth: 36, annualRate: 3.25 },
        { id: 'mt-2', label: 'ปีที่ 4 เป็นต้นไป', fromMonth: 37, toMonth: null, annualRate: 5.5 },
      ],
    },
    {
      id: 'mrta-mrr',
      name: 'กู้ประกัน MRTA เรตปกติ (4.50% / 5.75%)',
      description: 'ปี 1–3: 4.50%, ปี 4+: 5.75%',
      tiers: [
        { id: 'mm-1', label: 'ปีที่ 1–3', fromMonth: 1, toMonth: 36, annualRate: 4.5 },
        { id: 'mm-2', label: 'ปีที่ 4 เป็นต้นไป', fromMonth: 37, toMonth: null, annualRate: 5.75 },
      ],
    },
  ],
};

export function createSubLoanTemplate(
  category: SubLoanCategory,
  mainConfig: LoanConfig,
  existingSubLoans: SubLoanAccount[] = []
): SubLoanAccount {
  const existingSameCat = existingSubLoans.filter((s) => s.category === category).length;
  const suffix = existingSameCat > 0 ? ` (${existingSameCat + 1})` : '';
  const id = `sub-${category}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  if (category === 'decoration') {
    const defaultAmount = Math.max(
      50_000,
      Math.round((mainConfig.initialLoanAmount * 0.1) / 10_000) * 10_000
    );
    const termMonths = Math.min(mainConfig.termMonths, 360);
    const tiers = SUB_LOAN_RATE_PRESETS.decoration[0].tiers.map((t, idx) => ({
      ...t,
      id: `${id}-tier-${idx + 1}`,
    }));
    const postRate = tiers[tiers.length - 1]?.annualRate ?? 6.25;
    const suggested = calculateSuggestedMonthlyPayment(defaultAmount, postRate, termMonths);

    return {
      id,
      category: 'decoration',
      name: `สินเชื่อตกแต่งเพิ่มเติม${suffix}`,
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
  const tiers = SUB_LOAN_RATE_PRESETS.insurance[0].tiers.map((t, idx) => ({
    ...t,
    id: `${id}-tier-${idx + 1}`,
  }));
  const postRate = tiers[tiers.length - 1]?.annualRate ?? 5.5;
  const suggested = calculateSuggestedMonthlyPayment(defaultAmount, postRate, termMonths);

  return {
    id,
    category: 'insurance',
    name: `สินเชื่อซื้อประกัน (MRTA)${suffix}`,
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

export function createDefaultMockState(): CondoLoanState {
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
      rateSchedule: RATE_PRESETS[0].tiers.map((tier) => ({ ...tier })),
    },
    scheduledPayments: {
      1: {
        installmentNumber: 1,
        isPaid: true,
        paidDate: '2026-08-25',
        totalPaid: 11_000,
        note: 'หักบัญชีอัตโนมัติงวดแรก',
      },
      2: {
        installmentNumber: 2,
        isPaid: true,
        paidDate: '2026-09-25',
        totalPaid: 11_000,
        note: 'ชำระตรงกำหนด',
      },
      3: {
        installmentNumber: 3,
        isPaid: true,
        paidDate: '2026-10-25',
        totalPaid: 31_000,
        note: 'โปะเพิ่มจากโบนัสไตรมาส (+20,000 บ.)',
      },
      4: {
        installmentNumber: 4,
        isPaid: true,
        paidDate: '2026-11-25',
        totalPaid: 11_000,
        note: 'ชำระปกติ หลังโปะกลางเดือนดอกเบี้ยลดลง',
      },
    },
    adHocPayments: [
      {
        id: 'adhoc-sample-1',
        paidDate: '2026-11-10',
        amount: 30_000,
        note: 'โปะกลางเดือน ตัดต้นเพิ่ม',
      },
    ],
    housingBenefit: {
      enabled: true,
      rateHistory: [
        {
          id: 'baac-rate-initial',
          effectiveMonth: '2026-07',
          monthlyAmount: 3_300,
          note: 'อัตราเริ่มต้น',
        },
      ],
      monthlyClaimOverrides: {},
    },
    expenses: [
      {
        id: 'exp-sample-1',
        date: '2026-07-25',
        category: 'common_fee',
        title: 'ค่าส่วนกลางรายปี (45 ตร.ม. × 55 บ.)',
        amount: 29_700,
        note: 'ชำระล่วงหน้า 12 เดือน',
        recurrenceMonths: 12,
        nextDueDate: '2027-07-25',
      },
      {
        id: 'exp-sample-2',
        date: '2026-07-25',
        category: 'fire_insurance',
        title: 'ประกันอัคคีภัยคอนโด (คุ้มครอง 3 ปี)',
        amount: 3_850,
        note: 'ตามเงื่อนไขสินเชื่อธนาคาร',
        recurrenceMonths: 36,
        nextDueDate: '2029-07-25',
      },
      {
        id: 'exp-sample-3',
        date: '2026-08-15',
        category: 'renovation',
        title: 'ติดผ้าม่านกันยูวีและฟิล์มกรองแสง',
        amount: 18_500,
        note: 'ห้องนอนและห้องนั่งเล่น',
      },
    ],
    updatedAt: '2026-11-25T10:00:00.000Z',
  };
}
