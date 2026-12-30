import { trLocale, type Locale } from '../i18n/types.ts';
import { isValidIsoDate } from '../condoloan/dates.ts';
import {
  extractDateFromSnippet,
  parseBankReceiptText,
} from '../condoloan/receipt-parser.ts';
import type { ParsedBankReceipt, ReceiptScanResult } from '../condoloan/types.ts';

/**
 * Safely stays under Vercel's 4.5 MB Serverless Function request payload limit
 * (client automatically downscales large camera photos before scanning).
 */
export const MAX_RECEIPT_SCAN_BYTES = Math.round(4.2 * 1024 * 1024);

export const DEFAULT_GEMINI_RECEIPT_MODEL = 'gemini-3.5-flash-lite';
export const FALLBACK_GEMINI_RECEIPT_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
  'gemini-helium',
] as const;
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const GEMINI_TIMEOUT_MS = 20_000;

export const ALLOWED_SCAN_MIME_TYPES = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

const EXT_TO_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
};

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

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function round5(n: number): number {
  return Math.round((n + Number.EPSILON) * 100_000) / 100_000;
}

function normalizeThaiDigits(text: string): string {
  return text.replace(/[๐-๙]/g, (ch) => THAI_DIGITS_MAP[ch] ?? ch);
}

export function inferReceiptMimeType(rawMime: string, fileName?: string): string {
  const cleaned = (rawMime || '').trim().toLowerCase();
  if (cleaned === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_SCAN_MIME_TYPES.has(cleaned)) return cleaned;

  if (fileName) {
    const ext = fileName.split('.').pop()?.trim().toLowerCase() ?? '';
    if (ext && EXT_TO_MIME[ext]) {
      return EXT_TO_MIME[ext];
    }
  }
  return cleaned;
}

export function isGeminiVisionConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

function coerceMoney(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 && value <= 1_000_000_000
      ? round2(value)
      : undefined;
  }
  if (typeof value === 'string') {
    const normalized = normalizeThaiDigits(value).replace(/[,฿\s]/g, '').trim();
    if (!normalized || !/^\d+(?:\.\d{1,5})?$/.test(normalized)) return undefined;
    const num = Number(normalized);
    return Number.isFinite(num) && num >= 0 && num <= 1_000_000_000
      ? round2(num)
      : undefined;
  }
  return undefined;
}

function coerceRate(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 && value <= 50 ? round5(value) : undefined;
  }
  if (typeof value === 'string') {
    const normalized = normalizeThaiDigits(value).replace(/[%\s,]/g, '').trim();
    if (!normalized || !/^\d+(?:\.\d{1,5})?$/.test(normalized)) return undefined;
    const num = Number(normalized);
    return Number.isFinite(num) && num >= 0 && num <= 50 ? round5(num) : undefined;
  }
  return undefined;
}

function coerceIsoDate(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = normalizeThaiDigits(value).trim();
  if (!trimmed) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const year = Number(trimmed.slice(0, 4));
    if (year >= 2400 && year <= 2700) {
      const converted = `${year - 543}${trimmed.slice(4)}`;
      if (isValidIsoDate(converted)) return converted;
    }
    if (isValidIsoDate(trimmed)) return trimmed;
  }
  return extractDateFromSnippet(trimmed);
}

function coerceShortText(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

/**
 * Reconstructs visual horizontal lines from PDF.js text items so 2-column
 * Thai bank e-Receipts preserve row-by-row structure.
 */
export function reconstructPdfLinesFromItems(
  itemsByPage: Array<Array<{ str: string; x: number; y: number }>>
): string {
  const pageTexts: string[] = [];

  for (const pageItems of itemsByPage) {
    const nonEmpty = pageItems.filter((it) => it.str && it.str.trim().length > 0);
    if (nonEmpty.length === 0) continue;

    // Sort top-to-bottom (higher y first in PDF coordinate space), then left-to-right
    const sorted = [...nonEmpty].sort((a, b) => {
      if (Math.abs(a.y - b.y) > 4.5) return b.y - a.y;
      return a.x - b.x;
    });

    const rows: Array<{ y: number; items: Array<{ str: string; x: number }> }> = [];
    for (const item of sorted) {
      const lastRow = rows[rows.length - 1];
      if (lastRow && Math.abs(lastRow.y - item.y) <= 4.5) {
        lastRow.items.push({ str: item.str.trim(), x: item.x });
      } else {
        rows.push({ y: item.y, items: [{ str: item.str.trim(), x: item.x }] });
      }
    }

    const lines = rows.map((row) =>
      row.items
        .sort((a, b) => a.x - b.x)
        .map((it) => it.str)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
    );
    pageTexts.push(lines.filter(Boolean).join('\n'));
  }

  return pageTexts.join('\n').trim();
}

/**
 * Determines whether free PDF text extraction yielded trustworthy payment data
 * without needing to invoke Gemini Vision AI.
 */
export function isPdfParseSufficient(parsed: ParsedBankReceipt): boolean {
  if (parsed.totalPaid === undefined || parsed.totalPaid <= 0) return false;
  const hasCoreBreakdown =
    parsed.interestPaid !== undefined ||
    parsed.principalPaid !== undefined ||
    parsed.remainingPrincipal !== undefined;
  if (!hasCoreBreakdown) return false;

  // If both principal & interest were parsed, require math consistency so garbled Thai PDF fonts escalate to AI
  if (parsed.principalPaid !== undefined && parsed.interestPaid !== undefined) {
    return parsed.mathVerified;
  }

  return true;
}

/**
 * Validates, coerces, and mathematically cross-checks structured JSON returned by Gemini Vision.
 */
export function normalizeGeminiReceiptJson(
  raw: unknown,
  locale: Locale = 'th'
): ParsedBankReceipt {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const warnings: string[] = [];

  const paidDate = coerceIsoDate(obj.paidDate);
  const totalPaid = coerceMoney(obj.totalPaid);
  let principalPaid = coerceMoney(obj.principalPaid);
  let interestPaid = coerceMoney(obj.interestPaid);
  const lateInterestPaid = coerceMoney(obj.lateInterestPaid);
  const feePaid = coerceMoney(obj.feePaid);
  const remainingPrincipal = coerceMoney(obj.remainingPrincipal);
  const annualRate = coerceRate(obj.annualRate);
  const accountNumber = coerceShortText(obj.accountNumber, 32)?.replace(/[^0-9-]/g, '') || undefined;
  const branchName = coerceShortText(obj.branchName, 120);
  const loanType = coerceShortText(obj.loanType, 180);
  const nextDueDate = coerceIsoDate(obj.nextDueDate);
  const nextDueAmount = coerceMoney(obj.nextDueAmount);
  const nextDuePrincipal = coerceMoney(obj.nextDuePrincipal);
  const nextDueInterest = coerceMoney(obj.nextDueInterest);
  const mrrRate = coerceRate(obj.mrrRate);
  const mlrRate = coerceRate(obj.mlrRate);

  const late = lateInterestPaid ?? 0;
  const fee = feePaid ?? 0;
  let mathVerified = false;

  if (totalPaid !== undefined && totalPaid > 0) {
    if (principalPaid !== undefined && interestPaid !== undefined) {
      const sum = round2(principalPaid + interestPaid + late + fee);
      if (Math.abs(sum - totalPaid) <= 0.02) {
        mathVerified = true;
      } else {
        warnings.push(
          trLocale(
            locale,
            `ยอดตัดเงินต้น (${principalPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}) + ดอกเบี้ย (${interestPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}) ไม่ตรงกับยอดรวมที่ชำระ (${totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}) กรุณาตรวจสอบตัวเลขก่อนบันทึก`,
            `Principal (${principalPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}) + Interest (${interestPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}) does not equal Total Paid (${totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}). Please verify before saving.`,
            `本金 (${principalPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}) + 利息 (${interestPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}) 与实付总额 (${totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}) 不一致，请在保存前核对。`
          )
        );
      }
    } else if (interestPaid !== undefined && principalPaid === undefined) {
      const derived = round2(totalPaid - interestPaid - late - fee);
      if (derived >= 0) {
        principalPaid = derived;
        mathVerified = true;
      }
    } else if (principalPaid !== undefined && interestPaid === undefined) {
      const derived = round2(totalPaid - principalPaid - late - fee);
      if (derived >= 0) {
        interestPaid = derived;
        mathVerified = true;
      }
    }
  } else if (
    totalPaid === undefined &&
    principalPaid !== undefined &&
    interestPaid !== undefined
  ) {
    mathVerified = true;
  }

  const finalTotalPaid =
    totalPaid !== undefined
      ? totalPaid
      : principalPaid !== undefined && interestPaid !== undefined
        ? round2(principalPaid + interestPaid + late + fee)
        : undefined;

  const coreFields = [
    paidDate,
    finalTotalPaid,
    principalPaid,
    interestPaid,
    remainingPrincipal,
    annualRate,
    accountNumber,
    nextDueDate,
    nextDueAmount,
  ];
  const matchedFieldsCount = coreFields.filter((v) => v !== undefined).length;

  return {
    matchedFieldsCount,
    ...(paidDate ? { paidDate } : {}),
    ...(finalTotalPaid !== undefined ? { totalPaid: finalTotalPaid } : {}),
    ...(principalPaid !== undefined ? { principalPaid } : {}),
    ...(interestPaid !== undefined ? { interestPaid } : {}),
    ...(lateInterestPaid !== undefined ? { lateInterestPaid } : {}),
    ...(feePaid !== undefined ? { feePaid } : {}),
    ...(remainingPrincipal !== undefined ? { remainingPrincipal } : {}),
    ...(annualRate !== undefined ? { annualRate } : {}),
    ...(accountNumber ? { accountNumber } : {}),
    ...(branchName ? { branchName } : {}),
    ...(loanType ? { loanType } : {}),
    ...(nextDueDate ? { nextDueDate } : {}),
    ...(nextDueAmount !== undefined ? { nextDueAmount } : {}),
    ...(nextDuePrincipal !== undefined ? { nextDuePrincipal } : {}),
    ...(nextDueInterest !== undefined ? { nextDueInterest } : {}),
    ...(mrrRate !== undefined ? { mrrRate } : {}),
    ...(mlrRate !== undefined ? { mlrRate } : {}),
    mathVerified,
    warnings,
  };
}

export interface PdfTextExtractionResult {
  text: string;
  totalPages: number;
  needsPassword?: boolean;
  passwordIncorrect?: boolean;
  wasEncrypted?: boolean;
  error?: string;
}

function isPdfPasswordError(err: unknown): {
  isPasswordError: boolean;
  incorrect: boolean;
} {
  if (!err || typeof err !== 'object') {
    return { isPasswordError: false, incorrect: false };
  }
  const rec = err as { name?: unknown; code?: unknown; message?: unknown };
  const name = typeof rec.name === 'string' ? rec.name : '';
  const message = typeof rec.message === 'string' ? rec.message : '';
  if (name === 'PasswordException' || /password/i.test(message)) {
    const code = typeof rec.code === 'number' ? rec.code : 0;
    const incorrect = code === 2 || /incorrect/i.test(message);
    return { isPasswordError: true, incorrect };
  }
  return { isPasswordError: false, incorrect: false };
}

export function isEncryptedPdfBuffer(buffer: Uint8Array): boolean {
  // Standard PDF trailer/xref dictionary contains "/Encrypt" when the file is encrypted
  return Buffer.from(buffer).includes('/Encrypt');
}

export async function extractTextFromPdfBuffer(
  buffer: Uint8Array,
  password?: string,
  locale: Locale = 'th'
): Promise<PdfTextExtractionResult> {
  const looksEncrypted = isEncryptedPdfBuffer(buffer);
  try {
    const { extractText, extractTextItems, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(
      new Uint8Array(buffer),
      password ? { password } : undefined
    );

    try {
      try {
        const structured = await extractTextItems(pdf, {
          pages: [1, 2, 3],
        });
        const text = reconstructPdfLinesFromItems(structured.items);
        if (text.length > 0) {
          return {
            text,
            totalPages: structured.totalPages,
            wasEncrypted: looksEncrypted,
          };
        }
      } catch {
        // Fall back to plain mergePages text extraction below
      }

      const plain = await extractText(pdf, {
        pages: [1, 2, 3],
        mergePages: true,
      });
      return {
        text: typeof plain.text === 'string' ? plain.text.trim() : '',
        totalPages: plain.totalPages,
        wasEncrypted: looksEncrypted,
      };
    } finally {
      await pdf.loadingTask.destroy().catch(() => undefined);
    }
  } catch (err) {
    const pw = isPdfPasswordError(err);
    if (pw.isPasswordError) {
      return {
        text: '',
        totalPages: 0,
        needsPassword: true,
        passwordIncorrect: pw.incorrect,
        wasEncrypted: true,
        error: pw.incorrect
          ? trLocale(
              locale,
              'รหัสผ่าน PDF ไม่ถูกต้อง กรุณาลองกรอกใหม่อีกครั้ง',
              'Incorrect PDF password. Please try again.',
              'PDF 密码错误，请重新输入。'
            )
          : trLocale(
              locale,
              'ไฟล์ PDF นี้มีการใส่รหัสผ่าน กรุณากรอกรหัสผ่านเพื่อปลดล็อก',
              'This PDF is password-protected. Enter the password to unlock it.',
              '该 PDF 文件已加密，请输入密码以解锁读取。'
            ),
      };
    }
    return {
      text: '',
      totalPages: 0,
      wasEncrypted: looksEncrypted,
      error:
        err instanceof Error
          ? err.message
          : trLocale(
              locale,
              'ไม่สามารถอ่านชั้นข้อความจากไฟล์ PDF ได้',
              'Unable to extract text from the PDF file.',
              '无法从该 PDF 文件中提取文本。'
            ),
    };
  }
}

const GEMINI_RECEIPT_PROMPT = `คุณคือผู้เชี่ยวชาญอ่านใบเสร็จชำระหนี้สินเชื่อบ้าน/คอนโดของธนาคารในประเทศไทย (Thai Bank Mortgage / Condo Loan e-Receipt & Payment Slip)
ให้อ่านข้อมูลจากรูปภาพหรือเอกสาร PDF ที่แนบ แล้วคืนค่าเป็น JSON ตาม Schema เท่านั้น

กฎสำคัญที่ต้องระวังเป็นพิเศษ:
1. ตารางใบเสร็จธนาคารไทยมักแบ่งเป็น 2 คอลัมน์ซ้าย-ขวา:
   - คอลัมน์ซ้าย "สรุปยอดคงเหลือหลังชำระ" (Summary of Remaining Balance) -> ค่า "จำนวนต้นเงิน" คือ remainingPrincipal (เงินต้นคงเหลือหลังจ่ายงวดนี้ เช่น 1,429,719.41)
   - คอลัมน์ขวา "รายละเอียดการชำระเงินกู้" (Payment Details) -> ค่า "จำนวนต้นเงิน" คือ principalPaid, "ดอกเบี้ย" คือ interestPaid, "ดอกเบี้ยผิดนัด" คือ lateInterestPaid, "ค่าธรรมเนียม / เบี้ยปรับ" คือ feePaid, "รวมจำนวนเงินที่ชำระ" คือ totalPaid
   - ห้ามสลับ remainingPrincipal กับ principalPaid เด็ดขาด (ตรวจสอบว่า principalPaid + interestPaid + lateInterestPaid + feePaid = totalPaid)
2. ส่วน "ใบแจ้งหนี้งวดถัดไป" (Next Installment Notice) ให้แยกใส่เฉพาะฟิลด์ nextDueDate, nextDueAmount, nextDuePrincipal, nextDueInterest เท่านั้น ห้ามนำมาปนกับยอดที่ชำระในงวดนี้
3. แปลงวันที่ พ.ศ. เป็น ค.ศ. รูปแบบ ISO YYYY-MM-DD เสมอ (เช่น 04/01/2570 -> "2027-01-04", 25 พ.ย. 2569 -> "2026-11-25")
4. ถ้าช่องใดไม่ปรากฏในเอกสารให้คืนค่า null ห้ามเดาหรือสร้างตัวเลขขึ้นเอง
5. ตัวเลขทุกตัวเป็น number (ไม่มีเครื่องหมายจุลภาคหรือ ฿)`;

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    paidDate: { type: 'STRING', nullable: true },
    totalPaid: { type: 'NUMBER', nullable: true },
    principalPaid: { type: 'NUMBER', nullable: true },
    interestPaid: { type: 'NUMBER', nullable: true },
    lateInterestPaid: { type: 'NUMBER', nullable: true },
    feePaid: { type: 'NUMBER', nullable: true },
    remainingPrincipal: { type: 'NUMBER', nullable: true },
    annualRate: { type: 'NUMBER', nullable: true },
    accountNumber: { type: 'STRING', nullable: true },
    branchName: { type: 'STRING', nullable: true },
    loanType: { type: 'STRING', nullable: true },
    nextDueDate: { type: 'STRING', nullable: true },
    nextDueAmount: { type: 'NUMBER', nullable: true },
    nextDuePrincipal: { type: 'NUMBER', nullable: true },
    nextDueInterest: { type: 'NUMBER', nullable: true },
    mrrRate: { type: 'NUMBER', nullable: true },
    mlrRate: { type: 'NUMBER', nullable: true },
  },
};

export async function scanReceiptWithGeminiVision(
  buffer: Uint8Array,
  mimeType: string,
  options?: {
    apiKey?: string;
    model?: string;
    fetchImpl?: typeof fetch;
    locale?: Locale;
  }
): Promise<{
  ok: boolean;
  model: string;
  parsed?: ParsedBankReceipt;
  error?: string;
}> {
  const locale: Locale = options?.locale ?? 'th';
  const apiKey = (options?.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  const primaryModel = (
    options?.model ??
    process.env.GEMINI_RECEIPT_MODEL ??
    DEFAULT_GEMINI_RECEIPT_MODEL
  ).trim();
  const fetchFn = options?.fetchImpl ?? fetch;

  const candidateModels: string[] = [];
  for (const m of [primaryModel, ...FALLBACK_GEMINI_RECEIPT_MODELS]) {
    if (m && !candidateModels.includes(m)) {
      candidateModels.push(m);
    }
  }

  if (!apiKey) {
    return {
      ok: false,
      model: primaryModel,
      error: trLocale(
        locale,
        'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์ (เพิ่มคีย์ฟรีจาก Google AI Studio ใน Vercel Environment Variables)',
        'GEMINI_API_KEY is not configured on the server (add a free key from Google AI Studio in Vercel Environment Variables).',
        '服务端尚未配置 GEMINI_API_KEY（请在 Vercel 环境变量中添加 Google AI Studio 免费密钥）。'
      ),
    };
  }

  const base64Data = Buffer.from(buffer).toString('base64');
  const requestBody = JSON.stringify({
    contents: [
      {
        role: 'user',
        parts: [
          { text: GEMINI_RECEIPT_PROMPT },
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Data,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: GEMINI_RESPONSE_SCHEMA,
    },
  });

  let lastError = trLocale(
    locale,
    'ไม่สามารถอ่านใบเสร็จด้วย Gemini Vision ได้',
    'Unable to read receipt with Gemini Vision.',
    '无法使用 Gemini Vision 读取该收据。'
  );
  let lastModel = primaryModel;

  for (let idx = 0; idx < candidateModels.length; idx += 1) {
    const model = candidateModels[idx];
    lastModel = model;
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
        ok: false,
        model,
        error: isTimeout
          ? trLocale(
              locale,
              'การอ่านใบเสร็จด้วย Gemini AI ใช้เวลานานเกินกำหนด กรุณาลองใหม่อีกครั้ง',
              'Gemini AI receipt scanning timed out. Please try again.',
              'Gemini AI 识别收据超时，请重试。'
            )
          : trLocale(
              locale,
              'ไม่สามารถเชื่อมต่อ Gemini Vision API ได้ในขณะนี้',
              'Unable to connect to the Gemini Vision API right now.',
              '当前无法连接 Gemini Vision API。'
            ),
      };
    }

    const payload = (await response.json().catch(() => null)) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
        finishReason?: string;
      }>;
      error?: { message?: string; status?: string };
    } | null;

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          model,
          error: trLocale(
            locale,
            'GEMINI_API_KEY ไม่ถูกต้องหรือไม่มีสิทธิ์เข้าถึงโมเดล กรุณาตรวจสอบคีย์ใน Vercel',
            'GEMINI_API_KEY is invalid or lacks model access. Please check your Vercel key.',
            'GEMINI_API_KEY 无效或无权访问该模型，请检查 Vercel 环境变量。'
          ),
        };
      }
      if (
        hasMoreFallbacks &&
        (response.status === 404 || response.status === 429 || response.status === 503)
      ) {
        const detail = payload?.error?.message
          ? ` (${payload.error.message.slice(0, 140)})`
          : '';
        lastError = trLocale(
          locale,
          `Gemini Vision ไม่สามารถอ่านไฟล์นี้ได้ [HTTP ${response.status}]${detail}`,
          `Gemini Vision could not read this file [HTTP ${response.status}]${detail}`,
          `Gemini Vision 无法读取该文件 [HTTP ${response.status}]${detail}`
        );
        continue;
      }
      if (response.status === 429) {
        return {
          ok: false,
          model,
          error: trLocale(
            locale,
            'โควตาการเรียกใช้ Gemini API เต็มชั่วคราว กรุณารอสักครู่แล้วลองใหม่ หรือใช้โหมดวางข้อความแทน',
            'Gemini API quota temporarily reached. Please retry shortly or use Paste Text mode.',
            'Gemini API 配额暂时耗尽，请稍后重试或改用粘贴文本模式。'
          ),
        };
      }
      const detail = payload?.error?.message
        ? ` (${payload.error.message.slice(0, 140)})`
        : '';
      return {
        ok: false,
        model,
        error: trLocale(
          locale,
          `Gemini Vision ไม่สามารถอ่านไฟล์นี้ได้ [HTTP ${response.status}]${detail}`,
          `Gemini Vision could not read this file [HTTP ${response.status}]${detail}`,
          `Gemini Vision 无法读取该文件 [HTTP ${response.status}]${detail}`
        ),
      };
    }

    const rawText = payload?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? '')
      .join('')
      .trim();

    if (!rawText) {
      return {
        ok: false,
        model,
        error: trLocale(
          locale,
          'Gemini Vision ไม่พบข้อมูลใบเสร็จในไฟล์นี้ กรุณาตรวจสอบความคมชัดของรูปภาพ',
          'Gemini Vision found no receipt data in this file. Please ensure the image is clear.',
          'Gemini Vision 未在该文件中检测到收据数据，请检查图片清晰度。'
        ),
      };
    }

    const cleanedJsonText = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(cleanedJsonText);
    } catch {
      return {
        ok: false,
        model,
        error: trLocale(
          locale,
          'ไม่สามารถแปลงผลลัพธ์ JSON จาก Gemini Vision ได้ กรุณาลองสแกนใหม่อีกครั้ง',
          'Unable to parse JSON response from Gemini Vision. Please try scanning again.',
          '无法解析 Gemini Vision 返回的 JSON 结果，请重试扫描。'
        ),
      };
    }

    const parsed = normalizeGeminiReceiptJson(parsedJson, locale);
    if (parsed.matchedFieldsCount === 0) {
      return {
        ok: false,
        model,
        error: trLocale(
          locale,
          'ไม่พบตัวเลขยอดชำระหรือดอกเบี้ยในภาพใบเสร็จนี้ กรุณาอัปโหลดรูปใบเสร็จชำระค่างวดที่ชัดเจน',
          'No payment or interest figures were found in this receipt. Please upload a clearer installment receipt image.',
          '未在该收据中识别到还款或利息金额，请上传清晰的还款收据图片。'
        ),
      };
    }

    return {
      ok: true,
      model,
      parsed,
    };
  }

  return {
    ok: false,
    model: lastModel,
    error: lastError,
  };
}

/**
 * Hybrid (1 + 2) Receipt Scanner:
 * - For PDFs: extracts selectable text locally via `unpdf` + `parseBankReceiptText` first (free & instant).
 * - For images (JPG/PNG/WebP/HEIC) or scanned/custom-font PDFs: escalates automatically to Gemini Vision API.
 */
export async function scanReceiptFile(input: {
  buffer: Uint8Array;
  mimeType: string;
  fileName?: string;
  preferAi?: boolean;
  pdfPassword?: string;
  apiKey?: string;
  model?: string;
  fetchImpl?: typeof fetch;
  locale?: Locale;
}): Promise<ReceiptScanResult> {
  const locale: Locale = input.locale ?? 'th';
  const effectiveApiKey = (input.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  const aiVisionConfigured = Boolean(effectiveApiKey);
  const mimeType = inferReceiptMimeType(input.mimeType, input.fileName);

  if (!ALLOWED_SCAN_MIME_TYPES.has(mimeType)) {
    return {
      ok: false,
      aiVisionConfigured,
      error: trLocale(
        locale,
        'รองรับเฉพาะไฟล์รูปภาพ (JPG, PNG, WebP, HEIC) และไฟล์ PDF เท่านั้น',
        'Only image files (JPG, PNG, WebP, HEIC) and PDF files are supported.',
        '仅支持图片文件（JPG、PNG、WebP、HEIC）和 PDF 文件。'
      ),
    };
  }

  if (input.buffer.byteLength <= 0 || input.buffer.byteLength > MAX_RECEIPT_SCAN_BYTES) {
    return {
      ok: false,
      aiVisionConfigured,
      error: trLocale(
        locale,
        'ขนาดไฟล์สำหรับสแกนต้องไม่เกิน 4.2 MB (แนะนำครอปเฉพาะใบเสร็จหรือลดความละเอียดภาพ)',
        'File size for scanning must not exceed 4.2 MB (try cropping to the receipt or lowering resolution).',
        '扫描文件大小不得超过 4.2 MB（建议仅裁剪收据区域或降低分辨率）。'
      ),
    };
  }

  let pdfFallbackParsed: ParsedBankReceipt | null = null;
  let extractedTextPreview: string | undefined;
  let fallbackReason: string | undefined;
  let pdfWasEncrypted = false;

  // Step 1 (Method 2 — Free PDF text extraction, including password-protected bank e-Receipts)
  if (mimeType === 'application/pdf' && (!input.preferAi || isEncryptedPdfBuffer(input.buffer))) {
    const pdfResult = await extractTextFromPdfBuffer(input.buffer, input.pdfPassword, locale);
    pdfWasEncrypted = Boolean(pdfResult.wasEncrypted);

    if (pdfResult.needsPassword) {
      return {
        ok: false,
        aiVisionConfigured,
        needsPassword: true,
        passwordIncorrect: Boolean(pdfResult.passwordIncorrect),
        wasEncryptedPdf: true,
        error: pdfResult.passwordIncorrect
          ? trLocale(
              locale,
              'รหัสผ่าน PDF ไม่ถูกต้อง กรุณาลองกรอกใหม่อีกครั้ง',
              'Incorrect PDF password. Please try again.',
              'PDF 密码错误，请重新输入。'
            )
          : trLocale(
              locale,
              'ไฟล์ PDF นี้มีการใส่รหัสผ่าน กรุณากรอกรหัสผ่านเปิดไฟล์เพื่อปลดล็อกและอ่านข้อมูล',
              'This PDF is password-protected. Enter the open password to unlock and read it.',
              '该 PDF 文件已加密，请输入打开密码以解锁并读取内容。'
            ),
      };
    }

    if (pdfResult.text.length > 0) {
      extractedTextPreview = pdfResult.text.slice(0, 600);
      const parsedPdf = parseBankReceiptText(pdfResult.text, locale);
      if (isPdfParseSufficient(parsedPdf)) {
        return {
          ok: true,
          method: 'pdf_text',
          parsed: parsedPdf,
          extractedTextPreview,
          aiVisionConfigured,
          ...(pdfWasEncrypted ? { wasEncryptedPdf: true } : {}),
        };
      }
      pdfFallbackParsed = parsedPdf;
      fallbackReason = trLocale(
        locale,
        'ข้อความใน PDF อ่านได้ไม่ครบหรือฟอนต์ไทยเข้ารหัสพิเศษ จึงส่งต่อให้ Gemini AI Vision อ่านจากหน้าเอกสารแทน',
        'PDF text was incomplete or used custom font encoding; escalating to Gemini AI Vision.',
        'PDF 文本提取不完整或使用特殊字体编码，已转交 Gemini AI Vision 识别。'
      );
    } else {
      fallbackReason = trLocale(
        locale,
        'ไฟล์ PDF นี้เป็นภาพสแกน (ไม่มีชั้นข้อความ) จึงส่งต่อให้ Gemini AI Vision อ่านจากภาพแทน',
        'This PDF appears to be a scanned image (no text layer); escalating to Gemini AI Vision.',
        '该 PDF 为扫描图片（无文本层），已转交 Gemini AI Vision 识别。'
      );
    }
  }

  // Gemini Vision API cannot open encrypted PDF bytes directly; return partial text or clear advice instead of HTTP 400
  if (mimeType === 'application/pdf' && pdfWasEncrypted) {
    if (pdfFallbackParsed && pdfFallbackParsed.matchedFieldsCount > 0) {
      return {
        ok: true,
        method: 'pdf_text',
        parsed: {
          ...pdfFallbackParsed,
          warnings: [
            ...pdfFallbackParsed.warnings,
            trLocale(
              locale,
              'ปลดล็อก PDF เข้ารหัสแล้วแต่อ่านได้บางส่วน กรุณาตรวจสอบตัวเลข หรือแคปหน้าจอใบเสร็จมาอัปโหลดเป็นรูปภาพให้ AI อ่านแทน',
              'Encrypted PDF unlocked, but only partial text could be read. Please verify the figures or upload a screenshot for AI reading.',
              '加密 PDF 已解锁，但仅提取到部分数据，请核对数字或上传收据截图交由 AI 识别。'
            ),
          ],
        },
        extractedTextPreview,
        aiVisionConfigured,
        wasEncryptedPdf: true,
      };
    }
    return {
      ok: false,
      aiVisionConfigured,
      wasEncryptedPdf: true,
      error: trLocale(
        locale,
        'ปลดล็อกไฟล์ PDF สำเร็จแล้ว แต่ไม่พบข้อความตัวเลขที่อ่านได้โดยตรง (อาจเป็นภาพสแกนหรือฟอนต์ไทยเข้ารหัสพิเศษ) แนะนำให้แคปหน้าจอใบเสร็จแล้วอัปโหลดเป็นรูปภาพให้ Gemini AI อ่านครับ',
        'PDF unlocked successfully, but no readable figures were found (it may be scanned or use custom font encoding). Try taking a screenshot and uploading it as an image for Gemini AI.',
        'PDF 解锁成功，但未检测到可直接读取的数字（可能是扫描件或特殊编码字体），建议截取收据画面并作为图片上传给 Gemini AI 识别。'
      ),
    };
  }

  // Step 2 (Method 1 — Gemini Vision API): images, unencrypted scanned PDFs, or explicit AI retry
  if (!aiVisionConfigured) {
    if (pdfFallbackParsed && pdfFallbackParsed.matchedFieldsCount > 0) {
      return {
        ok: true,
        method: 'pdf_text',
        parsed: {
          ...pdfFallbackParsed,
          warnings: [
            ...pdfFallbackParsed.warnings,
            trLocale(
              locale,
              'อ่านข้อมูลจาก PDF ได้บางส่วน — ตั้งค่า GEMINI_API_KEY เพื่อเปิด AI Vision ช่วยอ่านใบเสร็จที่ซับซ้อน',
              'Only partial data was read from the PDF — configure GEMINI_API_KEY to enable AI Vision for complex receipts.',
              '仅从 PDF 读取到部分信息 — 配置 GEMINI_API_KEY 可启用 AI Vision 处理复杂收据。'
            ),
          ],
        },
        extractedTextPreview,
        aiVisionConfigured: false,
        fallbackReason,
      };
    }

    return {
      ok: false,
      aiVisionConfigured: false,
      fallbackReason,
      error:
        mimeType === 'application/pdf'
          ? trLocale(
              locale,
              'ไฟล์ PDF นี้เป็นภาพสแกนหรือเข้ารหัสฟอนต์พิเศษ และยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์ (เพิ่มคีย์ฟรีจาก Google AI Studio ใน Vercel เพื่อเปิด AI Vision)',
              'This PDF is scanned or uses custom font encoding, and GEMINI_API_KEY is not configured on the server (add a free Google AI Studio key in Vercel to enable AI Vision).',
              '该 PDF 为扫描件或使用特殊字体编码，且服务端尚未配置 GEMINI_API_KEY（请在 Vercel 添加 Google AI Studio 免费密钥以启用 AI Vision）。'
            )
          : trLocale(
              locale,
              'การอ่านจากรูปภาพใบเสร็จต้องตั้งค่า GEMINI_API_KEY ใน Vercel Environment Variables ก่อน (ฟรีจาก Google AI Studio · ระหว่างนี้สามารถอัปโหลดไฟล์ PDF ของธนาคาร หรือวางข้อความสลิปได้ทันที)',
              'Scanning receipt images requires GEMINI_API_KEY in Vercel Environment Variables (free from Google AI Studio). Meanwhile, you can upload bank e-Receipt PDFs or paste receipt text.',
              '识别收据图片需先在 Vercel 环境变量中配置 GEMINI_API_KEY（可免费从 Google AI Studio 获取）。在此期间您可直接上传银行 PDF 电子收据或粘贴文本。'
            ),
    };
  }

  const aiResult = await scanReceiptWithGeminiVision(input.buffer, mimeType, {
    apiKey: effectiveApiKey,
    model: input.model,
    fetchImpl: input.fetchImpl,
    locale,
  });

  if (aiResult.ok && aiResult.parsed) {
    return {
      ok: true,
      method: 'gemini_vision',
      model: aiResult.model,
      parsed: aiResult.parsed,
      aiVisionConfigured: true,
      ...(fallbackReason ? { fallbackReason } : {}),
    };
  }

  // Graceful fallback to partial PDF extraction if AI failed temporarily
  if (pdfFallbackParsed && pdfFallbackParsed.matchedFieldsCount > 0) {
    return {
      ok: true,
      method: 'pdf_text',
      parsed: {
        ...pdfFallbackParsed,
        warnings: [
          ...pdfFallbackParsed.warnings,
          aiResult.error ??
            trLocale(
              locale,
              'Gemini AI Vision ไม่พร้อมใช้งานชั่วคราว จึงแสดงข้อมูลบางส่วนจาก PDF แทน',
              'Gemini AI Vision is temporarily unavailable; showing partial PDF data instead.',
              'Gemini AI Vision 暂时不可用，已改用 PDF 提取的部分数据。'
            ),
        ],
      },
      extractedTextPreview,
      aiVisionConfigured: true,
      fallbackReason,
    };
  }

  return {
    ok: false,
    aiVisionConfigured: true,
    model: aiResult.model,
    fallbackReason,
    error:
      aiResult.error ??
      trLocale(
        locale,
        'ไม่สามารถอ่านข้อมูลจากใบเสร็จนี้ได้',
        'Unable to read data from this receipt.',
        '无法从该收据中读取数据。'
      ),
  };
}
