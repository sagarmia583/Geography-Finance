import { toBnDigits, toEnDigits } from "./bengali-money.ts";
import {
  codeToYear,
  dateToIncomeYear,
  makeFullChallanNumber,
  normalizeIsoDate,
} from "./challan-utils.ts";
import { computeVoucherHonorariumBreakdown, nonNegativeNumber } from "./voucher-finance.ts";
import type { VoucherEntry } from "./voucher-list.ts";

export type YearBasis = "voucher" | "challan";
export type ChallanStatus = "paid" | "missing" | "exempt";
export type SectionKey = "admin" | "qs" | "duty" | "percent";

export interface IncomeReportLine {
  id: string;
  voucherId: string;
  voucherSlug: string;
  voucherTypeName: string;
  examTitle: string;
  voucherDate: string;
  filterDate: string;
  incomeYear: string;
  sectionKey: SectionKey;
  sectionLabel: string;
  personKey: string;
  name: string;
  designation: string;
  isInstitutional: boolean;
  grossAmount: number;
  taxAmount: number;
  stampAmount: number;
  netAmount: number;
  challanNo: string;
  challanDate: string;
  challanStatus: ChallanStatus;
  voucherTax10Total: number;
}

export interface PersonChallanDetail {
  code: string;
  date: string;
  voucherCount: number;
  taxAmount: number;
}

export interface PersonIncomeSummary {
  personKey: string;
  displayName: string;
  designations: string[];
  isInstitutional: boolean;
  voucherCount: number;
  entryCount: number;
  totalGross: number;
  totalTax: number;
  totalStamp: number;
  totalNet: number;
  challanNumbers: string[];
  challanDetails: PersonChallanDetail[];
  missingChallanVoucherIds: string[];
  lines: IncomeReportLine[];
}

export interface PersonOption {
  personKey: string;
  displayName: string;
  designations: string[];
  isInstitutional: boolean;
}

export interface IncomeYearReportOptions {
  incomeYear?: string;
  dateFrom?: string;
  dateTo?: string;
  yearBasis?: YearBasis;
  voucherType?: string;
  personKey?: string;
  searchQuery?: string;
  onlyWithTax?: boolean;
  excludeInstitutional?: boolean;
}

export interface IncomeYearReportResult {
  incomeYear: string;
  dateFrom: string;
  dateTo: string;
  invalidDateRange: boolean;
  yearBasis: YearBasis;
  availableIncomeYears: string[];
  voucherTypes: string[];
  personOptions: PersonOption[];
  people: PersonIncomeSummary[];
  lines: IncomeReportLine[];
  totals: {
    peopleCount: number;
    voucherCount: number;
    entryCount: number;
    totalGross: number;
    totalTax: number;
    totalStamp: number;
    totalNet: number;
    uniqueChallanNumbers: string[];
    missingChallanVoucherIds: string[];
  };
  scannedVoucherCount: number;
  matchedVoucherCount: number;
  skippedMalformedVouchers: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function normalizeBengaliText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFC")
    .replace(/য়/g, "য়")
    .replace(/ড়/g, "ড়")
    .replace(/ঢ়/g, "ঢ়")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizePersonKey(name: string, designation: string): string {
  const cleanName = normalizeBengaliText(name);
  if (cleanName) return cleanName;
  const cleanDesig = normalizeBengaliText(designation);
  return cleanDesig || "অনির্ধারিত";
}

function isInstitutionalRecipient(personKey: string): boolean {
  return personKey === "অফিস" || personKey === "শিক্ষক পরিষদ";
}

function parseFullState(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (isRecord(raw)) return raw;
  if (typeof raw !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function extractTax10Challan(
  state: Record<string, unknown>,
  entry: VoucherEntry,
  fallbackIncomeYear: string,
): { challanNo: string; challanDate: string; challanYear: string; hasEnteredChallan: boolean } {
  const challans = isRecord(state["challans"]) ? state["challans"] : null;
  const tax10 = challans && isRecord(challans["tax10"]) ? challans["tax10"] : null;

  const explicitFullCode = tax10 ? text(tax10["fullCode"]) : "";
  const explicitSerial = tax10 ? text(tax10["serial"]) : "";
  const explicitYear = tax10 ? text(tax10["year"]) : "";
  const challanDate = tax10 ? text(tax10["date"]) : "";
  const rowLevelCode = text(entry.tax10Challan);

  let challanNo = explicitFullCode;
  if (!challanNo && explicitSerial) {
    challanNo = makeFullChallanNumber(explicitYear || fallbackIncomeYear, explicitSerial);
  }
  if (!challanNo && rowLevelCode) {
    challanNo = rowLevelCode;
  }

  return {
    challanNo: toEnDigits(challanNo).replace(/–/g, "-").trim(),
    challanDate,
    challanYear: explicitYear,
    hasEnteredChallan: Boolean(challanNo || explicitSerial),
  };
}

export function resolveVoucherIncomeYear(params: {
  voucherDate: string;
  challanDate: string;
  challanNo: string;
  challanYear: string;
  hasEnteredChallan: boolean;
  timestamp: string;
  basis: YearBasis;
}): string {
  const fromVoucherDate = dateToIncomeYear(params.voucherDate);
  const fromChallanDate = dateToIncomeYear(params.challanDate);
  const codePrefix = params.challanNo.slice(0, 4);
  const fromChallanCode = /^\d{4}$/.test(codePrefix) ? codeToYear(codePrefix) : "";
  const validExplicitChallanYear =
    params.hasEnteredChallan && /^\d{4}-\d{4}$/.test(params.challanYear) ? params.challanYear : "";
  const fromTimestamp = dateToIncomeYear(params.timestamp);

  if (params.basis === "challan") {
    return (
      fromChallanDate ||
      fromChallanCode ||
      validExplicitChallanYear ||
      fromVoucherDate ||
      fromTimestamp ||
      "unknown"
    );
  }

  return (
    fromVoucherDate ||
    fromChallanDate ||
    fromChallanCode ||
    validExplicitChallanYear ||
    fromTimestamp ||
    "unknown"
  );
}

const SECTION_LABELS: Record<SectionKey, string> = {
  admin: "প্রশাসন ও কমিটি",
  qs: "প্রশ্ন ও উত্তরপত্র",
  duty: "কক্ষ প্রত্যবেক্ষক ও পিয়ন",
  percent: "পদবীভিত্তিক বন্টন",
};

function parseVoucherLines(
  entry: VoucherEntry,
  basis: YearBasis,
): {
  lines: IncomeReportLine[];
  incomeYear: string;
  voucherTypeName: string;
  malformed: boolean;
} {
  const state = parseFullState(entry.fullState);
  if (!state) {
    return {
      lines: [],
      incomeYear: dateToIncomeYear(entry.date || entry.timestamp) || "unknown",
      voucherTypeName: entry.configName || "",
      malformed: true,
    };
  }

  const breakdown = computeVoucherHonorariumBreakdown(state, entry.configName || entry.voucherId);
  const voucherDate = text(state["date"]) || text(entry.date);
  const dateGuessYear = dateToIncomeYear(voucherDate);
  const { challanNo, challanDate, challanYear, hasEnteredChallan } = extractTax10Challan(
    state,
    entry,
    dateGuessYear,
  );
  const incomeYear = resolveVoucherIncomeYear({
    voucherDate,
    challanDate,
    challanNo,
    challanYear,
    hasEnteredChallan,
    timestamp: entry.timestamp,
    basis,
  });

  const voucherTypeName = text(entry.configName) || breakdown.typeName;
  const examTitle = text(entry.examName) || text(state["examName"]) || voucherTypeName;
  const filterDate =
    basis === "challan"
      ? normalizeIsoDate(challanDate) ||
        normalizeIsoDate(voucherDate) ||
        normalizeIsoDate(entry.timestamp)
      : normalizeIsoDate(voucherDate) ||
        normalizeIsoDate(challanDate) ||
        normalizeIsoDate(entry.timestamp);

  const lines: IncomeReportLine[] = [];
  const pushSection = (sectionKey: SectionKey, rows: typeof breakdown.adminRows) => {
    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx]!;
      const grossAmount = roundMoney(nonNegativeNumber(row.amount));
      const taxAmount = roundMoney(nonNegativeNumber(row.tax));
      const stampAmount = roundMoney(nonNegativeNumber(row.stamp));
      const netAmount = roundMoney(nonNegativeNumber(row.net));
      if (grossAmount <= 0 && taxAmount <= 0) continue;

      const cleanName = normalizeBengaliText(row.name);
      const cleanDesig = normalizeBengaliText(row.designation);
      const personKey = normalizePersonKey(cleanName, cleanDesig);
      const isInstitutional = isInstitutionalRecipient(personKey);
      const challanStatus: ChallanStatus =
        taxAmount <= 0 ? "exempt" : challanNo ? "paid" : "missing";

      lines.push({
        id: `${entry.voucherId}::${sectionKey}::${idx}::${row.id || personKey}`,
        voucherId: entry.voucherId,
        voucherSlug: breakdown.slug,
        voucherTypeName,
        examTitle,
        voucherDate,
        filterDate,
        incomeYear,
        sectionKey,
        sectionLabel: SECTION_LABELS[sectionKey],
        personKey,
        name: cleanName || cleanDesig || personKey,
        designation: cleanName ? cleanDesig : "",
        isInstitutional,
        grossAmount,
        taxAmount,
        stampAmount,
        netAmount,
        challanNo,
        challanDate,
        challanStatus,
        voucherTax10Total: roundMoney(breakdown.tax10to20Total),
      });
    }
  };

  pushSection("admin", breakdown.adminRows);
  pushSection("qs", breakdown.qsRows);
  pushSection("duty", breakdown.dutyRows);
  pushSection("percent", breakdown.percentRows);

  return { lines, incomeYear, voucherTypeName, malformed: false };
}

function compareIncomeYearsDesc(left: string, right: string): number {
  if (left === "unknown") return 1;
  if (right === "unknown") return -1;
  return right.localeCompare(left);
}

export function buildIncomeYearReport(
  vouchers: readonly VoucherEntry[],
  options: IncomeYearReportOptions = {},
): IncomeYearReportResult {
  const yearBasis: YearBasis = options.yearBasis === "challan" ? "challan" : "voucher";
  const selectedYear = options.incomeYear || "all";
  const dateFrom = normalizeIsoDate(options.dateFrom);
  const dateTo = normalizeIsoDate(options.dateTo);
  const invalidDateRange = Boolean(dateFrom && dateTo && dateFrom > dateTo);
  const selectedType = options.voucherType || "all";
  const selectedPerson = options.personKey || "all";
  const onlyWithTax = Boolean(options.onlyWithTax);
  const excludeInstitutional = Boolean(options.excludeInstitutional);
  const rawQuery = normalizeBengaliText(options.searchQuery || "").toLowerCase();
  const queryBn = toBnDigits(rawQuery);
  const queryEn = toEnDigits(rawQuery);

  const yearSet = new Set<string>();
  const typeSet = new Set<string>();
  const allParsedLines: IncomeReportLine[] = [];
  let skippedMalformedVouchers = 0;

  for (const voucher of vouchers) {
    const parsed = parseVoucherLines(voucher, yearBasis);
    if (parsed.malformed) {
      skippedMalformedVouchers++;
      continue;
    }
    if (parsed.voucherTypeName) typeSet.add(parsed.voucherTypeName);
    if (parsed.lines.length > 0) {
      yearSet.add(parsed.incomeYear);
      allParsedLines.push(...parsed.lines);
    }
  }

  const availableIncomeYears = Array.from(yearSet).sort(compareIncomeYearsDesc);
  const voucherTypes = Array.from(typeSet).sort((a, b) => a.localeCompare(b, "bn"));

  // ১. আয়বর্ষ / কাস্টম তারিখ সীমা ও ভাউচারের ধরন দিয়ে ফিল্টার
  const yearAndTypeLines = allParsedLines.filter((line) => {
    if (invalidDateRange) return false;
    if (selectedYear !== "all" && selectedYear !== "custom" && line.incomeYear !== selectedYear) {
      return false;
    }
    if (dateFrom || dateTo) {
      if (!line.filterDate) return false;
      if (dateFrom && line.filterDate < dateFrom) return false;
      if (dateTo && line.filterDate > dateTo) return false;
    }
    if (selectedType !== "all" && line.voucherTypeName !== selectedType) return false;
    if (excludeInstitutional && line.isInstitutional) return false;
    if (onlyWithTax && line.taxAmount <= 0) return false;
    return true;
  });

  // ব্যক্তি তালিকা (নির্বাচিত আয়বর্ষ/ফিল্টারের মধ্যে থাকা সব ব্যক্তি)
  const optionMap = new Map<string, PersonOption>();
  for (const line of yearAndTypeLines) {
    const existing = optionMap.get(line.personKey);
    if (!existing) {
      optionMap.set(line.personKey, {
        personKey: line.personKey,
        displayName: line.name,
        designations: line.designation ? [line.designation] : [],
        isInstitutional: line.isInstitutional,
      });
    } else if (line.designation && !existing.designations.includes(line.designation)) {
      existing.designations.push(line.designation);
    }
  }
  const personOptions = Array.from(optionMap.values()).sort((a, b) => {
    if (a.isInstitutional !== b.isInstitutional) return a.isInstitutional ? 1 : -1;
    return a.displayName.localeCompare(b.displayName, "bn");
  });

  // ২. নির্দিষ্ট ব্যক্তি এবং সার্চ দিয়ে চূড়ান্ত লাইন ফিল্টার
  const filteredLines = yearAndTypeLines
    .filter((line) => {
      if (selectedPerson !== "all" && line.personKey !== selectedPerson) return false;
      if (rawQuery) {
        const haystacks = [
          line.name,
          line.designation,
          line.examTitle,
          line.voucherId,
          line.challanNo,
          line.sectionLabel,
        ];
        const matches = haystacks.some((item) => {
          const low = item.toLowerCase();
          return (
            low.includes(rawQuery) || low.includes(queryEn) || toBnDigits(low).includes(queryBn)
          );
        });
        if (!matches) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const dateCmp = (a.voucherDate || "").localeCompare(b.voucherDate || "");
      if (dateCmp !== 0) return dateCmp;
      const idCmp = a.voucherId.localeCompare(b.voucherId);
      if (idCmp !== 0) return idCmp;
      return a.sectionLabel.localeCompare(b.sectionLabel, "bn");
    });

  // ৩. ব্যক্তিভিত্তিক সামারি একত্রীকরণ
  const personMap = new Map<
    string,
    PersonIncomeSummary & {
      voucherIds: Set<string>;
      challanMap: Map<
        string,
        { code: string; date: string; voucherIds: Set<string>; taxAmount: number }
      >;
      missingSet: Set<string>;
    }
  >();

  for (const line of filteredLines) {
    let bucket = personMap.get(line.personKey);
    if (!bucket) {
      bucket = {
        personKey: line.personKey,
        displayName: line.name,
        designations: [],
        isInstitutional: line.isInstitutional,
        voucherCount: 0,
        entryCount: 0,
        totalGross: 0,
        totalTax: 0,
        totalStamp: 0,
        totalNet: 0,
        challanNumbers: [],
        challanDetails: [],
        missingChallanVoucherIds: [],
        lines: [],
        voucherIds: new Set<string>(),
        challanMap: new Map(),
        missingSet: new Set<string>(),
      };
      personMap.set(line.personKey, bucket);
    }

    if (line.designation && !bucket.designations.includes(line.designation)) {
      bucket.designations.push(line.designation);
    }
    bucket.voucherIds.add(line.voucherId);
    bucket.entryCount++;
    bucket.totalGross = roundMoney(bucket.totalGross + line.grossAmount);
    bucket.totalTax = roundMoney(bucket.totalTax + line.taxAmount);
    bucket.totalStamp = roundMoney(bucket.totalStamp + line.stampAmount);
    bucket.totalNet = roundMoney(bucket.totalNet + line.netAmount);
    bucket.lines.push(line);

    if (line.challanNo) {
      let cInfo = bucket.challanMap.get(line.challanNo);
      if (!cInfo) {
        cInfo = {
          code: line.challanNo,
          date: line.challanDate,
          voucherIds: new Set<string>(),
          taxAmount: 0,
        };
        bucket.challanMap.set(line.challanNo, cInfo);
      }
      if (!cInfo.date && line.challanDate) cInfo.date = line.challanDate;
      cInfo.voucherIds.add(line.voucherId);
      cInfo.taxAmount = roundMoney(cInfo.taxAmount + line.taxAmount);
    } else if (line.taxAmount > 0) {
      bucket.missingSet.add(line.voucherId);
    }
  }

  const people: PersonIncomeSummary[] = Array.from(personMap.values())
    .map((bucket) => ({
      personKey: bucket.personKey,
      displayName: bucket.displayName,
      designations: bucket.designations,
      isInstitutional: bucket.isInstitutional,
      voucherCount: bucket.voucherIds.size,
      entryCount: bucket.entryCount,
      totalGross: bucket.totalGross,
      totalTax: bucket.totalTax,
      totalStamp: bucket.totalStamp,
      totalNet: bucket.totalNet,
      challanNumbers: Array.from(bucket.challanMap.keys()),
      challanDetails: Array.from(bucket.challanMap.values()).map((c) => ({
        code: c.code,
        date: c.date,
        voucherCount: c.voucherIds.size,
        taxAmount: c.taxAmount,
      })),
      missingChallanVoucherIds: Array.from(bucket.missingSet),
      lines: bucket.lines,
    }))
    .sort((a, b) => {
      if (a.isInstitutional !== b.isInstitutional) return a.isInstitutional ? 1 : -1;
      if (b.totalGross !== a.totalGross) return b.totalGross - a.totalGross;
      return a.displayName.localeCompare(b.displayName, "bn");
    });

  const matchedVoucherSet = new Set<string>();
  const uniqueChallanSet = new Set<string>();
  const missingChallanVoucherSet = new Set<string>();
  let totalGross = 0;
  let totalTax = 0;
  let totalStamp = 0;
  let totalNet = 0;

  for (const line of filteredLines) {
    matchedVoucherSet.add(line.voucherId);
    totalGross = roundMoney(totalGross + line.grossAmount);
    totalTax = roundMoney(totalTax + line.taxAmount);
    totalStamp = roundMoney(totalStamp + line.stampAmount);
    totalNet = roundMoney(totalNet + line.netAmount);
    if (line.challanNo) uniqueChallanSet.add(line.challanNo);
    else if (line.taxAmount > 0) missingChallanVoucherSet.add(line.voucherId);
  }

  return {
    incomeYear: selectedYear,
    dateFrom,
    dateTo,
    invalidDateRange,
    yearBasis,
    availableIncomeYears,
    voucherTypes,
    personOptions,
    people,
    lines: filteredLines,
    totals: {
      peopleCount: people.length,
      voucherCount: matchedVoucherSet.size,
      entryCount: filteredLines.length,
      totalGross,
      totalTax,
      totalStamp,
      totalNet,
      uniqueChallanNumbers: Array.from(uniqueChallanSet),
      missingChallanVoucherIds: Array.from(missingChallanVoucherSet),
    },
    scannedVoucherCount: vouchers.length,
    matchedVoucherCount: matchedVoucherSet.size,
    skippedMalformedVouchers,
  };
}

/** Excel/CSV ফর্মুলা ইনজেকশন প্রতিরোধী নিরাপদ সেল ফরম্যাটার */
export function safeCsvCell(value: unknown): string {
  const raw = String(value ?? "");
  const trimmedLeading = raw.replace(/^[\s]+/, "");
  const neutralized = /^[=+\-@\t\r]/.test(trimmedLeading) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function toCsvLines(rows: string[][]): string {
  return "\uFEFF" + rows.map((row) => row.map(safeCsvCell).join(",")).join("\r\n");
}

export function buildSummaryReportCsv(
  people: readonly PersonIncomeSummary[],
  incomeYear: string,
): string {
  const header = [
    "ক্র. নং",
    "আয়বর্ষ",
    "নাম",
    "পদবীসমূহ",
    "ভাউচার সংখ্যা",
    "মোট বণ্টন (টাকা)",
    "উৎসে কর / ইনকাম ট্যাক্স (টাকা)",
    "স্ট্যাম্প (টাকা)",
    "নীট প্রাপ্তি (টাকা)",
    "চালান নম্বরসমূহ",
    "চালান অসম্পূর্ণ ভাউচার",
  ];

  const rows: string[][] = [header];
  let totalGross = 0;
  let totalTax = 0;
  let totalStamp = 0;
  let totalNet = 0;

  people.forEach((p, idx) => {
    totalGross = roundMoney(totalGross + p.totalGross);
    totalTax = roundMoney(totalTax + p.totalTax);
    totalStamp = roundMoney(totalStamp + p.totalStamp);
    totalNet = roundMoney(totalNet + p.totalNet);

    rows.push([
      String(idx + 1),
      incomeYear === "all" ? "সকল আয়বর্ষ" : incomeYear,
      p.displayName,
      p.designations.join("; "),
      String(p.voucherCount),
      p.totalGross.toFixed(2),
      p.totalTax.toFixed(2),
      p.totalStamp.toFixed(2),
      p.totalNet.toFixed(2),
      p.challanDetails.map((c) => (c.date ? `${c.code} (${c.date})` : c.code)).join("; "),
      p.missingChallanVoucherIds.join("; "),
    ]);
  });

  if (people.length > 0) {
    rows.push([
      "",
      "",
      "সর্বমোট",
      "",
      "",
      totalGross.toFixed(2),
      totalTax.toFixed(2),
      totalStamp.toFixed(2),
      totalNet.toFixed(2),
      "",
      "",
    ]);
  }

  return toCsvLines(rows);
}

export function buildDetailedChallanCsv(
  lines: readonly IncomeReportLine[],
  incomeYear: string,
): string {
  const header = [
    "ক্র. নং",
    "আয়বর্ষ",
    "ভাউচার তারিখ",
    "ভাউচার আইডি",
    "ভাউচারের ধরন",
    "পরীক্ষা / বিবরণ",
    "খাত / ভূমিকা",
    "প্রাপকের নাম",
    "পদবী",
    "মোট বণ্টন (টাকা)",
    "উৎসে কর / ইনকাম ট্যাক্স (টাকা)",
    "স্ট্যাম্প (টাকা)",
    "নীট প্রাপ্তি (টাকা)",
    "ই-চালান নম্বর",
    "চালানের তারিখ",
    "চালান অবস্থা",
  ];

  const rows: string[][] = [header];
  let totalGross = 0;
  let totalTax = 0;
  let totalStamp = 0;
  let totalNet = 0;

  lines.forEach((line, idx) => {
    totalGross = roundMoney(totalGross + line.grossAmount);
    totalTax = roundMoney(totalTax + line.taxAmount);
    totalStamp = roundMoney(totalStamp + line.stampAmount);
    totalNet = roundMoney(totalNet + line.netAmount);

    const statusText =
      line.challanStatus === "paid"
        ? "চালান সংযুক্ত"
        : line.challanStatus === "missing"
          ? "চালান এন্ট্রি বাকি"
          : "করমুক্ত";

    rows.push([
      String(idx + 1),
      line.incomeYear === "unknown"
        ? incomeYear === "all"
          ? "তারিখ অনির্ধারিত"
          : incomeYear
        : line.incomeYear,
      line.voucherDate,
      line.voucherId,
      line.voucherTypeName,
      line.examTitle,
      line.sectionLabel,
      line.name,
      line.designation,
      line.grossAmount.toFixed(2),
      line.taxAmount.toFixed(2),
      line.stampAmount.toFixed(2),
      line.netAmount.toFixed(2),
      line.challanNo,
      line.challanDate,
      statusText,
    ]);
  });

  if (lines.length > 0) {
    rows.push([
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "সর্বমোট",
      "",
      totalGross.toFixed(2),
      totalTax.toFixed(2),
      totalStamp.toFixed(2),
      totalNet.toFixed(2),
      "",
      "",
      "",
    ]);
  }

  return toCsvLines(rows);
}
