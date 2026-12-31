import { useState, useMemo } from "react";
import { useAtom } from "jotai";
import { orgInfoAtom } from "@/lib/config";
import { notifyFeedback } from "@/lib/feedback";
import { VoucherQRCode, makeVerifyUrl } from "@/components/VoucherQRCode";
import {
  ACHALLAN_PORTAL_URL,
  achallanProfileAtom,
  AchallanConsoleModal,
  copyTextSafe,
  type CategoryAmountContext,
} from "@/components/AchallanConsoleModal";
import {
  buildAchallanConsoleComment,
  buildAchallanPayloadData,
  ceilChallanTaka,
  CHALLAN_CATEGORY_SHORT,
  generateAchallanConsoleScript,
  mergeAchallanProfile,
  type ChallanCategoryKey,
} from "@/lib/challan-console";
import {
  yearToCode,
  codeToYear,
  makeFullChallanNumber,
  getDefaultChallanYear,
  getChallanYearList,
  parseChallanEntryText,
  localDateToIsoDate,
} from "@/lib/challan-utils";
export { yearToCode, codeToYear, makeFullChallanNumber, getDefaultChallanYear, getChallanYearList };

/* =============================================================================
 *  ই-চালান (e-Challan) কনস্ট্যান্ট ও অফিসিয়াল ইউআরএল
 * ========================================================================== */

export const DRAFT_CHALLAN_BASE_URL =
  "https://www.achallan.gov.bd/acs/general/ChallanSlipDraftViewPage?challanNo=";

export const VERIFY_CHALLAN_BASE_URL =
  "https://challanverification.finance.gov.bd/echalan/details.php?challanNo=";

export type ChallanItem = {
  year: string; // যেমন: "2025-2026"
  serial: string; // যেমন: "0013566489"
  fullCode: string; // যেমন: "2526-0013566489"
  date?: string; // চালানের তারিখ (ঐচ্ছিক)
  amount?: number; // চালানের টাকার পরিমাণ (ঐচ্ছিক)
};

export type VoucherChallans = {
  vat?: ChallanItem;
  tax5?: ChallanItem;
  tax10?: ChallanItem;
  vatItems?: Record<string, ChallanItem>;
  tax5Items?: Record<string, ChallanItem>;
};

/** সরকারি সাইট থেকে ড্রাফট চালান ওপেন ও প্রিন্ট ডায়ালগ কল */
export function openDraftChallan(challanNo: string) {
  if (!challanNo) {
    notifyFeedback.error("চালান নম্বর পাওয়া যায়নি", "অনুগ্রহ করে চালান নম্বর দিন।");
    return;
  }
  const url = DRAFT_CHALLAN_BASE_URL + encodeURIComponent(challanNo);
  const draftWindow = window.open(
    url,
    "DraftChallanWindow",
    "width=1100,height=850,menubar=no,toolbar=no,location=yes,status=yes,scrollbars=yes,resizable=yes",
  );

  if (!draftWindow) {
    notifyFeedback.error(
      "পপ-আপ ব্লক করা হয়েছে",
      "ব্রাউজার সেটিংসে গিয়ে এই ওয়েবসাইটের জন্য Pop-up allow করুন।",
    );
    return;
  }

  notifyFeedback.info("Draft Challan ওপেন হচ্ছে...", `চালান নং: ${challanNo}`);
  setTimeout(() => {
    try {
      draftWindow.focus();
      draftWindow.print();
    } catch (e) {
      console.log("Auto-print restriction:", e);
    }
  }, 1600);
}

/** সরকারি সাইটে চালান ভেরিফিকেশন পেজ ওপেন */
export function openVerifyChallan(challanNo: string) {
  if (!challanNo) {
    notifyFeedback.error("চালান নম্বর পাওয়া যায়নি", "অনুগ্রহ করে চালান নম্বর দিন।");
    return;
  }
  const url = VERIFY_CHALLAN_BASE_URL + encodeURIComponent(challanNo);
  window.open(url, "_blank", "noopener,noreferrer");
  notifyFeedback.success("চালান ভেরিফিকেশন পেজ ওপেন হয়েছে", `চালান নং: ${challanNo}`);
}

/* =============================================================================
 *  ই-চালান কুইক পোর্টাল মডাল (e-Challan Portal Modal)
 *  ব্যবহারকারীর নিজস্ব কোড অনুযায়ী যে কোনো ড্রাফট চালান সার্চ ও ভেরিফাই
 * ========================================================================== */

export function ChallanPortalModal({
  isOpen,
  onClose,
  initialYear,
  initialSerial,
}: {
  isOpen: boolean;
  onClose: () => void;
  initialYear?: string | undefined;
  initialSerial?: string | undefined;
}) {
  const years = useMemo(() => getChallanYearList(), []);
  const defYear = initialYear || getDefaultChallanYear();

  // Draft state
  const [draftYear, setDraftYear] = useState(defYear);
  const [draftSerial, setDraftSerial] = useState(initialSerial || "");

  // Verify state
  const [verifyYear, setVerifyYear] = useState(defYear);
  const [verifySerial, setVerifySerial] = useState(initialSerial || "");

  const fullDraftCode = makeFullChallanNumber(draftYear, draftSerial);
  const fullVerifyCode = makeFullChallanNumber(verifyYear, verifySerial);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-card text-card-foreground rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden border border-border">
        {/* Modal Header */}
        <div className="p-4 px-6 border-b border-border flex justify-between items-center bg-secondary/80">
          <div className="flex items-center gap-3">
            <span className="text-2xl p-2 rounded-xl bg-primary/10 text-primary">🧾</span>
            <div>
              <h2 className="text-xl font-bold leading-tight">e-Challan Portal</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Draft Challan Search &amp; Official Challan Verification
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              onClose();
              notifyFeedback.close("ই-চালান পোর্টাল উইন্ডো বন্ধ করা হয়েছে।");
            }}
            className="text-muted-foreground hover:text-foreground text-xl p-1.5 rounded-lg hover:bg-muted transition-colors cursor-pointer"
            title="বন্ধ করুন"
          >
            ✕
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {/* সরকারি চালান এন্ট্রি ও জমার মূল পোর্টাল লিংক */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 dark:bg-emerald-950/20 dark:border-emerald-900 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl">🏛️</span>
              <div>
                <h4 className="font-bold text-emerald-950 dark:text-emerald-200 text-sm">
                  সরকারি স্বয়ংক্রিয় এ-চালান পোর্টাল (achallan.gov.bd)
                </h4>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  অনলাইনে নতুন সরকারি ট্রেজারি চালান এন্ট্রি ও সোনালী ব্যাংক/বিকাশ দিয়ে জমা দেওয়ার
                  মূল সরকারি সাইট।
                </p>
              </div>
            </div>
            <a
              href="https://www.achallan.gov.bd"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1 shadow-2xs transition"
            >
              <span>চালান সাইটে যান</span>
              <span>↗</span>
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* ১. ড্রাফট চালান */}
            <div className="bg-background rounded-xl p-5 border border-border shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2.5 mb-2">
                  <span className="p-2 rounded-lg bg-emerald-50 text-emerald-700 text-lg">📄</span>
                  <h3 className="font-bold text-base text-foreground">Draft Challan</h3>
                </div>
                <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
                  Challan Year এবং Challan Number দিন। সরকারি aChallan সাইট থেকে ড্রাফট চালান ওপেন
                  হবে এবং স্বয়ংক্রিয় প্রিন্ট ডায়ালগ আসবে।
                </p>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-muted-foreground">
                      Challan Year
                    </label>
                    <select
                      className="input w-full text-xs py-2 bg-card cursor-pointer"
                      value={draftYear}
                      onChange={(e) => setDraftYear(e.target.value)}
                    >
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y} ({yearToCode(y)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-1 text-muted-foreground">
                      Challan Number (Serial)
                    </label>
                    <input
                      type="text"
                      className="input w-full text-xs py-2 font-mono"
                      placeholder="যেমন: 0013566489"
                      value={draftSerial}
                      onChange={(e) => setDraftSerial(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && fullDraftCode) {
                          openDraftChallan(fullDraftCode);
                        }
                      }}
                    />
                  </div>

                  <div className="p-2.5 rounded-lg bg-muted/60 text-xs font-mono text-muted-foreground border border-border/60">
                    Full Code:{" "}
                    <strong className="text-emerald-700 dark:text-emerald-400 font-bold">
                      {fullDraftCode || "—"}
                    </strong>
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="button w-full mt-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs py-2.5 font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm transition-all"
                disabled={!fullDraftCode}
                onClick={() => openDraftChallan(fullDraftCode)}
              >
                <span>🔍</span> Search &amp; Print Draft Challan
              </button>
            </div>

            {/* ২. চালান ভেরিফিকেশন */}
            <div className="bg-background rounded-xl p-5 border border-border shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2.5 mb-2">
                  <span className="p-2 rounded-lg bg-blue-50 text-blue-700 text-lg">✅</span>
                  <h3 className="font-bold text-base text-foreground">Challan Verification</h3>
                </div>
                <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
                  Challan Year এবং Challan Number দিয়ে অর্থ মন্ত্রণালয়ের সরকারি চালান ভেরিফিকেশন পেজ
                  সরাসরি ওপেন করুন।
                </p>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1 text-muted-foreground">
                      Challan Year
                    </label>
                    <select
                      className="input w-full text-xs py-2 bg-card cursor-pointer"
                      value={verifyYear}
                      onChange={(e) => setVerifyYear(e.target.value)}
                    >
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y} ({yearToCode(y)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-1 text-muted-foreground">
                      Challan Number (Serial)
                    </label>
                    <input
                      type="text"
                      className="input w-full text-xs py-2 font-mono"
                      placeholder="যেমন: 0013566489"
                      value={verifySerial}
                      onChange={(e) => setVerifySerial(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && fullVerifyCode) {
                          openVerifyChallan(fullVerifyCode);
                        }
                      }}
                    />
                  </div>

                  <div className="p-2.5 rounded-lg bg-muted/60 text-xs font-mono text-muted-foreground border border-border/60">
                    Full Code:{" "}
                    <strong className="text-blue-700 dark:text-blue-400 font-bold">
                      {fullVerifyCode || "—"}
                    </strong>
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="button w-full mt-4 bg-blue-600 hover:bg-blue-700 text-white text-xs py-2.5 font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm transition-all"
                disabled={!fullVerifyCode}
                onClick={() => openVerifyChallan(fullVerifyCode)}
              >
                <span>✅</span> Verify Challan
              </button>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-3 px-6 bg-secondary/50 border-t border-border flex justify-between items-center text-xs text-muted-foreground">
          <span>ই-চালান পোর্টাল • সোনালী ব্যাংক ও সরকারি রাজস্ব ট্র্যাকিং</span>
          <button
            onClick={() => {
              onClose();
              notifyFeedback.close();
            }}
            className="px-3 py-1.5 bg-muted hover:bg-muted/80 rounded font-medium text-foreground cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </div>
      </div>
    </div>
  );
}

/* =============================================================================
 *  ভাউচারের চালান সেকশন (শুধুমাত্র ওয়েব এন্ট্রি পেজে থাকবে, প্রিন্টে থাকবে না)
 * ========================================================================== */

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
const toBnDigits = (v: number | string) =>
  String(v).replace(/\d/g, (d) => BN_DIGITS[Number(d)] || d);

const formatMoney = (n: number) => {
  const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
  return toBnDigits(
    rounded.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  );
};

export type ItemizedExpenseChallan = {
  id: string;
  name: string;
  voucherNo?: string;
  baseAmount: number;
  rate: number;
  amount: number;
};

function SingleChallanCard({
  title,
  subtitle,
  badgeText,
  badgeClass,
  btnDraftClass,
  btnVerifyClass,
  item,
  onChange,
  years,
  taxAmount = 0,
  consoleCategory,
  consoleComment = "",
  onOpenConsoleModal,
}: {
  title: string;
  subtitle?: string;
  badgeText: string;
  badgeClass: string;
  btnDraftClass: string;
  btnVerifyClass: string;
  item: ChallanItem;
  onChange: (updated: ChallanItem) => void;
  years: string[];
  taxAmount?: number;
  consoleCategory: ChallanCategoryKey;
  consoleComment?: string;
  onOpenConsoleModal?: (category: ChallanCategoryKey) => void;
}) {
  const [rawConsoleProfile] = useAtom(achallanProfileAtom);
  const [orgInfo] = useAtom(orgInfoAtom);
  const [copiedKey, setCopiedKey] = useState<string>("");
  const optionsList = useMemo(() => {
    if (item.year && !years.includes(item.year)) {
      const copy = [...years, item.year];
      copy.sort().reverse();
      return copy;
    }
    return years;
  }, [years, item.year]);

  const todayIso = localDateToIsoDate(new Date());
  const effectiveDate = item.date || todayIso;
  const fullCode = makeFullChallanNumber(item.year, item.serial);

  const markCopied = (key: string) => {
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? "" : prev)), 2000);
  };

  const handleCopy = async (key: string, value: string, label: string) => {
    const ok = await copyTextSafe(value);
    if (ok) {
      markCopied(key);
      notifyFeedback.success(
        `${label} কপি হয়েছে`,
        `কপি: ${value} — এ-চালান পেজে Ctrl+V দিয়ে পেস্ট করুন।`,
      );
    } else {
      notifyFeedback.error("কপি করা যায়নি", `ম্যানুয়ালি কপি করুন: ${value}`);
    }
  };

  const handleCopyConsoleScript = async (openPortal: boolean) => {
    const profile = mergeAchallanProfile(rawConsoleProfile);
    const payload = buildAchallanPayloadData({
      category: consoleCategory,
      profile,
      amount: taxAmount,
      comment: consoleComment,
      collegeHint: orgInfo.college,
    });
    const script = generateAchallanConsoleScript(
      payload,
      `⚡ A-Challan (${CHALLAN_CATEGORY_SHORT[consoleCategory]})`,
    );
    const ok = await copyTextSafe(script);
    if (openPortal) {
      window.open(ACHALLAN_PORTAL_URL, "_blank", "noopener,noreferrer");
    }
    if (ok) {
      markCopied(openPortal ? "consolePortal" : "console");
      const missingVatCode = consoleCategory === "vat" && !payload.inst1;
      notifyFeedback.success(
        openPortal
          ? "কনসোল স্ক্রিপ্ট কপি ও এ-চালান ওপেন হয়েছে"
          : "এ-চালান কনসোল স্ক্রিপ্ট কপি হয়েছে",
        missingVatCode
          ? "এ-চালান সাইটে F12 → Console এ পেস্ট করে Enter দিন। ভ্যাট কোড সেভ করতে '⚙️ কনসোল সেটআপ' ব্যবহার করুন।"
          : "এ-চালান সাইটে F12 (বা Ctrl+Shift+J) → Console এ Ctrl+V → Enter চাপলেই প্যানেল চলে আসবে।",
      );
    } else {
      notifyFeedback.error(
        "সরাসরি কপি করা যায়নি",
        "'⚙️ কনসোল সেটআপ' বাটনে ক্লিক করে কোড কপি করুন।",
      );
    }
  };

  const applyParsedOrRawText = (
    rawText: string,
    allowBareSerial: boolean,
    fillTodayIfBlank: boolean,
  ) => {
    const parsed = parseChallanEntryText(rawText, item.year, allowBareSerial);
    if (parsed) {
      const nextDate =
        parsed.date || item.date || (fillTodayIfBlank ? localDateToIsoDate(new Date()) : undefined);
      onChange({
        year: parsed.year,
        serial: parsed.serial,
        fullCode: parsed.fullCode,
        ...(nextDate !== undefined ? { date: nextDate } : {}),
        ...(item.amount !== undefined ? { amount: item.amount } : {}),
      });
      return parsed;
    }
    return null;
  };

  const handlePasteFromClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        notifyFeedback.info(
          "ক্লিপবোর্ড পড়া যাচ্ছে না",
          "চালান নম্বর (Serial) বক্সে ক্লিক করে সরাসরি Ctrl+V চাপুন।",
        );
        return;
      }
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        notifyFeedback.error("ক্লিপবোর্ড ফাঁকা", "আগে এ-চালান থেকে চালান কোডটি কপি করুন।");
        return;
      }
      const parsed = applyParsedOrRawText(clipText, true, true);
      if (!parsed) {
        notifyFeedback.error(
          "চালান কোড চেনা যায়নি",
          "ক্লিপবোর্ডে 2627-0013566489 ফরম্যাটের চালান নম্বর পাওয়া যায়নি।",
        );
        return;
      }
      notifyFeedback.success(
        "চালান তথ্য বসে গেছে",
        `কোড: ${parsed.fullCode}${parsed.date ? ` • তারিখ: ${parsed.date}` : ""}`,
      );
    } catch {
      notifyFeedback.info(
        "ক্লিপবোর্ড অনুমোদন প্রয়োজন",
        "সরাসরি চালান নম্বর (Serial) বক্সে Ctrl+V চাপলেও অটো বসে যাবে।",
      );
    }
  };

  const handleUpdate = (patch: Partial<ChallanItem>) => {
    if (patch.serial !== undefined) {
      const parsed = applyParsedOrRawText(patch.serial, false, true);
      if (parsed) return;
    }

    const year = patch.year !== undefined ? patch.year : item.year;
    const serial = patch.serial !== undefined ? patch.serial : item.serial;
    const cleanSerial = serial.trim();
    const date =
      patch.date !== undefined ? patch.date : item.date || (cleanSerial ? todayIso : undefined);
    let effectiveYear = year;

    // যদি পুরো চালান কোড একবারে পেস্ট করা হয় (যেমন: 2526-0013566489)
    const m = cleanSerial.match(/^(\d{4})[-–](\d+)$/);
    if (m && m[1] && m[2]) {
      const detectedYear = codeToYear(m[1]);
      if (detectedYear) {
        effectiveYear = detectedYear;
      }
    }

    const calculatedFullCode = makeFullChallanNumber(effectiveYear, cleanSerial);

    onChange({
      year: effectiveYear,
      serial: cleanSerial,
      fullCode: calculatedFullCode,
      ...(date !== undefined ? { date } : {}),
      ...(item.amount !== undefined ? { amount: item.amount } : {}),
    });
  };

  return (
    <div className="bg-background rounded-xl p-4 border border-border/80 hover:border-primary/40 transition-colors shadow-sm">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-bold text-foreground">{title}</h4>
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded border ${badgeClass}`}>
              {badgeText}
            </span>
          </div>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!fullCode}
            onClick={() => openDraftChallan(fullCode)}
            className={`button text-xs py-1.5 px-3 font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 transition-all ${btnDraftClass}`}
            title="ড্রাফট চালান ওপেন করুন ও প্রিন্ট দিন"
          >
            <span>🔍</span> ড্রাফট চালান দেখুন / প্রিন্ট
          </button>
          <button
            type="button"
            disabled={!fullCode}
            onClick={() => openVerifyChallan(fullCode)}
            className={`button text-xs py-1.5 px-3 font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 transition-all ${btnVerifyClass}`}
            title="সরকারি চালান যাচাই পেজ ওপেন করুন"
          >
            <span>✅</span> ভেরিফাই
          </button>
        </div>
      </div>

      {/* এ-চালান কনসোল স্ক্রিপ্ট ও কোড পেস্ট শর্টকাট বার */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-secondary/40 px-3 py-2 text-xs">
        <span className="font-semibold text-foreground/90">⚡ এ-চালান অটো এন্ট্রি:</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyConsoleScript(false)}
            className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-slate-800 cursor-pointer transition-colors"
            title="achallan.gov.bd DevTools Console-এ পেস্ট করার পূর্ণাঙ্গ অটো-ফিল স্ক্রিপ্ট কপি করুন"
          >
            {copiedKey === "console" ? "✓ কনসোল স্ক্রিপ্ট কপি!" : "🖥️ কনসোল স্ক্রিপ্ট কপি"}
          </button>
          <button
            type="button"
            onClick={() => void handleCopyConsoleScript(true)}
            className="rounded border border-sky-700/50 bg-sky-950 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-900 cursor-pointer transition-colors"
            title="কনসোল স্ক্রিপ্ট কপি করে achallan.gov.bd ওপেন করুন"
          >
            {copiedKey === "consolePortal"
              ? "✓ স্ক্রিপ্ট কপি • খুলছে ↗"
              : "⚡ স্ক্রিপ্ট কপি ও ওপেন ↗"}
          </button>
          {onOpenConsoleModal ? (
            <button
              type="button"
              onClick={() => onOpenConsoleModal(consoleCategory)}
              className="rounded border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer transition-colors"
              title="কনসোল প্রোফাইল (কলেজ/ট্যাক্স কোড, নাম, মোবাইল) দেখুন বা পরিবর্তন করুন"
            >
              ⚙️ কনসোল সেটআপ
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void handlePasteFromClipboard()}
            className="rounded border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary hover:text-primary-foreground cursor-pointer transition-colors"
            title="এ-চালান থেকে কপি করা কোড বা স্লিপ টেক্সট এক ক্লিকে এখানে বসান"
          >
            📥 চালান কোড পেস্ট করুন
          </button>
        </div>
      </div>

      {/* Input Fields */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-border/50 text-xs">
        {/* Year */}
        <div>
          <label className="block text-muted-foreground font-semibold mb-1">
            চালান অর্থবছর (Year)
          </label>
          <select
            className="input w-full text-xs py-1.5 h-9 bg-card cursor-pointer"
            value={item.year}
            onChange={(e) => handleUpdate({ year: e.target.value })}
          >
            {optionsList.map((y) => (
              <option key={y} value={y}>
                {y} ({yearToCode(y)})
              </option>
            ))}
          </select>
        </div>

        {/* Serial */}
        <div>
          <label className="block text-muted-foreground font-semibold mb-1">
            চালান নম্বর (Serial)
          </label>
          <input
            type="text"
            className="input w-full text-xs py-1.5 h-9 font-mono"
            placeholder="যেমন: 0013566489 বা কোড পেস্ট করুন"
            value={item.serial}
            onPaste={(e) => {
              const pasted = e.clipboardData?.getData("text");
              if (pasted && applyParsedOrRawText(pasted, true, true)) {
                e.preventDefault();
                notifyFeedback.success("কপি করা চালান নম্বর বসে গেছে!");
              }
            }}
            onChange={(e) => handleUpdate({ serial: e.target.value })}
          />
        </div>

        {/* Date */}
        <div>
          <label className="block text-muted-foreground font-semibold mb-1">
            চালানের তারিখ (Date)
          </label>
          <input
            type="date"
            className="input w-full text-xs py-1.5 h-9 bg-card"
            value={effectiveDate}
            onChange={(e) => handleUpdate({ date: e.target.value })}
          />
        </div>

        {/* Full Code Preview */}
        <div>
          <label className="block text-muted-foreground font-semibold mb-1">
            পূর্ণাঙ্গ চালান কোড (Full Code)
          </label>
          <div className="h-9 pl-3 pr-1.5 flex items-center justify-between gap-2 bg-muted/60 rounded-lg border border-border/60 font-mono text-xs font-bold text-foreground">
            <span className="truncate">
              {fullCode ? (
                <span className="text-primary font-bold">{fullCode}</span>
              ) : (
                <span className="text-muted-foreground italic font-normal">নম্বর দিন...</span>
              )}
            </span>
            {fullCode ? (
              <button
                type="button"
                onClick={() => void handleCopy("full", fullCode, "পূর্ণাঙ্গ চালান কোড")}
                className="shrink-0 rounded border border-border bg-card px-2 py-0.5 font-sans text-[10px] font-semibold text-foreground hover:bg-secondary cursor-pointer"
                title="পূর্ণাঙ্গ চালান কোড কপি করুন"
              >
                {copiedKey === "full" ? "✓" : "কপি"}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export type ChallanBreakdownItem = {
  label: string;
  amount?: number;
  rate?: number;
  tax: number;
};

function BreakdownBadges({
  title,
  items,
  colorClass = "text-primary",
}: {
  title: string;
  items?: ChallanBreakdownItem[];
  colorClass?: string;
}) {
  if (!items || items.length === 0) return null;
  return (
    <div className="p-3 bg-card rounded-lg border border-border text-xs mt-2.5">
      <div className="font-semibold text-muted-foreground mb-1.5 flex items-center gap-1.5">
        <span>📋</span> {title}:
      </div>
      <div className="flex flex-wrap gap-2">
        {items.map((b, i) => (
          <span
            key={i}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-secondary/70 border border-border/80 text-foreground"
          >
            <span>{b.label}</span>
            {b.rate !== undefined && (
              <span className="text-[10px] text-muted-foreground font-semibold">
                ({toBnDigits(Math.round(b.rate * 100))}%)
              </span>
            )}
            <strong className={`font-mono ${colorClass}`}>৳{formatMoney(b.tax)}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

export function VoucherChallanSection({
  challans,
  onChange,
  vatTotal = 0,
  vatBreakdown = [],
  tax5to9Total = 0,
  tax5to9Breakdown = [],
  tax10to20Total = 0,
  tax10to20Breakdown = [],
  // Fallbacks
  vatAmount = 0,
  tax5Amount = 0,
  tax10Amount = 0,
  // ভাউচার ও কিউআর কোড ট্র্যাকিং
  voucherId,
  examName,
  classLevel,
  slug,
  date,
}: {
  challans?: VoucherChallans | undefined;
  onChange: (updated: VoucherChallans) => void;
  vatTotal?: number;
  vatBreakdown?: ChallanBreakdownItem[];
  tax5to9Total?: number;
  tax5to9Breakdown?: ChallanBreakdownItem[];
  tax10to20Total?: number;
  tax10to20Breakdown?: ChallanBreakdownItem[];
  vatAmount?: number;
  tax5Amount?: number;
  tax10Amount?: number;
  voucherId?: string;
  examName?: string;
  classLevel?: string;
  slug?: string;
  date?: string;
}) {
  const [orgInfo] = useAtom(orgInfoAtom);
  const [portalModalOpen, setPortalModalOpen] = useState(false);
  const [consoleModalState, setConsoleModalState] = useState<{
    open: boolean;
    category: ChallanCategoryKey;
  }>({ open: false, category: "tax10" });
  const years = useMemo(() => getChallanYearList(), []);
  const defYear = getDefaultChallanYear();

  // ১. ভ্যাটের সকল টাকা একসাথে (Single combined VAT challan — পয়সা থাকলে পূর্ণ টাকায় ঊর্ধ্বমুখী)
  const effectiveVat = vatTotal || vatAmount || 0;
  const payableVat = ceilChallanTaka(effectiveVat);
  const currentVat = challans?.vat || {
    year: defYear,
    serial: "",
    fullCode: "",
    amount: payableVat,
  };
  const updateVat = (updated: ChallanItem) => {
    onChange({
      ...challans,
      vat: updated,
    });
  };

  // ২. ৫% - ৯% ট্যাক্স সকল টাকা একসাথে (Single combined Tax 5-9% challan)
  const effectiveTax5to9 = tax5to9Total || tax5Amount || 0;
  const payableTax5to9 = ceilChallanTaka(effectiveTax5to9);
  const currentTax5 = challans?.tax5 || {
    year: defYear,
    serial: "",
    fullCode: "",
    amount: payableTax5to9,
  };
  const updateTax5 = (updated: ChallanItem) => {
    onChange({
      ...challans,
      tax5: updated,
    });
  };

  // ৩. ১০% - ২০% ট্যাক্স সকল টাকা একসাথে (Single combined Tax 10-20% challan)
  const effectiveTax10to20 = tax10to20Total || tax10Amount || 0;
  const payableTax10to20 = ceilChallanTaka(effectiveTax10to20);
  const currentTax10 = challans?.tax10 || {
    year: defYear,
    serial: "",
    fullCode: "",
    amount: payableTax10to20,
  };
  const updateTax10 = (updated: ChallanItem) => {
    onChange({
      ...challans,
      tax10: updated,
    });
  };

  const grandTaxTotal = payableVat + payableTax5to9 + payableTax10to20;

  const formatPayableChallanLabel = (exact: number, payable: number) => {
    const exactRounded = Math.round((exact + Number.EPSILON) * 100) / 100;
    return exactRounded !== payable
      ? `৳${toBnDigits(payable)}/- (হিসাব: ৳${formatMoney(exact)})`
      : `৳${toBnDigits(payable)}/-`;
  };

  const consoleCategoryContexts = useMemo<Record<ChallanCategoryKey, CategoryAmountContext>>(
    () => ({
      vat: {
        amount: payableVat,
        comment: buildAchallanConsoleComment({
          examName,
          classLevel,
          category: "vat",
          breakdown: vatBreakdown,
        }),
      },
      tax5: {
        amount: payableTax5to9,
        comment: buildAchallanConsoleComment({
          examName,
          classLevel,
          category: "tax5",
          breakdown: tax5to9Breakdown,
        }),
      },
      tax10: {
        amount: payableTax10to20,
        comment: buildAchallanConsoleComment({
          examName,
          classLevel,
          category: "tax10",
          breakdown: tax10to20Breakdown,
        }),
      },
    }),
    [
      payableVat,
      payableTax5to9,
      payableTax10to20,
      vatBreakdown,
      tax5to9Breakdown,
      tax10to20Breakdown,
      examName,
      classLevel,
    ],
  );

  const defaultConsoleCategory: ChallanCategoryKey =
    effectiveTax10to20 > 0 ? "tax10" : effectiveTax5to9 > 0 ? "tax5" : "vat";

  const openConsoleModal = (category: ChallanCategoryKey = defaultConsoleCategory) => {
    setConsoleModalState({ open: true, category });
  };

  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-sm print:hidden">
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-border/80 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-2xl">🏛️</span>
            <div>
              <h2 className="text-lg font-bold text-card-foreground">
                সরকারি কোষাগারে ই-চালান (e-Challan) ট্র্যাকিং ও সংরক্ষণ
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                সরকারি রাজস্ব নিয়ম অনুযায়ী ৩টি চালান: <strong>১. ভ্যাট (সকল ভ্যাট একসাথে)</strong> •{" "}
                <strong>২. সরবরাহ কর (৫% - ৯% কর একসাথে)</strong> •{" "}
                <strong>৩. সম্মানী কর (১০% - ২০% কর একসাথে)</strong>
              </p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {grandTaxTotal > 0 && (
            <span className="text-xs font-bold px-3 py-1.5 rounded-lg bg-primary/10 text-primary border border-primary/20">
              মোট সরকারি রাজস্ব: ৳{toBnDigits(grandTaxTotal)}/-
            </span>
          )}
          <a
            href="https://www.achallan.gov.bd"
            target="_blank"
            rel="noopener noreferrer"
            className="button text-xs py-1.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors font-semibold"
            title="সরকারি স্বয়ংক্রিয় এ-চালান সাইট ওপেন করুন (achallan.gov.bd)"
          >
            <span>🏛️</span> সরকারি এ-চালান সাইট (achallan.gov.bd) ↗
          </a>
          <button
            type="button"
            onClick={() => openConsoleModal()}
            className="button text-xs py-1.5 px-3 bg-slate-900 hover:bg-slate-800 text-sky-300 flex items-center gap-1.5 cursor-pointer border border-slate-700 transition-colors font-semibold"
            title="এ-চালান কনসোল অটো-ফিল স্ক্রিপ্ট ও প্রোফাইল সেটআপ খুলুন"
          >
            <span>🖥️</span> কনসোল অটো-এন্ট্রি
          </button>
          <button
            type="button"
            onClick={() => setPortalModalOpen(true)}
            className="button text-xs py-1.5 px-3 bg-secondary hover:bg-secondary/80 text-secondary-foreground flex items-center gap-1.5 cursor-pointer border border-border transition-colors font-semibold"
          >
            <span>🧾</span> ই-চালান পোর্টাল (Quick Tool)
          </button>
        </div>
      </div>

      {/* ভাউচার ও চালানের ডিজিটাল সত্যতা যাচাই QR কোড প্রিভিউ বক্স */}
      {voucherId && (
        <div className="mb-6 p-4 rounded-xl border border-primary/25 bg-primary/5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <VoucherQRCode
              voucherId={voucherId}
              vatCode={currentVat.fullCode}
              tax5Code={currentTax5.fullCode}
              tax10Code={currentTax10.fullCode}
              size={50}
            />
            <div>
              <div className="flex items-center gap-1.5 font-bold text-sm text-foreground">
                <span>🛡️</span>
                <span>ভাউচার ও চালান অনলাইন সত্যতা যাচাই (স্মার্ট QR কোড)</span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 max-w-xl">
                অনলাইন ভেরিফিকেশন পোর্টালে এই ভাউচার ও সংশ্লিষ্ট সরকারি ট্রেজারি চালানের তথ্য সরাসরি
                যাচাই করার অফিশিয়াল পোর্টাল লিংক।
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={makeVerifyUrl({
                voucherId,
                vatCode: currentVat.fullCode,
                tax5Code: currentTax5.fullCode,
                tax10Code: currentTax10.fullCode,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 text-xs font-bold rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <span>🔍</span>
              <span>যাচাই পোর্টাল প্রিভিউ দেখুন</span>
            </a>
          </div>
        </div>
      )}

      <div className="space-y-6">
        {/* ১. ভ্যাট (VAT) চালান — সকল ভ্যাট একসাথে */}
        {effectiveVat > 0 && (
          <div className="space-y-3 p-4 rounded-xl bg-emerald-50/40 dark:bg-emerald-950/15 border border-emerald-200/80 dark:border-emerald-900/60">
            <div className="flex items-center justify-between pb-2 border-b border-emerald-200/60 dark:border-emerald-900/40">
              <div className="flex items-center gap-2">
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-600"></span>
                <h3 className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                  খাত ১: মূসক / ভ্যাট (VAT) চালান — সকল ভ্যাট একসাথে একটি ট্রেজারি চালান
                </h3>
              </div>
              <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                সর্বমোট ভ্যাট: {formatPayableChallanLabel(effectiveVat, payableVat)}
              </span>
            </div>

            <SingleChallanCard
              title="মূল্য সংযোজন কর (মূসক / VAT) চালান"
              subtitle="ভাউচারের সকল পণ্য ও সেবা ক্রয়ের মোট ভ্যাট (একত্রে ট্রেজারি চালানে জমা)"
              badgeText={`নির্ধারিত মোট ভ্যাট: ${formatPayableChallanLabel(effectiveVat, payableVat)} টাকা`}
              badgeClass="bg-emerald-100 text-emerald-800 border-emerald-300"
              btnDraftClass="bg-emerald-600 hover:bg-emerald-700 text-white"
              btnVerifyClass="bg-emerald-100 text-emerald-800 hover:bg-emerald-200 border border-emerald-300"
              item={currentVat}
              onChange={updateVat}
              years={years}
              taxAmount={payableVat}
              consoleCategory="vat"
              consoleComment={consoleCategoryContexts.vat.comment}
              onOpenConsoleModal={openConsoleModal}
            />

            <BreakdownBadges
              title="ভ্যাটভুক্ত খাতসমূহের বিবরণ"
              items={vatBreakdown}
              colorClass="text-emerald-700 dark:text-emerald-400"
            />
          </div>
        )}

        {/* ২. পণ্য ও সেবার উৎসে কর (Tax ৫% - ৯%) চালান — সব ৫-৯% কর একসাথে */}
        {effectiveTax5to9 > 0 && (
          <div className="space-y-3 p-4 rounded-xl bg-amber-50/40 dark:bg-amber-950/15 border border-amber-200/80 dark:border-amber-900/60">
            <div className="flex items-center justify-between pb-2 border-b border-amber-200/60 dark:border-amber-900/40">
              <div className="flex items-center gap-2">
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-600"></span>
                <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                  খাত ২: সরবরাহ উৎসে কর (Tax ৫% - ৯%) চালান — সব একসাথে একটি ট্রেজারি চালান
                </h3>
              </div>
              <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                সর্বমোট ৫-৯% কর: {formatPayableChallanLabel(effectiveTax5to9, payableTax5to9)}
              </span>
            </div>

            <SingleChallanCard
              title="পণ্য ও সেবা সরবরাহকারীর উৎসে কর (Tax ৫% - ৯%) চালান"
              subtitle="কাগজ, স্টেশনারী, ফটোকপি ও অন্যান্য পণ্য/সেবা সরবরাহ বিলের মোট ৫-৯% কর (একত্রে ট্রেজারি চালানে জমা)"
              badgeText={`নির্ধারিত মোট কর: ${formatPayableChallanLabel(effectiveTax5to9, payableTax5to9)} টাকা`}
              badgeClass="bg-amber-100 text-amber-800 border-amber-300"
              btnDraftClass="bg-amber-600 hover:bg-amber-700 text-white"
              btnVerifyClass="bg-amber-100 text-amber-800 hover:bg-amber-200 border border-amber-300"
              item={currentTax5}
              onChange={updateTax5}
              years={years}
              taxAmount={payableTax5to9}
              consoleCategory="tax5"
              consoleComment={consoleCategoryContexts.tax5.comment}
              onOpenConsoleModal={openConsoleModal}
            />

            <BreakdownBadges
              title="৫-৯% করভুক্ত সরবরাহ বিলসমূহের বিবরণ"
              items={tax5to9Breakdown}
              colorClass="text-amber-700 dark:text-amber-400"
            />
          </div>
        )}

        {/* ৩. সম্মানী/পারিতোষিকের উৎসে কর (Tax ১০% - ২০%) — সব ১০-২০% কর একসাথে */}
        {effectiveTax10to20 > 0 && (
          <div className="space-y-3 p-4 rounded-xl bg-indigo-50/40 dark:bg-indigo-950/15 border border-indigo-200/80 dark:border-indigo-900/60">
            <div className="flex items-center justify-between pb-2 border-b border-indigo-200/60 dark:border-indigo-900/40">
              <div className="flex items-center gap-2">
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-indigo-600"></span>
                <h3 className="text-sm font-bold text-indigo-900 dark:text-indigo-200">
                  খাত ৩: সম্মানী ও পারিতোষিক উৎসে কর (Tax ১০% - ২০%) চালান — সব একসাথে একটি ট্রেজারি
                  চালান
                </h3>
              </div>
              <span className="text-xs font-bold text-indigo-800 dark:text-indigo-300">
                সর্বমোট ১০-২০% কর: {formatPayableChallanLabel(effectiveTax10to20, payableTax10to20)}
              </span>
            </div>

            <SingleChallanCard
              title="সম্মানী ও পারিতোষিকের উৎসে কর (Tax ১০% - ২০%) চালান"
              subtitle="শিক্ষক, পরীক্ষক (বহিরাগত/অভ্যন্তরীণ), মূল্যায়নকারী, ডিউটি, প্রশাসন ও ব্যয়ের ১০-২০% সম্মানীর কর (একত্রে ট্রেজারি চালানে জমা)"
              badgeText={`নির্ধারিত মোট কর: ${formatPayableChallanLabel(effectiveTax10to20, payableTax10to20)} টাকা`}
              badgeClass="bg-indigo-100 text-indigo-800 border-indigo-300"
              btnDraftClass="bg-indigo-600 hover:bg-indigo-700 text-white"
              btnVerifyClass="bg-indigo-100 text-indigo-800 hover:bg-indigo-200 border border-indigo-300"
              item={currentTax10}
              onChange={updateTax10}
              years={years}
              taxAmount={payableTax10to20}
              consoleCategory="tax10"
              consoleComment={consoleCategoryContexts.tax10.comment}
              onOpenConsoleModal={openConsoleModal}
            />

            <BreakdownBadges
              title="১০-২০% করভুক্ত খাতসমূহের বিবরণ"
              items={tax10to20Breakdown}
              colorClass="text-indigo-700 dark:text-indigo-400"
            />
          </div>
        )}

        {/* যদি কোনো কর প্রযোজ্য না থাকে */}
        {effectiveVat === 0 && effectiveTax5to9 === 0 && effectiveTax10to20 === 0 && (
          <div className="p-6 text-center text-muted-foreground border border-dashed border-border rounded-xl bg-background/50">
            <p className="text-sm font-medium">
              বর্তমান ভাউচারে কোনো ভ্যাট বা উৎসে কর প্রযোজ্য খাতের ব্যয় অন্তর্ভুক্ত নেই।
            </p>
            <p className="text-xs mt-1 text-muted-foreground/80">
              ব্যয়ের তালিকায় ভ্যাট হার বা কর হার যুক্ত করলে স্বয়ংক্রিয়ভাবে এখানে ৩টি চালান ইনপুট
              তৈরি হবে।
            </p>
          </div>
        )}
      </div>

      {/* Portal Modal */}
      <ChallanPortalModal
        isOpen={portalModalOpen}
        onClose={() => setPortalModalOpen(false)}
        initialYear={defYear}
      />

      {/* A-Challan Console Auto-Entry Script Modal */}
      <AchallanConsoleModal
        isOpen={consoleModalState.open}
        onClose={() => setConsoleModalState((prev) => ({ ...prev, open: false }))}
        initialCategory={consoleModalState.category}
        categoryContexts={consoleCategoryContexts}
        voucherId={voucherId}
        examName={examName}
        classLevel={classLevel}
      />
    </section>
  );
}
