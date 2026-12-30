import {
  formatMonthsToThaiDuration,
  formatThaiDate,
  getFullMonths,
} from '../condoloan/dates.ts';
import { getIntlLocale, trLocale, type Locale } from '../i18n/types.ts';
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

function getCategoryLabel(category: LoanAccountCategory, locale: Locale): string {
  if (category === 'decoration') {
    return trLocale(locale, 'สินเชื่อตกแต่งเพิ่ม', 'Decoration Loan', '装修贷款');
  }
  if (category === 'insurance') {
    return trLocale(locale, 'สินเชื่อประกัน (MRTA)', 'MRTA Insurance Loan', 'MRTA 保险贷款');
  }
  return trLocale(locale, 'สินเชื่อคอนโดหลัก', 'Main Condo Loan', '主房贷账户');
}

function fmtBaht(n: number, locale: Locale = 'th'): string {
  return `฿${Math.round(Number.isFinite(n) ? n : 0).toLocaleString(getIntlLocale(locale))}`;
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
  customQuestion?: string,
  locale: Locale = 'th'
): AiAdvisorNarrative {
  const rec =
    analysis.scenarios.find((s) => s.id === analysis.recommendedPlanId) ??
    analysis.scenarios[0];
  const { cashflow, tax } = analysis;
  const riskWarnings: string[] = [];
  const money = (n: number) => fmtBaht(n, locale);

  if (analysis.isAlreadyPaidOff) {
    return {
      headline: trLocale(
        locale,
        'ยินดีด้วย! บัญชีสินเชื่อคอนโดของคุณปิดหมดแล้ว',
        'Congratulations! Your condo loan is completely paid off.',
        '恭喜！您的公寓房贷已全部还清。'
      ),
      recommendedPlanId: rec.id,
      executiveSummary: trLocale(
        locale,
        'ไม่มียอดเงินต้นคงเหลือที่ต้องวางแผนโปะเพิ่มเติม สามารถนำกระแสเงินสดส่วนเกินและโบนัสไปต่อยอดเงินสำรองหรือการลงทุนระยะยาวได้เต็มที่',
        'There is no remaining principal left to prepay. You can now redirect your monthly surplus and bonuses toward reserves or long-term investing.',
        '目前没有剩余本金需要提前偿还，您可以将每月的结余资金与奖金全部用于增强储备金或长期投资。'
      ),
      actionSteps: [
        {
          title: trLocale(
            locale,
            'เก็บเอกสารปิดบัญชีและหนังสือปลอดจำนอง',
            'Archive payoff confirmation & mortgage release documents',
            '归档结清证明与解除抵押文件'
          ),
          detail: trLocale(
            locale,
            'ตรวจสอบเอกสารไถ่ถอนจำนองและ อช.2 เก็บไว้ในแท็บคลังเอกสารเพื่อใช้อ้างอิงในอนาคต',
            'Verify your mortgage release paperwork and ownership deed (Or.Chor.2), and store copies in the Documents Vault for future reference.',
            '请核对抵押注销文件及公寓产权证（Or.Chor.2），并保存在“文档库”标签页中以备将来查阅。'
          ),
          timing: trLocale(locale, 'ทำได้ทันที', 'Right away', '立即可办'),
          priority: 'high',
        },
        {
          title: trLocale(
            locale,
            'ต่อยอดกระแสเงินสดสู่เป้าหมายการลงทุน',
            'Redirect monthly cashflow toward investments',
            '将现金流转向长期投资目标'
          ),
          detail:
            cashflow.monthlyFreeCashflow > 0
              ? trLocale(
                  locale,
                  `คุณมีกระแสเงินสดอิสระราว ${money(cashflow.monthlyFreeCashflow)}/เดือน สามารถจัดสรรเป็นเงินลงทุนระยะยาวได้`,
                  `You have about ${money(cashflow.monthlyFreeCashflow)}/month in free cashflow available to allocate to long-term investments.`,
                  `您每月约有 ${money(cashflow.monthlyFreeCashflow)} 的自由现金流，可规划投入长期投资组合。`
                )
              : trLocale(
                  locale,
                  'วางแผนจัดสรรงบรายเดือนเพื่อสร้างเงินสำรองและการลงทุนระยะยาว',
                  'Set up a monthly budget plan to build emergency reserves and long-term investments.',
                  '规划月度预算，逐步积累应急资金与长期投资。'
                ),
          timing: trLocale(locale, 'ทุกเดือน', 'Monthly', '每月'),
          priority: 'medium',
        },
      ],
      payoffVsInvestVerdict: trLocale(
        locale,
        'ไม่จำเป็นต้องเทียบกับการโปะหนี้แล้ว เนื่องจากภาระดอกเบี้ยสินเชื่อคอนโดเป็นศูนย์',
        'No payoff-vs-invest comparison is needed since your condo loan interest burden is now zero.',
        '由于房贷利息支出已归零，无需再比较提前还款与投资收益。'
      ),
      taxOptimizationTip: trLocale(
        locale,
        'ปีถัดไปจะไม่มีดอกเบี้ยบ้านสำหรับลดหย่อนภาษี 100,000 บาท แนะนำวางแผนสิทธิลดหย่อนอื่นเช่นกองทุนประหยัดภาษีหรือประกันทดแทน',
        'Next year you will no longer have the ฿100,000 mortgage interest tax deduction. Consider replacing it with tax-saving funds or eligible insurance deductions.',
        '明年起将不再享有每年 100,000 泰铢的房贷利息个税抵扣额度，建议规划其他抵税方式（如节税基金或合资格保险）。'
      ),
      riskWarnings: [],
      multiAccountAdvice: null,
    };
  }

  if (cashflow.emergencyFundGap > 0) {
    riskWarnings.push(
      trLocale(
        locale,
        `เงินสำรองฉุกเฉินยังขาดอีก ${money(cashflow.emergencyFundGap)} (ปัจจุบันครอบคลุม ${cashflow.emergencyFundMonthsCovered.toFixed(1)} เดือน) ควรกันสภาพคล่องก่อนทุ่มโปะเต็มกำลัง`,
        `Your emergency fund is still short by ${money(cashflow.emergencyFundGap)} (currently covers ${cashflow.emergencyFundMonthsCovered.toFixed(1)} months). Build this buffer before committing maximum extra payments.`,
        `您的应急储备金仍缺 ${money(cashflow.emergencyFundGap)}（目前仅够覆盖 ${cashflow.emergencyFundMonthsCovered.toFixed(1)} 个月），建议先补足流动性再全力提前还款。`
      )
    );
  }
  if (cashflow.monthlyFreeCashflow <= 0) {
    riskWarnings.push(
      trLocale(
        locale,
        'กระแสเงินสดรายเดือนสุทธิไม่เหลือส่วนเกินหลังหักค่างวดและค่าใช้จ่ายประจำ แนะนำคงการจ่ายตามค่างวดปกติและใช้เฉพาะโบนัสหรือรายได้พิเศษมาโปะ',
        'Monthly free cashflow leaves no surplus after loan installments and fixed expenses. Stick to scheduled payments and use only bonuses or windfalls for prepayments.',
        '扣除月供与固定支出后每月已无净结余，建议维持正常月供，仅使用奖金或额外收入进行提前还款。'
      )
    );
  } else if (rec.dsrAfterExtraPercent > 50) {
    riskWarnings.push(
      trLocale(
        locale,
        `สัดส่วนภาระผ่อนรวมยอดโปะ (DSR) อยู่ที่ ${rec.dsrAfterExtraPercent.toFixed(1)}% ซึ่งค่อนข้างสูง ควรทบทวนหากมีค่าใช้จ่ายไม่คาดคิด`,
        `Your total debt-service ratio including extra payments (DSR) is ${rec.dsrAfterExtraPercent.toFixed(1)}%, which is fairly high. Re-evaluate if unexpected expenses arise.`,
        `计入提前还款后的负债收入比（DSR）达到 ${rec.dsrAfterExtraPercent.toFixed(1)}%，比例偏高；如遇突发支出请及时调整。`
      )
    );
  }
  if (analysis.refinanceDaysRemaining > 0 && analysis.refinanceDaysRemaining <= 180) {
    riskWarnings.push(
      trLocale(
        locale,
        `ใกล้ครบรอบ Refinance/Retention ในอีก ${analysis.refinanceDaysRemaining} วัน การเตรียมขอลดดอกเบี้ยอาจช่วยประหยัดได้มากกว่าการเร่งโปะเพียงอย่างเดียว`,
        `Your Refinance/Retention milestone is ${analysis.refinanceDaysRemaining} days away. Preparing a rate reduction may save more than aggressive prepayments alone.`,
        `距离转贷/续约降息（Refinance/Retention）节点仅剩 ${analysis.refinanceDaysRemaining} 天，提前协商降息可能比单纯加大提前还款更划算。`
      )
    );
  }

  const months = getFullMonths(locale);
  const bonusMonthName = months[Math.max(0, Math.min(11, rec.primaryBonusMonth - 1))];
  const headline =
    rec.extraMonthly > 0 && rec.annualBonusAllocated > 0
      ? trLocale(
          locale,
          `แนะนำ${rec.title}: โปะเพิ่ม ${money(rec.extraMonthly)}/ด. + โบนัส ${money(rec.annualBonusAllocated)}/ปี`,
          `Recommended ${rec.title}: +${money(rec.extraMonthly)}/mo + ${money(rec.annualBonusAllocated)}/yr bonus`,
          `推荐${rec.title}：每月提前还款 ${money(rec.extraMonthly)} + 年度奖金 ${money(rec.annualBonusAllocated)}`
        )
      : rec.extraMonthly > 0
        ? trLocale(
            locale,
            `แนะนำ${rec.title}: โปะเพิ่ม ${money(rec.extraMonthly)}/เดือน`,
            `Recommended ${rec.title}: +${money(rec.extraMonthly)}/month extra`,
            `推荐${rec.title}：每月提前还款 ${money(rec.extraMonthly)}`
          )
        : rec.annualBonusAllocated > 0
          ? trLocale(
              locale,
              `แนะนำ${rec.title}: ใช้โบนัส/เงินก้อน ${money(rec.annualBonusAllocated)}/ปี`,
              `Recommended ${rec.title}: apply ${money(rec.annualBonusAllocated)}/yr lump sum`,
              `推荐${rec.title}：每年用奖金/大额资金提前还款 ${money(rec.annualBonusAllocated)}`
            )
          : trLocale(
              locale,
              'แนะนำคงค่างวดปกติและรักษาสภาพคล่องก่อน',
              'Recommended: keep regular payments and protect liquidity first',
              '建议维持正常月供并优先保障流动性'
            );

  const benefitNote =
    cashflow.housingBenefitMonthly > 0
      ? trLocale(
          locale,
          ` (หักสวัสดิการค่าเช่าซื้อบ้าน ${money(cashflow.housingBenefitMonthly)}/ด. แล้ว)`,
          ` (net of ${money(cashflow.housingBenefitMonthly)}/mo housing benefit)`,
          `（已扣除购房补贴 ${money(cashflow.housingBenefitMonthly)}/月）`
        )
      : '';

  const executiveSummary = trLocale(
    locale,
    `จากรายได้รวม ${money(cashflow.totalMonthlyIncome)}/เดือน และค่างวดสุทธิที่จ่ายเอง ${money(cashflow.netMonthlyLoanOutOfPocket)}/เดือน${benefitNote} ` +
      `${rec.title} จะช่วยให้คุณประหยัดดอกเบี้ยก่อนภาษี ${money(rec.grossInterestSavedVsCurrent)} ` +
      `(สุทธิหลังหักผลภาษี ${money(rec.netInterestSavedAfterTax)}) และปิดหนี้เร็วขึ้น ${formatMonthsToThaiDuration(rec.monthsSavedVsCurrent, locale)} ` +
      `คาดว่าหมดภายใน ${formatThaiDate(rec.payoffDate, locale)} โดยคง DSR หลังโปะไว้ที่ ${rec.dsrAfterExtraPercent.toFixed(1)}%`,
    `Based on ${money(cashflow.totalMonthlyIncome)}/mo total income and ${money(cashflow.netMonthlyLoanOutOfPocket)}/mo net loan out-of-pocket${benefitNote}, ` +
      `${rec.title} saves ${money(rec.grossInterestSavedVsCurrent)} in gross interest ` +
      `(${money(rec.netInterestSavedAfterTax)} net after tax impact) and finishes ${formatMonthsToThaiDuration(rec.monthsSavedVsCurrent, locale)} earlier ` +
      `(projected payoff ${formatThaiDate(rec.payoffDate, locale)}) with DSR at ${rec.dsrAfterExtraPercent.toFixed(1)}%.`,
    `基于月总收入 ${money(cashflow.totalMonthlyIncome)} 及每月实际自付月供 ${money(cashflow.netMonthlyLoanOutOfPocket)}${benefitNote}，` +
      `${rec.title} 可在税前节省利息 ${money(rec.grossInterestSavedVsCurrent)}（扣除税务影响后净省 ${money(rec.netInterestSavedAfterTax)}），` +
      `提前 ${formatMonthsToThaiDuration(rec.monthsSavedVsCurrent, locale)} 还清贷款（预计于 ${formatThaiDate(rec.payoffDate, locale)} 结清），提前还款后 DSR 为 ${rec.dsrAfterExtraPercent.toFixed(1)}%。`
  );

  const actionSteps: AiAdvisorActionStep[] = [];

  if (cashflow.emergencyFundGap > 0) {
    const fillMonthsText =
      cashflow.monthsToFillEmergencyFund !== null
        ? trLocale(
            locale,
            ` (คาดว่าครบใน ~${cashflow.monthsToFillEmergencyFund} เดือนหากจัดสรรส่วนเกิน)`,
            ` (estimated ~${cashflow.monthsToFillEmergencyFund} months if you allocate surplus cash)`,
            `（若将结余资金存入，预计约 ${cashflow.monthsToFillEmergencyFund} 个月可补足）`
          )
        : '';
    actionSteps.push({
      title: trLocale(
        locale,
        `เติมเงินสำรองฉุกเฉินอีก ${money(cashflow.emergencyFundGap)}`,
        `Top up emergency fund by ${money(cashflow.emergencyFundGap)}`,
        `补足应急储备金 ${money(cashflow.emergencyFundGap)}`
      ),
      detail: trLocale(
        locale,
        `กันส่วนหนึ่งของกระแสเงินสดหรือโบนัสเพื่อเพิ่มเงินสำรองให้ครบเป้าหมาย${fillMonthsText} จะช่วยให้โปะหนี้ได้มั่นคงไม่ต้องกู้ฉุกเฉิน`,
        `Set aside part of your surplus cash or bonus to hit your target reserve${fillMonthsText}, keeping prepayments sustainable without emergency borrowing.`,
        `预留部分月结余或奖金将应急金补齐至目标额度${fillMonthsText}，确保提前还款稳健可持续。`
      ),
      timing: trLocale(locale, 'ลำดับแรก', 'First priority', '首要任务'),
      priority: 'high',
    });
  }

  if (rec.extraMonthly > 0) {
    actionSteps.push({
      title: trLocale(
        locale,
        `ตั้งโปะเพิ่มสม่ำเสมอ ${money(rec.extraMonthly)}/เดือน`,
        `Set recurring extra payment of ${money(rec.extraMonthly)}/month`,
        `设置每月固定提前还款 ${money(rec.extraMonthly)}`
      ),
      detail:
        analysis.monthlyVsLumpEfficiency && analysis.monthlyVsLumpEfficiency.monthlyAdvantageThb > 100
          ? trLocale(
              locale,
              `ดอกเบี้ยบ้านคิดรายวัน การโปะรายเดือนจะประหยัดกว่าเก็บไว้โปะก้อนใหญ่ปลายปีอีกราว ${money(analysis.monthlyVsLumpEfficiency.monthlyAdvantageThb)}`,
              `Mortgage interest accrues daily. Monthly prepayments save about ${money(analysis.monthlyVsLumpEfficiency.monthlyAdvantageThb)} more than holding cash for a year-end lump sum.`,
              `房贷按日计息，每月提前还款相比囤到年底一次性还款可多省约 ${money(analysis.monthlyVsLumpEfficiency.monthlyAdvantageThb)}。`
            )
          : trLocale(
              locale,
              'การโปะเพิ่มตรงวันครบกำหนดหรือหลังเงินเดือนออกช่วยตัดเงินต้นทันที ลดดอกเบี้ยสะสมแบบทบต้น',
              'Paying extra on your due date or right after payday cuts principal immediately and lowers daily compounding interest.',
              '在还款日或发薪日后立即提前还款，可即时压低本金并减少后续按日计息。'
            ),
      timing: trLocale(locale, 'ทุกเดือน', 'Monthly', '每月'),
      priority: 'high',
    });
  }

  if (rec.annualBonusAllocated > 0) {
    actionSteps.push({
      title: trLocale(
        locale,
        `แบ่งโบนัส/รายได้พิเศษรายปี ${money(rec.annualBonusAllocated)} มาโปะ`,
        `Allocate ${money(rec.annualBonusAllocated)} from annual bonus`,
        `拨出年度奖金/额外收入 ${money(rec.annualBonusAllocated)} 提前还款`
      ),
      detail: trLocale(
        locale,
        `วางแผนกันเงินก้อนในเดือน${bonusMonthName} เข้าลดเงินต้นโดยตรง และเก็บส่วนที่เหลือเป็นสภาพคล่องหรือเงินลงทุน`,
        `Earmark this lump sum in ${bonusMonthName} directly toward principal, keeping the remainder for liquidity or investing.`,
        `计划在 ${bonusMonthName} 将该笔资金直接冲抵本金，剩余部分留作流动性储备或投资。`
      ),
      timing: trLocale(locale, `เดือน${bonusMonthName}`, bonusMonthName, bonusMonthName),
      priority: 'medium',
    });
  }

  if (rec.oneTimeAllocated > 0) {
    actionSteps.push({
      title: trLocale(
        locale,
        `นำรายได้พิเศษครั้งเดียว ${money(rec.oneTimeAllocated)} ตัดต้น`,
        `Apply ${money(rec.oneTimeAllocated)} one-time windfall to principal`,
        `将一次性额外收入 ${money(rec.oneTimeAllocated)} 冲抵本金`
      ),
      detail: trLocale(
        locale,
        'ใช้เงินก้อนพิเศษเพียงครั้งเดียวตามแผนช่วยย่นฐานเงินต้นลงถาวร ทำให้ดอกเบี้ยทุกงวดถัดไปลดลงทันที',
        'A planned one-time lump sum permanently lowers your principal base, reducing interest across every subsequent installment.',
        '按计划投入一次性资金可永久降低本金基数，令之后每一期的利息支出立即减少。'
      ),
      timing: trLocale(locale, 'เมื่อได้รับเงินก้อน', 'When received', '资金到账时'),
      priority: 'medium',
    });
  }

  if (analysis.accountsCount > 1 && analysis.multiAccountOrderAdvantage) {
    const firstAcc = rec.payoffOrder[0];
    const firstCat = firstAcc
      ? getCategoryLabel(firstAcc.category, locale)
      : trLocale(locale, 'บัญชีที่ดอกเบี้ยสูงที่สุด', 'the highest-rate account', '利率最高的贷款账户');
    actionSteps.push({
      title: trLocale(
        locale,
        'จัดลำดับโปะบัญชีดอกเบี้ยแพงก่อน (Avalanche)',
        'Prioritize highest-rate account first (Avalanche)',
        '优先提前偿还高利率账户（雪崩法 Avalanche）'
      ),
      detail: trLocale(
        locale,
        `เร่งโปะ${firstCat}ก่อน แล้วนำค่างวดที่ปลดล็อกได้ทบต่อเข้าบัญชีถัดไป ประหยัดกว่าโปะคอนโดหลักก่อนราว ${money(analysis.multiAccountOrderAdvantage.spreadThb)}`,
        `Focus extra payments on ${firstCat} first, then roll freed-up installments into the next account—saving about ${money(analysis.multiAccountOrderAdvantage.spreadThb)} vs paying the main loan first.`,
        `优先将额外还款集中投入${firstCat}，结清后再将释放出的月供滚入下一账户，相比先还主房贷可多省约 ${money(analysis.multiAccountOrderAdvantage.spreadThb)}。`
      ),
      timing: trLocale(locale, 'ต่อเนื่องทุกงวด', 'Every billing cycle', '每期持续执行'),
      priority: 'medium',
    });
  } else if (actionSteps.length < 2) {
    actionSteps.push({
      title: trLocale(
        locale,
        `ติดตามรอบ Refinance / Retention งวดที่ ${analysis.refinanceMilestoneMonths}`,
        `Track Refinance / Retention milestone at installment #${analysis.refinanceMilestoneMonths}`,
        `跟进第 ${analysis.refinanceMilestoneMonths} 期的转贷 / 续约降息节点`
      ),
      detail: trLocale(
        locale,
        'เปรียบเทียบข้อเสนอลดดอกเบี้ยล่วงหน้าก่อนหมดโปรโมชัน 60–90 วัน เพื่อคุมดอกเบี้ยสุทธิให้อยู่ในระดับต่ำตลอดสัญญา',
        'Compare rate-reduction offers 60–90 days before your promo period expires to keep net interest low across the loan term.',
        '在优惠利率到期前 60–90 天提前对比各银行降息方案，长期维持较低净利率。'
      ),
      timing:
        analysis.refinanceDaysRemaining > 0
          ? trLocale(
              locale,
              `อีก ${analysis.refinanceDaysRemaining} วัน`,
              `In ${analysis.refinanceDaysRemaining} days`,
              `${analysis.refinanceDaysRemaining} 天后`
            )
          : trLocale(locale, 'ตรวจสอบได้ทันที', 'Review now', '立即查看'),
      priority: 'low',
    });
  }

  const cmp = rec.investComparison;
  const payoffVsInvestVerdict =
    cmp.wealthWinner === 'invest_100'
      ? trLocale(
          locale,
          `ที่คาดการณ์ผลตอบแทนลงทุน ${fmtPct(cmp.expectedInvestmentReturnPercent)}/ปี ซึ่งสูงกว่าจุดคุ้มทุน ${fmtPct(cmp.breakEvenInvestmentReturnPercent)}/ปี การนำเงินส่วนเกินไปลงทุน 100% จะสร้างความมั่งคั่งสุทธิปลายทางมากกว่าโปะหนี้ราว ${money(Math.abs(cmp.netAdvantagePayoffVsInvest))} (แต่มีความผันผวนของตลาด)`,
          `At an expected ${fmtPct(cmp.expectedInvestmentReturnPercent)}/yr investment return (above the ${fmtPct(cmp.breakEvenInvestmentReturnPercent)}/yr break-even rate), 100% investing yields about ${money(Math.abs(cmp.netAdvantagePayoffVsInvest))} more ending net wealth than prepaying—subject to market volatility.`,
          `在预期年化投资回报率 ${fmtPct(cmp.expectedInvestmentReturnPercent)}（高于盈亏平衡点 ${fmtPct(cmp.breakEvenInvestmentReturnPercent)}/年）下，100% 投资的期末净资产比提前还款多约 ${money(Math.abs(cmp.netAdvantagePayoffVsInvest))}（但需承担市场波动风险）。`
        )
      : cmp.wealthWinner === 'hybrid_50_50'
        ? trLocale(
            locale,
            `ที่คาดการณ์ผลตอบแทนลงทุน ${fmtPct(cmp.expectedInvestmentReturnPercent)}/ปี ใกล้เคียงจุดคุ้มทุน ${fmtPct(cmp.breakEvenInvestmentReturnPercent)}/ปี การแบ่งแบบผสม 50/50 ช่วยได้ทั้งลดดอกเบี้ยแน่นอนและเปิดโอกาสเติบโตจากการลงทุน`,
            `With expected return ${fmtPct(cmp.expectedInvestmentReturnPercent)}/yr close to the ${fmtPct(cmp.breakEvenInvestmentReturnPercent)}/yr break-even rate, a 50/50 split locks in guaranteed interest savings while keeping upside exposure.`,
            `在预期年化回报率 ${fmtPct(cmp.expectedInvestmentReturnPercent)} 接近盈亏平衡点 ${fmtPct(cmp.breakEvenInvestmentReturnPercent)}/年时，50/50 均衡策略既能锁定确定性省息收益，又能保留投资增值空间。`
          )
        : trLocale(
            locale,
            `ที่จุดคุ้มทุน ${fmtPct(cmp.breakEvenInvestmentReturnPercent)}/ปี การโปะหนี้ 100% ให้ผลตอบแทนสุทธิปลอดความเสี่ยงเหนือกว่าคาดการณ์ลงทุน ${fmtPct(cmp.expectedInvestmentReturnPercent)}/ปี อยู่ราว ${money(Math.max(0, cmp.netAdvantagePayoffVsInvest))}`,
            `With a ${fmtPct(cmp.breakEvenInvestmentReturnPercent)}/yr break-even rate, 100% payoff delivers a risk-free net advantage of about ${money(Math.max(0, cmp.netAdvantagePayoffVsInvest))} over an expected ${fmtPct(cmp.expectedInvestmentReturnPercent)}/yr investment return.`,
            `在盈亏平衡点 ${fmtPct(cmp.breakEvenInvestmentReturnPercent)}/年下，100% 提前还款可获得无风险净优势约 ${money(Math.max(0, cmp.netAdvantagePayoffVsInvest))}，优于预期年化 ${fmtPct(cmp.expectedInvestmentReturnPercent)} 的投资方案。`
          );

  const taxOptimizationTip =
    tax.marginalTaxRatePercent <= 0
      ? trLocale(
          locale,
          'ปัจจุบันฐานภาษีอยู่ที่ 0% จึงไม่เสียสิทธิลดหย่อนภาษีเมื่อเร่งโปะหนี้ ทุกบาทของดอกเบี้ยที่ลดลงคือความคุ้มค่าเต็ม 100%',
          'Your current tax bracket is 0%, so accelerating payoff incurs zero lost tax deduction—every baht of interest saved is a 100% net gain.',
          '您当前适用 0% 个税税率，提前还款不会损失抵税额度，每节省 1 泰铢利息都是 100% 净收益。'
        )
      : tax.hasNonDeductibleSubLoans
        ? trLocale(
            locale,
            `ในฐานภาษี ${tax.marginalTaxRatePercent}% ดอกเบี้ยสินเชื่อคอนโดหลักลดหย่อนได้สูงสุด ${money(tax.taxCapThb)}/ปี (คืนภาษีปีนี้ ~${money(tax.currentYearTaxRefund)}) ทำให้ดอกเบี้ยสุทธิหลังภาษีเฉลี่ยอยู่ที่ ${fmtPct(tax.effectiveAfterTaxRatePercent)}/ปี จึงควรเร่งปิดบัญชีย่อยที่ลดหย่อนไม่ได้ (${money(tax.nonDeductibleRemainingPrincipal)}) ก่อน`,
            `In the ${tax.marginalTaxRatePercent}% tax bracket, main-loan interest is deductible up to ${money(tax.taxCapThb)}/yr (~${money(tax.currentYearTaxRefund)} estimated refund this year), bringing the weighted after-tax rate to ${fmtPct(tax.effectiveAfterTaxRatePercent)}/yr. Prioritize clearing non-deductible sub-loans (${money(tax.nonDeductibleRemainingPrincipal)}) first.`,
            `在 ${tax.marginalTaxRatePercent}% 税率档位下，主房贷利息每年最高可抵扣 ${money(tax.taxCapThb)}（今年预计退税约 ${money(tax.currentYearTaxRefund)}），加权税后利率约 ${fmtPct(tax.effectiveAfterTaxRatePercent)}/年，因此应优先清偿不可抵税的子账户（${money(tax.nonDeductibleRemainingPrincipal)}）。`
          )
        : trLocale(
            locale,
            `ในฐานภาษี ${tax.marginalTaxRatePercent}% สิทธิลดหย่อนดอกเบี้ยบ้านช่วยประหยัดภาษีปีนี้ราว ${money(tax.currentYearTaxRefund)} (เต็มเพดาน ${money(tax.taxCapThb)} เหลืออีก ${money(tax.remainingTaxCapThisYear)}) ทำให้ดอกเบี้ยสุทธิหลังภาษีอยู่ที่ ${fmtPct(tax.effectiveAfterTaxRatePercent)}/ปี แผนนี้ทำให้ภาษีคืนลดลงสุทธิ ${money(rec.taxShieldLost)} ตลอดสัญญา`,
            `In the ${tax.marginalTaxRatePercent}% tax bracket, mortgage interest deduction saves about ${money(tax.currentYearTaxRefund)} this year (${money(tax.remainingTaxCapThisYear)} left of the ${money(tax.taxCapThb)} cap), giving an effective after-tax rate of ${fmtPct(tax.effectiveAfterTaxRatePercent)}/yr. This plan reduces lifetime tax refunds by ${money(rec.taxShieldLost)}.`,
            `在 ${tax.marginalTaxRatePercent}% 税率档位下，房贷利息抵扣今年预计可省税约 ${money(tax.currentYearTaxRefund)}（上限 ${money(tax.taxCapThb)}，剩余可用额度 ${money(tax.remainingTaxCapThisYear)}），实际税后利率为 ${fmtPct(tax.effectiveAfterTaxRatePercent)}/年。该方案预计全期减少退税 ${money(rec.taxShieldLost)}。`
          );

  const multiAccountAdvice =
    analysis.accountsCount > 1 && analysis.multiAccountOrderAdvantage
      ? trLocale(
          locale,
          `คุณมี ${analysis.accountsCount} บัญชีสินเชื่อ แนะนำกลยุทธ์ ${analysis.multiAccountOrderAdvantage.recommendedStrategy === 'avalanche' ? 'Avalanche (ปิดดอกเบี้ยสูงสุดก่อน)' : 'โปะคอนโดหลักก่อน'} ซึ่งช่วยประหยัดดอกเบี้ยต่างกัน ${money(analysis.multiAccountOrderAdvantage.spreadThb)} ตลอดสัญญา`,
          `Across your ${analysis.accountsCount} loan accounts, the recommended strategy is ${analysis.multiAccountOrderAdvantage.recommendedStrategy === 'avalanche' ? 'Avalanche (highest rate first)' : 'Main loan first'}, saving ${money(analysis.multiAccountOrderAdvantage.spreadThb)} in total interest over the loan term.`,
          `您共有 ${analysis.accountsCount} 个贷款账户，建议采用${analysis.multiAccountOrderAdvantage.recommendedStrategy === 'avalanche' ? '雪崩法（优先还清最高利率账户）' : '优先偿还主房贷'}策略，全期利息可相差约 ${money(analysis.multiAccountOrderAdvantage.spreadThb)}。`
        )
      : null;

  if (customQuestion?.trim()) {
    riskWarnings.push(
      trLocale(
        locale,
        'ขณะนี้แสดงผลวิเคราะห์จากสูตรคำนวณอัตโนมัติ (ไม่ได้เชื่อมต่อ Gemini AI) — ตั้งค่า GEMINI_API_KEY เพื่อให้ AI ตอบคำถามเพิ่มเติมของคุณโดยตรง',
        'Showing rule-based analysis (Gemini AI is not connected). Set GEMINI_API_KEY on the server to receive tailored answers to your custom question.',
        '当前显示基于规则引擎的自动分析结果（未连接 Gemini AI）— 配置 GEMINI_API_KEY 后即可让 AI 直接解答您的自定义问题。'
      )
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
  customQuestion?: string,
  locale: Locale = 'th'
) {
  return {
    responseLanguage: locale,
    todayIso: analysis.todayIso,
    isAlreadyPaidOff: analysis.isAlreadyPaidOff,
    accountsCount: analysis.accountsCount,
    accounts: analysis.accountsSnapshot.map((acc, idx) => ({
      slot: idx + 1,
      category: acc.category,
      categoryLabel: getCategoryLabel(acc.category, locale),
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
  validPlanIds: PayoffPlanId[],
  locale: Locale = 'th'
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
      const timing =
        cleanStr(rec.timing, 60) ?? trLocale(locale, 'ดำเนินการตามแผน', 'Follow plan', '按计划执行');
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

function getAdvisorSystemPrompt(locale: Locale): string {
  if (locale === 'en') {
    return `You are a Thai Mortgage & Personal Finance Advisor.
Analyze the pre-calculated JSON financial metrics and produce a clear, concise, practical English strategy response.

Strict rules:
1. Never recalculate or invent numbers. Reference ONLY numbers present in the supplied JSON payload.
2. Output JSON strictly matching the schema.
3. Accurately reflect Thai condo mortgage rules:
   - Daily reducing-balance interest (earlier prepayment cuts principal immediately)
   - Up to ฿100,000/yr mortgage interest tax deduction (only for taxDeductible = true accounts)
   - Housing benefit subsidy if housingBenefitMonthly > 0
   - Multi-account Avalanche ordering (highest rate / non-deductible accounts first when accountsCount > 1)
   - Payoff vs Invest comparison citing breakEvenInvestmentReturnPct and netAdvantagePayoffVsInvestThb
   - Emergency fund gaps, DSR ceiling, and 3-year Refinance/Retention milestones when relevant
4. Use CE dates (e.g., 15 Jan 2027) and ฿/THB currency formatting.
5. If userQuestion is present, address it directly in executiveSummary or actionSteps.
6. Tone: warm, professional, objective, balanced.`;
  }
  if (locale === 'zh') {
    return `您是一位泰国房贷与个人理财规划顾问（Thai Mortgage & Personal Finance Advisor）。
请根据 JSON 中已完成计算的财务数据，使用自然、专业、简洁的简体中文（简体中文）输出可执行策略建议。

必须严格遵守以下规则：
1. 严禁自行重新计算或编造任何数字，只能引用 JSON 中已提供的数值。
2. 仅输出严格符合 Schema 的 JSON。
3. 准确结合泰国公寓房贷规则：
   - 按日递减计息（越早提前还款，本金降得越快）
   - 房贷利息个税抵扣上限每年 100,000 泰铢（仅适用于 taxDeductible = true 的账户）
   - 若 housingBenefitMonthly > 0，请结合购房补贴说明实际自付负担
   - 若 accountsCount > 1，请说明多账户雪崩法（优先还清高利率/不可抵税子账户）
   - 对比提前还款与投资时，请引用 breakEvenInvestmentReturnPct 与 netAdvantagePayoffVsInvestThb
   - 如有必要，提示应急储备金缺口、DSR 负债率及 3 年期转贷/续约降息节点
4. 日期请使用公历（例如 2027年1月15日），货币使用 ฿ 或 泰铢。
5. 若存在 userQuestion，请在 executiveSummary 或 actionSteps 中直接回应。
6. 语气：温和、专业、客观、务实。`;
  }
  return `คุณคือนักวางแผนการเงินส่วนบุคคลและผู้เชี่ยวชาญสินเชื่อบ้าน/คอนโดในประเทศไทย (Thai Mortgage & Personal Finance Advisor)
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
}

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
    locale?: Locale;
  }
): Promise<{
  ok: true;
  source: 'gemini_ai' | 'rule_based';
  model?: string;
  aiConfigured: boolean;
  fallbackReason?: string;
  narrative: AiAdvisorNarrative;
}> {
  const locale: Locale = options?.locale ?? 'th';
  const apiKey = (options?.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  const aiConfigured = apiKey.length > 0;
  const fallback = buildRuleBasedAdvisorNarrative(analysis, options?.customQuestion, locale);
  const validPlanIds = analysis.scenarios.map((s) => s.id);

  if (!aiConfigured) {
    return {
      ok: true,
      source: 'rule_based',
      aiConfigured: false,
      fallbackReason: trLocale(
        locale,
        'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์ (แสดงคำแนะนำจากสูตรคำนวณอัตโนมัติ)',
        'GEMINI_API_KEY is not configured on the server (showing rule-based analysis).',
        '服务端尚未配置 GEMINI_API_KEY（已切换为规则引擎自动分析）。'
      ),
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

  const anonymizedPayload = buildAnonymizedAdvisorPayload(
    analysis,
    options?.customQuestion,
    locale
  );
  const payloadHeader = trLocale(
    locale,
    'ข้อมูลการคำนวณสินเชื่อและกระแสเงินสด (ไม่ระบุชื่อหรือข้อมูลส่วนบุคคล):',
    'Anonymized mortgage & cashflow calculation payload (no names or personal identifiers):',
    '匿名化的房贷与现金流计算数据（不含姓名或个人身份信息）：'
  );
  const requestBody = JSON.stringify({
    contents: [
      {
        role: 'user',
        parts: [
          { text: getAdvisorSystemPrompt(locale) },
          {
            text: `${payloadHeader}\n${JSON.stringify(anonymizedPayload)}`,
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

  let lastReason = trLocale(
    locale,
    'ไม่สามารถเชื่อมต่อ Gemini AI ได้ชั่วคราว จึงแสดงคำแนะนำจากสูตรคำนวณแทน',
    'Temporarily unable to connect to Gemini AI; showing rule-based analysis instead.',
    '暂时无法连接 Gemini AI，已改用规则引擎分析结果。'
  );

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
          ? trLocale(
              locale,
              'การวิเคราะห์ด้วย Gemini AI ใช้เวลานานเกินกำหนด จึงแสดงคำแนะนำจากสูตรคำนวณแทน',
              'Gemini AI analysis timed out; showing rule-based analysis instead.',
              'Gemini AI 分析超时，已改用规则引擎分析结果。'
            )
          : trLocale(
              locale,
              'ไม่สามารถเชื่อมต่อ Gemini AI ได้ชั่วคราว จึงแสดงคำแนะนำจากสูตรคำนวณแทน',
              'Temporarily unable to connect to Gemini AI; showing rule-based analysis instead.',
              '暂时无法连接 Gemini AI，已改用规则引擎分析结果。'
            ),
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
          fallbackReason: trLocale(
            locale,
            'GEMINI_API_KEY ไม่ถูกต้องหรือไม่มีสิทธิ์เข้าถึงโมเดล จึงแสดงคำแนะนำจากสูตรคำนวณแทน',
            'GEMINI_API_KEY is invalid or lacks model access; showing rule-based analysis instead.',
            'GEMINI_API_KEY 无效或无权访问该模型，已改用规则引擎分析结果。'
          ),
          narrative: fallback,
        };
      }
      if (
        hasMoreFallbacks &&
        (response.status === 404 || response.status === 429 || response.status === 503)
      ) {
        lastReason = trLocale(
          locale,
          `Gemini AI ไม่พร้อมใช้งานชั่วคราว [HTTP ${response.status}] จึงแสดงคำแนะนำจากสูตรคำนวณแทน`,
          `Gemini AI is temporarily unavailable [HTTP ${response.status}]; showing rule-based analysis instead.`,
          `Gemini AI 暂时不可用 [HTTP ${response.status}]，已改用规则引擎分析结果。`
        );
        continue;
      }
      return {
        ok: true,
        source: 'rule_based',
        aiConfigured: true,
        fallbackReason:
          response.status === 429
            ? trLocale(
                locale,
                'โควตาการเรียกใช้ Gemini API เต็มชั่วคราว จึงแสดงคำแนะนำจากสูตรคำนวณแทน',
                'Gemini API quota temporarily reached; showing rule-based analysis instead.',
                'Gemini API 调用配额暂时耗尽，已改用规则引擎分析结果。'
              )
            : trLocale(
                locale,
                `Gemini AI ไม่พร้อมใช้งานชั่วคราว [HTTP ${response.status}] จึงแสดงคำแนะนำจากสูตรคำนวณแทน`,
                `Gemini AI is temporarily unavailable [HTTP ${response.status}]; showing rule-based analysis instead.`,
                `Gemini AI 暂时不可用 [HTTP ${response.status}]，已改用规则引擎分析结果。`
              ),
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
        fallbackReason: trLocale(
          locale,
          'Gemini AI ไม่ส่งข้อความตอบกลับ จึงแสดงคำแนะนำจากสูตรคำนวณแทน',
          'Gemini AI returned an empty response; showing rule-based analysis instead.',
          'Gemini AI 未返回内容，已改用规则引擎分析结果。'
        ),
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
        fallbackReason: trLocale(
          locale,
          'รูปแบบคำตอบจาก Gemini AI ไม่สมบูรณ์ จึงแสดงคำแนะนำจากสูตรคำนวณแทน',
          'Gemini AI returned malformed JSON; showing rule-based analysis instead.',
          'Gemini AI 返回格式不完整，已改用规则引擎分析结果。'
        ),
        narrative: fallback,
      };
    }

    const narrative = normalizeAiAdvisorNarrative(parsedJson, fallback, validPlanIds, locale);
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
