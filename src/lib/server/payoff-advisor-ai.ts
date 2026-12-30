import { formatMonthsToThaiDuration, formatThaiDate, THAI_FULL_MONTHS } from '../condoloan/dates.ts';
import type {
  AiAdvisorActionStep,
  AiAdvisorNarrative,
  LoanAccountCategory,
  PayoffAdvisorAnalysis,
  PayoffPlanId,
} from '../condoloan/types.ts';

export const DEFAULT_GEMINI_ADVISOR_MODEL = 'gemini-3.5-flash-lite';
export const FALLBACK_GEMINI_ADVISOR_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
  'gemini-helium',
] as const;

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const GEMINI_TIMEOUT_MS = 22_000;

const VALID_PRIORITIES = new Set<AiAdvisorActionStep['priority']>([
  'high',
  'medium',
  'low',
]);

const CATEGORY_TH_LABEL: Record<LoanAccountCategory, string> = {
  main: 'สินเชื่อคอนโดหลัก',
  decoration: 'สินเชื่อตกแต่งเพิ่ม',
  insurance: 'สินเชื่อประกัน (MRTA)',
};

function fmtBaht(n: number): string {
  return `฿${Math.round(Number.isFinite(n) ? n : 0).toLocaleString('th-TH')}`;
}

function fmtPct(n: number): string {
  return `${(Number.isFinite(n) ? n : 0).toFixed(2)}%`;
}

export function isGeminiAdvisorConfigured(apiKey?: string): boolean {
  const effective = (apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  return effective.length > 0;
}

/**
 * Generates a deterministic Thai strategy narrative strictly from computed numbers
 * so the advisor works instantly without GEMINI_API_KEY or when the API is temporarily unavailable.
 */
export function buildRuleBasedAdvisorNarrative(
  analysis: PayoffAdvisorAnalysis,
  customQuestion?: string
): AiAdvisorNarrative {
  const rec =
    analysis.scenarios.find((s) => s.id === analysis.recommendedPlanId) ??
    analysis.scenarios[0];
  const { cashflow, tax } = analysis;
  const riskWarnings: string[] = [];

  if (analysis.isAlreadyPaidOff) {
    return {
      headline: 'ยินดีด้วย! บัญชีสินเชื่อคอนโดของคุณปิดหมดแล้ว',
      recommendedPlanId: rec.id,
      executiveSummary:
        'ไม่มียอดเงินต้นคงเหลือที่ต้องวางแผนโปะเพิ่มเติม สามารถนำกระแสเงินสดส่วนเกินและโบนัสไปต่อยอดเงินสำรองหรือการลงทุนระยะยาวได้เต็มที่',
      actionSteps: [
        {
          title: 'เก็บเอกสารปิดบัญชีและหนังสือปลอดจำนอง',
          detail: 'ตรวจสอบเอกสารไถ่ถอนจำนองและ อช.2 เก็บไว้ในแท็บคลังเอกสารเพื่อใช้อ้างอิงในอนาคต',
          timing: 'ทำได้ทันที',
          priority: 'high',
        },
        {
          title: 'ต่อยอดกระแสเงินสดสู่เป้าหมายการลงทุน',
          detail:
            cashflow.monthlyFreeCashflow > 0
              ? `คุณมีกระแสเงินสดอิสระราว ${fmtBaht(cashflow.monthlyFreeCashflow)}/เดือน สามารถจัดสรรเป็นเงินลงทุนระยะยาวได้`
              : 'วางแผนจัดสรรงบรายเดือนเพื่อสร้างเงินสำรองและการลงทุนระยะยาว',
          timing: 'ทุกเดือน',
          priority: 'medium',
        },
      ],
      payoffVsInvestVerdict:
        'ไม่จำเป็นต้องเทียบกับการโปะหนี้แล้ว เนื่องจากภาระดอกเบี้ยสินเชื่อคอนโดเป็นศูนย์',
      taxOptimizationTip:
        'ปีถัดไปจะไม่มีดอกเบี้ยบ้านสำหรับลดหย่อนภาษี 100,000 บาท แนะนำวางแผนสิทธิลดหย่อนอื่นเช่นกองทุนประหยัดภาษีหรือประกันทดแทน',
      riskWarnings: [],
      multiAccountAdvice: null,
    };
  }

  if (cashflow.emergencyFundGap > 0) {
    riskWarnings.push(
      `เงินสำรองฉุกเฉินยังขาดอีก ${fmtBaht(cashflow.emergencyFundGap)} (ปัจจุบันครอบคลุม ${cashflow.emergencyFundMonthsCovered.toFixed(1)} เดือน) ควรกันสภาพคล่องก่อนทุ่มโปะเต็มกำลัง`
    );
  }
  if (cashflow.monthlyFreeCashflow <= 0) {
    riskWarnings.push(
      'กระแสเงินสดรายเดือนสุทธิไม่เหลือส่วนเกินหลังหักค่างวดและค่าใช้จ่ายประจำ แนะนำคงการจ่ายตามค่างวดปกติและใช้เฉพาะโบนัสหรือรายได้พิเศษมาโปะ'
    );
  } else if (rec.dsrAfterExtraPercent > 50) {
    riskWarnings.push(
      `สัดส่วนภาระผ่อนรวมยอดโปะ (DSR) อยู่ที่ ${rec.dsrAfterExtraPercent.toFixed(1)}% ซึ่งค่อนข้างสูง ควรทบทวนหากมีค่าใช้จ่ายไม่คาดคิด`
    );
  }
  if (analysis.refinanceDaysRemaining > 0 && analysis.refinanceDaysRemaining <= 180) {
    riskWarnings.push(
      `ใกล้ครบรอบ Refinance/Retention ในอีก ${analysis.refinanceDaysRemaining} วัน การเตรียมขอลดดอกเบี้ยอาจช่วยประหยัดได้มากกว่าการเร่งโปะเพียงอย่างเดียว`
    );
  }

  const bonusMonthName = THAI_FULL_MONTHS[Math.max(0, Math.min(11, rec.primaryBonusMonth - 1))];
  const headline =
    rec.extraMonthly > 0 && rec.annualBonusAllocated > 0
      ? `แนะนำ${rec.title}: โปะเพิ่ม ${fmtBaht(rec.extraMonthly)}/ด. + โบนัส ${fmtBaht(rec.annualBonusAllocated)}/ปี`
      : rec.extraMonthly > 0
        ? `แนะนำ${rec.title}: โปะเพิ่ม ${fmtBaht(rec.extraMonthly)}/เดือน`
        : rec.annualBonusAllocated > 0
          ? `แนะนำ${rec.title}: ใช้โบนัส/เงินก้อน ${fmtBaht(rec.annualBonusAllocated)}/ปี`
          : `แนะนำคงค่างวดปกติและรักษาสภาพคล่องก่อน`;

  const benefitNote =
    cashflow.housingBenefitMonthly > 0
      ? ` (หักสวัสดิการค่าเช่าซื้อบ้าน ${fmtBaht(cashflow.housingBenefitMonthly)}/ด. แล้ว)`
      : '';

  const executiveSummary =
    `จากรายได้รวม ${fmtBaht(cashflow.totalMonthlyIncome)}/เดือน และค่างวดสุทธิที่จ่ายเอง ${fmtBaht(cashflow.netMonthlyLoanOutOfPocket)}/เดือน${benefitNote} ` +
    `${rec.title} จะช่วยให้คุณประหยัดดอกเบี้ยก่อนภาษี ${fmtBaht(rec.grossInterestSavedVsCurrent)} ` +
    `(สุทธิหลังหักผลภาษี ${fmtBaht(rec.netInterestSavedAfterTax)}) และปิดหนี้เร็วขึ้น ${formatMonthsToThaiDuration(rec.monthsSavedVsCurrent)} ` +
    `คาดว่าหมดภายใน ${formatThaiDate(rec.payoffDate)} โดยคง DSR หลังโปะไว้ที่ ${rec.dsrAfterExtraPercent.toFixed(1)}%`;

  const actionSteps: AiAdvisorActionStep[] = [];

  if (cashflow.emergencyFundGap > 0) {
    const fillMonthsText =
      cashflow.monthsToFillEmergencyFund !== null
        ? ` (คาดว่าครบใน ~${cashflow.monthsToFillEmergencyFund} เดือนหากจัดสรรส่วนเกิน)`
        : '';
    actionSteps.push({
      title: `เติมเงินสำรองฉุกเฉินอีก ${fmtBaht(cashflow.emergencyFundGap)}`,
      detail: `กันส่วนหนึ่งของกระแสเงินสดหรือโบนัสเพื่อเพิ่มเงินสำรองให้ครบเป้าหมาย${fillMonthsText} จะช่วยให้โปะหนี้ได้มั่นคงไม่ต้องกู้ฉุกเฉิน`,
      timing: 'ลำดับแรก',
      priority: 'high',
    });
  }

  if (rec.extraMonthly > 0) {
    actionSteps.push({
      title: `ตั้งโปะเพิ่มสม่ำเสมอ ${fmtBaht(rec.extraMonthly)}/เดือน`,
      detail:
        analysis.monthlyVsLumpEfficiency && analysis.monthlyVsLumpEfficiency.monthlyAdvantageThb > 100
          ? `ดอกเบี้ยบ้านคิดรายวัน การโปะรายเดือนจะประหยัดกว่าเก็บไว้โปะก้อนใหญ่ปลายปีอีกราว ${fmtBaht(analysis.monthlyVsLumpEfficiency.monthlyAdvantageThb)}`
          : 'การโปะเพิ่มตรงวันครบกำหนดหรือหลังเงินเดือนออกช่วยตัดเงินต้นทันที ลดดอกเบี้ยสะสมแบบทบต้น',
      timing: 'ทุกเดือน',
      priority: 'high',
    });
  }

  if (rec.annualBonusAllocated > 0) {
    actionSteps.push({
      title: `แบ่งโบนัส/รายได้พิเศษรายปี ${fmtBaht(rec.annualBonusAllocated)} มาโปะ`,
      detail: `วางแผนกันเงินก้อนในเดือน${bonusMonthName} เข้าลดเงินต้นโดยตรง และเก็บส่วนที่เหลือเป็นสภาพคล่องหรือเงินลงทุน`,
      timing: `เดือน${bonusMonthName}`,
      priority: 'medium',
    });
  }

  if (rec.oneTimeAllocated > 0) {
    actionSteps.push({
      title: `นำรายได้พิเศษครั้งเดียว ${fmtBaht(rec.oneTimeAllocated)} ตัดต้น`,
      detail: 'ใช้เงินก้อนพิเศษเพียงครั้งเดียวตามแผนช่วยย่นฐานเงินต้นลงถาวร ทำให้ดอกเบี้ยทุกงวดถัดไปลดลงทันที',
      timing: 'เมื่อได้รับเงินก้อน',
      priority: 'medium',
    });
  }

  if (analysis.accountsCount > 1 && analysis.multiAccountOrderAdvantage) {
    const firstAcc = rec.payoffOrder[0];
    const firstCat = firstAcc ? CATEGORY_TH_LABEL[firstAcc.category] : 'บัญชีที่ดอกเบี้ยสูงที่สุด';
    actionSteps.push({
      title: 'จัดลำดับโปะบัญชีดอกเบี้ยแพงก่อน (Avalanche)',
      detail: `เร่งโปะ${firstCat}ก่อน แล้วนำค่างวดที่ปลดล็อกได้ทบต่อเข้าบัญชีถัดไป ประหยัดกว่าโปะคอนโดหลักก่อนราว ${fmtBaht(analysis.multiAccountOrderAdvantage.spreadThb)}`,
      timing: 'ต่อเนื่องทุกงวด',
      priority: 'medium',
    });
  } else if (actionSteps.length < 2) {
    actionSteps.push({
      title: `ติดตามรอบ Refinance / Retention งวดที่ ${analysis.refinanceMilestoneMonths}`,
      detail: 'เปรียบเทียบข้อเสนอลดดอกเบี้ยล่วงหน้าก่อนหมดโปรโมชัน 60–90 วัน เพื่อคุมดอกเบี้ยสุทธิให้อยู่ในระดับต่ำตลอดสัญญา',
      timing:
        analysis.refinanceDaysRemaining > 0
          ? `อีก ${analysis.refinanceDaysRemaining} วัน`
          : 'ตรวจสอบได้ทันที',
      priority: 'low',
    });
  }

  const cmp = rec.investComparison;
  const payoffVsInvestVerdict =
    cmp.wealthWinner === 'invest_100'
      ? `ที่คาดการณ์ผลตอบแทนลงทุน ${fmtPct(cmp.expectedInvestmentReturnPercent)}/ปี ซึ่งสูงกว่าจุดคุ้มทุน ${fmtPct(cmp.breakEvenInvestmentReturnPercent)}/ปี การนำเงินส่วนเกินไปลงทุน 100% จะสร้างความมั่งคั่งสุทธิปลายทางมากกว่าโปะหนี้ราว ${fmtBaht(Math.abs(cmp.netAdvantagePayoffVsInvest))} (แต่มีความผันผวนของตลาด)`
      : cmp.wealthWinner === 'hybrid_50_50'
        ? `ที่คาดการณ์ผลตอบแทนลงทุน ${fmtPct(cmp.expectedInvestmentReturnPercent)}/ปี ใกล้เคียงจุดคุ้มทุน ${fmtPct(cmp.breakEvenInvestmentReturnPercent)}/ปี การแบ่งแบบผสม 50/50 ช่วยได้ทั้งลดดอกเบี้ยแน่นอนและเปิดโอกาสเติบโตจากการลงทุน`
        : `ที่จุดคุ้มทุน ${fmtPct(cmp.breakEvenInvestmentReturnPercent)}/ปี การโปะหนี้ 100% ให้ผลตอบแทนสุทธิปลอดความเสี่ยงเหนือกว่าคาดการณ์ลงทุน ${fmtPct(cmp.expectedInvestmentReturnPercent)}/ปี อยู่ราว ${fmtBaht(Math.max(0, cmp.netAdvantagePayoffVsInvest))}`;

  const taxOptimizationTip =
    tax.marginalTaxRatePercent <= 0
      ? 'ปัจจุบันฐานภาษีอยู่ที่ 0% จึงไม่เสียสิทธิลดหย่อนภาษีเมื่อเร่งโปะหนี้ ทุกบาทของดอกเบี้ยที่ลดลงคือความคุ้มค่าเต็ม 100%'
      : tax.hasNonDeductibleSubLoans
        ? `ในฐานภาษี ${tax.marginalTaxRatePercent}% ดอกเบี้ยสินเชื่อคอนโดหลักลดหย่อนได้สูงสุด ${fmtBaht(tax.taxCapThb)}/ปี (คืนภาษีปีนี้ ~${fmtBaht(tax.currentYearTaxRefund)}) ทำให้ดอกเบี้ยสุทธิหลังภาษีเฉลี่ยอยู่ที่ ${fmtPct(tax.effectiveAfterTaxRatePercent)}/ปี จึงควรเร่งปิดบัญชีย่อยที่ลดหย่อนไม่ได้ (${fmtBaht(tax.nonDeductibleRemainingPrincipal)}) ก่อน`
        : `ในฐานภาษี ${tax.marginalTaxRatePercent}% สิทธิลดหย่อนดอกเบี้ยบ้านช่วยประหยัดภาษีปีนี้ราว ${fmtBaht(tax.currentYearTaxRefund)} (เต็มเพดาน ${fmtBaht(tax.taxCapThb)} เหลืออีก ${fmtBaht(tax.remainingTaxCapThisYear)}) ทำให้ดอกเบี้ยสุทธิหลังภาษีอยู่ที่ ${fmtPct(tax.effectiveAfterTaxRatePercent)}/ปี แผนนี้ทำให้ภาษีคืนลดลงสุทธิ ${fmtBaht(rec.taxShieldLost)} ตลอดสัญญา`;

  const multiAccountAdvice =
    analysis.accountsCount > 1 && analysis.multiAccountOrderAdvantage
      ? `คุณมี ${analysis.accountsCount} บัญชีสินเชื่อ แนะนำกลยุทธ์ ${analysis.multiAccountOrderAdvantage.recommendedStrategy === 'avalanche' ? 'Avalanche (ปิดดอกเบี้ยสูงสุดก่อน)' : 'โปะคอนโดหลักก่อน'} ซึ่งช่วยประหยัดดอกเบี้ยต่างกัน ${fmtBaht(analysis.multiAccountOrderAdvantage.spreadThb)} ตลอดสัญญา`
      : null;

  if (customQuestion?.trim()) {
    riskWarnings.push(
      'ขณะนี้แสดงผลวิเคราะห์จากสูตรคำนวณอัตโนมัติ (ไม่ได้เชื่อมต่อ Gemini AI) — ตั้งค่า GEMINI_API_KEY เพื่อให้ AI ตอบคำถามเพิ่มเติมของคุณโดยตรง'
    );
  }

  return {
    headline,
    recommendedPlanId: rec.id,
    executiveSummary,
    actionSteps: actionSteps.slice(0, 5),
    payoffVsInvestVerdict,
    taxOptimizationTip,
    riskWarnings,
    multiAccountAdvice,
  };
}

/**
 * Strips all personally identifiable names (condo name, custom account labels, user info)
 * before sending summarized financial metrics to Gemini API.
 */
export function buildAnonymizedAdvisorPayload(
  analysis: PayoffAdvisorAnalysis,
  customQuestion?: string
) {
  return {
    todayIso: analysis.todayIso,
    isAlreadyPaidOff: analysis.isAlreadyPaidOff,
    accountsCount: analysis.accountsCount,
    accounts: analysis.accountsSnapshot.map((acc, idx) => ({
      slot: idx + 1,
      category: acc.category,
      categoryLabel: CATEGORY_TH_LABEL[acc.category],
      remainingPrincipalThb: acc.remainingPrincipal,
      currentAnnualRatePct: acc.currentAnnualRate,
      scheduledPaymentThb: acc.scheduledPayment,
      taxDeductible: acc.taxDeductible,
      nextRateStepUp: acc.nextRateStepUp
        ? {
            fromMonth: acc.nextRateStepUp.fromMonth,
            annualRatePct: acc.nextRateStepUp.annualRate,
          }
        : null,
    })),
    refinanceMilestoneMonths: analysis.refinanceMilestoneMonths,
    refinanceDaysRemaining: analysis.refinanceDaysRemaining,
    currentPayoffDate: analysis.currentPayoffDate,
    currentRemainingMonths: analysis.currentRemainingMonths,
    currentTotalInterestThb: analysis.currentTotalInterest,
    currentBalanceAtMilestoneThb: analysis.currentBalanceAtMilestone,
    cashflow: analysis.cashflow,
    tax: analysis.tax,
    recommendedPlanIdByEngine: analysis.recommendedPlanId,
    monthlyVsLumpEfficiency: analysis.monthlyVsLumpEfficiency,
    multiAccountOrderAdvantage: analysis.multiAccountOrderAdvantage,
    scenarios: analysis.scenarios.map((s) => ({
      id: s.id,
      title: s.title,
      extraMonthlyThb: s.extraMonthly,
      annualBonusAllocatedThb: s.annualBonusAllocated,
      oneTimeAllocatedThb: s.oneTimeAllocated,
      primaryBonusMonth: s.primaryBonusMonth,
      strategy: s.strategy,
      payoffDate: s.payoffDate,
      monthsSavedVsCurrent: s.monthsSavedVsCurrent,
      grossInterestSavedVsCurrentThb: s.grossInterestSavedVsCurrent,
      taxShieldLostThb: s.taxShieldLost,
      netInterestSavedAfterTaxThb: s.netInterestSavedAfterTax,
      balanceAtMilestoneThb: s.balanceAtMilestone,
      dsrAfterExtraPct: s.dsrAfterExtraPercent,
      monthlyLeftoverAfterExtraThb: s.monthlyLeftoverAfterExtra,
      payoffOrderCategories: s.payoffOrder.map((p) => ({
        category: p.category,
        payoffDate: p.payoffDate,
      })),
      payoffVsInvest: {
        horizonMonths: s.investComparison.horizonMonths,
        expectedInvestmentReturnPct: s.investComparison.expectedInvestmentReturnPercent,
        breakEvenInvestmentReturnPct: s.investComparison.breakEvenInvestmentReturnPercent,
        wealthWinner: s.investComparison.wealthWinner,
        netAdvantagePayoffVsInvestThb: s.investComparison.netAdvantagePayoffVsInvest,
        payoff100NetWealthThb: s.investComparison.payoff100.netWealthAtHorizon,
        hybrid5050NetWealthThb: s.investComparison.hybrid5050.netWealthAtHorizon,
        invest100NetWealthThb: s.investComparison.invest100.netWealthAtHorizon,
      },
    })),
    ...(customQuestion?.trim()
      ? { userQuestion: customQuestion.trim().slice(0, 300) }
      : {}),
  };
}

export function normalizeAiAdvisorNarrative(
  raw: unknown,
  fallback: AiAdvisorNarrative,
  validPlanIds: PayoffPlanId[]
): AiAdvisorNarrative {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }
  const obj = raw as Record<string, unknown>;
  const cleanStr = (val: unknown, maxLen: number): string | null => {
    if (typeof val !== 'string') return null;
    const trimmed = val.replace(/\s+/g, ' ').trim();
    return trimmed ? trimmed.slice(0, maxLen) : null;
  };

  const rawPlanId = String(obj.recommendedPlanId ?? '') as PayoffPlanId;
  const recommendedPlanId: PayoffPlanId = validPlanIds.includes(rawPlanId)
    ? rawPlanId
    : fallback.recommendedPlanId;

  const actionSteps: AiAdvisorActionStep[] = [];
  if (Array.isArray(obj.actionSteps)) {
    for (const item of obj.actionSteps) {
      if (actionSteps.length >= 5) break;
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const title = cleanStr(rec.title, 120);
      const detail = cleanStr(rec.detail, 360);
      const timing = cleanStr(rec.timing, 60) ?? 'ดำเนินการตามแผน';
      const rawPrio = String(rec.priority ?? 'medium') as AiAdvisorActionStep['priority'];
      const priority: AiAdvisorActionStep['priority'] = VALID_PRIORITIES.has(rawPrio)
        ? rawPrio
        : 'medium';
      if (title && detail) {
        actionSteps.push({ title, detail, timing, priority });
      }
    }
  }

  const riskWarnings: string[] = [];
  if (Array.isArray(obj.riskWarnings)) {
    for (const item of obj.riskWarnings) {
      if (riskWarnings.length >= 5) break;
      const text = cleanStr(item, 280);
      if (text) riskWarnings.push(text);
    }
  }

  const multiAccountAdvice =
    obj.multiAccountAdvice === null
      ? null
      : cleanStr(obj.multiAccountAdvice, 360) ?? fallback.multiAccountAdvice ?? null;

  return {
    headline: cleanStr(obj.headline, 160) ?? fallback.headline,
    recommendedPlanId,
    executiveSummary: cleanStr(obj.executiveSummary, 800) ?? fallback.executiveSummary,
    actionSteps: actionSteps.length >= 2 ? actionSteps : fallback.actionSteps,
    payoffVsInvestVerdict:
      cleanStr(obj.payoffVsInvestVerdict, 600) ?? fallback.payoffVsInvestVerdict,
    taxOptimizationTip:
      cleanStr(obj.taxOptimizationTip, 600) ?? fallback.taxOptimizationTip,
    riskWarnings: Array.isArray(obj.riskWarnings) ? riskWarnings : fallback.riskWarnings,
    multiAccountAdvice,
  };
}

const ADVISOR_SYSTEM_PROMPT = `คุณคือนักวางแผนการเงินส่วนบุคคลและผู้เชี่ยวชาญสินเชื่อบ้าน/คอนโดในประเทศไทย (Thai Mortgage & Personal Finance Advisor)
หน้าที่ของคุณคือวิเคราะห์ข้อมูลตัวเลขทางการเงินที่คำนวณเสร็จสมบูรณ์แล้วใน JSON แล้วสรุปคำแนะนำภาษาไทยที่เข้าใจง่าย กระชับ และนำไปใช้ได้จริง

กฎเหล็กที่ต้องปฏิบัติตามอย่างเคร่งครัด:
1. ห้ามคำนวณเลขใหม่เองหรือแต่งตัวเลขขึ้นเองโดยเด็ดขาด ให้อ้างอิงเฉพาะตัวเลขที่มีอยู่ใน JSON ที่ส่งให้เท่านั้น
2. ตอบเป็น JSON ตาม Schema เท่านั้น
3. พูดถึงบริบทสินเชื่อบ้านไทยอย่างแม่นยำ:
   - ดอกเบี้ยลดต้นลดดอกคิดรายวัน (โปะเร็วลดต้นเร็ว)
   - สิทธิลดหย่อนภาษีดอกเบี้ยบ้านสูงสุด 100,000 บาท/ปี (เฉพาะบัญชีที่ taxDeductible = true)
   - สวัสดิการค่าเช่าซื้อบ้าน (ถ้ามี housingBenefitMonthly > 0)
   - การจัดลำดับโปะหลายบัญชี (Avalanche ปิดบัญชีดอกสูง/ลดหย่อนภาษีไม่ได้ก่อน ถ้ามี accountsCount > 1)
   - เปรียบเทียบโปะหนี้ vs ลงทุน โดยอ้างอิง breakEvenInvestmentReturnPct และ netAdvantagePayoffVsInvestThb
   - เตือนเรื่องเงินสำรองฉุกเฉิน DSR และรอบรีไฟแนนซ์ 3 ปีถ้ามีประเด็นสำคัญ
4. ถ้ามีฟิลด์ userQuestion ให้ตอบคำถามนั้นอย่างตรงประเด็นไว้ใน executiveSummary หรือ actionSteps ด้วย
5. น้ำเสียงอบอุ่น มืออาชีพ จริงใจ เป็นกลาง ไม่เร่งเร้าเกินจำเป็น`;

const GEMINI_ADVISOR_SCHEMA = {
  type: 'OBJECT',
  properties: {
    headline: { type: 'STRING' },
    recommendedPlanId: {
      type: 'STRING',
      enum: ['conservative', 'balanced', 'aggressive', 'bonus_only'],
    },
    executiveSummary: { type: 'STRING' },
    actionSteps: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          detail: { type: 'STRING' },
          timing: { type: 'STRING' },
          priority: { type: 'STRING', enum: ['high', 'medium', 'low'] },
        },
        required: ['title', 'detail', 'timing', 'priority'],
      },
    },
    payoffVsInvestVerdict: { type: 'STRING' },
    taxOptimizationTip: { type: 'STRING' },
    riskWarnings: {
      type: 'ARRAY',
      items: { type: 'STRING' },
    },
    multiAccountAdvice: { type: 'STRING', nullable: true },
  },
  required: [
    'headline',
    'recommendedPlanId',
    'executiveSummary',
    'actionSteps',
    'payoffVsInvestVerdict',
    'taxOptimizationTip',
    'riskWarnings',
  ],
};

export async function generatePayoffAdviceWithGemini(
  analysis: PayoffAdvisorAnalysis,
  options?: {
    customQuestion?: string;
    apiKey?: string;
    model?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<{
  ok: true;
  source: 'gemini_ai' | 'rule_based';
  model?: string;
  aiConfigured: boolean;
  fallbackReason?: string;
  narrative: AiAdvisorNarrative;
}> {
  const apiKey = (options?.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  const aiConfigured = apiKey.length > 0;
  const fallback = buildRuleBasedAdvisorNarrative(analysis, options?.customQuestion);
  const validPlanIds = analysis.scenarios.map((s) => s.id);

  if (!aiConfigured) {
    return {
      ok: true,
      source: 'rule_based',
      aiConfigured: false,
      fallbackReason:
        'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์ (แสดงคำแนะนำจากสูตรคำนวณอัตโนมัติ)',
      narrative: fallback,
    };
  }

  const primaryModel = (
    options?.model ??
    process.env.GEMINI_ADVISOR_MODEL ??
    process.env.GEMINI_RECEIPT_MODEL ??
    DEFAULT_GEMINI_ADVISOR_MODEL
  ).trim();
  const fetchFn = options?.fetchImpl ?? fetch;

  const candidateModels: string[] = [];
  for (const m of [primaryModel, ...FALLBACK_GEMINI_ADVISOR_MODELS]) {
    if (m && !candidateModels.includes(m)) {
      candidateModels.push(m);
    }
  }

  const anonymizedPayload = buildAnonymizedAdvisorPayload(analysis, options?.customQuestion);
  const requestBody = JSON.stringify({
    contents: [
      {
        role: 'user',
        parts: [
          { text: ADVISOR_SYSTEM_PROMPT },
          {
            text: `ข้อมูลการคำนวณสินเชื่อและกระแสเงินสด (ไม่ระบุชื่อหรือข้อมูลส่วนบุคคล):\n${JSON.stringify(anonymizedPayload)}`,
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.25,
      responseMimeType: 'application/json',
      responseSchema: GEMINI_ADVISOR_SCHEMA,
    },
  });

  let lastReason = 'ไม่สามารถเชื่อมต่อ Gemini AI ได้ชั่วคราว จึงแสดงคำแนะนำจากสูตรคำนวณแทน';

  for (let idx = 0; idx < candidateModels.length; idx += 1) {
    const model = candidateModels[idx];
    const hasMoreFallbacks = idx < candidateModels.length - 1;
    const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;

    let response: Response;
    try {
      response = await fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: requestBody,
        signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'TimeoutError';
      return {
        ok: true,
        source: 'rule_based',
        aiConfigured: true,
        fallbackReason: isTimeout
          ? 'การวิเคราะห์ด้วย Gemini AI ใช้เวลานานเกินกำหนด จึงแสดงคำแนะนำจากสูตรคำนวณแทน'
          : 'ไม่สามารถเชื่อมต่อ Gemini AI ได้ชั่วคราว จึงแสดงคำแนะนำจากสูตรคำนวณแทน',
        narrative: fallback,
      };
    }

    const payload = (await response.json().catch(() => null)) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
      error?: { message?: string };
    } | null;

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return {
          ok: true,
          source: 'rule_based',
          aiConfigured: true,
          fallbackReason:
            'GEMINI_API_KEY ไม่ถูกต้องหรือไม่มีสิทธิ์เข้าถึงโมเดล จึงแสดงคำแนะนำจากสูตรคำนวณแทน',
          narrative: fallback,
        };
      }
      if (
        hasMoreFallbacks &&
        (response.status === 404 || response.status === 429 || response.status === 503)
      ) {
        lastReason = `Gemini AI ไม่พร้อมใช้งานชั่วคราว [HTTP ${response.status}] จึงแสดงคำแนะนำจากสูตรคำนวณแทน`;
        continue;
      }
      return {
        ok: true,
        source: 'rule_based',
        aiConfigured: true,
        fallbackReason:
          response.status === 429
            ? 'โควตาการเรียกใช้ Gemini API เต็มชั่วคราว จึงแสดงคำแนะนำจากสูตรคำนวณแทน'
            : `Gemini AI ไม่พร้อมใช้งานชั่วคราว [HTTP ${response.status}] จึงแสดงคำแนะนำจากสูตรคำนวณแทน`,
        narrative: fallback,
      };
    }

    const rawText = payload?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? '')
      .join('')
      .trim();

    if (!rawText) {
      if (hasMoreFallbacks) continue;
      return {
        ok: true,
        source: 'rule_based',
        aiConfigured: true,
        fallbackReason: 'Gemini AI ไม่ส่งข้อความตอบกลับ จึงแสดงคำแนะนำจากสูตรคำนวณแทน',
        narrative: fallback,
      };
    }

    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(cleaned);
    } catch {
      return {
        ok: true,
        source: 'rule_based',
        aiConfigured: true,
        fallbackReason: 'รูปแบบคำตอบจาก Gemini AI ไม่สมบูรณ์ จึงแสดงคำแนะนำจากสูตรคำนวณแทน',
        narrative: fallback,
      };
    }

    const narrative = normalizeAiAdvisorNarrative(parsedJson, fallback, validPlanIds);
    return {
      ok: true,
      source: 'gemini_ai',
      model,
      aiConfigured: true,
      narrative,
    };
  }

  return {
    ok: true,
    source: 'rule_based',
    aiConfigured: true,
    fallbackReason: lastReason,
    narrative: fallback,
  };
}
