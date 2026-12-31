import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toBnDigits } from "@/lib/bengali-money";
import { getScriptUrl, getSheetId } from "@/lib/config";
import {
  buildCombinedAutoSumEnvelopes,
  buildDefaultEnvelope,
  buildEnvelopePrintHtml,
  calculateEnvelopeBreakdownTotals,
  calculateEnvelopeTotal,
  extractCombinedExamGroups,
  formatEnvelopeAmount,
  formatEnvelopeCount,
  linesToTextarea,
  makeExamSessionGroupKey,
  nextEnvelopeUid,
  parseEnvelopeAmount,
  parseEnvelopeLines,
  resolveEnvelopeRowBreakdown,
  type ActiveVoucherMergeInput,
  type CombinedExamSessionGroup,
  type EnvelopeData,
  type EnvelopeFeeRow,
  type EnvelopeLayoutStyle,
  type EnvelopeOrgInfo,
  type EnvelopeRecipientOption,
} from "@/lib/envelope-print";
import { getVouchersFromServer } from "@/lib/sheets.functions";
import { parseSavedVouchersResponse, type VoucherEntry } from "@/lib/voucher-list";

interface EnvelopePrintModalProps {
  open: boolean;
  onClose: () => void;
  examName?: string | undefined;
  orgInfo?: EnvelopeOrgInfo | undefined;
  defaultFeeLabel?: string | undefined;
  recipientOptions?: EnvelopeRecipientOption[] | undefined;
  currentVoucher?: ActiveVoucherMergeInput | undefined;
}

type EnvelopeMode = "single" | "combined";

function feeRowFromRecipientOption(label: string, opt: EnvelopeRecipientOption): EnvelopeFeeRow {
  const net = opt.defaultAmount !== undefined ? opt.defaultAmount : 0;
  const gross = opt.defaultGross !== undefined ? opt.defaultGross : net;
  const tax = opt.defaultTax !== undefined ? opt.defaultTax : 0;
  const stamp = opt.defaultStamp !== undefined ? opt.defaultStamp : 0;
  const q = opt.defaultQuestions !== undefined ? opt.defaultQuestions : 0;
  const s = opt.defaultScripts !== undefined ? opt.defaultScripts : 0;
  return {
    id: nextEnvelopeUid("row"),
    label,
    amount: String(net),
    questions: q > 0 ? String(q) : "",
    scripts: s > 0 ? String(s) : "",
    grossAmount: String(gross),
    taxAmount: String(tax),
    stampAmount: String(stamp),
  };
}

function createInitialEnvelopes(
  examName?: string,
  orgInfo?: EnvelopeOrgInfo,
  defaultFeeLabel?: string,
  recipientOptions?: EnvelopeRecipientOption[],
): EnvelopeData[] {
  const firstRecipient = recipientOptions?.[0];
  if (firstRecipient) {
    const feeRows: EnvelopeFeeRow[] = [
      feeRowFromRecipientOption((defaultFeeLabel ?? "").trim() || "নির্বাচনী", firstRecipient),
    ];
    return [
      buildDefaultEnvelope({
        examName,
        orgInfo,
        recipientLines: firstRecipient.recipientLines,
        feeRows,
        showDetailedColumns: true,
      }),
    ];
  }

  return [
    buildDefaultEnvelope({
      examName,
      orgInfo,
      showDetailedColumns: true,
    }),
  ];
}

export function EnvelopePrintModal({
  open,
  onClose,
  examName,
  orgInfo,
  defaultFeeLabel,
  recipientOptions,
  currentVoucher,
}: EnvelopePrintModalProps) {
  const [mode, setMode] = useState<EnvelopeMode>("single");
  const [layoutStyle, setLayoutStyle] = useState<EnvelopeLayoutStyle>("executive");
  const [envelopes, setEnvelopes] = useState<EnvelopeData[]>(() =>
    createInitialEnvelopes(examName, orgInfo, defaultFeeLabel, recipientOptions),
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPrinting, setIsPrinting] = useState(false);

  // Combined Nirbachoni + Incourse state
  const [savedEntries, setSavedEntries] = useState<VoucherEntry[]>([]);
  const [hasLoadedSaved, setHasLoadedSaved] = useState(false);
  const [isLoadingSaved, setIsLoadingSaved] = useState(false);
  const [savedLoadError, setSavedLoadError] = useState<string | null>(null);
  const [selectedGroupKey, setSelectedGroupKey] = useState("");
  const [includeNirb, setIncludeNirb] = useState(true);
  const [includeInc, setIncludeInc] = useState(true);
  const [selectedNirbId, setSelectedNirbId] = useState("");
  const [selectedIncId, setSelectedIncId] = useState("");
  const [onlyBothTypes, setOnlyBothTypes] = useState(false);
  const [excludeInstitutional, setExcludeInstitutional] = useState(true);

  const printFrameRef = useRef<HTMLIFrameElement | null>(null);
  const wasOpenRef = useRef(false);

  const combinedGroups = useMemo(
    () => extractCombinedExamGroups(savedEntries, currentVoucher),
    [savedEntries, currentVoucher],
  );

  const activeGroup: CombinedExamSessionGroup | undefined = useMemo(() => {
    if (combinedGroups.length === 0) return undefined;
    return combinedGroups.find((g) => g.groupKey === selectedGroupKey) ?? combinedGroups[0];
  }, [combinedGroups, selectedGroupKey]);

  const applyCombinedEnvelopes = useCallback(
    (opts: {
      group: CombinedExamSessionGroup | undefined;
      useNirb: boolean;
      nirbId: string;
      useInc: boolean;
      incId: string;
      bothOnly: boolean;
      noInst: boolean;
    }) => {
      if (!opts.group) return;
      const effNirbId = opts.useNirb
        ? opts.nirbId || opts.group.nirbachoniVouchers[0]?.voucherId || null
        : null;
      const effIncId = opts.useInc
        ? opts.incId || opts.group.incourseVouchers[0]?.voucherId || null
        : null;

      if (!effNirbId && !effIncId) return;

      const result = buildCombinedAutoSumEnvelopes({
        group: opts.group,
        nirbachoniVoucherId: effNirbId,
        incourseVoucherId: effIncId,
        orgInfo,
        onlyBothTypes: Boolean(effNirbId && effIncId && opts.bothOnly),
        excludeInstitutional: opts.noInst,
      });

      if (result.envelopes.length > 0) {
        setEnvelopes(result.envelopes);
        setActiveIndex(0);
      }
    },
    [orgInfo],
  );

  const pickDefaultForGroup = useCallback(
    (group: CombinedExamSessionGroup | undefined, bothOnly: boolean, noInst: boolean) => {
      if (!group) return;
      const firstNirb = group.nirbachoniVouchers[0]?.voucherId ?? "";
      const firstInc = group.incourseVouchers[0]?.voucherId ?? "";
      const useNirb = Boolean(firstNirb);
      const useInc = Boolean(firstInc);
      setSelectedGroupKey(group.groupKey);
      setSelectedNirbId(firstNirb);
      setSelectedIncId(firstInc);
      setIncludeNirb(useNirb);
      setIncludeInc(useInc);
      applyCombinedEnvelopes({
        group,
        useNirb,
        nirbId: firstNirb,
        useInc,
        incId: firstInc,
        bothOnly,
        noInst,
      });
    },
    [applyCombinedEnvelopes],
  );

  const fetchSavedForCombined = useCallback(
    async (force = false) => {
      if (isLoadingSaved) return;
      if (hasLoadedSaved && !force) return;

      const sheetId = getSheetId();
      const scriptUrl = getScriptUrl();
      if (!sheetId || !scriptUrl) {
        setSavedLoadError("গুগল শীট বা সার্ভার কনফিগারেশন পাওয়া যায়নি।");
        return;
      }

      setIsLoadingSaved(true);
      setSavedLoadError(null);
      try {
        const res = await getVouchersFromServer({
          scriptUrl,
          payload: { action: "getVouchers", id: sheetId },
        });
        const entries = parseSavedVouchersResponse(res.text);
        setSavedEntries(entries);
        setHasLoadedSaved(true);

        const groups = extractCombinedExamGroups(entries, currentVoucher);
        const preferredKey = currentVoucher
          ? makeExamSessionGroupKey(
              currentVoucher.classLevel,
              currentVoucher.session,
              currentVoucher.year,
            )
          : "";
        const targetGroup =
          (preferredKey ? groups.find((g) => g.groupKey === preferredKey) : undefined) ?? groups[0];

        if (targetGroup) {
          pickDefaultForGroup(targetGroup, onlyBothTypes, excludeInstitutional);
        }
      } catch (err: unknown) {
        setSavedLoadError(
          err instanceof Error ? err.message : "সার্ভার থেকে সংরক্ষিত ভাউচার লোড করা যায়নি।",
        );
      } finally {
        setIsLoadingSaved(false);
      }
    },
    [
      isLoadingSaved,
      hasLoadedSaved,
      currentVoucher,
      pickDefaultForGroup,
      onlyBothTypes,
      excludeInstitutional,
    ],
  );

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setMode("single");
      setEnvelopes(createInitialEnvelopes(examName, orgInfo, defaultFeeLabel, recipientOptions));
      setActiveIndex(0);
    }
    wasOpenRef.current = open;
  }, [open, examName, orgInfo, defaultFeeLabel, recipientOptions]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (printFrameRef.current && printFrameRef.current.parentNode) {
        printFrameRef.current.parentNode.removeChild(printFrameRef.current);
        printFrameRef.current = null;
      }
    };
  }, []);

  const safeIndex = Math.min(activeIndex, Math.max(0, envelopes.length - 1));
  const activeEnvelope = envelopes[safeIndex] ?? envelopes[0];

  const validPreviewRows = useMemo(() => {
    if (!activeEnvelope) return [];
    return activeEnvelope.feeRows.filter(
      (r) =>
        r.label.trim().length > 0 ||
        parseEnvelopeAmount(r.amount) !== 0 ||
        parseEnvelopeAmount(r.grossAmount ?? "") !== 0,
    );
  }, [activeEnvelope]);

  const activeTotal = useMemo(() => calculateEnvelopeTotal(validPreviewRows), [validPreviewRows]);
  const activeBreakdownTotals = useMemo(
    () => calculateEnvelopeBreakdownTotals(validPreviewRows),
    [validPreviewRows],
  );

  if (!open || !activeEnvelope) return null;

  const updateActiveEnvelope = (updater: (prev: EnvelopeData) => EnvelopeData) => {
    setEnvelopes((prev) => prev.map((item, idx) => (idx === safeIndex ? updater(item) : item)));
  };

  const handleSwitchMode = (nextMode: EnvelopeMode) => {
    setMode(nextMode);
    if (nextMode === "single") {
      setEnvelopes(createInitialEnvelopes(examName, orgInfo, defaultFeeLabel, recipientOptions));
      setActiveIndex(0);
      return;
    }

    if (!hasLoadedSaved) {
      void fetchSavedForCombined(false);
    } else if (activeGroup) {
      pickDefaultForGroup(activeGroup, onlyBothTypes, excludeInstitutional);
    }
  };

  const handleAddEnvelope = () => {
    const cloned = buildDefaultEnvelope({
      examName: activeEnvelope.leftLines[0],
      orgInfo,
      recipientLines: [...activeEnvelope.recipientLines],
      feeRows: activeEnvelope.feeRows.map((r) => ({
        ...r,
        id: nextEnvelopeUid("row"),
      })),
      showFeeTable: activeEnvelope.showFeeTable,
      showDetailedColumns: activeEnvelope.showDetailedColumns,
    });
    cloned.leftLines = [...activeEnvelope.leftLines];
    setEnvelopes((prev) => {
      const next = [...prev, cloned];
      setActiveIndex(next.length - 1);
      return next;
    });
  };

  const handleRemoveEnvelope = (idx: number) => {
    if (envelopes.length <= 1) return;
    setEnvelopes((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      setActiveIndex((cur) => Math.min(cur, Math.max(0, next.length - 1)));
      return next;
    });
  };

  const handleGenerateAllFromRecipients = () => {
    if (!recipientOptions || recipientOptions.length === 0) return;
    const feeLabel =
      activeEnvelope.feeRows[0]?.label.trim() || (defaultFeeLabel ?? "").trim() || "নির্বাচনী";
    const generated = recipientOptions.map((opt) => {
      const env = buildDefaultEnvelope({
        examName,
        orgInfo,
        recipientLines: opt.recipientLines,
        feeRows: [feeRowFromRecipientOption(feeLabel, opt)],
        showFeeTable: true,
        showDetailedColumns: activeEnvelope.showDetailedColumns ?? true,
      });
      if (activeEnvelope.leftLines.length > 0) {
        env.leftLines = [...activeEnvelope.leftLines];
      }
      return env;
    });
    setEnvelopes(generated);
    setActiveIndex(0);
  };

  const handlePickRecipient = (optionId: string) => {
    if (!optionId || !recipientOptions) return;
    const opt = recipientOptions.find((o) => o.id === optionId);
    if (!opt) return;
    updateActiveEnvelope((prev) => {
      const feeLabel =
        prev.feeRows[0]?.label.trim() || (defaultFeeLabel ?? "").trim() || "নির্বাচনী";
      const mappedRow = feeRowFromRecipientOption(feeLabel, opt);
      const nextRows =
        prev.feeRows.length > 0
          ? prev.feeRows.map((r, i) => (i === 0 ? { ...mappedRow, id: r.id } : r))
          : [mappedRow];
      return {
        ...prev,
        recipientLines: [...opt.recipientLines],
        feeRows: nextRows,
      };
    });
  };

  const handleAddFeeRow = () => {
    updateActiveEnvelope((prev) => ({
      ...prev,
      showFeeTable: true,
      feeRows: [
        ...prev.feeRows,
        {
          id: nextEnvelopeUid("row"),
          label: "",
          amount: "",
          questions: "",
          scripts: "",
          grossAmount: "",
          taxAmount: "",
          stampAmount: "",
        },
      ],
    }));
  };

  const handleUpdateFeeRow = (
    rowId: string,
    patch: Partial<EnvelopeFeeRow>,
    recomputeNet = false,
  ) => {
    updateActiveEnvelope((prev) => ({
      ...prev,
      feeRows: prev.feeRows.map((r) => {
        if (r.id !== rowId) return r;
        const nextRow = { ...r, ...patch };
        if (recomputeNet) {
          const gross = parseEnvelopeAmount(nextRow.grossAmount ?? "");
          const tax = parseEnvelopeAmount(nextRow.taxAmount ?? "");
          const stamp = parseEnvelopeAmount(nextRow.stampAmount ?? "");
          const computedNet = Math.max(0, Math.round((gross - tax - stamp) * 100) / 100);
          nextRow.amount = String(computedNet);
        }
        return nextRow;
      }),
    }));
  };

  const handleRemoveFeeRow = (rowId: string) => {
    updateActiveEnvelope((prev) => ({
      ...prev,
      feeRows: prev.feeRows.filter((r) => r.id !== rowId),
    }));
  };

  const printEnvelopeList = (targetList: readonly EnvelopeData[]) => {
    if (isPrinting || targetList.length === 0) return;
    setIsPrinting(true);

    if (printFrameRef.current && printFrameRef.current.parentNode) {
      printFrameRef.current.parentNode.removeChild(printFrameRef.current);
      printFrameRef.current = null;
    }

    const html = buildEnvelopePrintHtml(targetList, {
      baseOrigin: window.location.origin,
      layoutStyle,
    });

    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.visibility = "hidden";
    printFrameRef.current = iframe;

    const cleanup = () => {
      setIsPrinting(false);
      window.setTimeout(() => {
        if (printFrameRef.current === iframe && iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
          printFrameRef.current = null;
        }
      }, 1500);
    };

    iframe.onload = () => {
      const win = iframe.contentWindow;
      const doc = iframe.contentDocument;
      if (!win || !doc) {
        cleanup();
        return;
      }

      const triggerPrint = () => {
        win.requestAnimationFrame(() => {
          try {
            win.focus();
            win.print();
          } finally {
            cleanup();
          }
        });
      };

      const fontsReady = doc.fonts?.ready;
      if (fontsReady) {
        Promise.race([fontsReady, new Promise<void>((resolve) => window.setTimeout(resolve, 1200))])
          .then(triggerPrint)
          .catch(triggerPrint);
      } else {
        window.setTimeout(triggerPrint, 250);
      }
    };

    document.body.appendChild(iframe);
    iframe.srcdoc = html;
  };

  const hasRecipients = Boolean(recipientOptions && recipientOptions.length > 0);
  const currentNirbVoucher = activeGroup?.nirbachoniVouchers.find(
    (v) => v.voucherId === (selectedNirbId || activeGroup.nirbachoniVouchers[0]?.voucherId),
  );
  const currentIncVoucher = activeGroup?.incourseVouchers.find(
    (v) => v.voucherId === (selectedIncId || activeGroup.incourseVouchers[0]?.voucherId),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label='খাম প্রিন্ট — Envelope #10 (4.12" × 9.5")'
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-6xl max-h-[94vh] flex flex-col rounded-xl border border-border bg-card text-foreground shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="text-lg">✉️</span>
              <div>
                <h2 className="text-base font-bold leading-tight">
                  খাম প্রিন্ট স্টুডিও (Envelope #10)
                </h2>
                <p className="text-xs text-muted-foreground">
                  আকার: ৪.১২″ × ৯.৫″ (Landscape • No Scaling)
                </p>
              </div>
            </div>

            {/* Mode Switcher: Single vs Combined Auto-Sum */}
            <div
              className="inline-flex rounded-lg border border-border bg-background p-0.5 text-xs"
              role="tablist"
              aria-label="খামের ধরন"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "single"}
                onClick={() => handleSwitchMode("single")}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  mode === "single"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                ✉️ একক খাম (Single)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "combined"}
                onClick={() => handleSwitchMode("combined")}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  mode === "combined"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                🔗 সমন্বিত অটো-সাম (নির্বাচনী + ইনকোর্স)
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {envelopes.length > 1 && (
              <button
                type="button"
                onClick={() => printEnvelopeList([activeEnvelope])}
                disabled={isPrinting}
                className="btn-ghost border border-border text-xs px-3 py-1.5 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                title="শুধুমাত্র বর্তমানে দেখা যাচ্ছে এমন ১টি খাম প্রিন্ট করুন"
              >
                <span>🖨️</span>
                <span>শুধু এই ১টি খাম</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => printEnvelopeList(envelopes)}
              disabled={isPrinting}
              className="btn-primary text-xs px-3.5 py-1.5 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <span>🖨️</span>
              <span>
                {isPrinting
                  ? "প্রিন্ট প্রস্তুত হচ্ছে..."
                  : envelopes.length > 1
                    ? `সব প্রিন্ট / PDF (${toBnDigits(envelopes.length)}টি খাম)`
                    : "প্রিন্ট / PDF (১টি খাম)"}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost text-xs px-2.5 py-1.5 cursor-pointer"
              title="বন্ধ করুন (Esc)"
            >
              ✕ বন্ধ
            </button>
          </div>
        </div>

        {/* Combined Nirbachoni + Incourse Auto-Sum Bar */}
        {mode === "combined" && (
          <div className="border-b border-border bg-emerald-50/50 dark:bg-emerald-950/20 px-4 py-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                <span>🔗</span>
                <span>
                  একই শিক্ষাবর্ষ ও সেশনের বণ্টনকৃত <strong>নির্বাচনী + ইনকোর্স</strong> সম্মানী
                  স্বয়ংক্রিয় যোগ
                </span>
              </div>
              <button
                type="button"
                onClick={() => void fetchSavedForCombined(true)}
                disabled={isLoadingSaved}
                className="btn-ghost border border-border text-[11px] px-2.5 py-1 cursor-pointer disabled:opacity-60"
              >
                {isLoadingSaved ? "⏳ লোড হচ্ছে..." : "🔄 শীট থেকে রিফ্রেশ"}
              </button>
            </div>

            {savedLoadError ? (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {savedLoadError}
              </div>
            ) : isLoadingSaved && !hasLoadedSaved ? (
              <div className="text-xs text-muted-foreground py-1">
                ⏳ সংরক্ষিত নির্বাচনী ও ইনকোর্স ভাউচার খোঁজা হচ্ছে...
              </div>
            ) : combinedGroups.length === 0 ? (
              <div className="rounded-md border border-amber-400/50 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                বণ্টন সম্পন্ন হয়েছে এমন কোনো সংরক্ষিত <strong>নির্বাচনী</strong> বা{" "}
                <strong>ইনকোর্স</strong> ভাউচার পাওয়া যায়নি। আগে ভাউচারে বণ্টন সম্পন্ন করে গুগল শীটে
                সংরক্ষণ করুন।
              </div>
            ) : activeGroup ? (
              <div className="space-y-2">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                  <div className="md:col-span-4">
                    <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                      শিক্ষাবর্ষ ও সেশন নির্বাচন করুন
                    </label>
                    <select
                      value={activeGroup.groupKey}
                      onChange={(e) => {
                        const grp = combinedGroups.find((g) => g.groupKey === e.target.value);
                        pickDefaultForGroup(grp, onlyBothTypes, excludeInstitutional);
                      }}
                      className="w-full rounded-md border border-input bg-card px-2.5 py-1.5 text-xs font-medium"
                    >
                      {combinedGroups.map((g) => (
                        <option key={g.groupKey} value={g.groupKey}>
                          {g.displayLabel}{" "}
                          {g.hasBothTypes
                            ? "[নির্বাচনী + ইনকোর্স ✓]"
                            : g.nirbachoniVouchers.length > 0
                              ? "[শুধু নির্বাচনী]"
                              : "[শুধু ইনকোর্স]"}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Nirbachoni Selector */}
                  <div className="md:col-span-4">
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground mb-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeNirb && activeGroup.nirbachoniVouchers.length > 0}
                        disabled={activeGroup.nirbachoniVouchers.length === 0}
                        onChange={(e) => {
                          const nextNirb = e.target.checked;
                          setIncludeNirb(nextNirb);
                          applyCombinedEnvelopes({
                            group: activeGroup,
                            useNirb: nextNirb,
                            nirbId: selectedNirbId,
                            useInc: includeInc,
                            incId: selectedIncId,
                            bothOnly: onlyBothTypes,
                            noInst: excludeInstitutional,
                          });
                        }}
                        className="accent-primary"
                      />
                      <span>নির্বাচনী ভাউচার</span>
                    </label>
                    {activeGroup.nirbachoniVouchers.length > 0 ? (
                      <select
                        value={
                          currentNirbVoucher?.voucherId ??
                          activeGroup.nirbachoniVouchers[0]?.voucherId ??
                          ""
                        }
                        disabled={!includeNirb}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setSelectedNirbId(nextId);
                          applyCombinedEnvelopes({
                            group: activeGroup,
                            useNirb: includeNirb,
                            nirbId: nextId,
                            useInc: includeInc,
                            incId: selectedIncId,
                            bothOnly: onlyBothTypes,
                            noInst: excludeInstitutional,
                          });
                        }}
                        className="w-full rounded-md border border-input bg-card px-2.5 py-1.5 text-xs disabled:opacity-50"
                      >
                        {activeGroup.nirbachoniVouchers.map((v) => (
                          <option key={v.voucherId} value={v.voucherId}>
                            {v.voucherId} ({formatEnvelopeAmount(v.totalDistributedNet)})
                            {v.isUnsavedCurrent ? " • বর্তমান ড্রাফট" : ""}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="rounded-md border border-dashed border-border bg-background/60 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                        সংরক্ষিত বণ্টনকৃত নির্বাচনী নেই
                      </div>
                    )}
                  </div>

                  {/* Incourse Selector */}
                  <div className="md:col-span-4">
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground mb-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeInc && activeGroup.incourseVouchers.length > 0}
                        disabled={activeGroup.incourseVouchers.length === 0}
                        onChange={(e) => {
                          const nextInc = e.target.checked;
                          setIncludeInc(nextInc);
                          applyCombinedEnvelopes({
                            group: activeGroup,
                            useNirb: includeNirb,
                            nirbId: selectedNirbId,
                            useInc: nextInc,
                            incId: selectedIncId,
                            bothOnly: onlyBothTypes,
                            noInst: excludeInstitutional,
                          });
                        }}
                        className="accent-primary"
                      />
                      <span>ইনকোর্স ভাউচার</span>
                    </label>
                    {activeGroup.incourseVouchers.length > 0 ? (
                      <select
                        value={
                          currentIncVoucher?.voucherId ??
                          activeGroup.incourseVouchers[0]?.voucherId ??
                          ""
                        }
                        disabled={!includeInc}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setSelectedIncId(nextId);
                          applyCombinedEnvelopes({
                            group: activeGroup,
                            useNirb: includeNirb,
                            nirbId: selectedNirbId,
                            useInc: includeInc,
                            incId: nextId,
                            bothOnly: onlyBothTypes,
                            noInst: excludeInstitutional,
                          });
                        }}
                        className="w-full rounded-md border border-input bg-card px-2.5 py-1.5 text-xs disabled:opacity-50"
                      >
                        {activeGroup.incourseVouchers.map((v) => (
                          <option key={v.voucherId} value={v.voucherId}>
                            {v.voucherId} ({formatEnvelopeAmount(v.totalDistributedNet)})
                            {v.isUnsavedCurrent ? " • বর্তমান ড্রাফট" : ""}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="rounded-md border border-dashed border-border bg-background/60 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                        সংরক্ষিত বণ্টনকৃত ইনকোর্স নেই
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5 text-[11px]">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={excludeInstitutional}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setExcludeInstitutional(next);
                          applyCombinedEnvelopes({
                            group: activeGroup,
                            useNirb: includeNirb,
                            nirbId: selectedNirbId,
                            useInc: includeInc,
                            incId: selectedIncId,
                            bothOnly: onlyBothTypes,
                            noInst: next,
                          });
                        }}
                        className="accent-primary"
                      />
                      <span>প্রাতিষ্ঠানিক খাত (অফিস) বাদ দিন</span>
                    </label>

                    <label
                      className={`inline-flex items-center gap-1.5 ${
                        includeNirb &&
                        includeInc &&
                        activeGroup.nirbachoniVouchers.length > 0 &&
                        activeGroup.incourseVouchers.length > 0
                          ? "cursor-pointer"
                          : "opacity-50 cursor-not-allowed"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={onlyBothTypes}
                        disabled={
                          !(
                            includeNirb &&
                            includeInc &&
                            activeGroup.nirbachoniVouchers.length > 0 &&
                            activeGroup.incourseVouchers.length > 0
                          )
                        }
                        onChange={(e) => {
                          const next = e.target.checked;
                          setOnlyBothTypes(next);
                          applyCombinedEnvelopes({
                            group: activeGroup,
                            useNirb: includeNirb,
                            nirbId: selectedNirbId,
                            useInc: includeInc,
                            incId: selectedIncId,
                            bothOnly: next,
                            noInst: excludeInstitutional,
                          });
                        }}
                        className="accent-primary"
                      />
                      <span>শুধু যাদের নির্বাচনী ও ইনকোর্স ২টিতেই বণ্টন আছে</span>
                    </label>
                  </div>

                  <span className="text-emerald-800 dark:text-emerald-300 font-medium">
                    তৈরিকৃত খাম: <strong>{toBnDigits(envelopes.length)}টি</strong>
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* Batch Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-background/70 px-4 py-2">
          {envelopes.map((env, idx) => {
            const active = idx === safeIndex;
            const shortTitle = env.recipientLines[0]?.trim() || `খাম ${toBnDigits(idx + 1)}`;
            return (
              <div
                key={env.id}
                className={`inline-flex items-center rounded-md border text-xs transition-colors ${
                  active
                    ? "border-primary bg-primary/10 text-primary font-semibold"
                    : "border-border bg-card text-foreground/80 hover:bg-muted/60"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className="px-2.5 py-1 max-w-[180px] truncate cursor-pointer"
                  title={shortTitle}
                >
                  {toBnDigits(idx + 1)}. {shortTitle}
                </button>
                {envelopes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveEnvelope(idx)}
                    className="pr-2 pl-0.5 py-1 text-destructive/80 hover:text-destructive cursor-pointer"
                    title="এই খামটি মুছুন"
                  >
                    ✕
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={handleAddEnvelope}
            className="px-2.5 py-1 rounded-md border border-dashed border-primary/50 text-primary text-xs font-medium hover:bg-primary/5 cursor-pointer"
          >
            + আরেকটি খাম
          </button>

          {mode === "single" && hasRecipients && (
            <button
              type="button"
              onClick={handleGenerateAllFromRecipients}
              className="ml-auto px-2.5 py-1 rounded-md border border-emerald-400/60 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-xs font-medium hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer"
              title="বর্তমান ভাউচারের সব প্রাপকের জন্য আলাদা একক খাম একসাথে তৈরি করুন"
            >
              📥 বর্তমান ভাউচারের সব প্রাপক ({toBnDigits(recipientOptions?.length ?? 0)})
            </button>
          )}
        </div>

        {/* Main Content Grid */}
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Editor Panel */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-lg border border-border bg-background/60 p-3 space-y-2">
              <label className="block text-xs font-semibold text-foreground">
                বাম পাশের লেখা (পরীক্ষা ও প্রেরক বিভাগ)
              </label>
              <textarea
                rows={4}
                value={linesToTextarea(activeEnvelope.leftLines)}
                onChange={(e) => {
                  const lines = e.target.value.split(/\r?\n/u);
                  updateActiveEnvelope((prev) => ({
                    ...prev,
                    leftLines: lines,
                  }));
                }}
                onBlur={(e) => {
                  const cleaned = parseEnvelopeLines(e.target.value);
                  updateActiveEnvelope((prev) => ({
                    ...prev,
                    leftLines: cleaned,
                  }));
                }}
                placeholder={
                  "অনার্স ২য় বর্ষ (২০২৩-২৪) নির্বাচনী/ইনকোর্স পরীক্ষা-২০২৫\nভূগোল ও পরিবেশ বিভাগ\nকুমুদিনী সরকারি কলেজ\nটাঙ্গাইল।"
                }
                className="w-full rounded-md border border-input bg-card px-2.5 py-1.5 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-ring"
              />
              <p className="text-[11px] text-muted-foreground">
                প্রতি লাইনে আলাদা তথ্য লিখুন (প্রথম লাইন পরীক্ষা/ভাউচার শিরোনাম, নিচে বিভাগ, কলেজ ও
                জেলা)।
              </p>
            </div>

            <div className="rounded-lg border border-border bg-background/60 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-foreground">
                  ডান পাশের প্রাপক (উপরের অংশ)
                </label>
                {hasRecipients && (
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      handlePickRecipient(e.target.value);
                      e.target.value = "";
                    }}
                    className="rounded border border-input bg-card px-2 py-1 text-[11px] max-w-[210px]"
                  >
                    <option value="">প্রাপক থেকে বেছে নিন...</option>
                    {recipientOptions?.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <textarea
                rows={3}
                value={linesToTextarea(activeEnvelope.recipientLines)}
                onChange={(e) => {
                  const lines = e.target.value.split(/\r?\n/u);
                  updateActiveEnvelope((prev) => ({
                    ...prev,
                    recipientLines: lines,
                  }));
                }}
                onBlur={(e) => {
                  const cleaned = parseEnvelopeLines(e.target.value);
                  updateActiveEnvelope((prev) => ({
                    ...prev,
                    recipientLines: cleaned,
                  }));
                }}
                placeholder={"উদ্ভিদবিদ্যা বিভাগ\nকুমুদিনী সরকারি কলেজ, টাঙ্গাইল।"}
                className="w-full rounded-md border border-input bg-card px-2.5 py-1.5 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="rounded-lg border border-border bg-background/60 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeEnvelope.showFeeTable}
                    onChange={(e) =>
                      updateActiveEnvelope((prev) => ({
                        ...prev,
                        showFeeTable: e.target.checked,
                      }))
                    }
                    className="rounded border-input accent-primary"
                  />
                  <span>টাকার হিসাব টেবিল দেখান</span>
                </label>

                <button
                  type="button"
                  onClick={handleAddFeeRow}
                  className="btn-ghost text-[11px] px-2 py-1 cursor-pointer"
                >
                  + সারি যোগ
                </button>
              </div>

              {activeEnvelope.showFeeTable && (
                <div className="space-y-2">
                  <label className="inline-flex items-center gap-2 text-[11px] font-medium text-muted-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeEnvelope.showDetailedColumns !== false}
                      onChange={(e) =>
                        updateActiveEnvelope((prev) => ({
                          ...prev,
                          showDetailedColumns: e.target.checked,
                        }))
                      }
                      className="rounded border-input accent-primary"
                    />
                    <span>বিস্তারিত কলাম (প্রশ্ন, খাতা, মোট, কর, স্ট্যাম্প, নীট)</span>
                  </label>

                  {activeEnvelope.feeRows.map((row) => (
                    <div
                      key={row.id}
                      className="rounded-md border border-border/80 bg-card/80 p-2 space-y-1.5"
                    >
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={row.label}
                          onChange={(e) => handleUpdateFeeRow(row.id, { label: e.target.value })}
                          placeholder="বিবরণ (যেমন: নির্বাচনী)"
                          className="flex-1 min-w-0 rounded border border-input bg-card px-2 py-1 text-xs font-medium"
                        />
                        {activeEnvelope.showDetailedColumns === false && (
                          <input
                            type="text"
                            value={row.amount}
                            onChange={(e) => handleUpdateFeeRow(row.id, { amount: e.target.value })}
                            placeholder="নীট টাকা"
                            className="w-24 rounded border border-input bg-card px-2 py-1 text-xs text-right"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveFeeRow(row.id)}
                          className="px-2 py-1 text-xs text-destructive hover:bg-destructive/10 rounded cursor-pointer"
                          title="সারি মুছুন"
                        >
                          ✕
                        </button>
                      </div>

                      {activeEnvelope.showDetailedColumns !== false && (
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                          <label className="block">
                            <span className="block text-[10px] text-muted-foreground">প্রশ্ন</span>
                            <input
                              type="text"
                              value={row.questions ?? ""}
                              onChange={(e) =>
                                handleUpdateFeeRow(row.id, { questions: e.target.value })
                              }
                              placeholder="০"
                              className="w-full rounded border border-input bg-background px-1.5 py-0.5 text-[11px] text-center"
                            />
                          </label>
                          <label className="block">
                            <span className="block text-[10px] text-muted-foreground">খাতা</span>
                            <input
                              type="text"
                              value={row.scripts ?? ""}
                              onChange={(e) =>
                                handleUpdateFeeRow(row.id, { scripts: e.target.value })
                              }
                              placeholder="০"
                              className="w-full rounded border border-input bg-background px-1.5 py-0.5 text-[11px] text-center"
                            />
                          </label>
                          <label className="block">
                            <span className="block text-[10px] text-muted-foreground">মোট</span>
                            <input
                              type="text"
                              value={row.grossAmount ?? ""}
                              onChange={(e) =>
                                handleUpdateFeeRow(row.id, { grossAmount: e.target.value }, true)
                              }
                              placeholder="০"
                              className="w-full rounded border border-input bg-background px-1.5 py-0.5 text-[11px] text-right"
                            />
                          </label>
                          <label className="block">
                            <span className="block text-[10px] text-muted-foreground">কর</span>
                            <input
                              type="text"
                              value={row.taxAmount ?? ""}
                              onChange={(e) =>
                                handleUpdateFeeRow(row.id, { taxAmount: e.target.value }, true)
                              }
                              placeholder="০"
                              className="w-full rounded border border-input bg-background px-1.5 py-0.5 text-[11px] text-right"
                            />
                          </label>
                          <label className="block">
                            <span className="block text-[10px] text-muted-foreground">
                              স্ট্যাম্প
                            </span>
                            <input
                              type="text"
                              value={row.stampAmount ?? ""}
                              onChange={(e) =>
                                handleUpdateFeeRow(row.id, { stampAmount: e.target.value }, true)
                              }
                              placeholder="০"
                              className="w-full rounded border border-input bg-background px-1.5 py-0.5 text-[11px] text-right"
                            />
                          </label>
                          <label className="block">
                            <span className="block text-[10px] font-semibold text-primary">
                              নীট
                            </span>
                            <input
                              type="text"
                              value={row.amount}
                              onChange={(e) =>
                                handleUpdateFeeRow(row.id, { amount: e.target.value })
                              }
                              placeholder="০"
                              className="w-full rounded border border-primary/50 bg-background px-1.5 py-0.5 text-[11px] text-right font-semibold"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  ))}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-border/70 text-xs font-semibold">
                    <span>সর্বমোট (স্বয়ংক্রিয়):</span>
                    {activeEnvelope.showDetailedColumns !== false ? (
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="text-muted-foreground">
                          মোট {formatEnvelopeAmount(activeBreakdownTotals.gross)}
                        </span>
                        <span className="text-muted-foreground">
                          কর {formatEnvelopeAmount(activeBreakdownTotals.tax)}
                        </span>
                        <span className="text-muted-foreground">
                          স্ট্যাম্প {formatEnvelopeAmount(activeBreakdownTotals.stamp)}
                        </span>
                        <span className="text-primary font-bold">
                          নীট {formatEnvelopeAmount(activeBreakdownTotals.net)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-primary">{formatEnvelopeAmount(activeTotal)}</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Live Preview Panel */}
          <div className="lg:col-span-7 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                লাইভ প্রিন্ট প্রিভিউ (খাম {toBnDigits(safeIndex + 1)}/{toBnDigits(envelopes.length)}
                )
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-md border border-border bg-background p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setLayoutStyle("executive")}
                    className={`px-2 py-0.5 rounded font-medium cursor-pointer transition-colors ${
                      layoutStyle === "executive"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                    title="শিরোনাম, প্রেরক/প্রাপক লেবেল ও হাইলাইটেড মোট সারিসহ অফিসিয়াল ডিজাইন"
                  >
                    অফিসিয়াল
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayoutStyle("classic")}
                    className={`px-2 py-0.5 rounded font-medium cursor-pointer transition-colors ${
                      layoutStyle === "classic"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                    title="সাদামাটা ক্ল্যাসিক ফরম্যাট"
                  >
                    সাদামাটা
                  </button>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 dark:border-emerald-800 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <span>📐</span>
                  <span>Envelope #10 • 4.12&quot; × 9.5&quot; • Landscape</span>
                </span>
              </div>
            </div>

            {(() => {
              const isExec = layoutStyle === "executive";
              const useDetailed = activeEnvelope.showDetailedColumns !== false;
              const showQCol = useDetailed && activeBreakdownTotals.questions > 0;
              const showSCol = useDetailed && activeBreakdownTotals.scripts > 0;
              const cleanLeft = activeEnvelope.leftLines.map((l) => l.trim()).filter(Boolean);
              const examLine = cleanLeft[0] ?? "";
              const deptLine = cleanLeft[1] ?? "";
              const orgRestLines = cleanLeft.slice(2);
              const cleanRecip = activeEnvelope.recipientLines.map((l) => l.trim()).filter(Boolean);
              const recipName = cleanRecip[0] ?? "";
              const recipRest = cleanRecip.slice(1);

              return (
                <div className="rounded-lg border border-border bg-muted/50 p-3 sm:p-5 flex items-center justify-center">
                  <div
                    className="w-full bg-white text-black shadow-lg border border-neutral-400 select-none overflow-hidden flex items-center justify-center"
                    style={{
                      aspectRatio: "950 / 412",
                      containerType: "inline-size",
                      fontFamily: '"Kalpurush", "Noto Sans Bengali", "SolaimanLipi", serif',
                    }}
                  >
                    <div
                      className="w-full flex items-center justify-between"
                      style={{
                        padding: useDetailed
                          ? "3.6cqw 4.7cqw"
                          : isExec
                            ? "4.4cqw 7.4cqw"
                            : "3.7cqw 8.2cqw",
                        gap: useDetailed ? "2.95cqw" : "4cqw",
                      }}
                    >
                      {/* Left Side */}
                      <div
                        className="text-left break-words"
                        style={{
                          flex: useDetailed ? "1 1 37%" : "1 1 55%",
                        }}
                      >
                        {isExec ? (
                          <>
                            {examLine && (
                              <div
                                style={{
                                  fontSize: "2.02cqw",
                                  fontWeight: 700,
                                  lineHeight: 1.38,
                                  color: "#000",
                                }}
                              >
                                {examLine}
                              </div>
                            )}
                            {examLine && (deptLine || orgRestLines.length > 0) && (
                              <div
                                style={{
                                  width: "15.8cqw",
                                  borderTop: "0.18cqw solid #111",
                                  margin: "0.85cqw 0 0.9cqw 0",
                                }}
                              />
                            )}
                            {(deptLine || orgRestLines.length > 0) && (
                              <div
                                style={{
                                  fontSize: "1.42cqw",
                                  fontWeight: 700,
                                  color: "#444",
                                  lineHeight: 1.25,
                                  marginBottom: "0.22cqw",
                                }}
                              >
                                প্রেরক:
                              </div>
                            )}
                            {deptLine && (
                              <div
                                style={{
                                  fontSize: "1.88cqw",
                                  fontWeight: 700,
                                  lineHeight: 1.42,
                                  color: "#000",
                                }}
                              >
                                {deptLine}
                              </div>
                            )}
                            {orgRestLines.map((line, i) => (
                              <div
                                key={i}
                                style={{
                                  fontSize: "1.74cqw",
                                  lineHeight: 1.42,
                                  color: "#111",
                                }}
                              >
                                {line}
                              </div>
                            ))}
                          </>
                        ) : (
                          cleanLeft.map((line, i) => (
                            <div
                              key={i}
                              style={{
                                fontSize: "1.95cqw",
                                lineHeight: 1.5,
                              }}
                            >
                              {line}
                            </div>
                          ))
                        )}
                      </div>

                      {/* Right Side */}
                      <div
                        className="flex flex-col items-center shrink-0"
                        style={
                          useDetailed
                            ? {
                                flex: "1 1 60%",
                                minWidth: "43.5cqw",
                                maxWidth: "54.2cqw",
                              }
                            : {
                                minWidth: "26.8cqw",
                                maxWidth: "35.2cqw",
                              }
                        }
                      >
                        <div
                          className="text-center"
                          style={{
                            marginBottom: isExec ? "1.35cqw" : "1.5cqw",
                          }}
                        >
                          {isExec ? (
                            <>
                              {cleanRecip.length > 0 && (
                                <div
                                  style={{
                                    display: "inline-block",
                                    fontSize: "1.42cqw",
                                    fontWeight: 700,
                                    color: "#444",
                                    borderBottom: "0.09cqw solid #888",
                                    padding: "0 1.2cqw 0.22cqw 1.2cqw",
                                    marginBottom: "0.55cqw",
                                  }}
                                >
                                  প্রাপক
                                </div>
                              )}
                              {recipName && (
                                <div
                                  style={{
                                    fontSize: "1.95cqw",
                                    fontWeight: 700,
                                    lineHeight: 1.36,
                                    color: "#000",
                                  }}
                                >
                                  {recipName}
                                </div>
                              )}
                              {recipRest.map((line, i) => (
                                <div
                                  key={i}
                                  style={{
                                    fontSize: "1.68cqw",
                                    lineHeight: 1.42,
                                    color: "#111",
                                  }}
                                >
                                  {line}
                                </div>
                              ))}
                            </>
                          ) : (
                            cleanRecip.map((line, i) => (
                              <div
                                key={i}
                                style={{
                                  fontSize: "1.88cqw",
                                  lineHeight: 1.45,
                                }}
                              >
                                {line}
                              </div>
                            ))
                          )}
                        </div>

                        {activeEnvelope.showFeeTable &&
                          validPreviewRows.length > 0 &&
                          (useDetailed ? (
                            <table
                              className="w-full border-collapse text-black"
                              style={{
                                border: "0.2cqw solid #000",
                                fontSize: "1.38cqw",
                              }}
                            >
                              <thead>
                                <tr style={{ backgroundColor: "#f3f4f6" }}>
                                  <th
                                    className="text-left font-bold"
                                    style={{
                                      border: "0.11cqw solid #000",
                                      padding: "0.35cqw 0.65cqw",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    বিবরণ
                                  </th>
                                  {showQCol && (
                                    <th
                                      className="text-center font-bold"
                                      style={{
                                        border: "0.11cqw solid #000",
                                        padding: "0.35cqw 0.55cqw",
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      প্রশ্ন
                                    </th>
                                  )}
                                  {showSCol && (
                                    <th
                                      className="text-center font-bold"
                                      style={{
                                        border: "0.11cqw solid #000",
                                        padding: "0.35cqw 0.55cqw",
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      খাতা
                                    </th>
                                  )}
                                  <th
                                    className="text-center font-bold"
                                    style={{
                                      border: "0.11cqw solid #000",
                                      padding: "0.35cqw 0.6cqw",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    মোট
                                  </th>
                                  <th
                                    className="text-center font-bold"
                                    style={{
                                      border: "0.11cqw solid #000",
                                      padding: "0.35cqw 0.6cqw",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    কর
                                  </th>
                                  <th
                                    className="text-center font-bold"
                                    style={{
                                      border: "0.11cqw solid #000",
                                      padding: "0.35cqw 0.6cqw",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    স্ট্যাম্প
                                  </th>
                                  <th
                                    className="text-center font-bold"
                                    style={{
                                      border: "0.11cqw solid #000",
                                      padding: "0.35cqw 0.65cqw",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    নীট
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {validPreviewRows.map((row) => {
                                  const b = resolveEnvelopeRowBreakdown(row);
                                  return (
                                    <tr key={row.id}>
                                      <td
                                        className="text-left"
                                        style={{
                                          border: "0.11cqw solid #000",
                                          padding: "0.35cqw 0.65cqw",
                                          lineHeight: 1.3,
                                        }}
                                      >
                                        {row.label.trim() || "—"}
                                      </td>
                                      {showQCol && (
                                        <td
                                          className="text-center whitespace-nowrap"
                                          style={{
                                            border: "0.11cqw solid #000",
                                            padding: "0.35cqw 0.55cqw",
                                            lineHeight: 1.3,
                                          }}
                                        >
                                          {formatEnvelopeCount(b.questions)}
                                        </td>
                                      )}
                                      {showSCol && (
                                        <td
                                          className="text-center whitespace-nowrap"
                                          style={{
                                            border: "0.11cqw solid #000",
                                            padding: "0.35cqw 0.55cqw",
                                            lineHeight: 1.3,
                                          }}
                                        >
                                          {formatEnvelopeCount(b.scripts)}
                                        </td>
                                      )}
                                      <td
                                        className="text-right whitespace-nowrap"
                                        style={{
                                          border: "0.11cqw solid #000",
                                          padding: "0.35cqw 0.6cqw",
                                          lineHeight: 1.3,
                                        }}
                                      >
                                        {formatEnvelopeAmount(b.gross)}
                                      </td>
                                      <td
                                        className="text-right whitespace-nowrap"
                                        style={{
                                          border: "0.11cqw solid #000",
                                          padding: "0.35cqw 0.6cqw",
                                          lineHeight: 1.3,
                                        }}
                                      >
                                        {b.tax > 0 ? formatEnvelopeAmount(b.tax) : "—"}
                                      </td>
                                      <td
                                        className="text-right whitespace-nowrap"
                                        style={{
                                          border: "0.11cqw solid #000",
                                          padding: "0.35cqw 0.6cqw",
                                          lineHeight: 1.3,
                                        }}
                                      >
                                        {b.stamp > 0 ? formatEnvelopeAmount(b.stamp) : "—"}
                                      </td>
                                      <td
                                        className="text-right font-bold whitespace-nowrap"
                                        style={{
                                          border: "0.11cqw solid #000",
                                          padding: "0.35cqw 0.65cqw",
                                          lineHeight: 1.3,
                                        }}
                                      >
                                        {formatEnvelopeAmount(b.net)}
                                      </td>
                                    </tr>
                                  );
                                })}
                                <tr style={isExec ? { backgroundColor: "#f3f4f6" } : undefined}>
                                  <td
                                    className="text-right font-bold"
                                    style={{
                                      border: "0.11cqw solid #000",
                                      borderTop: "0.2cqw solid #000",
                                      padding: "0.35cqw 0.65cqw",
                                      lineHeight: 1.3,
                                      fontSize: "1.45cqw",
                                    }}
                                  >
                                    মোট
                                  </td>
                                  {showQCol && (
                                    <td
                                      className="text-center font-bold whitespace-nowrap"
                                      style={{
                                        border: "0.11cqw solid #000",
                                        borderTop: "0.2cqw solid #000",
                                        padding: "0.35cqw 0.55cqw",
                                        lineHeight: 1.3,
                                        fontSize: "1.45cqw",
                                      }}
                                    >
                                      {formatEnvelopeCount(activeBreakdownTotals.questions)}
                                    </td>
                                  )}
                                  {showSCol && (
                                    <td
                                      className="text-center font-bold whitespace-nowrap"
                                      style={{
                                        border: "0.11cqw solid #000",
                                        borderTop: "0.2cqw solid #000",
                                        padding: "0.35cqw 0.55cqw",
                                        lineHeight: 1.3,
                                        fontSize: "1.45cqw",
                                      }}
                                    >
                                      {formatEnvelopeCount(activeBreakdownTotals.scripts)}
                                    </td>
                                  )}
                                  <td
                                    className="text-right font-bold whitespace-nowrap"
                                    style={{
                                      border: "0.11cqw solid #000",
                                      borderTop: "0.2cqw solid #000",
                                      padding: "0.35cqw 0.6cqw",
                                      lineHeight: 1.3,
                                      fontSize: "1.45cqw",
                                    }}
                                  >
                                    {formatEnvelopeAmount(activeBreakdownTotals.gross)}
                                  </td>
                                  <td
                                    className="text-right font-bold whitespace-nowrap"
                                    style={{
                                      border: "0.11cqw solid #000",
                                      borderTop: "0.2cqw solid #000",
                                      padding: "0.35cqw 0.6cqw",
                                      lineHeight: 1.3,
                                      fontSize: "1.45cqw",
                                    }}
                                  >
                                    {activeBreakdownTotals.tax > 0
                                      ? formatEnvelopeAmount(activeBreakdownTotals.tax)
                                      : "—"}
                                  </td>
                                  <td
                                    className="text-right font-bold whitespace-nowrap"
                                    style={{
                                      border: "0.11cqw solid #000",
                                      borderTop: "0.2cqw solid #000",
                                      padding: "0.35cqw 0.6cqw",
                                      lineHeight: 1.3,
                                      fontSize: "1.45cqw",
                                    }}
                                  >
                                    {activeBreakdownTotals.stamp > 0
                                      ? formatEnvelopeAmount(activeBreakdownTotals.stamp)
                                      : "—"}
                                  </td>
                                  <td
                                    className="text-right font-bold whitespace-nowrap"
                                    style={{
                                      border: "0.11cqw solid #000",
                                      borderTop: "0.2cqw solid #000",
                                      padding: "0.35cqw 0.65cqw",
                                      lineHeight: 1.3,
                                      fontSize: "1.45cqw",
                                    }}
                                  >
                                    {formatEnvelopeAmount(activeBreakdownTotals.net)}
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          ) : (
                            <table
                              className="w-full border-collapse text-black"
                              style={{
                                border: "0.22cqw solid #000",
                                fontSize: "1.74cqw",
                              }}
                            >
                              <tbody>
                                {validPreviewRows.map((row) => (
                                  <tr key={row.id}>
                                    <td
                                      className="text-left"
                                      style={{
                                        border: "0.12cqw solid #000",
                                        padding: "0.42cqw 1.1cqw",
                                        lineHeight: 1.35,
                                      }}
                                    >
                                      {row.label.trim() || "—"}
                                    </td>
                                    <td
                                      className="text-right whitespace-nowrap"
                                      style={{
                                        border: "0.12cqw solid #000",
                                        padding: "0.42cqw 1.1cqw",
                                        lineHeight: 1.35,
                                        width: "44%",
                                      }}
                                    >
                                      {formatEnvelopeAmount(row.amount)}
                                    </td>
                                  </tr>
                                ))}
                                <tr style={isExec ? { backgroundColor: "#f3f4f6" } : undefined}>
                                  <td
                                    className="text-right font-bold"
                                    style={{
                                      border: "0.12cqw solid #000",
                                      borderTop: "0.22cqw solid #000",
                                      padding: "0.42cqw 1.1cqw",
                                      lineHeight: 1.35,
                                      fontSize: "1.82cqw",
                                    }}
                                  >
                                    মোট
                                  </td>
                                  <td
                                    className="text-right font-bold whitespace-nowrap"
                                    style={{
                                      border: "0.12cqw solid #000",
                                      borderTop: "0.22cqw solid #000",
                                      padding: "0.42cqw 1.1cqw",
                                      lineHeight: 1.35,
                                      fontSize: "1.82cqw",
                                      width: "44%",
                                    }}
                                  >
                                    {formatEnvelopeAmount(activeTotal)}
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="rounded-lg border border-border bg-background/60 px-3 py-2 text-[11px] text-muted-foreground leading-relaxed">
              💡 <strong>প্রিন্ট টিপস:</strong> প্রিন্ট ডায়ালগে ব্রাউজার স্বয়ংক্রিয়ভাবে{" "}
              <span className="font-semibold text-foreground">
                4.12&quot; × 9.5&quot; (Envelope #10, Landscape)
              </span>{" "}
              সাইজ সিলেক্ট করবে। প্রয়োজনে প্রিন্টার সেটিংসে <em>Actual Size / Scale 100%</em> এবং{" "}
              <em>Margins: None</em> নিশ্চিত করুন।
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
