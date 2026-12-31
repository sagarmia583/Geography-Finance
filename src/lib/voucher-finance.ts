export type EarningAmountInput = {
  amount?: unknown;
  studentCount?: unknown;
  rate?: unknown;
};

type QuestionScriptInput = {
  questions?: unknown;
  scripts?: unknown;
};

type VoucherFinancialInput = {
  slug?: unknown;
  studentCount?: unknown;
  perStudent?: unknown;
  earnings?: readonly EarningAmountInput[];
  expenses?: readonly { amount?: unknown }[];
  qs?: readonly QuestionScriptInput[];
  questionRate?: unknown;
  scriptRate?: unknown;
};

export type VoucherFinancials = {
  income: number;
  expense: number;
  balance: number;
};

export function nonNegativeNumber(value: unknown): number {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

// A blank or zero amount uses the same count × rate fallback everywhere:
// entry, printed rows, distribution, dashboard and the saved summary.
export function resolveEarningAmount(row: EarningAmountInput): number {
  const explicitAmount = nonNegativeNumber(row.amount);
  return explicitAmount > 0
    ? explicitAmount
    : nonNegativeNumber(row.studentCount) * nonNegativeNumber(row.rate);
}

export function questionScriptAmount(
  row: QuestionScriptInput,
  questionRate: unknown,
  scriptRate: unknown,
): number {
  const questions = nonNegativeNumber(row.questions);
  return (
    questions * nonNegativeNumber(questionRate) +
    questions * nonNegativeNumber(row.scripts) * nonNegativeNumber(scriptRate)
  );
}

export function calculateVoucherTotals(state: VoucherFinancialInput, slug: string) {
  const isApplication = slug === "abedon";
  const studentIncome =
    slug === "shikkha-sofor"
      ? 0
      : nonNegativeNumber(state.studentCount) * nonNegativeNumber(state.perStudent);
  const income =
    studentIncome +
    (Array.isArray(state.earnings)
      ? state.earnings.reduce((total, row) => total + resolveEarningAmount(row), 0)
      : 0);
  const expenseTotal = Array.isArray(state.expenses)
    ? state.expenses.reduce((total, row) => total + nonNegativeNumber(row.amount), 0)
    : 0;
  const qsTotal = Array.isArray(state.qs)
    ? state.qs.reduce(
        (total, row) => total + questionScriptAmount(row, state.questionRate, state.scriptRate),
        0,
      )
    : 0;

  // Existing expenses remain visible even when they exceed income. Only the
  // amount available for further honorarium distribution is floored at zero.
  const distributable = Math.max(0, income - expenseTotal - qsTotal);
  const pool35 = slug === "nirbachoni" ? distributable * 0.35 : 0;
  const pool63 =
    slug === "incourse" ? distributable : slug === "nirbachoni" ? distributable * 0.63 : 0;
  const pool2 = slug === "nirbachoni" ? distributable * 0.02 : 0;

  let totalExpense = expenseTotal;
  if (!isApplication) {
    if (slug === "nirbachoni") {
      totalExpense += qsTotal + pool35 + pool63 + pool2;
    } else if (slug === "incourse") {
      totalExpense += qsTotal + pool63;
    } else if (
      [
        "babosthapona-fee",
        "bhorti-babosthapona-fee",
        "registration-babosthapona-fee",
        "kendro-fee",
        "term-paper",
      ].includes(slug)
    ) {
      totalExpense += distributable;
    }
  }

  return {
    studentIncome,
    income,
    totalIncome: isApplication ? 0 : income,
    expenseTotal,
    qsTotal,
    distributable,
    pool35,
    pool63,
    pool2,
    totalExpense,
    surplus: isApplication ? 0 : Math.max(0, income - totalExpense),
  };
}

export function calculateVoucherFinancials(
  state: unknown,
  fallbackSlug?: string,
  rawIncome?: number,
  rawExpenses?: number,
): VoucherFinancials {
  if (state && typeof state === "object" && !Array.isArray(state)) {
    const voucher = state as VoucherFinancialInput;
    const slug = typeof voucher.slug === "string" ? voucher.slug : fallbackSlug || "";
    const totals = calculateVoucherTotals(voucher, slug);
    return {
      income: Math.round(totals.totalIncome),
      expense: Math.round(totals.totalExpense),
      balance: Math.round(totals.surplus),
    };
  }

  const income = nonNegativeNumber(rawIncome);
  const expense = nonNegativeNumber(rawExpenses);
  return {
    income: Math.round(income),
    expense: Math.round(expense),
    balance: Math.max(0, Math.round(income - expense)),
  };
}

export const TAX_RATE = 0.1;
export const STAMP_THRESHOLD = 400;
export const STAMP_AMOUNT = 10;

export const EXEMPT_HONORARIUM_ROLES = [
  "কম্পিউটার অপারেটর",
  "অফিস সহায়ক",
  "অফিস সহায়ক",
  "অফিস",
  "শিক্ষক পরিষদ",
];

export type HonorariumRow = {
  id: string;
  name: string;
  designation: string;
  amount: number;
};

export type SettledHonorariumRow = HonorariumRow & {
  tax: number;
  stamp: number;
  net: number;
  questions?: number | undefined;
  scripts?: number | undefined;
};

export function settleHonorariumRow(row: HonorariumRow): SettledHonorariumRow {
  const designation = row.designation?.trim() || "";
  const name = row.name?.trim() || "";
  const isNoTax =
    EXEMPT_HONORARIUM_ROLES.includes(designation) || EXEMPT_HONORARIUM_ROLES.includes(name);

  const amount = nonNegativeNumber(row.amount);
  const tax = isNoTax ? 0 : Math.round(amount * TAX_RATE * 100) / 100;
  const stamp = amount >= STAMP_THRESHOLD ? STAMP_AMOUNT : 0;
  return { ...row, amount, tax, stamp, net: Math.max(0, amount - tax - stamp) };
}

export const VOUCHER_TYPE_META = [
  {
    slug: "nirbachoni",
    name: "নির্বাচনী পরীক্ষা",
    sections: { qs: true, adminDuty: true, invigilatorDuty: true, percentRows: false },
  },
  {
    slug: "incourse",
    name: "ইনকোর্স পরীক্ষা",
    sections: { qs: true, adminDuty: false, invigilatorDuty: true, percentRows: false },
  },
  {
    slug: "babosthapona-fee",
    name: "ব্যবস্থাপনা ফী",
    sections: { qs: false, adminDuty: false, invigilatorDuty: false, percentRows: true },
  },
  {
    slug: "bhorti-babosthapona-fee",
    name: "ভর্তি ব্যবস্থাপনা ফী",
    sections: { qs: false, adminDuty: false, invigilatorDuty: false, percentRows: true },
  },
  {
    slug: "registration-babosthapona-fee",
    name: "রেজিষ্ট্রেশন ব্যবস্থাপনা ফী",
    sections: { qs: false, adminDuty: false, invigilatorDuty: false, percentRows: true },
  },
  {
    slug: "kendro-fee",
    name: "কেন্দ্র ফী",
    sections: { qs: false, adminDuty: false, invigilatorDuty: false, percentRows: true },
  },
  {
    slug: "term-paper",
    name: "টার্ম পেপার",
    sections: { qs: false, adminDuty: false, invigilatorDuty: false, percentRows: true },
  },
  {
    slug: "bebaharik",
    name: "ব্যবহারিক পরীক্ষা",
    sections: { qs: false, adminDuty: false, invigilatorDuty: false, percentRows: false },
  },
  {
    slug: "mowkhik",
    name: "মৌখিক পরীক্ষা",
    sections: { qs: false, adminDuty: false, invigilatorDuty: false, percentRows: false },
  },
  {
    slug: "abedon",
    name: "টাকা উত্তোলনের আবেদন",
    sections: { qs: false, adminDuty: false, invigilatorDuty: false, percentRows: false },
  },
  {
    slug: "shikkha-sofor",
    name: "শিক্ষা সফর",
    sections: { qs: false, adminDuty: false, invigilatorDuty: false, percentRows: false },
  },
] as const;

export function detectVoucherSlug(idOrHint: string): string {
  const s = (idOrHint || "").trim();
  if (!s) return "nirbachoni";
  const normalizedSpell = s.replace(/রেজিস্ট্রেশন/g, "রেজিষ্ট্রেশন");
  const byExact = VOUCHER_TYPE_META.find(
    (v) => v.slug === normalizedSpell || v.name === normalizedSpell,
  );
  if (byExact) return byExact.slug;

  const sortedByLength = [...VOUCHER_TYPE_META].sort((a, b) => b.name.length - a.name.length);
  const byPartialName = sortedByLength.find(
    (v) => normalizedSpell.includes(v.name) || v.name.includes(normalizedSpell),
  );
  if (byPartialName) return byPartialName.slug;

  const lower = s.toLowerCase();
  const sortedBySlugLength = [...VOUCHER_TYPE_META].sort((a, b) => b.slug.length - a.slug.length);
  const byPartialSlug = sortedBySlugLength.find(
    (v) => lower.includes(v.slug) || v.slug.includes(lower),
  );
  if (byPartialSlug) return byPartialSlug.slug;

  const upper = normalizedSpell.toUpperCase();
  if (upper.includes("SHIKKHA") || upper.includes("SOFOR") || upper.includes("TOUR"))
    return "shikkha-sofor";
  if (upper.includes("NIRBACHONI") || upper.includes("TEST")) return "nirbachoni";
  if (upper.includes("INCOURSE")) return "incourse";
  if (upper.includes("PRACTICAL") || upper.includes("BEBAHARIK")) return "bebaharik";
  if (upper.includes("VIVA") || upper.includes("MOWKHIK")) return "mowkhik";
  if (
    upper.includes("REGISTRATION") ||
    /^REG(?:-|_|\b)/.test(upper) ||
    normalizedSpell.includes("রেজিষ্ট্রেশন")
  )
    return "registration-babosthapona-fee";
  if (upper.includes("ADMISSION") || upper.includes("BHORTI")) return "bhorti-babosthapona-fee";
  if (upper.includes("MANAGEMENT") || upper.includes("BABOSTHAPONA")) return "babosthapona-fee";
  if (upper.includes("CENTER") || upper.includes("KENDRO")) return "kendro-fee";
  if (upper.includes("TERM")) return "term-paper";
  if (upper.includes("ABEDON") || upper.includes("APP")) return "abedon";
  return "nirbachoni";
}

function asArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is Record<string, unknown> =>
      !!item && typeof item === "object" && !Array.isArray(item),
  );
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

export function computeVoucherHonorariumBreakdown(
  rawState: Record<string, unknown>,
  slugOrHint?: string,
) {
  const slug = detectVoucherSlug(str(rawState["slug"]) || slugOrHint || str(rawState["id"]));
  const meta = VOUCHER_TYPE_META.find((v) => v.slug === slug) ?? VOUCHER_TYPE_META[0]!;
  const sections = meta.sections;
  const expensesList = asArray(rawState["expenses"]).map((e) => ({
    amount: nonNegativeNumber(e["amount"]),
    taxRate: nonNegativeNumber(e["taxRate"]),
  }));
  const qsList = asArray(rawState["qs"]);
  const adminList = asArray(rawState["admin"]);
  const dutyList = asArray(rawState["duty"]);
  const percentList = asArray(rawState["percentRows"]);
  const earningsList = asArray(rawState["earnings"]).map((e) => ({
    amount: e["amount"],
    studentCount: e["studentCount"],
    rate: e["rate"],
  }));

  const questionRate = nonNegativeNumber(rawState["questionRate"]);
  const scriptRate = nonNegativeNumber(rawState["scriptRate"]);

  const totals = calculateVoucherTotals(
    {
      slug,
      studentCount: rawState["studentCount"],
      perStudent: rawState["perStudent"],
      earnings: earningsList,
      expenses: expensesList,
      qs: qsList.map((q) => ({ questions: q["questions"], scripts: q["scripts"] })),
      questionRate,
      scriptRate,
    },
    slug,
  );

  const qsRows = sections.qs
    ? qsList.map((r) => {
        const questions = nonNegativeNumber(r["questions"]);
        const evaluatedScripts = questions * nonNegativeNumber(r["scripts"]);
        return {
          ...settleHonorariumRow({
            id: str(r["id"]),
            name: str(r["name"]),
            designation: str(r["designation"]),
            amount: questionScriptAmount(
              { questions: r["questions"], scripts: r["scripts"] },
              questionRate,
              scriptRate,
            ),
          }),
          questions,
          scripts: evaluatedScripts,
        };
      })
    : [];

  const totalAdminPercent = adminList.reduce((acc, a) => acc + nonNegativeNumber(a["percent"]), 0);
  const adminRows = sections.adminDuty
    ? adminList.map((a) =>
        settleHonorariumRow({
          id: str(a["id"]),
          name: str(a["name"]),
          designation: str(a["designation"]),
          amount:
            totalAdminPercent > 0
              ? (totals.pool35 * nonNegativeNumber(a["percent"])) / totalAdminPercent
              : 0,
        }),
      )
    : [];

  const dutyWeight = (d: Record<string, unknown>) =>
    nonNegativeNumber(d["duties"]) * (str(d["role"]) === "teacher" ? 1 : 0.5);
  const totalDutyWeight = dutyList.reduce((acc, d) => acc + dutyWeight(d), 0);
  const unitRate = totalDutyWeight > 0 ? totals.pool63 / totalDutyWeight : 0;
  const dutyRows = sections.invigilatorDuty
    ? dutyList.map((d) =>
        settleHonorariumRow({
          id: str(d["id"]),
          name: str(d["name"]),
          designation: str(d["designation"]),
          amount: unitRate * dutyWeight(d),
        }),
      )
    : [];

  const totalRatio = percentList.reduce((acc, p) => acc + nonNegativeNumber(p["percent"]), 0);
  const percentRows = sections.percentRows
    ? percentList.map((p) =>
        settleHonorariumRow({
          id: str(p["id"]),
          name: str(p["name"]),
          designation: str(p["designation"]),
          amount:
            totalRatio > 0
              ? (totals.distributable / totalRatio) * nonNegativeNumber(p["percent"])
              : 0,
        }),
      )
    : [];

  const honorariumTaxTotal = [...adminRows, ...qsRows, ...dutyRows, ...percentRows].reduce(
    (acc, r) => acc + r.tax,
    0,
  );
  const expenseTax10to20Total = expensesList
    .filter((e) => e.amount > 0 && e.taxRate >= 0.1)
    .reduce((acc, e) => acc + Math.round(e.amount * e.taxRate), 0);

  return {
    slug,
    typeName: meta.name,
    adminRows,
    qsRows,
    dutyRows,
    percentRows,
    honorariumTaxTotal,
    tax10to20Total: honorariumTaxTotal + expenseTax10to20Total,
  };
}
