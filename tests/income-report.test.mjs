import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import {
  buildAchallanConsoleComment,
  buildAchallanPayloadData,
  ceilChallanTaka,
  DEFAULT_ACHALLAN_PROFILE,
  formatChallanConsoleAmount,
  formatChallanRateSummary,
  generateAchallanConsoleScript,
  mergeAchallanProfile,
} from "../src/lib/challan-console.ts";
import { bnWords, money, toBnDigits, toEnDigits } from "../src/lib/bengali-money.ts";
import {
  buildChallanRemarkText,
  codeToYear,
  dateToIncomeYear,
  formatDateRangeLabel,
  formatEnglishCopyAmount,
  formatIncomeYearLabel,
  isoDateToLocalDate,
  localDateToIsoDate,
  makeFullChallanNumber,
  normalizeIsoDate,
  parseChallanEntryText,
} from "../src/lib/challan-utils.ts";
import {
  buildDetailedChallanCsv,
  buildIncomeYearReport,
  buildSummaryReportCsv,
  safeCsvCell,
} from "../src/lib/income-report.ts";
import {
  calculateVoucherTotals,
  computeVoucherHonorariumBreakdown,
  detectVoucherSlug,
  nonNegativeNumber,
  questionScriptAmount,
} from "../src/lib/voucher-finance.ts";
import { parseSavedVouchersResponse } from "../src/lib/voucher-list.ts";

function makeSavedVoucher({
  id,
  slug = "nirbachoni",
  configName = "নির্বাচনী পরীক্ষা",
  examName = "অনার্স ১ম বর্ষ নির্বাচনী পরীক্ষা-২০২৬",
  date = "2026-05-14",
  challans = undefined,
  extra = {},
  tax10Challan = "",
}) {
  const fullState = {
    id,
    slug,
    classLevel: "অনার্স ১ম বর্ষ",
    examName,
    date,
    studentCount: 100,
    perStudent: 500,
    earnings: [],
    expenses: [],
    questionRate: 400,
    scriptRate: 10,
    qs: [],
    admin: [],
    duty: [],
    percentRows: [],
    challans: challans ?? {
      vat: { year: "2025-2026", serial: "", fullCode: "" },
      tax5: { year: "2025-2026", serial: "", fullCode: "" },
      tax10: { year: "2025-2026", serial: "", fullCode: "" },
    },
    ...extra,
  };
  return {
    id,
    type: configName,
    examTitle: examName,
    date,
    income: 50000,
    expenses: 0,
    distributable: 50000,
    fullState: JSON.stringify(fullState),
    tax10Challan,
  };
}

test("dateToIncomeYear maps Bangladesh fiscal boundaries (July 1 – June 30) and Bengali digits", () => {
  assert.equal(dateToIncomeYear("2025-07-01"), "2025-2026");
  assert.equal(dateToIncomeYear("2026-06-30"), "2025-2026");
  assert.equal(dateToIncomeYear("2026-07-01"), "2026-2027");
  assert.equal(dateToIncomeYear("২০২৬-০৫-১৪"), "2025-2026");
  assert.equal(dateToIncomeYear("14/05/2026"), "2025-2026");
  assert.equal(dateToIncomeYear(""), "");
  assert.equal(codeToYear("2526"), "2025-2026");
  assert.equal(makeFullChallanNumber("2025-2026", "0013566489"), "2526-0013566489");
  assert.match(formatIncomeYearLabel("2025-2026"), /২০২৫-২০২৬ অর্থবছর/);
  assert.equal(toEnDigits("১২৩৪"), "1234");
  assert.equal(toBnDigits("1234"), "১২৩৪");
  assert.equal(money(1234.5), "১,২৩৪.৫০");
  assert.equal(bnWords(100), "একশত টাকা মাত্র।");
});

test("computeVoucherHonorariumBreakdown matches route computeVoucher across schemes", () => {
  const source = readFileSync(new URL("../src/routes/voucher.$slug.tsx", import.meta.url), "utf8");
  const parsed = ts.createSourceFile(
    "voucher.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const fn = (name) =>
    parsed.statements
      .find((statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === name)
      .getText(parsed);
  const sandbox = {
    exports: {},
    calculateVoucherTotals,
    nonNegativeNumber,
    questionScriptAmount,
    normalizeSlug: (s) => s,
    sum: (arr) => arr.reduce((a, b) => a + b, 0),
  };
  vm.runInNewContext(
    ts.transpileModule(
      `const TAX_RATE = 0.1; const STAMP_THRESHOLD = 400; const STAMP_AMOUNT = 10;\n${fn("settle")}\nconst settleAll = (rows) => rows.map(settle);\n${fn("computeVoucher")}`,
      { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
    ).outputText,
    sandbox,
  );
  const { computeVoucher } = sandbox.exports;

  const sampleState = {
    id: "TEST-2026-1001",
    studentCount: 100,
    perStudent: 500,
    earnings: [],
    expenses: [{ amount: 2000, taxRate: 0.05, vatRate: 0.1 }],
    questionRate: 400,
    scriptRate: 10,
    qs: [
      {
        id: "q1",
        name: "জনাব আবু রাসেল মোঃ সাঈম",
        designation: "সহযোগী অধ্যাপক",
        questions: 2,
        scripts: 50,
      },
    ],
    admin: [
      { id: "a1", name: "জনাব আবু রাসেল মোঃ সাঈম", designation: "বিভাগীয় প্রধান", percent: 50 },
      { id: "a2", name: "অফিস", designation: "অফিস", percent: 50 },
    ],
    duty: [
      { id: "d1", name: "জনাব মোঃ সোহেল রানা", designation: "প্রভাষক", role: "teacher", duties: 4 },
      { id: "d2", name: "জাহিদ", designation: "অফিস সহায়ক", role: "staff", duties: 2 },
    ],
    percentRows: [
      { id: "p1", name: "জনাব আবু রাসেল মোঃ সাঈম", designation: "সহযোগী অধ্যাপক", percent: 10 },
    ],
    councilName: "",
    councilDesignation: "শিক্ষক পরিষদ",
  };

  const pickSettled = (rows) =>
    JSON.parse(JSON.stringify(rows)).map(({ id, name, designation, amount, tax, stamp, net }) => ({
      id,
      name,
      designation,
      amount,
      tax,
      stamp,
      net,
    }));

  const activeStateFor = (slug) => ({
    ...sampleState,
    slug,
    admin: slug === "nirbachoni" ? sampleState.admin : [],
    qs: slug === "nirbachoni" || slug === "incourse" ? sampleState.qs : [],
    duty: slug === "nirbachoni" || slug === "incourse" ? sampleState.duty : [],
    percentRows: slug === "babosthapona-fee" ? sampleState.percentRows : [],
  });

  for (const slug of ["nirbachoni", "incourse", "babosthapona-fee"]) {
    const active = activeStateFor(slug);
    const routeCalc = computeVoucher(active, slug);
    const sharedCalc = computeVoucherHonorariumBreakdown(active, slug);
    const isAdmin = slug === "nirbachoni";
    const isQs = slug === "nirbachoni" || slug === "incourse";
    const isPercent = slug === "babosthapona-fee";

    assert.deepEqual(
      pickSettled(sharedCalc.adminRows),
      isAdmin ? pickSettled(routeCalc.adminRows) : [],
    );
    assert.deepEqual(pickSettled(sharedCalc.qsRows), isQs ? pickSettled(routeCalc.qsRows) : []);
    assert.deepEqual(pickSettled(sharedCalc.dutyRows), isQs ? pickSettled(routeCalc.dutyRows) : []);
    assert.deepEqual(
      pickSettled(sharedCalc.percentRows),
      isPercent ? pickSettled(routeCalc.percentRows) : [],
    );
    assert.equal(sharedCalc.tax10to20Total, routeCalc.tax10to20Total);
  }
});

test("buildIncomeYearReport aggregates per-person distributions, income tax, and challans accurately", () => {
  const rawList = parseSavedVouchersResponse(
    JSON.stringify({
      success: true,
      vouchers: [
        makeSavedVoucher({
          id: "TEST-2026-1001",
          slug: "nirbachoni",
          configName: "নির্বাচনী পরীক্ষা",
          examName: "অনার্স ১ম বর্ষ নির্বাচনী পরীক্ষা-২০২৬",
          date: "2026-05-14", // Income year 2025-2026
          challans: {
            tax10: {
              year: "2025-2026",
              serial: "0013566489",
              fullCode: "2526-0013566489",
              date: "2026-05-20",
            },
          },
          extra: {
            studentCount: 100,
            perStudent: 500, // 50,000 total
            questionRate: 400,
            scriptRate: 10,
            qs: [
              {
                id: "q1",
                name: "জনাব আবু রাসেল মোঃ সাঈম",
                designation: "সহযোগী অধ্যাপক ও বিভাগীয় প্রধান",
                questions: 2,
                scripts: 50, // 800 + 1000 = 1,800
              },
            ],
            admin: [
              // 35% of (50,000 - 1,800 = 48,200) = 16,870 split equally
              {
                id: "a1",
                name: "জনাব আবু রাসেল  মোঃ সাঈম",
                designation: "বিভাগীয় প্রধান",
                percent: 50,
              },
              { id: "a2", name: "অফিস", designation: "অফিস", percent: 50 },
            ],
            duty: [
              // 63% of 48,200 = 30,366 split 2:1 (teacher=2 duties, staff=2 duties*0.5=1)
              {
                id: "d1",
                name: "জনাব মোঃ সোহেল রানা",
                designation: "প্রভাষক",
                role: "teacher",
                duties: 2,
              },
              {
                id: "d2",
                name: "জাহিদ হাসান",
                designation: "অফিস সহায়ক",
                role: "staff",
                duties: 2,
              },
            ],
          },
        }),
        makeSavedVoucher({
          id: "INCOURSE-2026-2002",
          slug: "incourse",
          configName: "ইনকোর্স পরীক্ষা",
          examName: "অনার্স ২য় বর্ষ ইনকোর্স-২০২৬",
          date: "2026-06-20", // Also 2025-2026; Challan NOT entered yet
          challans: {
            tax10: { year: "2025-2026", serial: "", fullCode: "" },
          },
          extra: {
            studentCount: 50,
            perStudent: 200, // 10,000
            questionRate: 0,
            scriptRate: 0,
            duty: [
              {
                id: "d3",
                name: "জনাব আবু রাসেল মোঃ সাঈম",
                designation: "সহযোগী অধ্যাপক",
                role: "teacher",
                duties: 1,
              },
            ],
          },
        }),
        makeSavedVoucher({
          id: "MANAGEMENT-2026-3003",
          slug: "babosthapona-fee",
          configName: "ব্যবস্থাপনা ফী",
          examName: "অনার্স ১ম বর্ষ পরীক্ষা-২০২৬",
          date: "2026-08-10", // Income year 2026-2027 (next FY!)
          tax10Challan: "2627-99887766", // row-level fallback
          challans: {
            tax10: { year: "2026-2027", serial: "", fullCode: "" },
          },
          extra: {
            studentCount: 20,
            perStudent: 500, // 10,000
            percentRows: [
              {
                id: "p1",
                name: "জনাব আবু রাসেল মোঃ সাঈম",
                designation: "বিভাগীয় প্রধান",
                percent: 10,
              },
            ],
          },
        }),
        // Excluded non-distribution type with leftover arrays
        makeSavedVoucher({
          id: "APP-2026-9999",
          slug: "abedon",
          configName: "টাকা উত্তোলনের আবেদন",
          date: "2026-05-15",
          extra: {
            percentRows: [
              { id: "bad", name: "Should Be Ignored", designation: "Teacher", percent: 10 },
            ],
          },
        }),
        // Malformed fullState must not break valid vouchers
        {
          id: "TEST-2026-BAD",
          type: "নির্বাচনী পরীক্ষা",
          examTitle: "Broken",
          date: "2026-05-10",
          fullState: "{not valid json",
        },
      ],
    }),
  );

  const report2526 = buildIncomeYearReport(rawList, { incomeYear: "2025-2026" });
  assert.deepEqual(report2526.availableIncomeYears, ["2026-2027", "2025-2026"]);
  assert.equal(report2526.skippedMalformedVouchers, 1);
  assert.equal(report2526.matchedVoucherCount, 2);

  // সাঈম স্যার: qs (1800) + admin (8435) + incourse duty (10000) = 20,235 gross, 2,023.5 tax, 30 stamp
  const saim = report2526.people.find((p) => p.personKey === "জনাব আবু রাসেল মোঃ সাঈম");
  assert.ok(saim);
  assert.equal(saim.voucherCount, 2);
  assert.equal(saim.entryCount, 3);
  assert.equal(saim.totalGross, 20235);
  assert.equal(saim.totalTax, 2023.5);
  assert.equal(saim.totalStamp, 30);
  assert.equal(saim.totalNet, 18181.5);
  assert.deepEqual(saim.challanNumbers, ["2526-0013566489"]);
  assert.deepEqual(saim.missingChallanVoucherIds, ["INCOURSE-2026-2002"]);

  // অফিস সহায়ক: tax exempt (0 tax), 10,122 gross, stamp 10
  const staff = report2526.people.find((p) => p.personKey === "জাহিদ হাসান");
  assert.ok(staff);
  assert.equal(staff.totalGross, 10122);
  assert.equal(staff.totalTax, 0);
  assert.equal(staff.totalStamp, 10);
  assert.deepEqual(staff.missingChallanVoucherIds, []);

  // Exclude institutional "অফিস" & keep only taxed entries
  const taxedOnly = buildIncomeYearReport(rawList, {
    incomeYear: "2025-2026",
    onlyWithTax: true,
    excludeInstitutional: true,
  });
  assert.equal(
    taxedOnly.people.some((p) => p.personKey === "অফিস"),
    false,
  );
  assert.equal(
    taxedOnly.people.some((p) => p.personKey === "জাহিদ হাসান"),
    false,
  );

  // Next fiscal year (2026-2027) picks up top-level row fallback tax10Challan
  const report2627 = buildIncomeYearReport(rawList, { incomeYear: "2026-2027" });
  assert.equal(report2627.totals.totalGross, 10000);
  assert.equal(report2627.totals.totalTax, 1000);
  assert.deepEqual(report2627.totals.uniqueChallanNumbers, ["2627-99887766"]);
});

test("challan yearBasis falls back cleanly and CSV export neutralizes spreadsheet formulas", () => {
  const vouchers = parseSavedVouchersResponse(
    JSON.stringify({
      success: true,
      vouchers: [
        makeSavedVoucher({
          id: "TERM-2026-4004",
          slug: "term-paper",
          configName: "টার্ম পেপার",
          examName: "=SUM(A1:A2)",
          date: "2026-06-28", // voucher in 2025-2026
          challans: {
            tax10: {
              year: "2026-2027",
              serial: "000112233",
              fullCode: "",
              date: "2026-07-05", // challan deposited in 2026-2027
            },
          },
          extra: {
            studentCount: 10,
            perStudent: 500,
            percentRows: [{ id: "t1", name: "+AdminUser", designation: "প্রভাষক", percent: 5 }],
          },
        }),
      ],
    }),
  );

  const byChallanYear = buildIncomeYearReport(vouchers, {
    incomeYear: "2026-2027",
    yearBasis: "challan",
  });
  assert.equal(byChallanYear.lines.length, 1);
  assert.equal(byChallanYear.lines[0].challanNo, "2627-000112233");

  assert.equal(safeCsvCell("=CMD|test"), `"'=CMD|test"`);
  assert.equal(safeCsvCell("  -1+1"), `"'  -1+1"`);

  const summaryCsv = buildSummaryReportCsv(byChallanYear.people, "2026-2027");
  assert.ok(summaryCsv.startsWith("\uFEFF"));
  assert.match(summaryCsv, /"'\+AdminUser"/);
  assert.match(summaryCsv, /2627-000112233/);

  const detailCsv = buildDetailedChallanCsv(byChallanYear.lines, "2026-2027");
  assert.ok(detailCsv.startsWith("\uFEFF"));
  assert.match(detailCsv, /"'=SUM\(A1:A2\)"/);
  assert.match(detailCsv, /2627-000112233/);
});

test("custom date range filters across fiscal years, open bounds, challan dates, and rejects invalid dates", () => {
  assert.equal(normalizeIsoDate("2026-5-4"), "2026-05-04");
  assert.equal(normalizeIsoDate("২০২৬-০২-৩০"), "");
  assert.equal(normalizeIsoDate("04/05/2026"), "2026-05-04");
  assert.equal(normalizeIsoDate("01.09.2026"), "2026-09-01");
  assert.equal(normalizeIsoDate("০১/০৯/২০২৬"), "2026-09-01");
  assert.equal(localDateToIsoDate(isoDateToLocalDate("2026-09-01")), "2026-09-01");
  assert.match(
    formatDateRangeLabel("2026-05-01", "2026-08-31"),
    /২০২৬-০৫-০১ থেকে ২০২৬-০৮-৩১ পর্যন্ত/,
  );

  const rawList = parseSavedVouchersResponse(
    JSON.stringify({
      success: true,
      vouchers: [
        makeSavedVoucher({
          id: "TEST-MAY",
          slug: "incourse",
          date: "2026-05-14",
          challans: {
            tax10: { year: "2025-2026", serial: "1001", fullCode: "2526-1001", date: "2026-05-20" },
          },
          extra: {
            studentCount: 10,
            perStudent: 500,
            duty: [
              { id: "d1", name: "শিক্ষক ক", designation: "প্রভাষক", role: "teacher", duties: 1 },
            ],
          },
        }),
        makeSavedVoucher({
          id: "TEST-AUG",
          slug: "incourse",
          date: "2026-08-18",
          challans: {
            tax10: { year: "2026-2027", serial: "2002", fullCode: "2627-2002", date: "2026-09-02" },
          },
          extra: {
            studentCount: 10,
            perStudent: 400,
            duty: [
              { id: "d2", name: "শিক্ষক ক", designation: "প্রভাষক", role: "teacher", duties: 1 },
            ],
          },
        }),
        makeSavedVoucher({
          id: "TEST-DEC",
          slug: "incourse",
          date: "2026-12-10",
          extra: {
            studentCount: 10,
            perStudent: 300,
            duty: [
              { id: "d3", name: "শিক্ষক ক", designation: "প্রভাষক", role: "teacher", duties: 1 },
            ],
          },
        }),
      ],
    }),
  );

  // Span across two fiscal years: May 2026 (2025-2026) and Aug 2026 (2026-2027)
  const crossFy = buildIncomeYearReport(rawList, {
    incomeYear: "custom",
    dateFrom: "2026-05-01",
    dateTo: "2026-08-31",
  });
  assert.equal(crossFy.invalidDateRange, false);
  assert.equal(crossFy.matchedVoucherCount, 2);
  assert.equal(crossFy.totals.totalGross, 9000);
  assert.equal(crossFy.totals.totalTax, 900);
  assert.deepEqual(crossFy.totals.uniqueChallanNumbers, ["2526-1001", "2627-2002"]);

  // Open lower bound: only dateTo set
  const upToJune = buildIncomeYearReport(rawList, { incomeYear: "custom", dateTo: "2026-06-30" });
  assert.equal(upToJune.totals.totalGross, 5000);

  // Challan basis custom range: Aug voucher has Sept 2 challan date, so end=2026-08-31 excludes it
  const challanBounded = buildIncomeYearReport(rawList, {
    incomeYear: "custom",
    dateFrom: "2026-05-01",
    dateTo: "2026-08-31",
    yearBasis: "challan",
  });
  assert.equal(challanBounded.matchedVoucherCount, 1);
  assert.equal(challanBounded.totals.totalGross, 5000);

  // Inverted range flags error and returns empty
  const inverted = buildIncomeYearReport(rawList, {
    incomeYear: "custom",
    dateFrom: "2026-12-01",
    dateTo: "2026-05-01",
  });
  assert.equal(inverted.invalidDateRange, true);
  assert.equal(inverted.lines.length, 0);
});

test("1-click challan copy and paste helpers parse Bengali/English slip text cleanly", () => {
  assert.equal(formatEnglishCopyAmount(699.99), "699.99");
  assert.equal(formatEnglishCopyAmount(699.99, true), "700");
  assert.equal(formatEnglishCopyAmount(700), "700");

  const remark = buildChallanRemarkText({
    categoryLabel: "সম্মানী উৎসে কর (১০%-২০%)",
    examName: "টার্ম পেপার-২০২৬",
    voucherId: "TERM-2026-1436",
    deptName: "ভূগোল ও পরিবেশ বিভাগ",
  });
  assert.match(remark, /টার্ম পেপার-২০২৬/);
  assert.match(remark, /TERM-2026-1436/);

  assert.deepEqual(
    parseChallanEntryText("Challan No: ২৬২৭-০০৩৯০৫১০০৪ Date: 29/12/2026", "2025-2026"),
    {
      year: "2026-2027",
      serial: "0039051004",
      fullCode: "2627-0039051004",
      date: "2026-12-29",
    },
  );
  assert.deepEqual(parseChallanEntryText("0039051004", "2026-2027", true), {
    year: "2026-2027",
    serial: "0039051004",
    fullCode: "2627-0039051004",
  });
  assert.equal(parseChallanEntryText("0039", "2026-2027", false), null);
});

test("A-Challan console script generator uses RS defaults, VAT/Tax codes, ceiling taka, and heading + rate comment", () => {
  assert.equal(ceilChallanTaka(938.81), 939);
  assert.equal(ceilChallanTaka(938.01), 939);
  assert.equal(ceilChallanTaka(938.1), 939);
  assert.equal(ceilChallanTaka(700.0000000000001), 700);
  assert.equal(formatChallanConsoleAmount(700), "700");
  assert.equal(formatChallanConsoleAmount(938.81), "939");
  assert.equal(formatChallanConsoleAmount(938.01), "939");
  assert.equal(formatChallanConsoleAmount(8699.99), "8700");

  // Default RS identity + VAT vs Tax presets
  assert.equal(DEFAULT_ACHALLAN_PROFILE.idNumber, "9119084714");
  assert.equal(DEFAULT_ACHALLAN_PROFILE.name, "ABU RASEL MD. SAIM");
  assert.equal(DEFAULT_ACHALLAN_PROFILE.mobile, "01912026393");
  assert.equal(DEFAULT_ACHALLAN_PROFILE.address, "Geography and Environment Dept.");
  assert.equal(DEFAULT_ACHALLAN_PROFILE.categories.vat.inst1, "1110206102253");
  assert.equal(
    DEFAULT_ACHALLAN_PROFILE.categories.vat.econ,
    "VAT on domestic products and services",
  );
  assert.equal(DEFAULT_ACHALLAN_PROFILE.categories.tax5.inst1, "1110215102432");
  assert.equal(DEFAULT_ACHALLAN_PROFILE.categories.tax10.inst1, "1110215102432");
  assert.equal(DEFAULT_ACHALLAN_PROFILE.categories.tax10.econ, "1111101");

  // Rate summary and comment = voucher heading + rate %
  assert.equal(
    formatChallanRateSummary(
      [
        { rate: 0.15, tax: 150 },
        { rate: 0.1, tax: 100 },
        { rate: 0.1, tax: 200 },
      ],
      "vat",
    ),
    "১০%, ১৫% ভ্যাট",
  );
  assert.equal(formatChallanRateSummary([{ rate: 0.1, tax: 700 }], "tax10"), "১০% উৎসে কর");

  const vatComment = buildAchallanConsoleComment({
    examName: "অনার্স ১ম বর্ষ (২০২৪-২৫) নির্বাচনী পরীক্ষা-২০২৬",
    classLevel: "অনার্স ১ম বর্ষ",
    category: "vat",
    breakdown: [{ rate: 0.15, tax: 300 }],
  });
  assert.equal(vatComment, "অনার্স ১ম বর্ষ (২০২৪-২৫) নির্বাচনী পরীক্ষা-২০২৬ (১৫% ভ্যাট)");

  const taxComment = buildAchallanConsoleComment({
    examName: "টার্ম পেপার-২০২৬",
    classLevel: "অনার্স ১ম বর্ষ",
    category: "tax10",
    breakdown: [
      { rate: 0.1, tax: 700 },
      { rate: 0.2, tax: 200 },
    ],
  });
  assert.equal(taxComment, "টার্ম পেপার-২০২৬ (১০%, ২০% উৎসে কর)");

  const vatPayload = buildAchallanPayloadData({
    category: "vat",
    profile: DEFAULT_ACHALLAN_PROFILE,
    amount: 300,
    comment: vatComment,
  });
  assert.equal(vatPayload.inst1, "1110206102253");
  assert.equal(vatPayload.econ, "VAT on domestic products and services");
  assert.equal(vatPayload.idNumber, "9119084714");
  assert.equal(vatPayload.name, "ABU RASEL MD. SAIM");
  assert.equal(vatPayload.mobile, "01912026393");

  const merged = mergeAchallanProfile({
    name: "  Custom Officer 'Test'  ",
    categories: {
      vat: { inst1: "9990001112223", econ: "1141101" },
    },
  });
  assert.equal(merged.name, "Custom Officer 'Test'");
  assert.equal(merged.inst2, DEFAULT_ACHALLAN_PROFILE.inst2);
  assert.equal(merged.categories.vat.inst1, "9990001112223");
  assert.deepEqual(merged.categories.vat.inst1Match, ["9990001112223"]);
  assert.equal(merged.categories.tax10.inst1, "1110215102432");

  const payload = buildAchallanPayloadData({
    category: "tax10",
    profile: merged,
    amount: 700,
    comment: "অনার্স ১ম বর্ষ 'বিশেষ' </script>",
    collegeHint: "কুমুদিনী সরকারি কলেজ, টাঙ্গাইল",
  });
  assert.equal(payload.amount, "700");
  assert.equal(payload.inst1, "1110215102432");
  assert.equal(payload.econ, "1111101");
  assert.equal(payload.inst2, "1250207109492");

  const script = generateAchallanConsoleScript(payload, "⚡ A-Challan (কর ১০%-২০%)");
  assert.ok(!script.includes("</script>"), "Generated script must escape </ closing tag sequences");

  // Syntax check
  assert.doesNotThrow(() => new Function(script));

  // Minimal DOM execution test inside VM
  const inputsByKey = {};
  const stepButtons = [];
  const makeNode = (tag) => {
    const node = {
      tagName: String(tag || "div").toUpperCase(),
      id: "",
      style: { cssText: "" },
      dataset: {},
      children: [],
      textContent: "",
      value: "",
      onclick: null,
      scrollTop: 0,
      scrollHeight: 0,
      _html: "",
      appendChild(child) {
        this.children.push(child);
        if (child.dataset?.k) inputsByKey[child.dataset.k] = child;
        return child;
      },
      remove() {
        node._removed = true;
      },
      querySelector(sel) {
        if (sel === "#ac-title") return titleNode;
        if (sel === "#ac-f") return fWrapNode;
        if (sel === "#ac-log") return logNode;
        if (sel === "#ac-x") return closeNode;
        if (sel === "#ac-all") return allBtnNode;
        return makeNode("div");
      },
      querySelectorAll(sel) {
        if (sel === ".ac-b") return stepButtons;
        if (sel === "input[data-k]") return Object.values(inputsByKey);
        return [];
      },
    };
    Object.defineProperty(node, "innerHTML", {
      get() {
        return node._html;
      },
      set(val) {
        node._html = String(val);
        const matches = String(val).match(/data-s="\d"/g) || [];
        stepButtons.length = 0;
        for (const m of matches) {
          const b = makeNode("button");
          b.dataset.s = m.replace(/\D/g, "");
          stepButtons.push(b);
        }
      },
    });
    return node;
  };
  const titleNode = makeNode("b");
  const fWrapNode = makeNode("div");
  const logNode = makeNode("div");
  const closeNode = makeNode("button");
  const allBtnNode = makeNode("button");
  const bodyChildren = [];
  const doc = {
    body: {
      appendChild(el) {
        bodyChildren.push(el);
      },
    },
    getElementById() {
      return null;
    },
    createElement(tag) {
      return makeNode(tag);
    },
    querySelectorAll() {
      return [];
    },
  };

  vm.runInNewContext(script, {
    document: doc,
    window: {},
    HTMLInputElement: { prototype: {} },
    HTMLTextAreaElement: { prototype: {} },
    Event: class {},
    KeyboardEvent: class {},
    MouseEvent: class {},
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
    setTimeout,
  });

  assert.equal(bodyChildren.length, 1);
  const panel = bodyChildren[0];
  assert.equal(panel.id, "ac-panel");
  assert.equal(titleNode.textContent, "⚡ A-Challan (কর ১০%-২০%)");
  assert.equal(stepButtons.length, 5);
  assert.equal(inputsByKey.inst1.value, "1110215102432");
  assert.equal(inputsByKey.econ.value, "1111101");
  assert.equal(inputsByKey.amount.value, "700");
  assert.equal(inputsByKey.inst2.value, "1250207109492");
  assert.equal(inputsByKey.name.value, "Custom Officer 'Test'");
  assert.equal(inputsByKey.comment.value, "অনার্স ১ম বর্ষ 'বিশেষ' </script>");
  closeNode.onclick();
  assert.equal(panel._removed, true);
});

test("Step 3 routes idNumber, name, and address to exact inputs without colliding on shared containers or office labels", async () => {
  const payload = buildAchallanPayloadData({
    category: "vat",
    profile: DEFAULT_ACHALLAN_PROFILE,
    amount: 300,
    comment: "(২০২৪-২৫) নির্বাচনী পরীক্ষা-২০২৬ (১৫% ভ্যাট)",
  });
  const script = generateAchallanConsoleScript(payload, "⚡ A-Challan (ভ্যাট)");

  function makeDomEl(tag, opts = {}) {
    const el = {
      tagName: String(tag).toUpperCase(),
      id: opts.id || "",
      type: opts.type || "",
      innerText: opts.innerText || "",
      textContent: opts.innerText || "",
      placeholder: opts.placeholder || "",
      value: "",
      readOnly: false,
      disabled: false,
      style: { cssText: "" },
      dataset: {},
      children: [],
      classList: { contains: () => false },
      _rect: opts.rect || { top: 0, left: 0, right: 100, width: 100, height: 30 },
      parentElement: null,
      scrollIntoView() {},
      focus() {},
      click() {},
      dispatchEvent() {},
      getAttribute(attr) {
        if (attr === "placeholder") return this.placeholder || null;
        return null;
      },
      getBoundingClientRect() {
        return this._rect;
      },
      closest() {
        return null;
      },
      append(...nodes) {
        for (const n of nodes) {
          n.parentElement = el;
          el.children.push(n);
        }
      },
      appendChild(child) {
        child.parentElement = el;
        el.children.push(child);
        return child;
      },
      remove() {},
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const selectors = sel.split(",").map((s) => s.trim());
        const out = [];
        const walk = (node) => {
          for (const c of node.children || []) {
            const match = selectors.some((s) => {
              if (s.startsWith("#")) return c.id === s.slice(1);
              if (s.startsWith(".")) return Boolean(c._classes?.includes(s.slice(1)));
              return c.tagName === s.toUpperCase();
            });
            if (match) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
    };
    return el;
  }

  const root = makeDomEl("div");
  const acInputs = {};
  const stepButtons = [];

  const officeDropdownMock = makeDomEl("div", {
    _classes: ["p-dropdown"],
  });
  officeDropdownMock._classes = ["p-dropdown"];
  const govBtn = makeDomEl("button", {
    innerText: "সরকারি প্রতিষ্ঠান",
    rect: { top: 10, left: 10, right: 120, width: 110, height: 30 },
  });
  const instLabel = makeDomEl("label", {
    innerText: "প্রতিষ্ঠানের নাম:",
    rect: { top: 50, left: 10, right: 120, width: 110, height: 24 },
  });
  const otherTab = makeDomEl("a", {
    innerText: "অন্যান্য",
    rect: { top: 90, left: 200, right: 270, width: 70, height: 30 },
  });

  // Shared card wrapping ALL 3 Step 3 inputs directly (so parent walk sees >1 input)
  const sharedCard = makeDomEl("div");
  const idLabel = makeDomEl("label", {
    innerText: "সনাক্তকরণ নম্বর: *",
    rect: { top: 140, left: 20, right: 150, width: 130, height: 24 },
  });
  const idInput = makeDomEl("input", {
    type: "text",
    rect: { top: 140, left: 180, right: 480, width: 300, height: 32 },
  });
  const nameLabel = makeDomEl("label", {
    innerText: "নাম:",
    rect: { top: 190, left: 20, right: 100, width: 80, height: 24 },
  });
  const nameInput = makeDomEl("input", {
    type: "text",
    placeholder: "ইংরেজিতে লিখুন - সর্বোচ্চ ৫০ অক্ষর",
    rect: { top: 190, left: 180, right: 480, width: 300, height: 32 },
  });
  const addrLabel = makeDomEl("label", {
    innerText: "ঠিকানা:",
    rect: { top: 240, left: 20, right: 100, width: 80, height: 24 },
  });
  const addrInput = makeDomEl("textarea", {
    placeholder: "ঠিকানা",
    rect: { top: 240, left: 180, right: 480, width: 300, height: 60 },
  });
  const emailInput = makeDomEl("input", {
    type: "text",
    rect: { top: 340, left: 180, right: 480, width: 300, height: 32 },
  });

  sharedCard.append(idLabel, idInput, nameLabel, nameInput, addrLabel, addrInput, emailInput);
  root.append(govBtn, instLabel, otherTab, sharedCard);

  const makePanelEl = (tag) => {
    const node = makeDomEl(tag);
    node.closest = (sel) => (sel === "#ac-panel" ? node._inPanel || null : null);
    let _html = "";
    Object.defineProperty(node, "innerHTML", {
      get() {
        return _html;
      },
      set(v) {
        _html = String(v);
        if (_html.includes("data-s=")) {
          stepButtons.length = 0;
          for (const s of ["1", "2", "3", "4", "5"]) {
            const b = makePanelEl("button");
            b.dataset.s = s;
            stepButtons.push(b);
          }
        }
      },
    });
    const origAppend = node.appendChild.bind(node);
    node.appendChild = (ch) => {
      if (ch.dataset?.k) acInputs[ch.dataset.k] = ch;
      if (tag === "div") ch._inPanel = node;
      return origAppend(ch);
    };
    node.querySelector = (sel) => {
      if (sel === "#ac-title") return titleBox;
      if (sel === "#ac-f") return fWrapBox;
      if (sel === "#ac-log") return logBox;
      if (sel === "#ac-x") return xBtn;
      if (sel === "#ac-all") return allBtn;
      return null;
    };
    node.querySelectorAll = (sel) => {
      if (sel === ".ac-b") return stepButtons;
      if (sel === "input[data-k]") return Object.values(acInputs);
      return [];
    };
    return node;
  };
  const titleBox = makePanelEl("b");
  const fWrapBox = makePanelEl("div");
  const logBox = makePanelEl("div");
  const xBtn = makePanelEl("button");
  const allBtn = makePanelEl("button");

  const doc = {
    body: {
      appendChild() {},
    },
    getElementById() {
      return null;
    },
    createElement(tag) {
      return makePanelEl(tag);
    },
    querySelectorAll(sel) {
      return root.querySelectorAll(sel);
    },
  };

  vm.runInNewContext(script, {
    document: doc,
    window: {},
    HTMLInputElement: { prototype: {} },
    HTMLTextAreaElement: { prototype: {} },
    Event: class {},
    KeyboardEvent: class {},
    MouseEvent: class {},
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
    setTimeout,
  });

  await stepButtons[2].onclick();

  assert.equal(idInput.value, "9119084714");
  assert.equal(nameInput.value, "ABU RASEL MD. SAIM");
  assert.equal(addrInput.value, "Geography and Environment Dept.");
  assert.equal(emailInput.value, "");
});

test("registration-babosthapona-fee resolves cleanly without colliding with babosthapona-fee", () => {
  assert.equal(detectVoucherSlug("registration-babosthapona-fee"), "registration-babosthapona-fee");
  assert.equal(detectVoucherSlug("REGISTRATION-2026-4411"), "registration-babosthapona-fee");
  assert.equal(detectVoucherSlug("রেজিষ্ট্রেশন ব্যবস্থাপনা ফী"), "registration-babosthapona-fee");
  assert.equal(detectVoucherSlug("রেজিস্ট্রেশন ব্যবস্থাপনা ফী"), "registration-babosthapona-fee");
  assert.equal(detectVoucherSlug("ব্যবস্থাপনা ফী"), "babosthapona-fee");
  assert.equal(detectVoucherSlug("ভর্তি ব্যবস্থাপনা ফী"), "bhorti-babosthapona-fee");

  const regVoucher = makeSavedVoucher({
    id: "REGISTRATION-2026-4411",
    slug: "registration-babosthapona-fee",
    configName: "রেজিষ্ট্রেশন ব্যবস্থাপনা ফী",
    examName: "অনার্স ১ম বর্ষ (২০২৪-২৫) রেজিষ্ট্রেশন ব্যবস্থাপনা ফী-২০২৬",
    date: "2026-08-18",
    challans: {
      tax10: {
        year: "2026-2027",
        serial: "0099112233",
        fullCode: "2627-0099112233",
        date: "2026-08-20",
      },
    },
    extra: {
      studentCount: 50,
      perStudent: 200,
      expenses: [],
      percentRows: [
        { id: "p1", name: "প্রফেসর এ", designation: "অধ্যক্ষ", percent: 40 },
        { id: "p2", name: "জনাব বি", designation: "বিভাগীয় প্রধান", percent: 60 },
      ],
    },
  });

  const parsed = parseSavedVouchersResponse(
    JSON.stringify({ success: true, vouchers: [regVoucher] }),
  );
  const report = buildIncomeYearReport(parsed);
  assert.equal(report.matchedVoucherCount, 1);
  assert.deepEqual(report.voucherTypes, ["রেজিষ্ট্রেশন ব্যবস্থাপনা ফী"]);
  assert.equal(report.totals.totalGross, 10000);
  assert.equal(report.totals.totalTax, 1000);
  assert.deepEqual(report.totals.uniqueChallanNumbers, ["2627-0099112233"]);
});
