import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtom } from "jotai";
import { getVouchersFromServer } from "@/lib/sheets.functions";
import { getScriptUrl, getSheetId, orgInfoAtom } from "@/lib/config";
import { notifyFeedback } from "@/lib/feedback";
import { useOrgInfoSync } from "@/hooks/use-org-info";
import { OrgHeader } from "@/components/OrgHeader";
import { SessionGate } from "@/components/SessionGate";
import { openDraftChallan, openVerifyChallan } from "@/components/ChallanManager";
import { DatePickerInput } from "@/components/DatePickerInput";
import { bnWords, money, toBnDigits } from "@/lib/bengali-money";
import {
  formatDateRangeLabel,
  formatIncomeYearLabel,
  formatIncomeYearShort,
  getDefaultChallanYear,
} from "@/lib/challan-utils";
import {
  buildDetailedChallanCsv,
  buildIncomeYearReport,
  buildSummaryReportCsv,
  type IncomeReportLine,
  type PersonIncomeSummary,
  type YearBasis,
} from "@/lib/income-report";
import {
  parseSavedVouchersResponse,
  VoucherListRequests,
  type VoucherEntry,
} from "@/lib/voucher-list";

export const Route = createFileRoute("/reports")({
  head: () => ({
    meta: [
      { title: "আয়বর্ষভিত্তিক ব্যক্তিগত বণ্টন ও আয়কর প্রতিবেদন — ভূগোল ও পরিবেশ বিভাগ" },
      {
        name: "description",
        content:
          "আয়বর্ষ (অর্থবছর) অনুযায়ী শিক্ষক ও কর্মচারীভিত্তিক সম্মানী বণ্টন, উৎসে কর (Income Tax) এবং ই-চালান নম্বরসহ বিস্তারিত প্রতিবেদন ও প্রিন্ট।",
      },
    ],
  }),
  component: ReportsRoutePage,
});

function ReportsRoutePage() {
  return (
    <SessionGate>
      <IncomeYearReportWorkspace />
    </SessionGate>
  );
}

function triggerCsvDownload(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ChallanBadge({ line, compact = false }: { line: IncomeReportLine; compact?: boolean }) {
  if (line.challanStatus === "paid") {
    return (
      <div className="space-y-0.5">
        <div className="font-mono text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 break-all">
          {line.challanNo}
        </div>
        {line.challanDate ? (
          <div className="text-[10px] text-muted-foreground">
            তারিখ: {toBnDigits(line.challanDate)}
          </div>
        ) : null}
        {!compact ? (
          <div className="flex flex-wrap gap-1 pt-0.5 print:hidden">
            <button
              type="button"
              onClick={() => openVerifyChallan(line.challanNo)}
              className="rounded border border-emerald-600/30 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
              title="সরকারি ই-চালান পোর্টালে যাচাই করুন"
            >
              যাচাই ↗
            </button>
            <button
              type="button"
              onClick={() => openDraftChallan(line.challanNo)}
              className="rounded border border-border bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground hover:bg-secondary/80"
              title="ড্রাফট চালান দেখুন / প্রিন্ট"
            >
              স্লিপ
            </button>
          </div>
        ) : null}
      </div>
    );
  }
  if (line.challanStatus === "missing") {
    return (
      <span className="inline-block rounded border border-amber-500/40 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 print:border-foreground/40 print:bg-transparent print:text-foreground dark:bg-amber-950/40 dark:text-amber-300">
        চালান এন্ট্রি বাকি
      </span>
    );
  }
  return <span className="text-[11px] text-muted-foreground">করমুক্ত (০%)</span>;
}

function IncomeYearReportWorkspace() {
  const [orgInfo] = useAtom(orgInfoAtom);
  useOrgInfoSync();

  const [vouchers, setVouchers] = useState<VoucherEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const listRequests = useRef(new VoucherListRequests());

  const [selectedYear, setSelectedYear] = useState<string>("auto");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [yearBasis, setYearBasis] = useState<YearBasis>("voucher");
  const [selectedType, setSelectedType] = useState<string>("all");
  const [selectedPerson, setSelectedPerson] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [onlyWithTax, setOnlyWithTax] = useState<boolean>(false);
  const [excludeInstitutional, setExcludeInstitutional] = useState<boolean>(false);
  const [summaryMode, setSummaryMode] = useState<"people" | "lines">("people");

  const fetchVouchers = useCallback(async (isManual = false) => {
    const version = listRequests.current.begin();
    setLoading(true);
    setLoadError(null);
    if (isManual) {
      notifyFeedback.loading("সার্ভার থেকে সংরক্ষিত ভাউচার লোড হচ্ছে...", "report-fetch");
    }
    try {
      const sheetId = getSheetId();
      const scriptUrl = getScriptUrl();
      if (!sheetId || !scriptUrl) {
        throw new Error("গুগল শীট অথবা সার্ভার কনফিগারেশন পাওয়া যায়নি।");
      }
      const response = await getVouchersFromServer({
        scriptUrl,
        payload: { action: "getVouchers", id: sheetId },
      });
      const entries = parseSavedVouchersResponse(response.text);
      if (!listRequests.current.isCurrent(version)) return;
      setVouchers(entries);
      if (isManual) {
        notifyFeedback.success(
          "রিপোর্টের ডাটা হালনাগাদ হয়েছে",
          `মোট ${toBnDigits(entries.length)}টি সংরক্ষিত ভাউচার বিশ্লেষণ করা হয়েছে।`,
          "report-fetch",
        );
      }
    } catch (error: unknown) {
      if (!listRequests.current.isCurrent(version)) return;
      const message = error instanceof Error ? error.message : "সার্ভার থেকে ডাটা লোড করা যায়নি।";
      setLoadError(message);
      if (isManual) {
        notifyFeedback.error("রিপোর্ট লোড ব্যর্থ হয়েছে", message, "report-fetch");
      }
    } finally {
      if (listRequests.current.isCurrent(version)) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchVouchers(false);
    const requests = listRequests.current;
    return () => requests.invalidate();
  }, [fetchVouchers]);

  // প্রথমে সকল উপলব্ধ আয়বর্ষ বের করা
  const discoveryReport = useMemo(
    () => buildIncomeYearReport(vouchers, { incomeYear: "all", yearBasis }),
    [vouchers, yearBasis],
  );

  const defaultFiscalYear = useMemo(() => {
    const current = getDefaultChallanYear();
    if (discoveryReport.availableIncomeYears.includes(current)) return current;
    const firstValid = discoveryReport.availableIncomeYears.find((y) => y !== "unknown");
    return firstValid || discoveryReport.availableIncomeYears[0] || "all";
  }, [discoveryReport.availableIncomeYears]);

  const effectiveYear =
    dateFrom || dateTo ? "custom" : selectedYear === "auto" ? defaultFiscalYear : selectedYear;

  const report = useMemo(
    () =>
      buildIncomeYearReport(vouchers, {
        incomeYear: effectiveYear,
        dateFrom: effectiveYear === "custom" ? dateFrom : "",
        dateTo: effectiveYear === "custom" ? dateTo : "",
        yearBasis,
        voucherType: selectedType,
        personKey: selectedPerson,
        searchQuery,
        onlyWithTax,
        excludeInstitutional,
      }),
    [
      vouchers,
      effectiveYear,
      dateFrom,
      dateTo,
      yearBasis,
      selectedType,
      selectedPerson,
      searchQuery,
      onlyWithTax,
      excludeInstitutional,
    ],
  );

  // নির্বাচিত ব্যক্তি বর্তমান ফিল্টারে না থাকলে রিসেট করা
  const activePersonSummary: PersonIncomeSummary | null = useMemo(() => {
    if (selectedPerson === "all") return null;
    return report.people.find((p) => p.personKey === selectedPerson) ?? null;
  }, [selectedPerson, report.people]);

  const handleSelectPerson = (personKey: string) => {
    setSelectedPerson(personKey);
    if (personKey !== "all") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const periodHeaderLabel =
    effectiveYear === "custom"
      ? formatDateRangeLabel(dateFrom, dateTo)
      : formatIncomeYearLabel(effectiveYear);
  const periodShortLabel =
    effectiveYear === "custom"
      ? formatDateRangeLabel(dateFrom, dateTo)
      : formatIncomeYearShort(effectiveYear);
  const periodFileTag =
    effectiveYear === "custom"
      ? `custom-${dateFrom || "start"}-to-${dateTo || "end"}`
      : effectiveYear === "all"
        ? "all-years"
        : effectiveYear;

  const resetFilters = () => {
    setSelectedYear("auto");
    setDateFrom("");
    setDateTo("");
    setYearBasis("voucher");
    setSelectedType("all");
    setSelectedPerson("all");
    setSearchQuery("");
    setOnlyWithTax(false);
    setExcludeInstitutional(false);
  };

  const handleDownloadSummaryCsv = () => {
    const csv = buildSummaryReportCsv(report.people, periodShortLabel);
    triggerCsvDownload(`income-tax-summary-${periodFileTag}.csv`, csv);
    notifyFeedback.success("CSV ডাউনলোড শুরু হয়েছে", "ব্যক্তিভিত্তিক সারসংক্ষেপ CSV তৈরি হয়েছে।");
  };

  const handleDownloadDetailedCsv = () => {
    const csv = buildDetailedChallanCsv(report.lines, periodShortLabel);
    const personTag = activePersonSummary
      ? `-${activePersonSummary.displayName.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 30)}`
      : "";
    triggerCsvDownload(`income-tax-challan-detailed-${periodFileTag}${personTag}.csv`, csv);
    notifyFeedback.success(
      "CSV ডাউনলোড শুরু হয়েছে",
      "চালান নম্বরসহ বিস্তারিত হিসাব CSV তৈরি হয়েছে।",
    );
  };

  return (
    <main className="min-h-screen bg-muted/40 print:bg-white">
      {/* স্ক্রিন টুলবার (প্রিন্টে লুকানো) */}
      <div className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/"
              className="rounded-md border border-border bg-secondary px-3 py-1.5 text-xs font-semibold text-secondary-foreground hover:bg-secondary/80"
            >
              ← ড্যাশবোর্ড
            </Link>
            <div>
              <h1 className="text-base font-bold text-foreground sm:text-lg">
                আয়বর্ষভিত্তিক ব্যক্তিগত বণ্টন ও আয়কর প্রতিবেদন
              </h1>
              <p className="text-[11px] text-muted-foreground">
                কার কত টাকা বণ্টন হয়েছে, কত টাকা উৎসে কর (Income Tax) কাটা হয়েছে এবং ট্রেজারি
                ই-চালান নম্বরসহ পূর্ণাঙ্গ হিসাব
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchVouchers(true)}
              disabled={loading}
              className="button rounded-md border border-border bg-secondary px-3 py-1.5 text-xs font-semibold text-secondary-foreground hover:bg-secondary/80"
            >
              {loading ? "লোড হচ্ছে..." : "🔄 রিফ্রেশ"}
            </button>
            <button
              type="button"
              onClick={handleDownloadSummaryCsv}
              disabled={report.people.length === 0}
              className="button rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-secondary"
              title="ব্যক্তিভিত্তিক সারসংক্ষেপ Excel/CSV ডাউনলোড"
            >
              📥 সারসংক্ষেপ CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadDetailedCsv}
              disabled={report.lines.length === 0}
              className="button rounded-md border border-emerald-600/30 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
              title="ভাউচার ও চালান নম্বরসহ বিস্তারিত Excel/CSV ডাউনলোড"
            >
              📥 চালানসহ বিস্তারিত CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={report.lines.length === 0}
              className="btn-primary text-xs font-semibold"
            >
              🖨️ প্রিন্ট / PDF
            </button>
          </div>
        </div>
      </div>

      {/* ফিল্টার ও কন্ট্রোল প্যানেল (প্রিন্টে লুকানো) */}
      <div className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 print:hidden">
        {loadError ? (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
          >
            ভাউচার ডাটা লোড হয়নি: {loadError}
          </div>
        ) : null}

        <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                আয়বর্ষ / অর্থবছর (জুলাই–জুন)
              </label>
              <select
                className="input h-9 cursor-pointer bg-background text-xs"
                value={effectiveYear}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedYear(val);
                  if (val !== "custom") {
                    setDateFrom("");
                    setDateTo("");
                  }
                }}
              >
                <option value="all">
                  সকল আয়বর্ষ ({toBnDigits(discoveryReport.availableIncomeYears.length)}টি)
                </option>
                <option value="custom">কাস্টম তারিখ (তারিখ থেকে – পর্যন্ত)</option>
                {discoveryReport.availableIncomeYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {formatIncomeYearShort(yr)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                ব্যক্তি / শিক্ষক ও কর্মচারী
              </label>
              <select
                className="input h-9 cursor-pointer bg-background text-xs"
                value={selectedPerson}
                onChange={(e) => setSelectedPerson(e.target.value)}
              >
                <option value="all">
                  সকল ব্যক্তি ({toBnDigits(report.personOptions.length)} জন)
                </option>
                {report.personOptions.map((p) => (
                  <option key={p.personKey} value={p.personKey}>
                    {p.displayName}
                    {p.designations.length > 0 ? ` — ${p.designations[0]}` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                ভাউচারের ধরন
              </label>
              <select
                className="input h-9 cursor-pointer bg-background text-xs"
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
              >
                <option value="all">সকল ধরন</option>
                {report.voucherTypes.map((typeName) => (
                  <option key={typeName} value={typeName}>
                    {typeName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                আয়বর্ষ গণনার ভিত্তি
              </label>
              <select
                className="input h-9 cursor-pointer bg-background text-xs"
                value={yearBasis}
                onChange={(e) => setYearBasis(e.target.value === "challan" ? "challan" : "voucher")}
              >
                <option value="voucher">ভাউচারের তারিখ অনুযায়ী</option>
                <option value="challan">ই-চালানের তারিখ/কোড অনুযায়ী</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                নাম, চালান বা ভাউচার খুঁজুন
              </label>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="যেমন: সাঈম বা 2526-..."
                className="input h-9 text-xs"
              />
            </div>
          </div>

          {/* কাস্টম তারিখ ফিল্টার (শুরুর ও শেষ তারিখ — ক্লিক করলে ক্যালেন্ডার + টাইপ সাপোর্ট) */}
          <div className="mt-3 flex flex-wrap items-start gap-3 border-t border-border/60 pt-3">
            <div>
              <label
                htmlFor="report-date-from"
                className="mb-1 block text-xs font-semibold text-foreground"
              >
                কাস্টম শুরুর তারিখ (থেকে)
              </label>
              <DatePickerInput
                id="report-date-from"
                value={dateFrom}
                onChange={(val) => {
                  setDateFrom(val);
                  if (val || dateTo) setSelectedYear("custom");
                }}
              />
            </div>
            <div>
              <label
                htmlFor="report-date-to"
                className="mb-1 block text-xs font-semibold text-foreground"
              >
                কাস্টম শেষ তারিখ (পর্যন্ত)
              </label>
              <DatePickerInput
                id="report-date-to"
                value={dateTo}
                onChange={(val) => {
                  setDateTo(val);
                  if (dateFrom || val) setSelectedYear("custom");
                }}
              />
            </div>
            {dateFrom || dateTo ? (
              <button
                type="button"
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                  if (selectedYear === "custom") setSelectedYear("auto");
                }}
                className="mt-5 h-9 rounded border border-border bg-secondary px-2.5 text-xs font-medium text-secondary-foreground hover:bg-secondary/80"
              >
                তারিখ ক্লিয়ার
              </button>
            ) : (
              <p className="pt-6 text-[11px] text-muted-foreground">
                তারিখের ঘরে ক্লিক করে ক্যালেন্ডার থেকে বেছে নিন অথবা সরাসরি টাইপ করুন (যেমন:{" "}
                <span className="font-mono">01/09/2026</span> বা{" "}
                <span className="font-mono">2026-09-01</span>)।
              </p>
            )}
            {report.invalidDateRange ? (
              <p role="alert" className="pt-6 text-xs font-semibold text-destructive">
                শুরুর তারিখ শেষ তারিখের চেয়ে পরে হতে পারবে না।
              </p>
            ) : null}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex cursor-pointer items-center gap-1.5 font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={onlyWithTax}
                  onChange={(e) => setOnlyWithTax(e.target.checked)}
                  className="h-3.5 w-3.5 accent-primary"
                />
                <span>শুধু উৎসে কর (Income Tax) কাটা হয়েছে এমন এন্ট্রি</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={excludeInstitutional}
                  onChange={(e) => setExcludeInstitutional(e.target.checked)}
                  className="h-3.5 w-3.5 accent-primary"
                />
                <span>অফিস / প্রাতিষ্ঠানিক খাত বাদ দিন</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedPerson === "all" ? (
                <div className="inline-flex rounded-md border border-border bg-secondary/50 p-0.5">
                  <button
                    type="button"
                    onClick={() => setSummaryMode("people")}
                    className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
                      summaryMode === "people"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    ব্যক্তিভিত্তিক সারসংক্ষেপ
                  </button>
                  <button
                    type="button"
                    onClick={() => setSummaryMode("lines")}
                    className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
                      summaryMode === "lines"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    চালানসহ সব এন্ট্রি ({toBnDigits(report.lines.length)})
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setSelectedPerson("all")}
                  className="rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary hover:bg-primary/20"
                >
                  ← সকল ব্যক্তির সারসংক্ষেপে ফিরুন
                </button>
              )}

              <button
                type="button"
                onClick={resetFilters}
                className="rounded px-2 py-1 text-xs font-medium text-destructive hover:bg-destructive/10"
              >
                ✕ রিসেট
              </button>
            </div>
          </div>
        </section>

        {/* সারসংক্ষেপ মেট্রিক কার্ড */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-lg border border-border bg-card p-3.5 shadow-2xs">
            <div className="text-[11px] font-medium text-muted-foreground">ব্যক্তি ও ভাউচার</div>
            <div className="mt-1 text-lg font-bold text-foreground">
              {toBnDigits(report.totals.peopleCount)} জন
            </div>
            <div className="text-[11px] text-muted-foreground">
              {toBnDigits(report.totals.voucherCount)}টি ভাউচার •{" "}
              {toBnDigits(report.totals.entryCount)}টি খাত
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-3.5 shadow-2xs">
            <div className="text-[11px] font-medium text-muted-foreground">মোট বণ্টন (Gross)</div>
            <div className="mt-1 text-lg font-bold text-foreground num">
              ৳{money(report.totals.totalGross)}
            </div>
          </div>

          <div className="rounded-lg border border-emerald-500/30 bg-emerald-50/60 p-3.5 shadow-2xs dark:bg-emerald-950/20">
            <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
              মোট উৎসে কর (Income Tax)
            </div>
            <div className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-400 num">
              ৳{money(report.totals.totalTax)}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-3.5 shadow-2xs">
            <div className="text-[11px] font-medium text-muted-foreground">
              নীট পরিশোধ (স্ট্যাম্প বাদে)
            </div>
            <div className="mt-1 text-lg font-bold text-foreground num">
              ৳{money(report.totals.totalNet)}
            </div>
            <div className="text-[11px] text-muted-foreground">
              স্ট্যাম্প: ৳{money(report.totals.totalStamp)}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-3.5 shadow-2xs">
            <div className="text-[11px] font-medium text-muted-foreground">ট্রেজারি ই-চালান</div>
            <div className="mt-1 text-lg font-bold text-primary">
              {toBnDigits(report.totals.uniqueChallanNumbers.length)}টি চালান
            </div>
            {report.totals.missingChallanVoucherIds.length > 0 ? (
              <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                {toBnDigits(report.totals.missingChallanVoucherIds.length)}টি ভাউচারে চালান বাকি
              </div>
            ) : (
              <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                সব করের চালান যুক্ত আছে
              </div>
            )}
          </div>
        </div>

        {report.totals.missingChallanVoucherIds.length > 0 ? (
          <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <strong>লক্ষ্যণীয়:</strong> {toBnDigits(report.totals.missingChallanVoucherIds.length)}
            টি ভাউচারে উৎসে কর কাটা হয়েছে কিন্তু <strong>
              ১০-২০% সম্মানী কর ই-চালান নম্বর
            </strong>{" "}
            এখনো সংরক্ষণ করা হয়নি:{" "}
            <span className="font-mono font-semibold">
              {report.totals.missingChallanVoucherIds.join(", ")}
            </span>
          </div>
        ) : null}
      </div>

      {/* প্রিন্ট-রেডি A4 প্রতিবেদন */}
      <div className="mx-auto max-w-[210mm] px-2 py-6 sm:px-0 print:max-w-none print:p-0">
        <section className="print-page relative mx-auto flex w-full max-w-[210mm] min-h-[277mm] flex-col bg-card px-[10mm] pt-[10mm] pb-[10mm] text-card-foreground shadow-[0_1px_0_0_var(--border),0_12px_32px_-20px_oklch(0_0_0/0.4)] print:max-w-none print:shadow-none print:px-0 print:pt-[4mm] print:pb-0">
          <header className="pb-1 text-center">
            <OrgHeader orgInfo={orgInfo} variant="print" />
            <div className="mt-2.5 w-full space-y-[2px]" aria-hidden="true">
              <div className="w-full border-b-[2.5px] border-foreground print:border-black" />
              <div className="w-full border-b-[1px] border-foreground print:border-black" />
            </div>
          </header>

          <div className="mt-3 text-center">
            <h2 className="inline-block border-b border-foreground px-4 pb-0.5 text-base font-bold sm:text-lg">
              {activePersonSummary
                ? "আয়বর্ষভিত্তিক ব্যক্তিগত সম্মানী বণ্টন ও উৎসে কর (Income Tax) প্রতিবেদন"
                : "আয়বর্ষভিত্তিক সম্মানী বণ্টন, উৎসে কর (Income Tax) ও চালান প্রতিবেদন"}
            </h2>
            <p className="mt-1 text-sm font-medium text-muted-foreground print:text-foreground">
              {effectiveYear === "custom" ? "সময়সীমা: " : "আয়বর্ষ: "}
              {periodHeaderLabel}
              {effectiveYear === "custom" && yearBasis === "challan"
                ? " (ই-চালানের তারিখ অনুযায়ী)"
                : ""}
              {selectedType !== "all" ? ` • ধরন: ${selectedType}` : ""}
            </p>
          </div>

          {activePersonSummary ? (
            <div className="mt-3 rounded-lg border border-foreground/40 bg-secondary/30 p-3 text-xs sm:text-sm print:border-black print:bg-transparent">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <span className="font-semibold text-muted-foreground print:text-foreground">
                    নাম:{" "}
                  </span>
                  <span className="text-base font-bold text-foreground">
                    {activePersonSummary.displayName}
                  </span>
                </div>
                {activePersonSummary.designations.length > 0 ? (
                  <div>
                    <span className="font-semibold text-muted-foreground print:text-foreground">
                      পদবী:{" "}
                    </span>
                    <span className="font-medium">
                      {activePersonSummary.designations.join(", ")}
                    </span>
                  </div>
                ) : null}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 border-t border-foreground/20 pt-2 text-xs sm:grid-cols-4">
                <div>
                  মোট বণ্টন:{" "}
                  <strong className="num">৳{money(activePersonSummary.totalGross)}</strong>
                </div>
                <div>
                  উৎসে কর (Tax):{" "}
                  <strong className="num">৳{money(activePersonSummary.totalTax)}</strong>
                </div>
                <div>
                  স্ট্যাম্প:{" "}
                  <strong className="num">৳{money(activePersonSummary.totalStamp)}</strong>
                </div>
                <div>
                  নীট প্রাপ্তি:{" "}
                  <strong className="num">৳{money(activePersonSummary.totalNet)}</strong>
                </div>
              </div>
            </div>
          ) : null}

          <div className="mt-3.5 flex-1 text-sm">
            {loading && vouchers.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                সার্ভার থেকে সংরক্ষিত ভাউচারগুলো বিশ্লেষণ করা হচ্ছে...
              </div>
            ) : report.lines.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
                নির্বাচিত আয়বর্ষ বা ফিল্টারে কোনো বণ্টন বা আয়কর রেকর্ড পাওয়া যায়নি।
              </div>
            ) : activePersonSummary || summaryMode === "lines" ? (
              <>
                <div className="w-full overflow-x-auto print:overflow-visible">
                  <table className="voucher-table voucher-table-compact">
                    <thead>
                      <tr>
                        <th className="w-9 px-1 text-center">ক্র. নং</th>
                        <th className="px-1.5 text-center">তারিখ ও ভাউচার</th>
                        <th className="px-1.5 text-center">পরীক্ষা ও খাত</th>
                        {!activePersonSummary ? (
                          <th className="px-1.5 text-center">নাম ও পদবী</th>
                        ) : null}
                        <th className="px-1 text-center">মোট বণ্টন</th>
                        <th className="px-1 text-center">উৎসে কর</th>
                        <th className="px-1 text-center">স্ট্যাম্প</th>
                        <th className="px-1 text-center">নীট প্রাপ্তি</th>
                        <th className="min-w-[110px] px-1.5 text-center">ই-চালান নম্বর ও তারিখ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(activePersonSummary ? activePersonSummary.lines : report.lines).map(
                        (line, idx) => (
                          <tr key={line.id}>
                            <td className="text-center">{toBnDigits(idx + 1)}</td>
                            <td className="text-left leading-snug">
                              <div className="text-[11px] font-medium">
                                {line.voucherDate ? toBnDigits(line.voucherDate) : "তারিখ নেই"}
                              </div>
                              <Link
                                to="/voucher/$slug"
                                params={{ slug: line.voucherSlug }}
                                search={{ loadId: line.voucherId, classLevel: undefined }}
                                className="font-mono text-[10px] font-semibold text-primary hover:underline print:text-foreground print:no-underline"
                                title="ভাউচারটি খুলুন / চালান সম্পাদনা করুন"
                              >
                                {line.voucherId}
                              </Link>
                            </td>
                            <td className="text-left leading-snug">
                              <div className="font-medium text-foreground">{line.examTitle}</div>
                              <div className="text-[11px] text-muted-foreground print:text-foreground">
                                {line.sectionLabel}
                                {activePersonSummary && line.designation
                                  ? ` • ${line.designation}`
                                  : ""}
                              </div>
                            </td>
                            {!activePersonSummary ? (
                              <td className="text-left leading-snug">
                                <button
                                  type="button"
                                  onClick={() => handleSelectPerson(line.personKey)}
                                  className="text-left font-semibold text-foreground hover:text-primary hover:underline print:no-underline"
                                >
                                  {line.name}
                                </button>
                                {line.designation ? (
                                  <div className="text-[11px] text-muted-foreground print:text-foreground">
                                    {line.designation}
                                  </div>
                                ) : null}
                              </td>
                            ) : null}
                            <td className="num">{money(line.grossAmount)}</td>
                            <td className="num font-semibold">
                              {line.taxAmount > 0 ? money(line.taxAmount) : "—"}
                            </td>
                            <td className="num">
                              {line.stampAmount > 0 ? money(line.stampAmount) : "—"}
                            </td>
                            <td className="num font-semibold">{money(line.netAmount)}</td>
                            <td className="text-left leading-snug">
                              <ChallanBadge line={line} />
                            </td>
                          </tr>
                        ),
                      )}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td
                          colSpan={activePersonSummary ? 3 : 4}
                          className="pr-3 text-right font-bold"
                        >
                          মোট
                        </td>
                        <td className="num font-bold">
                          {money(
                            activePersonSummary
                              ? activePersonSummary.totalGross
                              : report.totals.totalGross,
                          )}
                        </td>
                        <td className="num font-bold">
                          {money(
                            activePersonSummary
                              ? activePersonSummary.totalTax
                              : report.totals.totalTax,
                          )}
                        </td>
                        <td className="num font-bold">
                          {money(
                            activePersonSummary
                              ? activePersonSummary.totalStamp
                              : report.totals.totalStamp,
                          )}
                        </td>
                        <td className="num font-bold">
                          {money(
                            activePersonSummary
                              ? activePersonSummary.totalNet
                              : report.totals.totalNet,
                          )}
                        </td>
                        <td className="text-left text-[11px] font-semibold">
                          {activePersonSummary
                            ? `${toBnDigits(activePersonSummary.challanNumbers.length)}টি চালান`
                            : `${toBnDigits(report.totals.uniqueChallanNumbers.length)}টি চালান`}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <div className="mt-2.5 space-y-1 text-xs sm:text-sm">
                  <p>
                    <b>কথায় (মোট বণ্টন):</b>{" "}
                    {bnWords(
                      activePersonSummary
                        ? activePersonSummary.totalGross
                        : report.totals.totalGross,
                    )}
                  </p>
                  <p>
                    <b>কথায় (মোট উৎসে কর / Income Tax):</b>{" "}
                    {bnWords(
                      activePersonSummary ? activePersonSummary.totalTax : report.totals.totalTax,
                    )}
                  </p>
                  {activePersonSummary && activePersonSummary.challanDetails.length > 0 ? (
                    <p className="text-xs">
                      <b>সংশ্লিষ্ট ই-চালান নম্বরসমূহ:</b>{" "}
                      <span className="font-mono">
                        {activePersonSummary.challanDetails
                          .map((c) => (c.date ? `${c.code} (${toBnDigits(c.date)})` : c.code))
                          .join(", ")}
                      </span>
                    </p>
                  ) : null}
                </div>
              </>
            ) : (
              /* সকল ব্যক্তির সারসংক্ষেপ টেবিল */
              <>
                <div className="w-full overflow-x-auto print:overflow-visible">
                  <table className="voucher-table voucher-table-compact">
                    <thead>
                      <tr>
                        <th className="w-9 px-1 text-center">ক্র. নং</th>
                        <th className="px-2 text-center">নাম ও পদবী</th>
                        <th className="w-14 px-1 text-center">ভাউচার</th>
                        <th className="px-1.5 text-center">মোট বণ্টন</th>
                        <th className="px-1.5 text-center">উৎসে কর</th>
                        <th className="px-1.5 text-center">স্ট্যাম্প</th>
                        <th className="px-1.5 text-center">নীট প্রাপ্তি</th>
                        <th className="min-w-[125px] px-1.5 text-center">ই-চালান নম্বরসমূহ</th>
                        <th className="w-24 px-1.5 text-center print:hidden">প্রতিবেদন</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.people.map((person, idx) => (
                        <tr key={person.personKey}>
                          <td className="text-center">{toBnDigits(idx + 1)}</td>
                          <td className="text-left leading-snug">
                            <div className="font-semibold text-foreground">
                              {person.displayName}
                            </div>
                            {person.designations.length > 0 ? (
                              <div className="text-[11px] text-muted-foreground print:text-foreground">
                                {person.designations.join(", ")}
                              </div>
                            ) : null}
                          </td>
                          <td className="text-center">
                            {toBnDigits(person.voucherCount)}টি
                            <div className="text-[10px] text-muted-foreground print:text-foreground">
                              ({toBnDigits(person.entryCount)} খাত)
                            </div>
                          </td>
                          <td className="num">{money(person.totalGross)}</td>
                          <td className="num font-semibold">
                            {person.totalTax > 0 ? money(person.totalTax) : "—"}
                          </td>
                          <td className="num">
                            {person.totalStamp > 0 ? money(person.totalStamp) : "—"}
                          </td>
                          <td className="num font-semibold">{money(person.totalNet)}</td>
                          <td className="text-left leading-snug">
                            {person.challanDetails.length > 0 ? (
                              <div className="space-y-0.5">
                                {person.challanDetails.map((c) => (
                                  <div
                                    key={c.code}
                                    className="font-mono text-[10px] font-semibold text-emerald-800 print:text-foreground dark:text-emerald-300"
                                  >
                                    {c.code}
                                    {c.date ? (
                                      <span className="ml-1 font-sans text-[9px] font-normal text-muted-foreground print:text-foreground">
                                        ({toBnDigits(c.date)})
                                      </span>
                                    ) : null}
                                  </div>
                                ))}
                              </div>
                            ) : null}
                            {person.missingChallanVoucherIds.length > 0 ? (
                              <div className="mt-0.5 text-[10px] font-semibold text-amber-700 print:text-foreground dark:text-amber-300">
                                বাকি: {person.missingChallanVoucherIds.join(", ")}
                              </div>
                            ) : null}
                            {person.challanDetails.length === 0 &&
                            person.missingChallanVoucherIds.length === 0 ? (
                              <span className="text-[11px] text-muted-foreground">করমুক্ত</span>
                            ) : null}
                          </td>
                          <td className="text-center print:hidden">
                            <button
                              type="button"
                              onClick={() => handleSelectPerson(person.personKey)}
                              className="rounded border border-primary/30 bg-primary/10 px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary hover:text-primary-foreground transition-colors"
                            >
                              বিস্তারিত →
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={2} className="pr-3 text-right font-bold">
                          সর্বমোট ({toBnDigits(report.totals.peopleCount)} জন)
                        </td>
                        <td className="text-center font-bold">
                          {toBnDigits(report.totals.voucherCount)}টি
                        </td>
                        <td className="num font-bold">{money(report.totals.totalGross)}</td>
                        <td className="num font-bold">{money(report.totals.totalTax)}</td>
                        <td className="num font-bold">{money(report.totals.totalStamp)}</td>
                        <td className="num font-bold">{money(report.totals.totalNet)}</td>
                        <td className="text-left text-[11px] font-semibold">
                          {toBnDigits(report.totals.uniqueChallanNumbers.length)}টি চালান
                        </td>
                        <td className="print:hidden" />
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <div className="mt-2.5 space-y-1 text-xs sm:text-sm">
                  <p>
                    <b>কথায় (মোট বণ্টন):</b> {bnWords(report.totals.totalGross)}
                  </p>
                  <p>
                    <b>কথায় (মোট উৎসে কর / Income Tax):</b> {bnWords(report.totals.totalTax)}
                  </p>
                </div>
              </>
            )}
          </div>

          <div className="mt-10 flex items-end justify-end text-center text-sm">
            <div className="w-60 text-center leading-snug">
              <div className="mb-2 w-full border-t-2 border-dotted border-foreground/80 print:border-black" />
              <p className="font-semibold">বিভাগীয় প্রধান</p>
              {orgInfo.dept ? <p>{orgInfo.dept}</p> : null}
              {orgInfo.college ? <p>{orgInfo.college}</p> : null}
            </div>
          </div>

          <footer className="mt-auto border-t border-border/80 pt-1.5 text-[10px] leading-tight text-muted-foreground">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {effectiveYear === "custom" ? "সময়সীমা: " : "আয়বর্ষ: "}
                {periodShortLabel}
              </span>
              <span>তৈরির তারিখ: {toBnDigits(new Date().toISOString().slice(0, 10))}</span>
            </div>
          </footer>
        </section>
      </div>
    </main>
  );
}
