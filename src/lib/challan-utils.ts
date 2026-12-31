import { toBnDigits, toEnDigits } from "./bengali-money.ts";

/** অর্থবছর থেকে ২+২ ডিজিটের কোড তৈরি (যেমন: "2025-2026" -> "2526") */
export function yearToCode(yearText: string): string {
  const match = String(yearText || "").match(/^(\d{4})-(\d{4})$/);
  if (!match || !match[1] || !match[2]) return "";
  return match[1].slice(-2) + match[2].slice(-2);
}

/** অর্থবছর কোড (যেমন: "2526") থেকে অর্থবছর ("2025-2026") তৈরি */
export function codeToYear(code: string): string {
  const m = String(code || "").match(/^(\d{2})(\d{2})$/);
  if (!m || !m[1] || !m[2]) return "";
  const start = Number(m[1]);
  const end = Number(m[2]);
  if (end !== (start + 1) % 100) return "";
  return `20${m[1]}-20${m[2]}`;
}

/** ফুল চালান নম্বর তৈরি (যেমন: 2526-0013566489) */
export function makeFullChallanNumber(year: string, serial: string): string {
  const cleanSerial = String(serial || "")
    .trim()
    .replace(/\s+/g, "");
  if (!cleanSerial) return "";

  const fullMatch = cleanSerial.match(/^(\d{4})[-–](\d+)$/);
  if (fullMatch && fullMatch[1] && fullMatch[2]) {
    return `${fullMatch[1]}-${fullMatch[2]}`;
  }

  const yearCode = yearToCode(year);
  if (!yearCode) return cleanSerial;

  if (cleanSerial.startsWith(yearCode + "-")) {
    return cleanSerial;
  }
  if (cleanSerial.length > 4 && cleanSerial.startsWith(yearCode)) {
    return yearCode + "-" + cleanSerial.substring(4);
  }
  return yearCode + "-" + cleanSerial;
}

/** ডিফল্ট অর্থবছর নির্ধারণ (জুলাই ১ থেকে শুরু) */
export function getDefaultChallanYear(referenceDate: Date = new Date()): string {
  const y = referenceDate.getFullYear();
  const m = referenceDate.getMonth() + 1;
  return m >= 7 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

/** অর্থবছরের ড্রপডাউন তালিকা */
export function getChallanYearList(): string[] {
  const currentYear = new Date().getFullYear();
  const list: string[] = [];
  for (let y = currentYear + 1; y >= currentYear - 8; y--) {
    list.push(`${y}-${y + 1}`);
  }
  return list;
}

/** যেকোনো বাংলা/ইংরেজি তারিখকে প্রমিত YYYY-MM-DD ফরম্যাটে রূপান্তর */
export function normalizeIsoDate(rawDate: unknown): string {
  const normalized = toEnDigits(String(rawDate ?? ""))
    .replace(/–/g, "-")
    .trim();
  if (!normalized) return "";

  let year = 0;
  let month = 0;
  let day = 0;

  const isoMatch = normalized.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[\sT])/);
  if (isoMatch && isoMatch[1] && isoMatch[2] && isoMatch[3]) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    const dmyMatch = normalized.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:$|\s)/);
    if (dmyMatch && dmyMatch[1] && dmyMatch[2] && dmyMatch[3]) {
      day = Number(dmyMatch[1]);
      month = Number(dmyMatch[2]);
      year = Number(dmyMatch[3]);
    }
  }

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 2000 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return "";
  }

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return "";
  }

  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** YYYY-MM-DD কে লোকাল টাইমজোনের Date-এ রূপান্তর (UTC অফসেট শূন্য করে) */
export function isoDateToLocalDate(isoDate: unknown): Date | undefined {
  const iso = normalizeIsoDate(isoDate);
  if (!iso) return undefined;
  return new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
}

/** লোকাল Date কে YYYY-MM-DD স্ট্রিং-এ রূপান্তর (UTC অফসেট ছাড়াই) */
export function localDateToIsoDate(date: Date | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return "";
  return `${String(date.getFullYear()).padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** তারিখ থেকে বাংলাদেশের আয়বর্ষ / অর্থবছর (১ জুলাই – ৩০ জুন) নির্ণয় */
export function dateToIncomeYear(rawDate: unknown): string {
  const iso = normalizeIsoDate(rawDate);
  if (!iso) return "";
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  return month >= 7 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
}

/** কাস্টম তারিখ সীমার পাঠযোগ্য বাংলা লেবেল */
export function formatDateRangeLabel(dateFrom?: string, dateTo?: string): string {
  const from = normalizeIsoDate(dateFrom);
  const to = normalizeIsoDate(dateTo);
  if (from && to) return `${toBnDigits(from)} থেকে ${toBnDigits(to)} পর্যন্ত`;
  if (from) return `${toBnDigits(from)} থেকে পরবর্তী`;
  if (to) return `${toBnDigits(to)} পর্যন্ত`;
  return "কাস্টম তারিখ (তারিখ নির্বাচন করুন)";
}

/** আয়বর্ষের পূর্ণ ও সংক্ষিপ্ত লেবেল */
export function formatIncomeYearShort(incomeYear: string): string {
  if (incomeYear === "custom") return "কাস্টম তারিখ";
  const match = String(incomeYear || "").match(/^(\d{4})-(\d{4})$/);
  if (!match || !match[1] || !match[2]) {
    return incomeYear === "unknown" ? "তারিখ অনির্ধারিত" : toBnDigits(incomeYear);
  }
  return `${toBnDigits(match[1])}-${toBnDigits(match[2])}`;
}

export function formatIncomeYearLabel(incomeYear: string): string {
  if (incomeYear === "all") return "সকল আয়বর্ষ";
  if (incomeYear === "custom") return "কাস্টম তারিখ";
  if (incomeYear === "unknown") return "তারিখ অনির্ধারিত ভাউচার";
  const match = String(incomeYear || "").match(/^(\d{4})-(\d{4})$/);
  if (!match || !match[1] || !match[2]) return toBnDigits(incomeYear);
  return `${toBnDigits(match[1])}-${toBnDigits(match[2])} অর্থবছর (১ জুলাই ${toBnDigits(match[1])} – ৩০ জুন ${toBnDigits(match[2])})`;
}

/** এ-চালান (achallan.gov.bd) ফর্মে বসানোর জন্য ইংরেজি অঙ্কের টাকা */
export function formatEnglishCopyAmount(amount: number, roundInteger = false): string {
  const safe = Number.isFinite(amount) && amount > 0 ? amount : 0;
  if (roundInteger) return String(Math.round(safe));
  const rounded = Math.round((safe + Number.EPSILON) * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

/** এ-চালান ফর্মের মন্তব্য / বিবরণ ঘরে পেস্ট করার জন্য সংক্ষিপ্ত বিবরণ */
export function buildChallanRemarkText(params: {
  categoryLabel: string;
  examName?: string | undefined;
  voucherId?: string | undefined;
  deptName?: string | undefined;
}): string {
  const parts: string[] = [];
  if (params.examName?.trim()) parts.push(params.examName.trim());
  if (params.categoryLabel.trim()) parts.push(params.categoryLabel.trim());
  if (params.deptName?.trim()) parts.push(params.deptName.trim());
  const base = parts.join(" — ");
  const idSuffix = params.voucherId?.trim() ? ` [${params.voucherId.trim()}]` : "";
  const combined = `${base}${idSuffix}`.trim();
  return combined.slice(0, 220);
}

export interface ParsedChallanEntry {
  year: string;
  serial: string;
  fullCode: string;
  date?: string;
}

/** পেস্ট করা চালান স্লিপ/টেক্সট থেকে অর্থবছর, সিরিয়াল, ফুল কোড ও তারিখ বের করা */
export function parseChallanEntryText(
  rawText: string,
  fallbackYear: string,
  allowBareSerial = false,
): ParsedChallanEntry | null {
  const ascii = toEnDigits(String(rawText ?? ""))
    .replace(/–/g, "-")
    .trim();
  if (!ascii) return null;

  let detectedYear = fallbackYear || getDefaultChallanYear();
  let serial = "";

  const codeMatch = ascii.match(/(?:^|[^\d])(\d{4})\s*-\s*(\d{4,18})(?:$|[^\d])/);
  if (codeMatch && codeMatch[1] && codeMatch[2]) {
    const resolved = codeToYear(codeMatch[1]);
    if (resolved) {
      detectedYear = resolved;
      serial = codeMatch[2];
    }
  }

  if (!serial && allowBareSerial) {
    // তারিখের অংশ বাদ দিয়ে ৬–১৮ ডিজিটের চালান সিরিয়াল খোঁজা
    const withoutDates = ascii
      .replace(/\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, " ")
      .replace(/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{4}\b/g, " ");
    const bareMatch = withoutDates.match(/\b(\d{6,18})\b/);
    if (bareMatch && bareMatch[1]) {
      serial = bareMatch[1];
    }
  }

  if (!serial) return null;

  const dateMatch =
    ascii.match(/\b(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})\b/) ??
    ascii.match(/\b(\d{1,2}[-/.]\d{1,2}[-/.]\d{4})\b/);
  const parsedDate = dateMatch && dateMatch[1] ? normalizeIsoDate(dateMatch[1]) : "";
  const fullCode = makeFullChallanNumber(detectedYear, serial);

  return {
    year: detectedYear,
    serial,
    fullCode,
    ...(parsedDate ? { date: parsedDate } : {}),
  };
}
