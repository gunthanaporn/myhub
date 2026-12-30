import { getIntlLocale, trLocale, type Locale } from '../i18n/types.ts';
import { isValidIsoDate, THAI_FULL_MONTHS, THAI_SHORT_MONTHS } from './dates.ts';
import type { ParsedBankReceipt } from './types.ts';

const THAI_DIGITS_MAP: Record<string, string> = {
  '๐': '0',
  '๑': '1',
  '๒': '2',
  '๓': '3',
  '๔': '4',
  '๕': '5',
  '๖': '6',
  '๗': '7',
  '๘': '8',
  '๙': '9',
};

const EN_SHORT_MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

function normalizeReceiptText(raw: string): string {
  return raw
    .replace(/[๐-๙]/g, (ch) => THAI_DIGITS_MAP[ch] ?? ch)
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function parseMoneyToken(token: string): number | null {
  const cleaned = token.replace(/[,฿\s]/g, '').trim();
  if (!cleaned || !/^\d+(?:\.\d{1,5})?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function normalizeYear(rawYear: number): number | null {
  if (!Number.isFinite(rawYear)) return null;
  let y = Math.round(rawYear);
  if (y >= 2400 && y <= 2700) {
    y -= 543;
  } else if (y >= 40 && y <= 99) {
    // 2-digit Thai BE year (e.g., 69 -> 2569 -> 2026)
    y = 2500 + y - 543;
  } else if (y >= 0 && y < 40) {
    // 2-digit CE year (e.g., 26 -> 2026)
    y = 2000 + y;
  }
  return y >= 1990 && y <= 2150 ? y : null;
}

function buildIsoDate(year: number, month: number, day: number): string | undefined {
  const normY = normalizeYear(year);
  if (!normY || month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const iso = `${normY}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return isValidIsoDate(iso) ? iso : undefined;
}

/**
 * Extracts the first valid Thai/CE date token from a text snippet and normalizes it to ISO YYYY-MM-DD.
 * Handles DD/MM/2570 (BE), DD/MM/2026, DD/MM/69, YYYY-MM-DD, and Thai/English month names.
 */
export function extractDateFromSnippet(text: string): string | undefined {
  // 1. ISO YYYY-MM-DD
  const isoMatch = /\b((?:19|20|25)\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b/.exec(text);
  if (isoMatch) {
    const built = buildIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    if (built) return built;
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY (including BE years like 04/01/2570 or 2-digit BE 04/01/70)
  const dmyMatch =
    /\b(0?[1-9]|[12]\d|3[01])[\/.-](0?[1-9]|1[0-2])[\/.-](\d{4}|\d{2})\b/.exec(text);
  if (dmyMatch) {
    const built = buildIsoDate(Number(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1]));
    if (built) return built;
  }

  // 3. Thai month names: e.g. "4 ธ.ค. 2569", "25 พฤศจิกายน 69"
  const allThaiMonths: Array<{ name: string; month: number }> = [
    ...THAI_FULL_MONTHS.map((name, idx) => ({ name, month: idx + 1 })),
    ...THAI_SHORT_MONTHS.map((name, idx) => ({ name, month: idx + 1 })),
  ];
  for (const { name, month } of allThaiMonths) {
    const escaped = name.replace(/\./g, '\\.?');
    const re = new RegExp(`\\b(0?[1-9]|[12]\\d|3[01])\\s*${escaped}\\s*(\\d{4}|\\d{2})\\b`);
    const m = re.exec(text);
    if (m) {
      const built = buildIsoDate(Number(m[2]), month, Number(m[1]));
      if (built) return built;
    }
  }

  // 4. English short month names: e.g. "04 Dec 2026"
  const enRe =
    /\b(0?[1-9]|[12]\d|3[01])\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{4}|\d{2})\b/i;
  const enMatch = enRe.exec(text);
  if (enMatch) {
    const moIdx = EN_SHORT_MONTHS.indexOf(enMatch[2].toLowerCase().slice(0, 3));
    if (moIdx >= 0) {
      const built = buildIsoDate(Number(enMatch[3]), moIdx + 1, Number(enMatch[1]));
      if (built) return built;
    }
  }

  return undefined;
}

const MONEY_PATTERN = '(?:฿\\s*)?(\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})|\\d+(?:\\.\\d{1,2})?)';

function collectMoneyMatches(text: string, regex: RegExp): number[] {
  const results: number[] = [];
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const val = parseMoneyToken(m[1] ?? '');
    if (val !== null) {
      results.push(round2(val));
    }
  }
  return results;
}

function firstMoneyMatch(text: string, patterns: RegExp[]): number | undefined {
  for (const re of patterns) {
    const m = re.exec(text);
    if (m && m[1]) {
      const val = parseMoneyToken(m[1]);
      if (val !== null) return round2(val);
    }
  }
  return undefined;
}

function parseRateMatch(text: string, patterns: RegExp[]): number | undefined {
  for (const re of patterns) {
    const m = re.exec(text);
    if (m && m[1]) {
      const num = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(num) && num >= 0 && num <= 30) {
        return Math.round(num * 1000) / 1000;
      }
    }
  }
  return undefined;
}

/**
 * Parses Thai bank mortgage receipt / payment slip / SMS notification text into structured payment fields.
 * Specifically tuned for Thai bank e-Receipt PDF copy-paste layouts (both row-by-row and column-by-column
 * 2-column tables such as "สรุปยอดคงเหลือหลังชำระ | รายละเอียดการชำระเงินกู้" + "ใบแจ้งหนี้งวดถัดไป")
 * as well as general Thai mobile banking slips (SCB, KBank, KTB, Krungsri, BBL, GHB, TTB, BAAC).
 */
export function parseBankReceiptText(
  rawText: string,
  locale: Locale = 'th'
): ParsedBankReceipt {
  const normalized = normalizeReceiptText(rawText);
  if (!normalized) {
    return { matchedFieldsCount: 0, mathVerified: false, warnings: [] };
  }

  // Split at "ใบแจ้งหนี้งวดถัดไป" so next installment numbers never pollute current payment extraction
  const nextBillIdx = normalized.search(/ใบแจ้งหนี้งวดถัดไป/);
  const receiptSection =
    nextBillIdx >= 0 ? normalized.slice(0, nextBillIdx).trim() : normalized;
  const nextBillSection =
    nextBillIdx >= 0 ? normalized.slice(nextBillIdx).trim() : '';

  const result: ParsedBankReceipt = {
    matchedFieldsCount: 0,
    mathVerified: false,
    warnings: [],
  };

  // --- Metadata: Account Number, Branch, Loan Type ---
  const accMatch =
    /(?:บัญชีเงินกู้เลขที่|เลขที่บัญชีเงินกู้|เลขที่บัญชีสินเชื่อ|บัญชีสินเชื่อเลขที่|Loan\s*Account(?:\s*No\.?)?)\s*[:：]?\s*([0-9\-]{6,24})/i.exec(
      receiptSection
    );
  if (accMatch) {
    result.accountNumber = accMatch[1].trim();
  }

  const branchMatch = /(?:^|\n)\s*สาขา\s*[:：]?\s*([^\n|]{2,60})/.exec(receiptSection);
  if (branchMatch) {
    result.branchName = branchMatch[1].replace(/\s+สกุลเงิน.*$/, '').trim();
  }

  const loanTypeMatch = /ประเภทเงินกู้\s*[:：]?\s*([^\n]{3,120})/.exec(receiptSection);
  if (loanTypeMatch) {
    result.loanType = loanTypeMatch[1].trim();
  }

  // --- Interest Rate from receipt ---
  result.annualRate = parseRateMatch(receiptSection, [
    /อัตราดอกเบี้ยที่ใช้คำนวณในใบเสร็จ[^0-9\n]{0,40}(\d{1,2}(?:\.\d{1,5})?)/,
    /อัตราดอกเบี้ย(?:\s*\(ร้อยละต่อปี\)|\s*ต่อปี)?\s*[:：]?\s*(\d{1,2}(?:\.\d{1,5})?)\s*%?/,
  ]);

  // --- MRR / MLR Reference Rates (anywhere in document) ---
  result.mrrRate = parseRateMatch(normalized, [
    /ปัจจุบัน\s*MRR\s*เท่ากับร้อยละ\s*(\d{1,2}(?:\.\d{1,5})?)/i,
    /MRR\s*(?:=|เท่ากับ|:|ปรับเป็น)?\s*(?:ร้อยละ)?\s*(\d{1,2}(?:\.\d{1,5})?)\s*%?/i,
  ]);
  result.mlrRate = parseRateMatch(normalized, [
    /MLR\s*เท่ากับร้อยละ\s*(\d{1,2}(?:\.\d{1,5})?)/i,
    /MLR\s*(?:=|เท่ากับ|:|ปรับเป็น)?\s*(?:ร้อยละ)?\s*(\d{1,2}(?:\.\d{1,5})?)\s*%?/i,
  ]);

  // --- Payment Date (only from receiptSection, never nextBillSection) ---
  const labeledDatePatterns = [
    /(?:วันที่ชำระเงิน|วันที่รับชำระ|วันที่ชำระ|วันที่ทำรายการ|วันที่หักบัญชี|วันที่ออกใบเสร็จ|วันที่ใบเสร็จ|วัน\/เวลาทำรายการ|Payment\s*Date|Transaction\s*Date)\s*[:：]?\s*([^\n]{6,40})/i,
    /(?:^|\n)\s*วันที่\s*[:：]?\s*([^\n]{6,40})/,
  ];
  for (const pat of labeledDatePatterns) {
    const m = pat.exec(receiptSection);
    if (m && m[1]) {
      const parsed = extractDateFromSnippet(m[1]);
      if (parsed) {
        result.paidDate = parsed;
        break;
      }
    }
  }
  if (!result.paidDate) {
    // Fallback: any date appearing inside receiptSection (ignoring branch numbers like "สาขาประดิพัทธ์ 13")
    const fallbackDate = extractDateFromSnippet(receiptSection);
    if (fallbackDate) {
      result.paidDate = fallbackDate;
    }
  }

  // --- Total Paid ---
  result.totalPaid = firstMoneyMatch(receiptSection, [
    new RegExp(`รวมจำนวนเงินที่ชำระ\\s*[:：|]?\\s*${MONEY_PATTERN}`),
    new RegExp(`(?:รวมยอดชำระ|ยอดชำระรวม|ยอดที่ชำระจริง|ยอดชำระทั้งหมด|จำนวนเงินที่ชำระ|หักบัญชีจำนวน|ยอดชำระ)\\s*[:：|]?\\s*${MONEY_PATTERN}`),
    new RegExp(`(?:Total\\s*Paid|Total\\s*Payment|Amount\\s*Paid)\\s*[:：|]?\\s*${MONEY_PATTERN}`, 'i'),
  ]);

  // --- Late Interest & Fees (in payment details — usually the last occurrence if 2-column) ---
  const lateMatches = collectMoneyMatches(
    receiptSection,
    new RegExp(`ดอกเบี้ยผิดนัด\\s*[:：|]?\\s*${MONEY_PATTERN}`)
  );
  if (lateMatches.length > 0) {
    result.lateInterestPaid = lateMatches[lateMatches.length - 1];
  }
  const feeMatches = collectMoneyMatches(
    receiptSection,
    new RegExp(`ค่าธรรมเนียม\\s*(?:\\/\\s*เบี้ยปรับ)?\\s*[:：|]?\\s*${MONEY_PATTERN}`)
  );
  if (feeMatches.length > 0) {
    result.feePaid = feeMatches[feeMatches.length - 1];
  }

  // --- Explicit Remaining Principal from nextBillSection or receiptSection ---
  const explicitRemaining = firstMoneyMatch(normalized, [
    new RegExp(`จำนวนต้นเงินคงเหลือ\\s*[:：|]?\\s*${MONEY_PATTERN}`),
    new RegExp(
      `(?:เงินต้นคงเหลือ|ยอดเงินต้นคงเหลือ|ยอดหนี้คงเหลือ|ยอดคงเหลือหลังชำระ|Remaining\\s*Principal|Remaining\\s*Balance|Outstanding\\s*Principal|Principal\\s*Balance)\\s*[:：|]?\\s*${MONEY_PATTERN}`,
      'i'
    ),
  ]);

  // --- Collect Principal & Interest Candidates inside receiptSection ---
  // Exclude "จำนวนต้นเงินคงเหลือ" / "Remaining Principal" / "Principal Balance"
  const cleanedForPrincipal = receiptSection.replace(
    /(?:Remaining|Outstanding)\s+Principal[^\n\d]*[\d,.]+/gi,
    ''
  );
  const principalCandidates = collectMoneyMatches(
    cleanedForPrincipal,
    new RegExp(
      `(?:จำนวนต้นเงิน(?!คงเหลือ)|ตัดเงินต้น|ชำระเงินต้น|เงินต้น(?!คงเหลือ)|ต้นเงิน(?!คงเหลือ)|\\bPrincipal(?:\\s*Paid)?(?!\\s*Balance))\\s*[:：|]?\\s*${MONEY_PATTERN}`,
      'i'
    )
  );

  // Exclude "อัตราดอกเบี้ย", "ดอกเบี้ยผิดนัด", "ดอกเบี้ยอ้างอิง", "ดอกเบี้ยพิเศษ", "Interest Rate"
  const cleanedForInterest = receiptSection
    .replace(/อัตราดอกเบี้ย[^\n]*/g, '')
    .replace(/Interest\s*Rate[^\n]*/gi, '')
    .replace(/ดอกเบี้ยผิดนัด[^\n\d]*[\d,.]+/g, '')
    .replace(/ดอกเบี้ยพิเศษ[^\n]*/g, '')
    .replace(/ดอกเบี้ยอ้างอิง[^\n]*/g, '');

  const interestCandidates = collectMoneyMatches(
    cleanedForInterest,
    new RegExp(
      `(?:ตัดดอกเบี้ย|ชำระดอกเบี้ย|ดอกเบี้ย(?!ผิดนัด|อ้างอิง|พิเศษ)|\\bInterest(?:\\s*Paid)?(?!\\s*Rate))\\s*[:：|]?\\s*${MONEY_PATTERN}`,
      'i'
    )
  );

  // Check if text was copied column-by-column: split at "รายละเอียดการชำระเงินกู้"
  const paymentDetailIdx = receiptSection.search(/รายละเอียดการชำระเงินกู้/);
  const detailOnlySection =
    paymentDetailIdx >= 0 ? receiptSection.slice(paymentDetailIdx) : '';

  const latePlusFee = round2((result.lateInterestPaid ?? 0) + (result.feePaid ?? 0));

  // Strategy 1: Mathematical exact match (principalPaid + interestPaid + late + fee === totalPaid)
  // This cleanly disambiguates 2-column PDF receipts like:
  //   Left col: จำนวนต้นเงิน 1,429,719.41 | ดอกเบี้ย 0.00
  //   Right col: จำนวนต้นเงิน 3,306.70   | ดอกเบี้ย 2,693.30 | รวมจำนวนเงินที่ชำระ 6,000.00
  if (
    result.totalPaid !== undefined &&
    principalCandidates.length > 0 &&
    interestCandidates.length > 0
  ) {
    let bestPair: { p: number; i: number; diff: number } | null = null;
    for (const p of principalCandidates) {
      for (const i of interestCandidates) {
        const diff = Math.abs(round2(p + i + latePlusFee) - result.totalPaid);
        if (diff <= 0.05) {
          if (!bestPair || diff < bestPair.diff) {
            bestPair = { p, i, diff };
          }
        }
      }
    }
    if (bestPair) {
      result.principalPaid = bestPair.p;
      result.interestPaid = bestPair.i;
      result.mathVerified = true;
    }
  }

  // Strategy 2: If only 1 of principal/interest matched alongside totalPaid, check detailOnlySection or right-most column
  if (result.interestPaid === undefined && interestCandidates.length > 0) {
    if (detailOnlySection) {
      const detailCleaned = detailOnlySection
        .replace(/อัตราดอกเบี้ย[^\n]*/g, '')
        .replace(/ดอกเบี้ยผิดนัด[^\n\d]*[\d,.]+/g, '');
      const detailInts = collectMoneyMatches(
        detailCleaned,
        new RegExp(`(?:ตัดดอกเบี้ย|ชำระดอกเบี้ย|ดอกเบี้ย(?!ผิดนัด))\\s*[:：|]?\\s*${MONEY_PATTERN}`)
      );
      if (detailInts.length > 0) {
        result.interestPaid = detailInts[0];
      }
    }
    if (result.interestPaid === undefined) {
      // In 2-column row copy (Remaining left, Paid right), paid interest is the last candidate (and typically > 0 if 2 candidates)
      result.interestPaid = interestCandidates[interestCandidates.length - 1];
    }
  }

  if (result.principalPaid === undefined && principalCandidates.length > 0) {
    if (detailOnlySection) {
      const detailPrins = collectMoneyMatches(
        detailOnlySection,
        new RegExp(`(?:จำนวนต้นเงิน(?!คงเหลือ)|ตัดเงินต้น|เงินต้น(?!คงเหลือ))\\s*[:：|]?\\s*${MONEY_PATTERN}`)
      );
      if (detailPrins.length > 0) {
        result.principalPaid = detailPrins[0];
      }
    }
    if (result.principalPaid === undefined) {
      if (result.totalPaid !== undefined && result.interestPaid !== undefined) {
        const expectedP = round2(Math.max(0, result.totalPaid - result.interestPaid - latePlusFee));
        const nearMatch = principalCandidates.find((p) => Math.abs(p - expectedP) <= 0.05);
        result.principalPaid = nearMatch ?? principalCandidates[principalCandidates.length - 1];
      } else {
        result.principalPaid = principalCandidates[principalCandidates.length - 1];
      }
    }
  }

  // Derive totalPaid if missing but both principalPaid & interestPaid exist
  if (
    result.totalPaid === undefined &&
    result.principalPaid !== undefined &&
    result.interestPaid !== undefined
  ) {
    result.totalPaid = round2(result.principalPaid + result.interestPaid + latePlusFee);
  }

  // Final math verification check
  if (
    !result.mathVerified &&
    result.totalPaid !== undefined &&
    result.principalPaid !== undefined &&
    result.interestPaid !== undefined
  ) {
    const sum = round2(result.principalPaid + result.interestPaid + latePlusFee);
    if (Math.abs(sum - result.totalPaid) <= 0.05) {
      result.mathVerified = true;
    } else {
      const intl = getIntlLocale(locale);
      const sumStr = sum.toLocaleString(intl, { minimumFractionDigits: 2 });
      const totalStr = result.totalPaid.toLocaleString(intl, { minimumFractionDigits: 2 });
      result.warnings.push(
        trLocale(
          locale,
          `ผลรวมต้นเงิน + ดอกเบี้ย (${sumStr}) ไม่เท่ากับยอดชำระรวม (${totalStr}) กรุณาตรวจสอบตัวเลขอีกครั้ง`,
          `Principal + interest (${sumStr}) does not match total paid (${totalStr}). Please verify the numbers.`,
          `本金 + 利息（${sumStr}）与实付总额（${totalStr}）不一致，请重新核对数字。`
        )
      );
    }
  }

  // --- Remaining Principal ---
  if (explicitRemaining !== undefined) {
    result.remainingPrincipal = explicitRemaining;
  } else if (principalCandidates.length >= 2) {
    // In 2-column summary|detail layout, the remaining principal is the candidate distinct from principalPaid
    const otherCandidate = principalCandidates.find(
      (p) => result.principalPaid === undefined || Math.abs(p - result.principalPaid) > 0.05
    );
    if (otherCandidate !== undefined) {
      result.remainingPrincipal = otherCandidate;
    }
  }

  // --- Next Installment Bill Section (ใบแจ้งหนี้งวดถัดไป) ---
  if (nextBillSection) {
    const nextDateLine = /วันที่ชำระครั้งต่อไป\s*[:：|]?\s*([^\n]{6,40})/.exec(nextBillSection);
    if (nextDateLine?.[1]) {
      result.nextDueDate = extractDateFromSnippet(nextDateLine[1]);
    }
    result.nextDueAmount = firstMoneyMatch(nextBillSection, [
      new RegExp(`รวมเงินที่ต้องชำระ\\s*[:：|]?\\s*${MONEY_PATTERN}`),
    ]);
    result.nextDuePrincipal = firstMoneyMatch(nextBillSection, [
      new RegExp(`(?:^|\\n)\\s*ต้นเงิน\\s*[:：|]?\\s*${MONEY_PATTERN}`),
    ]);
    result.nextDueInterest = firstMoneyMatch(nextBillSection, [
      new RegExp(`ดอกเบี้ย\\s*(?:\\([^)]*\\))?\\s*[:：|]?\\s*${MONEY_PATTERN}`),
    ]);
  }

  // Count key extracted fields
  const keyFields = [
    result.paidDate,
    result.totalPaid,
    result.interestPaid,
    result.principalPaid,
    result.remainingPrincipal,
    result.annualRate,
    result.nextDueDate,
  ];
  result.matchedFieldsCount = keyFields.filter((v) => v !== undefined).length;

  return result;
}
