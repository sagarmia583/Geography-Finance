import assert from "node:assert/strict";
import test from "node:test";
import {
  ENVELOPE_HEIGHT_IN,
  ENVELOPE_SHEET_HEIGHT_IN,
  ENVELOPE_WIDTH_IN,
  buildCombinedAutoSumEnvelopes,
  buildCombinedExamHeading,
  buildDefaultEnvelope,
  buildEnvelopePrintHtml,
  buildRecipientOptionsFromVoucherRows,
  calculateEnvelopeBreakdownTotals,
  calculateEnvelopeTotal,
  defaultEnvelopeFeeLabel,
  escapeEnvelopeHtml,
  extractCombinedExamGroups,
  formatEnvelopeAmount,
  parseEnvelopeAmount,
  parseEnvelopeLines,
  splitCollegeLines,
} from "../src/lib/envelope-print.ts";

test("splitCollegeLines splits comma-separated college and district with dari", () => {
  assert.deepEqual(splitCollegeLines("কুমুদিনী সরকারি কলেজ, টাঙ্গাইল"), [
    "কুমুদিনী সরকারি কলেজ",
    "টাঙ্গাইল।",
  ]);
  assert.deepEqual(splitCollegeLines("কুমুদিনী সরকারি কলেজ, টাঙ্গাইল।"), [
    "কুমুদিনী সরকারি কলেজ",
    "টাঙ্গাইল।",
  ]);
  assert.deepEqual(splitCollegeLines("কুমুদিনী সরকারি কলেজ"), ["কুমুদিনী সরকারি কলেজ"]);
  assert.deepEqual(splitCollegeLines(""), []);
  assert.deepEqual(splitCollegeLines(undefined), []);
});

test("parseEnvelopeAmount and formatEnvelopeAmount handle English and Bengali amounts", () => {
  assert.equal(parseEnvelopeAmount("737"), 737);
  assert.equal(parseEnvelopeAmount("৮০১"), 801);
  assert.equal(parseEnvelopeAmount("১,৫৩৮/-"), 1538);
  assert.equal(formatEnvelopeAmount(737), "৭৩৭/-");
  assert.equal(formatEnvelopeAmount("৮০১"), "৮০১/-");
  assert.equal(formatEnvelopeAmount(1538), "১,৫৩৮/-");
  assert.equal(formatEnvelopeAmount(1200.5), "১,২০০.৫০/-");
});

test("calculateEnvelopeTotal sums all rows accurately", () => {
  const total = calculateEnvelopeTotal([
    { id: "r1", label: "নির্বাচনী", amount: "737" },
    { id: "r2", label: "ইনকোর্স", amount: "৮০১" },
  ]);
  assert.equal(total, 1538);
  assert.equal(formatEnvelopeAmount(total), "১,৫৩৮/-");
});

test("buildDefaultEnvelope populates exam, orgInfo, recipient lines, and sample table", () => {
  const env = buildDefaultEnvelope({
    examName: "অনার্স ২য় বর্ষ (২০২৩-২৪) নির্বাচনী/ইনকোর্স পরীক্ষা-২০২৫",
    orgInfo: {
      dept: "ভূগোল ও পরিবেশ বিভাগ",
      college: "কুমুদিনী সরকারি কলেজ, টাঙ্গাইল",
    },
  });
  assert.deepEqual(env.leftLines, [
    "অনার্স ২য় বর্ষ (২০২৩-২৪) নির্বাচনী/ইনকোর্স পরীক্ষা-২০২৫",
    "ভূগোল ও পরিবেশ বিভাগ",
    "কুমুদিনী সরকারি কলেজ",
    "টাঙ্গাইল।",
  ]);
  assert.deepEqual(env.recipientLines, ["উদ্ভিদবিদ্যা বিভাগ", "কুমুদিনী সরকারি কলেজ, টাঙ্গাইল।"]);
  assert.equal(env.showFeeTable, true);
  assert.equal(env.feeRows.length, 2);
});

test("buildEnvelopePrintHtml enforces 4.12in x 9.5in Landscape @page rules and prevents blank page 2", () => {
  assert.equal(ENVELOPE_WIDTH_IN, 9.5);
  assert.equal(ENVELOPE_HEIGHT_IN, 4.12);
  assert.equal(ENVELOPE_SHEET_HEIGHT_IN, 4.1);

  const env = buildDefaultEnvelope();
  const html = buildEnvelopePrintHtml([env], {
    baseOrigin: "http://127.0.0.1:8080/voucher/incourse",
  });

  assert.match(html, /@page\s*\{\s*size:\s*9\.5in 4\.12in;\s*margin:\s*0;\s*\}/);
  assert.match(html, /width:\s*9\.5in;\s*height:\s*4\.1in;\s*overflow:\s*hidden;/);
  assert.match(html, /url\("http:\/\/127\.0\.0\.1:8080\/fonts\/kalpurush\.woff2"\)/);
  assert.match(html, /নির্বাচনী/);
  assert.match(html, /৭৩৭\/-/);
  assert.match(html, /৮০১\/-/);
  assert.match(html, /১,৫৩৮\/-/);
  assert.match(html, /class="envelope-sheet style-executive has-detailed-table is-last"/);
  assert.match(html, /প্রেরক:/);
  assert.match(html, /প্রাপক/);
  assert.match(html, /<th>প্রশ্ন<\/th>|class="col-cnt">প্রশ্ন<\/th>/);
  assert.match(html, /খাতা/);
  assert.match(html, /কর/);
  assert.match(html, /স্ট্যাম্প/);
  assert.match(html, /নীট/);
  assert.match(html, /৮৩০\/-/);
  assert.match(html, /৮৩\/-/);
  assert.match(html, /১০\/-/);
  assert.match(html, /class="env-left-exam"/);
  assert.match(html, /background:\s*#f3f4f6;/);

  const classicHtml = buildEnvelopePrintHtml([env], { layoutStyle: "classic" });
  assert.match(classicHtml, /class="envelope-sheet style-classic has-detailed-table is-last"/);
  assert.ok(!classicHtml.includes("প্রেরক:"));

  const compactEnv = buildDefaultEnvelope({ showDetailedColumns: false });
  const compactHtml = buildEnvelopePrintHtml([compactEnv]);
  assert.ok(!compactHtml.includes('<table class="env-fee-table env-fee-table-detailed">'));
  assert.ok(!compactHtml.includes("<th>"));

  const noQnaEnv = buildDefaultEnvelope({
    feeRows: [
      {
        id: "no-qna",
        label: "প্রশাসন ও কমিটি",
        amount: "2189.96",
        grossAmount: "2444.40",
        taxAmount: "244.44",
        stampAmount: "10",
      },
    ],
  });
  const noQnaHtml = buildEnvelopePrintHtml([noQnaEnv]);
  assert.ok(noQnaHtml.includes('<table class="env-fee-table env-fee-table-detailed">'));
  assert.ok(!noQnaHtml.includes('<th class="col-cnt">প্রশ্ন</th>'));
  assert.ok(!noQnaHtml.includes('<th class="col-cnt">খাতা</th>'));
  assert.ok(noQnaHtml.includes('<th class="col-num">মোট</th>'));
  assert.ok(noQnaHtml.includes('<th class="col-num">কর</th>'));
  assert.ok(noQnaHtml.includes('<th class="col-num">স্ট্যাম্প</th>'));
  assert.ok(noQnaHtml.includes('<th class="col-net">নীট</th>'));
});

test("buildEnvelopePrintHtml escapes untrusted HTML, strips unsafe baseOrigin, and toggles fee table", () => {
  const env = buildDefaultEnvelope({
    examName: `<script>alert("xss")</script>`,
    recipientLines: [`প্রাপক & "টেস্ট"`],
    showFeeTable: false,
  });

  const html = buildEnvelopePrintHtml([env, buildDefaultEnvelope()], {
    baseOrigin: "javascript:alert(1)",
  });

  assert.equal(escapeEnvelopeHtml(`<a>&"`), "&lt;a&gt;&amp;&quot;");
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"));
  assert.ok(html.includes("প্রাপক &amp; &quot;টেস্ট&quot;"));
  assert.ok(!html.includes("javascript:alert"));
  // First sheet has no table; second sheet has is-last and renders the fee table
  assert.equal((html.match(/<section class="envelope-sheet/g) ?? []).length, 2);
  assert.equal((html.match(/class="envelope-sheet[^"]*is-last"/g) ?? []).length, 1);
  assert.equal((html.match(/<table class="env-fee-table/g) ?? []).length, 1);
});

test("parseEnvelopeLines & buildRecipientOptionsFromVoucherRows clean and aggregate recipients", () => {
  assert.deepEqual(parseEnvelopeLines("  লাইন ১ \n\n লাইন ২  "), ["লাইন ১", "লাইন ২"]);
  assert.equal(defaultEnvelopeFeeLabel("registration-babosthapona-fee"), "রেজিষ্ট্রেশন ফী");

  const options = buildRecipientOptionsFromVoucherRows(
    [
      {
        name: "জনাব আবু রাসেল মোঃ সাঈম",
        designation: "সহযোগী অধ্যাপক",
        questions: 1,
        scripts: 30,
        amount: 550,
        tax: 40,
        stamp: 10,
        net: 500,
      },
      {
        name: "জনাব আবু রাসেল মোঃ সাঈম",
        designation: "সহযোগী অধ্যাপক",
        amount: 263,
        tax: 26,
        stamp: 0,
        net: 237,
      },
      { name: "মোঃ সোহেল রানা", designation: "প্রভাষক", amount: 901, tax: 90, stamp: 10, net: 801 },
    ],
    { dept: "ভূগোল ও পরিবেশ বিভাগ", college: "কুমুদিনী সরকারি কলেজ, টাঙ্গাইল" },
  );

  assert.equal(options.length, 2);
  assert.equal(options[0]?.defaultAmount, 737);
  assert.equal(options[0]?.defaultQuestions, 1);
  assert.equal(options[0]?.defaultScripts, 30);
  assert.equal(options[0]?.defaultGross, 813);
  assert.equal(options[0]?.defaultTax, 66);
  assert.equal(options[0]?.defaultStamp, 10);
  assert.match(options[0]?.label ?? "", /৭৩৭\/-/);
  assert.deepEqual(options[1]?.recipientLines, [
    "মোঃ সোহেল রানা",
    "প্রভাষক",
    "কুমুদিনী সরকারি কলেজ, টাঙ্গাইল।",
  ]);
});

function makeSavedVoucherEntry({
  id,
  slug,
  typeName,
  classLevel,
  session,
  year,
  date,
  questionRate,
  qs = [],
  duty = [],
}) {
  return {
    timestamp: date,
    voucherId: id,
    configName: typeName,
    examName: `${classLevel} (${session}) ${typeName}-${year}`,
    date,
    fullState: JSON.stringify({
      id,
      slug,
      classLevel,
      session,
      year,
      date,
      studentCount: 0,
      perStudent: 0,
      earnings: [],
      expenses: [],
      questionRate,
      scriptRate: 0,
      qs,
      admin: [],
      duty,
      percentRows: [],
    }),
    isLocal: false,
  };
}

test("extractCombinedExamGroups & buildCombinedAutoSumEnvelopes merge same class/session/year Nirbachoni + Incourse", () => {
  const entries = [
    // Nirbachoni: উদ্ভিদবিদ্যা বিভাগ qs=830 -> net 737; অফিস duty only if student income exists (keep qs here)
    makeSavedVoucherEntry({
      id: "NIRB-2025-1",
      slug: "nirbachoni",
      typeName: "নির্বাচনী পরীক্ষা",
      classLevel: "অনার্স ২য় বর্ষ", // NFD/normalized 'য়' vs 'য়'
      session: "2023-24", // English digits vs Bengali digits
      year: "2025",
      date: "2025-11-10",
      questionRate: 830,
      qs: [
        { id: "q1", name: "উদ্ভিদবিদ্যা বিভাগ", designation: "", questions: 1, scripts: 0 },
        { id: "q2", name: "অফিস", designation: "দপ্তর", questions: 1, scripts: 0 },
      ],
    }),
    // Incourse matching same class/session/year: উদ্ভিদবিদ্যা বিভাগ qs=900 -> net 800; সোহেল রানা qs=900 -> net 800
    makeSavedVoucherEntry({
      id: "INC-2025-1",
      slug: "incourse",
      typeName: "ইনকোর্স পরীক্ষা",
      classLevel: "অনার্স ২য় বর্ষ",
      session: "২০২৩-২৪",
      year: "২০২৫",
      date: "2025-11-15",
      questionRate: 900,
      qs: [
        { id: "q3", name: "উদ্ভিদবিদ্যা বিভাগ", designation: "", questions: 1, scripts: 0 },
        { id: "q4", name: "মোঃ সোহেল রানা", designation: "প্রভাষক", questions: 1, scripts: 0 },
      ],
    }),
    // Incomplete/un-distributed draft must be ignored
    makeSavedVoucherEntry({
      id: "INC-EMPTY",
      slug: "incourse",
      typeName: "ইনকোর্স পরীক্ষা",
      classLevel: "অনার্স ২য় বর্ষ",
      session: "২০২৩-২৪",
      year: "২০২৫",
      date: "2025-11-18",
      questionRate: 0,
      qs: [],
    }),
  ];

  const groups = extractCombinedExamGroups(entries);
  assert.equal(groups.length, 1);
  const grp = groups[0];
  assert.ok(grp);
  assert.equal(grp.hasBothTypes, true);
  assert.equal(grp.nirbachoniVouchers.length, 1);
  assert.equal(grp.incourseVouchers.length, 1);

  const combined = buildCombinedAutoSumEnvelopes({
    group: grp,
    nirbachoniVoucherId: "NIRB-2025-1",
    incourseVoucherId: "INC-2025-1",
    orgInfo: {
      dept: "ভূগোল ও পরিবেশ বিভাগ",
      college: "কুমুদিনী সরকারি কলেজ, টাঙ্গাইল",
    },
    excludeInstitutional: true,
    onlyBothTypes: false,
  });

  assert.equal(combined.heading, "অনার্স ২য় বর্ষ (২০২৩-২৪) নির্বাচনী/ইনকোর্স পরীক্ষা-২০২৫");
  // Excludes অফিস, includes উদ্ভিদবিদ্যা বিভাগ (both) & মোঃ সোহেল রানা (incourse only)
  assert.equal(combined.envelopes.length, 2);
  assert.equal(combined.pairedRecipientCount, 1);

  const botanyEnv = combined.envelopes[0];
  assert.ok(botanyEnv);
  assert.deepEqual(
    botanyEnv.feeRows.map((r) => [
      r.label,
      r.questions,
      r.grossAmount,
      r.taxAmount,
      r.stampAmount,
      r.amount,
    ]),
    [
      ["নির্বাচনী", "1", "830", "83", "10", "737"],
      ["ইনকোর্স", "1", "900", "90", "10", "800"],
    ],
  );
  const breakdownTotals = calculateEnvelopeBreakdownTotals(botanyEnv.feeRows);
  assert.deepEqual(breakdownTotals, {
    questions: 2,
    scripts: 0,
    gross: 1730,
    tax: 173,
    stamp: 20,
    net: 1537,
  });
  assert.equal(calculateEnvelopeTotal(botanyEnv.feeRows), 1537);
  assert.equal(formatEnvelopeAmount(calculateEnvelopeTotal(botanyEnv.feeRows)), "১,৫৩৭/-");

  // Filtering onlyBothTypes keeps only recipients present in both vouchers
  const onlyPaired = buildCombinedAutoSumEnvelopes({
    group: grp,
    nirbachoniVoucherId: "NIRB-2025-1",
    incourseVoucherId: "INC-2025-1",
    excludeInstitutional: true,
    onlyBothTypes: true,
  });
  assert.equal(onlyPaired.envelopes.length, 1);

  // Choosing single voucher works seamlessly too
  const singleOnly = buildCombinedAutoSumEnvelopes({
    group: grp,
    nirbachoniVoucherId: "NIRB-2025-1",
    incourseVoucherId: null,
    excludeInstitutional: true,
  });
  assert.equal(
    singleOnly.heading,
    buildCombinedExamHeading({
      classLevel: grp.classLevel,
      session: grp.session,
      year: grp.year,
      includeNirbachoni: true,
      includeIncourse: false,
    }),
  );
  assert.equal(singleOnly.envelopes[0]?.feeRows.length, 1);
  assert.equal(singleOnly.envelopes[0]?.feeRows[0]?.label, "নির্বাচনী");
});
