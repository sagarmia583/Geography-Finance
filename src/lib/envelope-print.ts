import { toBnDigits, toEnDigits } from "./bengali-money.ts";
import { normalizeBengaliText, normalizePersonKey } from "./income-report.ts";
import { computeVoucherHonorariumBreakdown, detectVoucherSlug } from "./voucher-finance.ts";
import type { VoucherEntry } from "./voucher-list.ts";

export const ENVELOPE_WIDTH_IN = 9.5;
export const ENVELOPE_HEIGHT_IN = 4.12;
export const ENVELOPE_SHEET_HEIGHT_IN = 4.1;

export interface EnvelopeFeeRow {
  id: string;
  label: string;
  amount: string;
}

export interface EnvelopeOrgInfo {
  dept?: string | undefined;
  college?: string | undefined;
}

export interface EnvelopeData {
  id: string;
  leftLines: string[];
  recipientLines: string[];
  feeRows: EnvelopeFeeRow[];
  showFeeTable: boolean;
}

export interface EnvelopeRecipientOption {
  id: string;
  label: string;
  recipientLines: string[];
  defaultAmount?: number | undefined;
}

const SLUG_FEE_LABEL_MAP: Record<string, string> = {
  nirbachoni: "নির্বাচনী",
  incourse: "ইনকোর্স",
  bebaharik: "ব্যবহারিক",
  practical: "ব্যবহারিক",
  mowkhik: "মৌখিক",
  viva: "মৌখিক",
  "term-paper": "টার্ম পেপার",
  "babosthapona-fee": "ব্যবস্থাপনা ফী",
  "bhorti-babosthapona-fee": "ভর্তি ব্যবস্থাপনা ফী",
  "registration-babosthapona-fee": "রেজিষ্ট্রেশন ফী",
  "kendro-fee": "কেন্দ্র ফী",
  "shikkha-sofor": "শিক্ষা সফর",
  abedon: "সেমিনার ব্যয়",
};

export function defaultEnvelopeFeeLabel(slug?: string): string {
  const key = (slug ?? "").trim().toLowerCase();
  return SLUG_FEE_LABEL_MAP[key] ?? "নির্বাচনী";
}

export interface VoucherEnvelopeRowLike {
  name?: string | undefined;
  designation?: string | undefined;
  net?: number | undefined;
  amount?: number | undefined;
}

/**
 * Aggregates teacher/staff payout rows (by name + designation) into selectable envelope recipients.
 */
export function buildRecipientOptionsFromVoucherRows(
  rows: readonly VoucherEnvelopeRowLike[],
  orgInfo?: EnvelopeOrgInfo,
): EnvelopeRecipientOption[] {
  const grouped = new Map<string, { name: string; designation: string; totalNet: number }>();

  for (const row of rows) {
    const name = (row.name ?? "").trim();
    const designation = (row.designation ?? "").trim();
    if (!name && !designation) continue;
    const netValue =
      typeof row.net === "number" && Number.isFinite(row.net)
        ? row.net
        : typeof row.amount === "number" && Number.isFinite(row.amount)
          ? row.amount
          : 0;
    const key = `${name}::${designation}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.totalNet += netValue;
    } else {
      grouped.set(key, { name, designation, totalNet: netValue });
    }
  }

  const collegeLine = formatRecipientCollegeLine(orgInfo?.college);
  const options: EnvelopeRecipientOption[] = [];
  let idx = 0;

  for (const entry of grouped.values()) {
    idx += 1;
    const roundedNet = Math.round(entry.totalNet * 100) / 100;
    const titleParts = [entry.name, entry.designation].filter(Boolean);
    const label = `${titleParts.join(" — ")} (${formatEnvelopeAmount(roundedNet)})`;
    const recipientLines = [
      entry.name || entry.designation,
      ...(entry.name && entry.designation ? [entry.designation] : []),
      ...(collegeLine ? [collegeLine] : []),
    ];
    options.push({
      id: `recip-${idx}`,
      label,
      recipientLines,
      defaultAmount: roundedNet,
    });
  }

  return options;
}

let envelopeCounter = 0;

export function nextEnvelopeUid(prefix = "env"): string {
  envelopeCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${envelopeCounter.toString(36)}`;
}

export function formatRecipientCollegeLine(college?: string): string {
  const raw = (college ?? "").trim();
  if (!raw) return "";
  if (/[।.!?]$/u.test(raw)) return raw;
  return /[,،]/u.test(raw) ? `${raw}।` : raw;
}

/**
 * Splits a college string like "কুমুদিনী সরকারি কলেজ, টাঙ্গাইল" into separate envelope lines
 * with trailing dari ("।") on the final location segment when multiple segments exist.
 */
export function splitCollegeLines(college?: string): string[] {
  const raw = (college ?? "").trim();
  if (!raw) return [];
  const parts = raw
    .split(/\s*[,،]\s*/u)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length <= 1) return parts;
  const lastIndex = parts.length - 1;
  const last = parts[lastIndex] ?? "";
  if (last && !/[।.!?]$/u.test(last)) {
    parts[lastIndex] = `${last}।`;
  }
  return parts;
}

export function parseEnvelopeLines(text: string): string[] {
  return text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function linesToTextarea(lines: readonly string[]): string {
  return lines.join("\n");
}

const BN_DIGIT_MAP: Record<string, string> = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9",
};

/**
 * Parses either English or Bengali numeric input strings into a finite number.
 */
export function parseEnvelopeAmount(raw: string | number): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : 0;
  }
  const normalized = raw
    .replace(/[০-৯]/gu, (ch) => BN_DIGIT_MAP[ch] ?? ch)
    .replace(/,/g, "")
    .replace(/\/-|৳|টাকা|\s+/gu, "")
    .trim();
  if (!normalized) return 0;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Formats an amount cleanly for Bengali envelope tables (e.g. 737 -> "৭৩৭/-", 1538 -> "১,৫৩৮/-").
 * Avoids ".00" decimals on whole integer amounts while keeping 2 decimals when fractional.
 */
export function formatEnvelopeAmount(raw: string | number): string {
  const num = parseEnvelopeAmount(raw);
  const roundedTwo = Math.round(num * 100) / 100;
  const isWhole = Math.abs(roundedTwo - Math.round(roundedTwo)) < 1e-6;
  const formattedEn = isWhole
    ? Math.round(roundedTwo).toLocaleString("en-IN")
    : roundedTwo.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
  return `${toBnDigits(formattedEn)}/-`;
}

export function calculateEnvelopeTotal(rows: readonly EnvelopeFeeRow[]): number {
  let total = 0;
  for (const row of rows) {
    total += parseEnvelopeAmount(row.amount);
  }
  return Math.round(total * 100) / 100;
}

export interface BuildDefaultEnvelopeOptions {
  id?: string | undefined;
  examName?: string | undefined;
  orgInfo?: EnvelopeOrgInfo | undefined;
  recipientLines?: string[] | undefined;
  feeRows?: EnvelopeFeeRow[] | undefined;
  showFeeTable?: boolean | undefined;
}

export function buildDefaultEnvelope(options?: BuildDefaultEnvelopeOptions): EnvelopeData {
  const examLine =
    (options?.examName ?? "").trim() || "অনার্স ২য় বর্ষ (২০২৩-২৪) নির্বাচনী/ইনকোর্স পরীক্ষা-২০২৫";

  const hasOrgInfo = options?.orgInfo !== undefined;
  const deptLine = hasOrgInfo ? (options?.orgInfo?.dept ?? "").trim() : "ভূগোল ও পরিবেশ বিভাগ";
  const collegeLines = hasOrgInfo
    ? splitCollegeLines(options?.orgInfo?.college)
    : ["কুমুদিনী সরকারি কলেজ", "টাঙ্গাইল।"];

  const leftLines = [examLine, ...(deptLine ? [deptLine] : []), ...collegeLines];

  const recipientLines =
    options?.recipientLines && options.recipientLines.length > 0
      ? [...options.recipientLines]
      : ["উদ্ভিদবিদ্যা বিভাগ", "কুমুদিনী সরকারি কলেজ, টাঙ্গাইল।"];

  const feeRows: EnvelopeFeeRow[] =
    options?.feeRows && options.feeRows.length > 0
      ? options.feeRows.map((row) => ({ ...row }))
      : [
          {
            id: nextEnvelopeUid("row"),
            label: "নির্বাচনী",
            amount: "737",
          },
          {
            id: nextEnvelopeUid("row"),
            label: "ইনকোর্স",
            amount: "801",
          },
        ];

  return {
    id: options?.id ?? nextEnvelopeUid("env"),
    leftLines,
    recipientLines,
    feeRows,
    showFeeTable: options?.showFeeTable ?? true,
  };
}

export function escapeEnvelopeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeBaseOrigin(origin?: string): string {
  const trimmed = (origin ?? "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    return parsed.origin;
  } catch {
    return "";
  }
}

export type EnvelopeLayoutStyle = "executive" | "classic";

export interface BuildEnvelopePrintHtmlOptions {
  baseOrigin?: string | undefined;
  layoutStyle?: EnvelopeLayoutStyle | undefined;
}

/**
 * Generates an isolated print document strictly locked to #10 Envelope Landscape (9.5in × 4.12in, margin 0).
 * Keeps global @page A4 rules from the main app CSS completely isolated.
 */
export function buildEnvelopePrintHtml(
  envelopes: readonly EnvelopeData[],
  options?: BuildEnvelopePrintHtmlOptions,
): string {
  const styleMode: EnvelopeLayoutStyle = options?.layoutStyle ?? "executive";
  const isExecutive = styleMode === "executive";
  const safeOrigin = sanitizeBaseOrigin(options?.baseOrigin);
  const fontFaceCss = safeOrigin
    ? `@font-face {
  font-family: "Kalpurush";
  src:
    url("${safeOrigin}/fonts/kalpurush.woff2") format("woff2"),
    url("${safeOrigin}/fonts/kalpurush.ttf") format("truetype");
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: "Kalpurush";
  src:
    url("${safeOrigin}/fonts/kalpurush.woff2") format("woff2"),
    url("${safeOrigin}/fonts/kalpurush.ttf") format("truetype");
  font-weight: 700;
  font-style: normal;
  font-display: swap;
}`
    : "";

  const list = envelopes.length > 0 ? envelopes : [buildDefaultEnvelope()];

  const sheetsHtml = list
    .map((env, index) => {
      const cleanLeft = env.leftLines.map((l) => l.trim()).filter(Boolean);
      const examLine = cleanLeft[0] ?? "";
      const deptLine = cleanLeft[1] ?? "";
      const orgRestLines = cleanLeft.slice(2);

      const leftHtml = isExecutive
        ? `${examLine ? `<div class="env-left-exam">${escapeEnvelopeHtml(examLine)}</div>` : ""}
           ${examLine && (deptLine || orgRestLines.length > 0) ? `<div class="env-left-rule"></div>` : ""}
           ${deptLine || orgRestLines.length > 0 ? `<div class="env-tag-left">প্রেরক:</div>` : ""}
           ${deptLine ? `<div class="env-left-dept">${escapeEnvelopeHtml(deptLine)}</div>` : ""}
           ${orgRestLines.map((line) => `<div class="env-left-sub">${escapeEnvelopeHtml(line)}</div>`).join("")}`
        : cleanLeft
            .map((line) => `<div class="env-line">${escapeEnvelopeHtml(line)}</div>`)
            .join("");

      const cleanRecip = env.recipientLines.map((l) => l.trim()).filter(Boolean);
      const recipName = cleanRecip[0] ?? "";
      const recipRest = cleanRecip.slice(1);

      const recipientHtml = isExecutive
        ? `${cleanRecip.length > 0 ? `<div class="env-tag-right">প্রাপক</div>` : ""}
           ${recipName ? `<div class="env-recip-name">${escapeEnvelopeHtml(recipName)}</div>` : ""}
           ${recipRest.map((line) => `<div class="env-recip-sub">${escapeEnvelopeHtml(line)}</div>`).join("")}`
        : cleanRecip
            .map((line) => `<div class="env-recip-line">${escapeEnvelopeHtml(line)}</div>`)
            .join("");

      const validRows = env.feeRows.filter(
        (r) => r.label.trim().length > 0 || parseEnvelopeAmount(r.amount) !== 0,
      );

      let tableHtml = "";
      if (env.showFeeTable && validRows.length > 0) {
        const rowsHtml = validRows
          .map(
            (row) => `<tr>
              <td class="col-label">${escapeEnvelopeHtml(row.label.trim() || "—")}</td>
              <td class="col-amt">${escapeEnvelopeHtml(formatEnvelopeAmount(row.amount))}</td>
            </tr>`,
          )
          .join("");
        const total = calculateEnvelopeTotal(validRows);
        tableHtml = `<table class="env-fee-table">
          <tbody>
            ${rowsHtml}
            <tr class="env-total-row">
              <td class="col-total-label">মোট</td>
              <td class="col-amt">${escapeEnvelopeHtml(formatEnvelopeAmount(total))}</td>
            </tr>
          </tbody>
        </table>`;
      }

      const isLast = index === list.length - 1;
      return `<section class="envelope-sheet style-${styleMode}${isLast ? " is-last" : ""}">
        <div class="env-content">
          <div class="env-left">${leftHtml}</div>
          <div class="env-right">
            <div class="env-recip">${recipientHtml}</div>
            ${tableHtml}
          </div>
        </div>
      </section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="bn">
<head>
<meta charset="utf-8" />
<title>খাম প্রিন্ট (#10 Envelope 4.12&quot; × 9.5&quot;)</title>
<style>
${fontFaceCss}
@page {
  size: ${ENVELOPE_WIDTH_IN}in ${ENVELOPE_HEIGHT_IN}in;
  margin: 0;
}
*, *::before, *::after {
  box-sizing: border-box;
}
html, body {
  margin: 0;
  padding: 0;
  background: #ffffff;
  color: #000000;
  font-family: "Kalpurush", "Noto Sans Bengali", "SolaimanLipi", "SutonnyOMJ", serif;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.envelope-sheet {
  width: ${ENVELOPE_WIDTH_IN}in;
  height: ${ENVELOPE_SHEET_HEIGHT_IN}in;
  overflow: hidden;
  padding: ${isExecutive ? "0.45in 0.78in" : "0.35in 0.85in"};
  display: flex;
  align-items: center;
  justify-content: center;
  background: #ffffff;
  page-break-after: always;
  break-after: page;
}
.envelope-sheet.is-last {
  page-break-after: auto;
  break-after: auto;
}
.env-content {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.45in;
}
.env-left {
  flex: 1 1 55%;
  text-align: left;
  color: #000000;
  word-break: break-word;
}
.env-left-exam {
  font-size: 13.5pt;
  font-weight: 700;
  line-height: 1.38;
  color: #000000;
}
.env-left-rule {
  width: 1.5in;
  border-top: 1.2pt solid #111111;
  margin: 5.5pt 0 6pt 0;
}
.env-tag-left {
  font-size: 9.5pt;
  font-weight: 700;
  color: #444444;
  line-height: 1.25;
  margin-bottom: 1.5pt;
}
.env-left-dept {
  font-size: 12.5pt;
  font-weight: 700;
  line-height: 1.42;
  color: #000000;
}
.env-left-sub {
  font-size: 11.5pt;
  line-height: 1.42;
  color: #111111;
}
.env-line {
  font-size: 13pt;
  line-height: 1.5;
  min-height: 1.35em;
}
.env-right {
  flex: 0 0 auto;
  min-width: 2.55in;
  max-width: 3.35in;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.env-recip {
  text-align: center;
  margin-bottom: ${isExecutive ? "0.13in" : "0.14in"};
  color: #000000;
}
.env-tag-right {
  display: inline-block;
  font-size: 9.5pt;
  font-weight: 700;
  color: #444444;
  border-bottom: 0.6pt solid #888888;
  padding: 0 8pt 1.5pt 8pt;
  margin-bottom: 4pt;
}
.env-recip-name {
  font-size: 13pt;
  font-weight: 700;
  line-height: 1.36;
  color: #000000;
}
.env-recip-sub {
  font-size: 11pt;
  line-height: 1.42;
  color: #111111;
}
.env-recip-line {
  font-size: 12.5pt;
  line-height: 1.45;
  min-height: 1.3em;
}
.env-fee-table {
  width: 100%;
  border-collapse: collapse;
  border: 1.5pt solid #000000;
  font-size: 11.5pt;
  color: #000000;
}
.env-fee-table td {
  border: 0.8pt solid #000000;
  padding: 3pt 8pt;
  line-height: 1.35;
}
.env-fee-table .col-label {
  text-align: left;
}
.env-fee-table .col-total-label {
  text-align: right;
  font-weight: 700;
}
.env-fee-table .col-amt {
  text-align: right;
  white-space: nowrap;
  width: 44%;
}
.env-fee-table tr.env-total-row td {
  font-weight: 700;
  font-size: 12pt;
  border-top: 1.5pt solid #000000;
  ${isExecutive ? "background: #f3f4f6;" : ""}
}
</style>
</head>
<body>
${sheetsHtml}
</body>
</html>`;
}

/* ---------------------------------------------------------------------------
 * সমন্বিত অটো-সাম খাম (একই শিক্ষাবর্ষ ও সেশনের নির্বাচনী + ইনকোর্স এক খামে)
 * ------------------------------------------------------------------------ */

export interface CombinedVoucherRecipient {
  personKey: string;
  name: string;
  designation: string;
  isInstitutional: boolean;
  netAmount: number;
}

export interface CombinedExamVoucherSummary {
  voucherId: string;
  slug: "nirbachoni" | "incourse";
  typeName: string;
  examTitle: string;
  classLevel: string;
  session: string;
  year: string;
  date: string;
  timestampMs: number;
  totalDistributedNet: number;
  hasDistribution: boolean;
  isUnsavedCurrent?: boolean | undefined;
  recipients: CombinedVoucherRecipient[];
}

export interface CombinedExamSessionGroup {
  groupKey: string;
  normClassLevel: string;
  normSession: string;
  normYear: string;
  classLevel: string;
  session: string;
  year: string;
  displayLabel: string;
  nirbachoniVouchers: CombinedExamVoucherSummary[];
  incourseVouchers: CombinedExamVoucherSummary[];
  hasBothTypes: boolean;
  latestTimestampMs: number;
}

export interface ActiveVoucherMergeInput {
  voucherId: string;
  slug: string;
  examName: string;
  classLevel: string;
  session: string;
  year: string;
  date?: string | undefined;
  rows: readonly VoucherEnvelopeRowLike[];
}

function normalizeMatchToken(value: unknown): string {
  return toEnDigits(normalizeBengaliText(value))
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function isInstitutionalName(personKey: string): boolean {
  return personKey === "অফিস" || personKey === "শিক্ষক পরিষদ";
}

function aggregateVoucherRecipients(rows: readonly VoucherEnvelopeRowLike[]): {
  recipients: CombinedVoucherRecipient[];
  totalDistributedNet: number;
} {
  const byPerson = new Map<string, CombinedVoucherRecipient>();
  let totalNet = 0;

  for (const row of rows) {
    const name = normalizeBengaliText(row.name);
    const designation = normalizeBengaliText(row.designation);
    if (!name && !designation) continue;
    const netRaw =
      typeof row.net === "number" && Number.isFinite(row.net)
        ? row.net
        : typeof row.amount === "number" && Number.isFinite(row.amount)
          ? row.amount
          : 0;
    const netAmount = Math.round(Math.max(0, netRaw) * 100) / 100;
    if (netAmount <= 0) continue;

    const personKey = normalizePersonKey(name, designation);
    totalNet += netAmount;
    const existing = byPerson.get(personKey);
    if (existing) {
      existing.netAmount = Math.round((existing.netAmount + netAmount) * 100) / 100;
      if (!existing.name && name) existing.name = name;
      if (!existing.designation && designation) existing.designation = designation;
    } else {
      byPerson.set(personKey, {
        personKey,
        name,
        designation,
        isInstitutional: isInstitutionalName(personKey),
        netAmount,
      });
    }
  }

  return {
    recipients: [...byPerson.values()],
    totalDistributedNet: Math.round(totalNet * 100) / 100,
  };
}

function parseEntryFullState(raw: string): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function makeExamSessionGroupKey(
  classLevel: unknown,
  session: unknown,
  year: unknown,
): string {
  const normClass = normalizeMatchToken(classLevel);
  const normSession = normalizeMatchToken(session);
  const normYear = normalizeMatchToken(year);
  return `${normClass}::${normSession}::${normYear}`;
}

/**
 * Builds grouped (classLevel + session + year) summaries of completed (distributed)
 * Nirbachoni & Incourse vouchers from Google Sheets (+ optional active open draft).
 */
export function extractCombinedExamGroups(
  entries: readonly VoucherEntry[],
  currentVoucher?: ActiveVoucherMergeInput,
): CombinedExamSessionGroup[] {
  const voucherSummaries: CombinedExamVoucherSummary[] = [];
  const seenIds = new Set<string>();

  if (
    currentVoucher &&
    (currentVoucher.slug === "nirbachoni" || currentVoucher.slug === "incourse")
  ) {
    const agg = aggregateVoucherRecipients(currentVoucher.rows);
    if (agg.totalDistributedNet > 0) {
      const cleanId = (currentVoucher.voucherId || "").trim().toUpperCase();
      if (cleanId) seenIds.add(cleanId);
      voucherSummaries.push({
        voucherId: currentVoucher.voucherId,
        slug: currentVoucher.slug,
        typeName: currentVoucher.slug === "nirbachoni" ? "নির্বাচনী পরীক্ষা" : "ইনকোর্স পরীক্ষা",
        examTitle: currentVoucher.examName,
        classLevel: normalizeBengaliText(currentVoucher.classLevel),
        session: normalizeBengaliText(currentVoucher.session),
        year: normalizeBengaliText(currentVoucher.year),
        date: currentVoucher.date ?? "",
        timestampMs: Date.now(),
        totalDistributedNet: agg.totalDistributedNet,
        hasDistribution: true,
        isUnsavedCurrent: true,
        recipients: agg.recipients,
      });
    }
  }

  for (const entry of entries) {
    const state = parseEntryFullState(entry.fullState);
    if (!state) continue;

    const rawSlugHint =
      typeof state["slug"] === "string" ? state["slug"] : entry.voucherId || entry.configName;
    const slug = detectVoucherSlug(rawSlugHint);
    if (slug !== "nirbachoni" && slug !== "incourse") continue;

    const cleanId = (entry.voucherId || "").trim().toUpperCase();
    if (cleanId && seenIds.has(cleanId)) continue;

    const breakdown = computeVoucherHonorariumBreakdown(state, slug);
    const allRows = [
      ...breakdown.adminRows,
      ...breakdown.qsRows,
      ...breakdown.dutyRows,
      ...breakdown.percentRows,
    ];
    const agg = aggregateVoucherRecipients(allRows);
    if (agg.totalDistributedNet <= 0) continue;

    if (cleanId) seenIds.add(cleanId);

    const classLevel = normalizeBengaliText(state["classLevel"]);
    const session = normalizeBengaliText(state["session"]);
    const year = normalizeBengaliText(state["year"]);
    const ts = Date.parse(entry.date || entry.timestamp || "") || 0;

    voucherSummaries.push({
      voucherId: entry.voucherId,
      slug,
      typeName: breakdown.typeName,
      examTitle: normalizeBengaliText(entry.examName || state["examName"]),
      classLevel,
      session,
      year,
      date: entry.date || "",
      timestampMs: ts,
      totalDistributedNet: agg.totalDistributedNet,
      hasDistribution: true,
      recipients: agg.recipients,
    });
  }

  const groupMap = new Map<string, CombinedExamSessionGroup>();

  for (const summary of voucherSummaries) {
    const normClassLevel = normalizeMatchToken(summary.classLevel);
    const normSession = normalizeMatchToken(summary.session);
    const normYear = normalizeMatchToken(summary.year);
    const groupKey = `${normClassLevel}::${normSession}::${normYear}`;

    let group = groupMap.get(groupKey);
    if (!group) {
      const displayClass = summary.classLevel || "অনির্ধারিত বর্ষ";
      const displaySession = summary.session ? ` (${toBnDigits(summary.session)})` : "";
      const displayYear = summary.year ? ` — ${toBnDigits(summary.year)}` : "";
      group = {
        groupKey,
        normClassLevel,
        normSession,
        normYear,
        classLevel: summary.classLevel,
        session: summary.session,
        year: summary.year,
        displayLabel: `${displayClass}${displaySession}${displayYear}`.trim(),
        nirbachoniVouchers: [],
        incourseVouchers: [],
        hasBothTypes: false,
        latestTimestampMs: summary.timestampMs,
      };
      groupMap.set(groupKey, group);
    } else if (summary.timestampMs > group.latestTimestampMs) {
      group.latestTimestampMs = summary.timestampMs;
    }

    if (summary.slug === "nirbachoni") {
      group.nirbachoniVouchers.push(summary);
    } else {
      group.incourseVouchers.push(summary);
    }
  }

  const groups = [...groupMap.values()];
  for (const g of groups) {
    g.nirbachoniVouchers.sort((a, b) => b.timestampMs - a.timestampMs);
    g.incourseVouchers.sort((a, b) => b.timestampMs - a.timestampMs);
    g.hasBothTypes = g.nirbachoniVouchers.length > 0 && g.incourseVouchers.length > 0;
  }

  groups.sort((a, b) => {
    if (a.hasBothTypes !== b.hasBothTypes) return a.hasBothTypes ? -1 : 1;
    if (b.latestTimestampMs !== a.latestTimestampMs) {
      return b.latestTimestampMs - a.latestTimestampMs;
    }
    return a.displayLabel.localeCompare(b.displayLabel);
  });

  return groups;
}

export function buildCombinedExamHeading(params: {
  classLevel?: string | undefined;
  session?: string | undefined;
  year?: string | undefined;
  includeNirbachoni: boolean;
  includeIncourse: boolean;
  fallbackTitle?: string | undefined;
}): string {
  const cls = normalizeBengaliText(params.classLevel);
  const sesRaw = normalizeBengaliText(params.session);
  const yrRaw = normalizeBengaliText(params.year);

  const ses = sesRaw ? `(${toBnDigits(sesRaw)})` : "";
  const yr = yrRaw ? `-${toBnDigits(yrRaw)}` : "";
  const examPart =
    params.includeNirbachoni && params.includeIncourse
      ? "নির্বাচনী/ইনকোর্স পরীক্ষা"
      : params.includeNirbachoni
        ? "নির্বাচনী পরীক্ষা"
        : params.includeIncourse
          ? "ইনকোর্স পরীক্ষা"
          : "পরীক্ষা";

  const combined = [cls, ses, `${examPart}${yr}`].filter(Boolean).join(" ").trim();
  return combined || (params.fallbackTitle ?? "").trim() || "নির্বাচনী/ইনকোর্স পরীক্ষা";
}

export interface BuildCombinedEnvelopesOptions {
  group: CombinedExamSessionGroup;
  nirbachoniVoucherId?: string | null | undefined;
  incourseVoucherId?: string | null | undefined;
  orgInfo?: EnvelopeOrgInfo | undefined;
  onlyBothTypes?: boolean | undefined;
  excludeInstitutional?: boolean | undefined;
  examHeadingOverride?: string | undefined;
}

export interface CombinedEnvelopesResult {
  heading: string;
  envelopes: EnvelopeData[];
  pairedRecipientCount: number;
  totalRecipientCount: number;
  grandTotalAmount: number;
}

/**
 * Merges selected Nirbachoni & Incourse voucher payouts per recipient into single envelopes,
 * with automatic per-envelope totals (e.g. নির্বাচনী ৭৩৭/- + ইনকোর্স ৮০১/- = মোট ১,৫৩৮/-).
 */
export function buildCombinedAutoSumEnvelopes(
  options: BuildCombinedEnvelopesOptions,
): CombinedEnvelopesResult {
  const nirb = options.nirbachoniVoucherId
    ? options.group.nirbachoniVouchers.find((v) => v.voucherId === options.nirbachoniVoucherId)
    : undefined;
  const inc = options.incourseVoucherId
    ? options.group.incourseVouchers.find((v) => v.voucherId === options.incourseVoucherId)
    : undefined;

  const merged = new Map<
    string,
    {
      personKey: string;
      name: string;
      designation: string;
      isInstitutional: boolean;
      nirbNet: number;
      incNet: number;
    }
  >();

  const addSource = (voucher: CombinedExamVoucherSummary | undefined, kind: "nirb" | "inc") => {
    if (!voucher) return;
    for (const r of voucher.recipients) {
      const existing = merged.get(r.personKey);
      if (existing) {
        if (kind === "nirb") {
          existing.nirbNet = Math.round((existing.nirbNet + r.netAmount) * 100) / 100;
        } else {
          existing.incNet = Math.round((existing.incNet + r.netAmount) * 100) / 100;
        }
        if (!existing.name && r.name) existing.name = r.name;
        if (!existing.designation && r.designation) {
          existing.designation = r.designation;
        }
      } else {
        merged.set(r.personKey, {
          personKey: r.personKey,
          name: r.name,
          designation: r.designation,
          isInstitutional: r.isInstitutional,
          nirbNet: kind === "nirb" ? r.netAmount : 0,
          incNet: kind === "inc" ? r.netAmount : 0,
        });
      }
    }
  };

  addSource(nirb, "nirb");
  addSource(inc, "inc");

  const heading =
    (options.examHeadingOverride ?? "").trim() ||
    buildCombinedExamHeading({
      classLevel: options.group.classLevel,
      session: options.group.session,
      year: options.group.year,
      includeNirbachoni: Boolean(nirb),
      includeIncourse: Boolean(inc),
      fallbackTitle: nirb?.examTitle || inc?.examTitle,
    });

  const collegeLine = formatRecipientCollegeLine(options.orgInfo?.college);
  const envelopes: EnvelopeData[] = [];
  let pairedRecipientCount = 0;
  let grandTotalAmount = 0;

  for (const person of merged.values()) {
    if (options.excludeInstitutional && person.isInstitutional) continue;
    const hasBoth = person.nirbNet > 0 && person.incNet > 0;
    if (hasBoth) pairedRecipientCount += 1;
    if (options.onlyBothTypes && !hasBoth) continue;

    const feeRows: EnvelopeFeeRow[] = [];
    if (person.nirbNet > 0) {
      feeRows.push({
        id: nextEnvelopeUid("row"),
        label: "নির্বাচনী",
        amount: String(person.nirbNet),
      });
    }
    if (person.incNet > 0) {
      feeRows.push({
        id: nextEnvelopeUid("row"),
        label: "ইনকোর্স",
        amount: String(person.incNet),
      });
    }
    if (feeRows.length === 0) continue;

    grandTotalAmount += person.nirbNet + person.incNet;

    const recipientLines = [
      person.name || person.designation,
      ...(person.name && person.designation ? [person.designation] : []),
      ...(collegeLine ? [collegeLine] : []),
    ];

    envelopes.push(
      buildDefaultEnvelope({
        examName: heading,
        orgInfo: options.orgInfo,
        recipientLines,
        feeRows,
        showFeeTable: true,
      }),
    );
  }

  return {
    heading,
    envelopes,
    pairedRecipientCount,
    totalRecipientCount: envelopes.length,
    grandTotalAmount: Math.round(grandTotalAmount * 100) / 100,
  };
}
