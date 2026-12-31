import { useEffect, useMemo, useState } from "react";
import { useAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { notifyFeedback } from "@/lib/feedback";
import { orgInfoAtom } from "@/lib/config";
import {
  buildAchallanConsoleComment,
  buildAchallanPayloadData,
  ceilChallanTaka,
  CHALLAN_CATEGORY_LABELS,
  CHALLAN_CATEGORY_SHORT,
  DEFAULT_ACHALLAN_PROFILE,
  formatChallanConsoleAmount,
  generateAchallanConsoleScript,
  mergeAchallanProfile,
  type AchallanConsoleProfile,
  type ChallanCategoryKey,
} from "@/lib/challan-console";

export const ACHALLAN_PORTAL_URL = "https://www.achallan.gov.bd";

export const achallanProfileAtom = atomWithStorage<AchallanConsoleProfile>(
  "kgc-achallan-console-v2",
  DEFAULT_ACHALLAN_PROFILE,
);

export async function copyTextSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* Fallback to legacy textarea selection copy */
  }
  try {
    if (typeof document !== "undefined") {
      const el = document.createElement("textarea");
      el.value = text;
      el.setAttribute("readonly", "");
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      const copied = document.execCommand("copy");
      document.body.removeChild(el);
      return copied;
    }
  } catch {
    return false;
  }
  return false;
}

function parseKeywords(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface CategoryAmountContext {
  amount: number;
  comment: string;
}

export function AchallanConsoleModal({
  isOpen,
  onClose,
  initialCategory = "tax10",
  categoryContexts,
  voucherId,
  examName,
  classLevel,
}: {
  isOpen: boolean;
  onClose: () => void;
  initialCategory?: ChallanCategoryKey;
  categoryContexts: Record<ChallanCategoryKey, CategoryAmountContext>;
  voucherId?: string | undefined;
  examName?: string | undefined;
  classLevel?: string | undefined;
}) {
  const [rawProfile, setRawProfile] = useAtom(achallanProfileAtom);
  const [orgInfo] = useAtom(orgInfoAtom);
  const profile = useMemo(() => mergeAchallanProfile(rawProfile), [rawProfile]);

  const [category, setCategory] = useState<ChallanCategoryKey>(initialCategory);
  const [amountInput, setAmountInput] = useState("");
  const [commentInput, setCommentInput] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [copiedState, setCopiedState] = useState<"" | "script" | "portal">("");

  useEffect(() => {
    if (!isOpen) return;
    setCategory(initialCategory);
  }, [isOpen, initialCategory]);

  useEffect(() => {
    if (!isOpen) return;
    const ctx = categoryContexts[category];
    setAmountInput(formatChallanConsoleAmount(ctx.amount));
    setCommentInput(
      ctx.comment ||
        buildAchallanConsoleComment({
          examName,
          classLevel,
          category,
        }),
    );
  }, [isOpen, category, categoryContexts, examName, classLevel]);

  const activePreset = profile.categories[category];
  const parsedAmount = Number(amountInput);
  const effectiveAmount = Number.isFinite(parsedAmount) && parsedAmount >= 0 ? parsedAmount : 0;

  const payload = useMemo(
    () =>
      buildAchallanPayloadData({
        category,
        profile,
        amount: effectiveAmount,
        comment: commentInput,
        collegeHint: orgInfo.college,
      }),
    [category, profile, effectiveAmount, commentInput, orgInfo.college],
  );

  const generatedScript = useMemo(() => {
    const title = `⚡ A-Challan (${CHALLAN_CATEGORY_SHORT[category]})`;
    return generateAchallanConsoleScript(payload, title);
  }, [payload, category]);

  if (!isOpen) return null;

  const updateProfile = (updater: (prev: AchallanConsoleProfile) => AchallanConsoleProfile) => {
    setRawProfile((prev) => updater(mergeAchallanProfile(prev)));
  };

  const updateCategoryField = (
    field: "inst1" | "econ",
    value: string,
    matchField: "inst1Match" | "econMatch",
    keywordsText?: string,
  ) => {
    updateProfile((prev) => {
      const current = prev.categories[category];
      const nextMatches =
        keywordsText !== undefined
          ? parseKeywords(keywordsText)
          : value.trim() === current[field].trim()
            ? current[matchField]
            : [value.trim()].filter(Boolean);
      return {
        ...prev,
        categories: {
          ...prev.categories,
          [category]: {
            ...current,
            [field]: value,
            [matchField]: nextMatches,
          },
        },
      };
    });
  };

  const handleCopyScript = async (openPortal: boolean) => {
    const ok = await copyTextSafe(generatedScript);
    if (openPortal) {
      window.open(ACHALLAN_PORTAL_URL, "_blank", "noopener,noreferrer");
    }
    if (ok) {
      setCopiedState(openPortal ? "portal" : "script");
      setTimeout(() => setCopiedState(""), 2500);
      notifyFeedback.success(
        openPortal
          ? "কনসোল স্ক্রিপ্ট কপি ও এ-চালান ওপেন হয়েছে"
          : "এ-চালান কনসোল স্ক্রিপ্ট কপি হয়েছে",
        "এ-চালান পেজে F12 (বা Ctrl+Shift+J) → Console এ Ctrl+V দিয়ে Enter চাপুন।",
      );
    } else {
      notifyFeedback.error(
        "কপি করা যায়নি",
        "ডানপাশের স্ক্রিপ্ট বক্স থেকে সব টেক্সট সিলেক্ট করে কপি করুন।",
      );
    }
  };

  const handleResetDefaults = () => {
    setRawProfile(DEFAULT_ACHALLAN_PROFILE);
    notifyFeedback.info(
      "ডিফল্ট কনসোল প্রোফাইল রিসেট হয়েছে",
      "সকল সাধারণ কোড পুনরায় ডিফল্টে ফিরেছে।",
    );
  };

  const rawCategoryAmount = categoryContexts[category].amount;
  const roundedExactCategory = Math.round((rawCategoryAmount + Number.EPSILON) * 100) / 100;
  const ceilCategoryAmount = ceilChallanTaka(rawCategoryAmount);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="bg-card text-card-foreground rounded-2xl shadow-2xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden border border-border">
        {/* Header */}
        <div className="p-4 px-6 border-b border-border flex flex-wrap justify-between items-center gap-3 bg-secondary/80">
          <div className="flex items-center gap-3">
            <span className="text-2xl p-2 rounded-xl bg-slate-900 text-sky-400 border border-slate-700">
              🖥️
            </span>
            <div>
              <h2 className="text-lg font-bold leading-tight">
                এ-চালান কনসোল অটো-এন্ট্রি বিল্ডার ও প্রোফাইল
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                স্ক্রিপ্ট কপি করে achallan.gov.bd কনসোলে পেস্ট করলেই ফ্লোটিং ⚡ A-Challan প্যানেল
                চলে আসবে{voucherId ? ` • ভাউচার: ${voucherId}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground text-xl p-1.5 rounded-lg hover:bg-muted transition-colors cursor-pointer"
            title="বন্ধ করুন"
          >
            ✕
          </button>
        </div>

        {/* Category Tabs */}
        <div className="px-6 pt-3 pb-2 border-b border-border bg-muted/30 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {(["vat", "tax5", "tax10"] as ChallanCategoryKey[]).map((key) => {
              const ctx = categoryContexts[key];
              const isSelected = category === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCategory(key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer flex items-center gap-1.5 ${
                    isSelected
                      ? "bg-slate-900 text-sky-300 border-slate-700 shadow-xs"
                      : "bg-card text-foreground border-border hover:bg-secondary"
                  }`}
                >
                  <span>{CHALLAN_CATEGORY_LABELS[key]}</span>
                  <span className="font-mono text-[11px] opacity-85">
                    ({formatChallanConsoleAmount(ctx.amount)})
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="text-[11px] px-2.5 py-1 rounded border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
          >
            ↺ ডিফল্ট রিসেট
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            {/* Left: Dark Console Panel Preview & Editable Profile */}
            <div className="md:col-span-5 space-y-3">
              <div className="rounded-xl bg-[#0f172a] text-slate-100 border border-slate-700 p-4 shadow-lg space-y-2.5 text-xs">
                <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                  <b className="text-sky-400 text-sm">
                    ⚡ A-Challan ({CHALLAN_CATEGORY_SHORT[category]})
                  </b>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-emerald-400 border border-slate-700">
                    অটো-সেভড প্রোফাইল
                  </span>
                </div>

                {category === "vat" && !activePreset.inst1 && (
                  <div className="rounded-lg bg-amber-950/60 border border-amber-700/60 px-2.5 py-1.5 text-[11px] text-amber-200">
                    ভ্যাটের জন্য কাস্টমস/ভ্যাট কমিশনারেট কোড ও অর্থনৈতিক কোড এখানে লিখলে পরের সব
                    ভাউচারের জন্য সেভ হয়ে থাকবে।
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1 text-[11px] text-slate-300">
                    প্রতিষ্ঠান কোড (১)
                    <input
                      type="text"
                      value={activePreset.inst1}
                      placeholder="যেমন: 1110215102432"
                      onChange={(e) => updateCategoryField("inst1", e.target.value, "inst1Match")}
                      className="rounded border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs font-mono text-white focus:border-sky-400 focus:outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-[11px] text-slate-300">
                    অর্থনৈতিক কোড
                    <input
                      type="text"
                      value={activePreset.econ}
                      placeholder="যেমন: 1111101"
                      onChange={(e) => updateCategoryField("econ", e.target.value, "econMatch")}
                      className="rounded border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs font-mono text-white focus:border-sky-400 focus:outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-[11px] text-slate-300">
                    <span className="flex items-center justify-between gap-1">
                      <span>টাকার পরিমাণ (পূর্ণ টাকা)</span>
                      {rawCategoryAmount > 0 && roundedExactCategory !== ceilCategoryAmount && (
                        <span className="text-[10px] text-slate-400 font-mono">
                          (হিসাব: {roundedExactCategory.toFixed(2)})
                        </span>
                      )}
                    </span>
                    <input
                      type="text"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      className="rounded border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs font-mono text-emerald-300 font-bold focus:border-sky-400 focus:outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-[11px] text-slate-300">
                    কলেজ কোড (৩)
                    <input
                      type="text"
                      value={profile.inst2}
                      onChange={(e) =>
                        updateProfile((prev) => ({
                          ...prev,
                          inst2: e.target.value,
                          inst2Match:
                            e.target.value.trim() === DEFAULT_ACHALLAN_PROFILE.inst2
                              ? [...DEFAULT_ACHALLAN_PROFILE.inst2Match]
                              : [e.target.value.trim()].filter(Boolean),
                        }))
                      }
                      className="rounded border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs font-mono text-white focus:border-sky-400 focus:outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-[11px] text-slate-300">
                    সনাক্তকরণ নম্বর
                    <input
                      type="text"
                      value={profile.idNumber}
                      onChange={(e) =>
                        updateProfile((prev) => ({ ...prev, idNumber: e.target.value }))
                      }
                      className="rounded border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs font-mono text-white focus:border-sky-400 focus:outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-[11px] text-slate-300">
                    মোবাইল
                    <input
                      type="text"
                      value={profile.mobile}
                      onChange={(e) =>
                        updateProfile((prev) => ({ ...prev, mobile: e.target.value }))
                      }
                      className="rounded border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs font-mono text-white focus:border-sky-400 focus:outline-none"
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1 text-[11px] text-slate-300">
                  নাম (ইংরেজিতে)
                  <input
                    type="text"
                    value={profile.name}
                    onChange={(e) => updateProfile((prev) => ({ ...prev, name: e.target.value }))}
                    className="rounded border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1 text-[11px] text-slate-300">
                  ঠিকানা
                  <input
                    type="text"
                    value={profile.address}
                    onChange={(e) =>
                      updateProfile((prev) => ({ ...prev, address: e.target.value }))
                    }
                    className="rounded border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1 text-[11px] text-slate-300">
                  মন্তব্য (বর্তমান ভাউচারের জন্য)
                  <input
                    type="text"
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    className="rounded border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                  />
                </label>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced((v) => !v)}
                    className="text-[11px] text-sky-300 hover:underline cursor-pointer"
                  >
                    {showAdvanced
                      ? "▲ উন্নত ম্যাচ ও ট্যাব অপশন লুকান"
                      : "▼ উন্নত ম্যাচ ও ট্যাব অপশন দেখুন"}
                  </button>
                  {showAdvanced && (
                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-800">
                      <label className="flex flex-col gap-1 text-[10px] text-slate-400">
                        প্রতিষ্ঠান (১) ম্যাচ টেক্সট (কমা দিয়ে)
                        <input
                          type="text"
                          value={activePreset.inst1Match.join(", ")}
                          onChange={(e) =>
                            updateCategoryField(
                              "inst1",
                              activePreset.inst1,
                              "inst1Match",
                              e.target.value,
                            )
                          }
                          className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-white"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[10px] text-slate-400">
                        অর্থনৈতিক ম্যাচ টেক্সট (কমা দিয়ে)
                        <input
                          type="text"
                          value={activePreset.econMatch.join(", ")}
                          onChange={(e) =>
                            updateCategoryField(
                              "econ",
                              activePreset.econ,
                              "econMatch",
                              e.target.value,
                            )
                          }
                          className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-white"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[10px] text-slate-400">
                        পেইয়ার টাইপ
                        <input
                          type="text"
                          value={profile.payerType}
                          onChange={(e) =>
                            updateProfile((prev) => ({ ...prev, payerType: e.target.value }))
                          }
                          className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-white"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[10px] text-slate-400">
                        সনাক্তকরণ ট্যাব
                        <input
                          type="text"
                          value={profile.idTab}
                          onChange={(e) =>
                            updateProfile((prev) => ({ ...prev, idTab: e.target.value }))
                          }
                          className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-white"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[10px] text-slate-400">
                        পেমেন্ট ট্যাব
                        <input
                          type="text"
                          value={profile.payTab}
                          onChange={(e) =>
                            updateProfile((prev) => ({ ...prev, payTab: e.target.value }))
                          }
                          className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-white"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-[10px] text-slate-400">
                        পেমেন্ট অপশন
                        <input
                          type="text"
                          value={profile.payOpt}
                          onChange={(e) =>
                            updateProfile((prev) => ({ ...prev, payOpt: e.target.value }))
                          }
                          className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-white"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Generated Console Script & Instructions */}
            <div className="md:col-span-7 flex flex-col gap-3 min-h-[340px]">
              <div className="rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/20 p-3 text-xs space-y-1">
                <div className="font-bold text-sky-950 dark:text-sky-200">
                  কিভাবে এ-চালান সাইটে এই কনসোল প্যানেল আনবেন:
                </div>
                <ol className="list-decimal list-inside space-y-0.5 text-muted-foreground leading-relaxed">
                  <li>
                    নিচের <strong>&ldquo;কনসোল স্ক্রিপ্ট কপি&rdquo;</strong> বা{" "}
                    <strong>&ldquo;স্ক্রিপ্ট কপি ও এ-চালান ওপেন ↗&rdquo;</strong> বাটনে ক্লিক করুন।
                  </li>
                  <li>
                    <strong>achallan.gov.bd</strong> ট্যাবে গিয়ে{" "}
                    <kbd className="px-1.5 py-0.5 rounded bg-card border border-border font-mono text-[10px]">
                      F12
                    </kbd>{" "}
                    বা{" "}
                    <kbd className="px-1.5 py-0.5 rounded bg-card border border-border font-mono text-[10px]">
                      Ctrl+Shift+J
                    </kbd>{" "}
                    চেপে <strong>Console</strong> খুলুন।
                  </li>
                  <li>
                    প্রথমবার পেস্ট করলে আগে{" "}
                    <code className="px-1 rounded bg-card border border-border font-mono text-[11px]">
                      allow pasting
                    </code>{" "}
                    লিখে Enter দিন, তারপর{" "}
                    <kbd className="px-1.5 py-0.5 rounded bg-card border border-border font-mono text-[10px]">
                      Ctrl+V
                    </kbd>{" "}
                    →{" "}
                    <kbd className="px-1.5 py-0.5 rounded bg-card border border-border font-mono text-[10px]">
                      Enter
                    </kbd>{" "}
                    চাপলেই ডানপাশে <strong>⚡ A-Challan</strong> প্যানেল ওপেন হবে!
                  </li>
                </ol>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyScript(false)}
                  className="button px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-sky-300 border border-slate-700 font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition"
                >
                  <span>{copiedState === "script" ? "✓" : "📋"}</span>
                  <span>
                    {copiedState === "script"
                      ? "কনসোল স্ক্রিপ্ট কপি হয়েছে!"
                      : "কনসোল স্ক্রিপ্ট কপি করুন"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyScript(true)}
                  className="button px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition"
                >
                  <span>🚀</span>
                  <span>
                    {copiedState === "portal"
                      ? "স্ক্রিপ্ট কপি • এ-চালান খুলছে ↗"
                      : "স্ক্রিপ্ট কপি ও এ-চালান ওপেন ↗"}
                  </span>
                </button>
              </div>

              <div className="flex-1 flex flex-col min-h-[240px]">
                <div className="text-[11px] font-semibold text-muted-foreground mb-1 flex items-center justify-between">
                  <span>প্রস্তুত JavaScript Console কোড (ডাইনামিক ভাউচার তথ্যসহ):</span>
                  <span className="font-mono text-[10px]">
                    {generatedScript.length.toLocaleString()} chars
                  </span>
                </div>
                <textarea
                  readOnly
                  value={generatedScript}
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full flex-1 min-h-[260px] rounded-xl border border-slate-700 bg-[#0b1120] text-slate-200 font-mono text-[11px] leading-relaxed p-3 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 px-6 bg-secondary/50 border-t border-border flex justify-between items-center text-xs text-muted-foreground">
          <span>সেভ করা কোড ও ব্যক্তিগত তথ্য আপনার ব্রাউজারে সংরক্ষিত থাকে</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 bg-muted hover:bg-muted/80 rounded-lg font-medium text-foreground cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </div>
      </div>
    </div>
  );
}
