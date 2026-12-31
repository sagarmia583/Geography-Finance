export type ChallanCategoryKey = "vat" | "tax5" | "tax10";

export interface ChallanCategoryPreset {
  inst1: string;
  inst1Match: string[];
  econ: string;
  econMatch: string[];
}

export interface AchallanConsoleProfile {
  payerType: string;
  inst2: string;
  inst2Match: string[];
  idTab: string;
  idNumber: string;
  name: string;
  address: string;
  mobile: string;
  payTab: string;
  payOpt: string;
  categories: Record<ChallanCategoryKey, ChallanCategoryPreset>;
}

export interface AchallanPayloadData {
  inst1: string;
  inst1Match: string[];
  econ: string;
  econMatch: string[];
  amount: string;
  payerType: string;
  inst2: string;
  inst2Match: string[];
  idTab: string;
  idNumber: string;
  name: string;
  address: string;
  mobile: string;
  payTab: string;
  payOpt: string;
  comment: string;
}

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

function toBnDigitsLocal(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export const CHALLAN_CATEGORY_LABELS: Record<ChallanCategoryKey, string> = {
  vat: "খাত ১: মূসক / ভ্যাট (VAT)",
  tax5: "খাত ২: সরবরাহ উৎসে কর (৫%-৯%)",
  tax10: "খাত ৩: সম্মানী ও পারিতোষিক কর (১০%-২০%)",
};

export const CHALLAN_CATEGORY_SHORT: Record<ChallanCategoryKey, string> = {
  vat: "ভ্যাট",
  tax5: "কর ৫%-৯%",
  tax10: "কর ১০%-২০%",
};

export const DEFAULT_ACHALLAN_PROFILE: AchallanConsoleProfile = {
  payerType: "সরকারি প্রতিষ্ঠান",
  inst2: "1250207109492",
  inst2Match: ["1250207109492", "কুমুদিনী সরকারি কলেজ", "kumudini"],
  idTab: "অন্যান্য",
  idNumber: "9119084714",
  name: "ABU RASEL MD. SAIM",
  address: "Geography and Environment Dept.",
  mobile: "01912026393",
  payTab: "Self Fill-up & OTC",
  payOpt: "ব্যাংক কাউন্টারে জমা",
  categories: {
    vat: {
      inst1: "1110206102253",
      inst1Match: [
        "1110206102253",
        "টাঙ্গাইল সার্কেল-১",
        "tangail circle-1",
        "শুল্ক, আবগারি ও ভ্যাট কমিশনারেট, ঢাকা (পশ্চিম)",
      ],
      econ: "VAT on domestic products and services",
      econMatch: ["VAT on domestic products and services", "দেশজ পণ্য ও সেবার ওপর মূসক"],
    },
    tax5: {
      inst1: "1110215102432",
      inst1Match: ["1110215102432", "কর অঞ্চল, গাজীপুর", "tax zone, gazipur"],
      econ: "1111101",
      econMatch: ["ব্যক্তি কর্তৃক দেয় আয়কর", "income tax payable by individuals", "1111101"],
    },
    tax10: {
      inst1: "1110215102432",
      inst1Match: ["1110215102432", "কর অঞ্চল, গাজীপুর", "tax zone, gazipur"],
      econ: "1111101",
      econMatch: ["ব্যক্তি কর্তৃক দেয় আয়কর", "income tax payable by individuals", "1111101"],
    },
  },
};

function cleanStringList(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function mergeCategoryPreset(raw: unknown, fallback: ChallanCategoryPreset): ChallanCategoryPreset {
  if (!raw || typeof raw !== "object") {
    return {
      inst1: fallback.inst1,
      inst1Match: [...fallback.inst1Match],
      econ: fallback.econ,
      econMatch: [...fallback.econMatch],
    };
  }
  const obj = raw as Record<string, unknown>;
  const inst1 = typeof obj["inst1"] === "string" ? obj["inst1"].trim() : fallback.inst1;
  const econ = typeof obj["econ"] === "string" ? obj["econ"].trim() : fallback.econ;
  const inst1MatchRaw = cleanStringList(obj["inst1Match"]);
  const econMatchRaw = cleanStringList(obj["econMatch"]);

  const inst1Match =
    inst1MatchRaw.length > 0
      ? cleanStringList([inst1, ...inst1MatchRaw])
      : inst1 === fallback.inst1
        ? [...fallback.inst1Match]
        : cleanStringList([inst1]);

  const econMatch =
    econMatchRaw.length > 0
      ? cleanStringList([econ, ...econMatchRaw])
      : econ === fallback.econ
        ? [...fallback.econMatch]
        : cleanStringList([econ]);

  return { inst1, inst1Match, econ, econMatch };
}

/** লোকাল স্টোরেজের আংশিক বা পুরোনো প্রোফাইল নিরাপদভাবে মার্জ করা */
export function mergeAchallanProfile(raw: unknown): AchallanConsoleProfile {
  const def = DEFAULT_ACHALLAN_PROFILE;
  if (!raw || typeof raw !== "object") {
    return {
      ...def,
      inst2Match: [...def.inst2Match],
      categories: {
        vat: mergeCategoryPreset(undefined, def.categories.vat),
        tax5: mergeCategoryPreset(undefined, def.categories.tax5),
        tax10: mergeCategoryPreset(undefined, def.categories.tax10),
      },
    };
  }

  const obj = raw as Record<string, unknown>;
  const pickStr = (key: string, fallback: string) =>
    typeof obj[key] === "string" ? obj[key].trim() : fallback;

  const inst2 = pickStr("inst2", def.inst2);
  const inst2MatchRaw = cleanStringList(obj["inst2Match"]);
  const inst2Match =
    inst2MatchRaw.length > 0
      ? cleanStringList([inst2, ...inst2MatchRaw])
      : inst2 === def.inst2
        ? [...def.inst2Match]
        : cleanStringList([inst2]);

  const rawCats =
    obj["categories"] && typeof obj["categories"] === "object"
      ? (obj["categories"] as Record<string, unknown>)
      : {};

  return {
    payerType: pickStr("payerType", def.payerType) || def.payerType,
    inst2,
    inst2Match,
    idTab: pickStr("idTab", def.idTab) || def.idTab,
    idNumber: pickStr("idNumber", def.idNumber),
    name: pickStr("name", def.name),
    address: pickStr("address", def.address),
    mobile: pickStr("mobile", def.mobile),
    payTab: pickStr("payTab", def.payTab) || def.payTab,
    payOpt: pickStr("payOpt", def.payOpt) || def.payOpt,
    categories: {
      vat: mergeCategoryPreset(rawCats["vat"], def.categories.vat),
      tax5: mergeCategoryPreset(rawCats["tax5"], def.categories.tax5),
      tax10: mergeCategoryPreset(rawCats["tax10"], def.categories.tax10),
    },
  };
}

/** পয়সা থাকলে চালানের টাকা সবসময় ঊর্ধ্বমুখী (Ceiling) করে পূর্ণ টাকায় রূপান্তর (যেমন: 938.81 -> 939, 938.01 -> 939) */
export function ceilChallanTaka(amount: number): number {
  const safe = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const poishaRounded = Math.round((safe + Number.EPSILON) * 100) / 100;
  return Math.ceil(poishaRounded);
}

/** এ-চালান ফর্মের জন্য পূর্ণ টাকায় ঊর্ধ্বমুখী (Ceiling) ফরম্যাটে টাকার অঙ্ক (যেমন: 938.81 -> 939) */
export function formatChallanConsoleAmount(amount: number): string {
  return String(ceilChallanTaka(amount));
}

/** ব্রেকডাউন আইটেমগুলো থেকে কত % ভ্যাট বা উৎসে কর যাচ্ছে তার সারসংক্ষেপ তৈরি */
export function formatChallanRateSummary(
  breakdown: ReadonlyArray<{ rate?: number; tax?: number }> | undefined,
  category: ChallanCategoryKey,
): string {
  const kindLabel = category === "vat" ? "ভ্যাট" : "উৎসে কর";
  if (!breakdown || breakdown.length === 0) return kindLabel;

  const activeItems = breakdown.filter((b) => typeof b.tax !== "number" || b.tax > 0);
  const source = activeItems.length > 0 ? activeItems : breakdown;

  const pctSet = new Set<number>();
  for (const item of source) {
    if (typeof item.rate !== "number" || !Number.isFinite(item.rate) || item.rate <= 0) continue;
    const pct = Math.round((item.rate * 100 + Number.EPSILON) * 10) / 10;
    if (pct > 0) pctSet.add(pct);
  }

  if (pctSet.size === 0) return kindLabel;
  const sorted = [...pctSet].sort((a, b) => a - b);
  const formatted = sorted.map((p) => `${toBnDigitsLocal(p)}%`).join(", ");
  return `${formatted} ${kindLabel}`;
}

/** এ-চালানের মন্তব্য বক্সের জন্য ভাউচারের হেডিং + কত % ভ্যাট/ট্যাক্স */
export function buildAchallanConsoleComment(params: {
  examName?: string | undefined;
  classLevel?: string | undefined;
  category: ChallanCategoryKey;
  breakdown?: ReadonlyArray<{ rate?: number; tax?: number }> | undefined;
}): string {
  const heading = (params.examName?.trim() || params.classLevel?.trim() || "").trim();
  const rateSummary = formatChallanRateSummary(params.breakdown, params.category);

  const combined = heading ? `${heading} (${rateSummary})` : rateSummary;
  return combined.slice(0, 160).trim();
}

export function buildMatchKeywords(
  primaryCode: string,
  configuredMatches: string[],
  extraHints: string[] = [],
): string[] {
  const code = primaryCode.trim();
  if (!code) return [];
  return cleanStringList([code, ...configuredMatches, ...extraHints]);
}

/** ভাউচার ও প্রোফাইল থেকে এ-চালান কনসোল স্ক্রিপ্টের D পেলোড তৈরি */
export function buildAchallanPayloadData(params: {
  category: ChallanCategoryKey;
  profile: AchallanConsoleProfile;
  amount: number;
  roundInteger?: boolean;
  comment?: string;
  collegeHint?: string;
}): AchallanPayloadData {
  const merged = mergeAchallanProfile(params.profile);
  const preset = merged.categories[params.category];
  const inst2Hints =
    params.collegeHint?.trim() && merged.inst2 === DEFAULT_ACHALLAN_PROFILE.inst2
      ? [params.collegeHint.split(",")[0]?.trim() || ""]
      : [];

  return {
    inst1: preset.inst1,
    inst1Match: buildMatchKeywords(preset.inst1, preset.inst1Match),
    econ: preset.econ,
    econMatch: buildMatchKeywords(preset.econ, preset.econMatch),
    amount: formatChallanConsoleAmount(params.amount),
    payerType: merged.payerType,
    inst2: merged.inst2,
    inst2Match: buildMatchKeywords(merged.inst2, merged.inst2Match, inst2Hints),
    idTab: merged.idTab,
    idNumber: merged.idNumber,
    name: merged.name,
    address: merged.address,
    mobile: merged.mobile,
    payTab: merged.payTab,
    payOpt: merged.payOpt,
    comment: (params.comment ?? "").trim().slice(0, 160),
  };
}

/** ব্রাউজার DevTools Console-এ পেস্ট করে চালানোর জন্য প্রস্তুত IIFE স্ক্রিপ্ট তৈরি */
export function generateAchallanConsoleScript(
  payload: AchallanPayloadData,
  panelTitle = "⚡ A-Challan v6 (Exact)",
): string {
  const safePayloadJson = JSON.stringify(payload, null, 2).replace(/<\//g, "<\\/");
  const safeTitleJson = JSON.stringify(panelTitle.slice(0, 50)).replace(/<\//g, "<\\/");

  return `(() => {
  const ID = 'ac-panel';
  document.getElementById(ID)?.remove();

  const D = ${safePayloadJson};

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim().toLowerCase();
  const vis = (el) => {
    if (!el || el.closest('#' + ID)) return false;
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const setVal = (el, v) => {
    if (!el) return false;
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    el.focus();
    if (setter) setter.call(el, v); else el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    return true;
  };

  const waitFor = async (fn, ms = 8000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const r = fn();
      if (r) return r;
      await sleep(200);
    }
    return null;
  };

  const clickEl = (el) => {
    if (!el) return false;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
    el.click();
    return true;
  };

  const pickPrimeDD = async (ddEl, searchCode, matchList, log, label) => {
    if (!ddEl) { log('❌ ' + label + ' p-dropdown পাইনি'); return false; }
    if (!searchCode) { log('❌ ' + label + ' কোড খালি — উপরের বক্সে লিখুন'); return false; }

    const lblEl = ddEl.querySelector('.p-dropdown-label');
    const mk = (matchList && matchList.length ? matchList : [searchCode]).map(norm).filter(Boolean);
    if (lblEl && !lblEl.classList.contains('p-placeholder') && mk.some((k) => norm(lblEl.innerText).includes(k))) {
      log('✅ ' + label + ' আগে থেকেই সিলেক্টেড');
      return true;
    }

    const trigger = ddEl.querySelector('.p-dropdown-trigger') || ddEl;
    clickEl(trigger);
    await sleep(300);

    const filterInp = await waitFor(() =>
      [...document.querySelectorAll('.p-dropdown-panel input.p-dropdown-filter, .p-dropdown-panel input')].find((e) => vis(e)),
    3500);

    if (!filterInp) {
      log('⚠️ ' + label + ' এর filter input পাইনি');
      return false;
    }

    setVal(filterInp, searchCode);
    log('🔎 ' + label + ': ' + searchCode + ' সার্চ হচ্ছে...');
    await sleep(600);

    const opt = await waitFor(() => {
      const items = [...document.querySelectorAll('.p-dropdown-panel li.p-dropdown-item, .p-dropdown-panel .p-dropdown-item')]
        .filter((e) => vis(e));
      const match = items.find((e) => mk.some((k) => norm(e.innerText || e.textContent).includes(k)));
      if (match) return match;
      return items.length === 1 && !norm(items[0].innerText).includes('no results') ? items[0] : null;
    }, 8000);

    if (!opt) {
      log('❌ ' + label + ': অপশন পাওয়া যায়নি');
      return false;
    }

    clickEl(opt);
    await sleep(450);
    const doneText = norm(ddEl.querySelector('.p-dropdown-label')?.innerText || '');
    log('✅ ' + label + ' → ' + (doneText.slice(0, 28) || 'সিলেক্ট হয়েছে'));
    return true;
  };

  const clickText = (txt) => {
    const t = norm(txt);
    if (!t) return false;
    const els = [...document.querySelectorAll('.p-tabview-nav-link, [role="tab"], button, a, label, .p-button, span, div')]
      .filter((e) => vis(e) && !e.closest('.p-dropdown-panel') && (norm(e.innerText) === t || (norm(e.innerText).includes(t) && norm(e.innerText).length <= t.length + 12)))
      .sort((a, b) => a.children.length - b.children.length || (a.innerText?.length || 999) - (b.innerText?.length || 999));
    if (!els[0]) return false;
    const target = els[0].closest('a, button, [role="tab"], label, .p-tabview-nav-link') || els[0];
    clickEl(target);
    return true;
  };

  const cleanLbl = (s) => norm(s).replace(/[*ঃ:]/g, '').replace(/\\s+/g, ' ').trim();

  const allEditableFields = (tagFilter = 'input,textarea', excludeEls = []) => {
    const excluded = new Set((excludeEls || []).filter(Boolean));
    return [...document.querySelectorAll(tagFilter)].filter(
      (e) =>
        vis(e) &&
        !e.readOnly &&
        !e.disabled &&
        !excluded.has(e) &&
        e.type !== 'hidden' &&
        e.type !== 'radio' &&
        e.type !== 'checkbox' &&
        !e.classList?.contains('p-dropdown-filter') &&
        !e.closest('table'),
    );
  };

  const findRowField = (keys, tagFilter = 'input,textarea', excludeEls = []) => {
    const lbls = [...document.querySelectorAll('label,th,td,span,p,div')].filter(
      (e) => vis(e) && !e.closest('.p-dropdown-panel'),
    );
    const fieldsAll = allEditableFields(tagFilter, excludeEls);
    const fieldSet = new Set(fieldsAll);
    const cleanedKeys = keys.map(cleanLbl).filter(Boolean);

    const resolveFromLabel = (lbl) => {
      const fid = lbl.getAttribute?.('for');
      if (fid) {
        const t = document.getElementById(fid);
        if (t && fieldSet.has(t)) return t;
      }

      let p = lbl.parentElement;
      for (let i = 0; i < 3 && p; i++) {
        const inside = [...p.querySelectorAll(tagFilter)].filter((e) => fieldSet.has(e));
        if (inside.length === 1) return inside[0];
        p = p.parentElement;
      }

      const lr = lbl.getBoundingClientRect?.();
      if (lr) {
        const aligned = fieldsAll
          .map((f) => {
            const fr = f.getBoundingClientRect?.();
            if (!fr) return null;
            const dy = Math.abs(fr.top - lr.top);
            return dy <= 42 && fr.right >= lr.left ? { f, dy, dx: Math.max(0, fr.left - lr.right) } : null;
          })
          .filter(Boolean)
          .sort((a, b) => a.dy - b.dy || a.dx - b.dx);
        if (aligned[0]) return aligned[0].f;
      }
      return null;
    };

    for (const exactMode of [true, false]) {
      for (const k of cleanedKeys) {
        const candidates = lbls
          .filter((e) => {
            const x = cleanLbl(e.innerText);
            if (!x || x.length >= 45 || e.children.length > 1) return false;
            return exactMode ? x === k : x.includes(k);
          })
          .sort((a, b) => (a.innerText?.length || 999) - (b.innerText?.length || 999));

        for (const lbl of candidates) {
          const found = resolveFromLabel(lbl);
          if (found) return found;
        }
      }
    }
    return null;
  };

  const box = document.createElement('div');
  box.id = ID;
  box.style.cssText = 'position:fixed;top:10px;right:10px;z-index:9999999;width:275px;max-height:94vh;overflow:auto;background:#0f172a;color:#f1f5f9;border:1px solid #334155;border-radius:12px;padding:10px;font-family:system-ui,sans-serif;font-size:11px;box-shadow:0 12px 30px rgba(0,0,0,.5)';
  box.innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">' +
      '<b id="ac-title" style="color:#38bdf8;font-size:12px"></b>' +
      '<button id="ac-x" style="background:#334155;color:#fff;border:0;border-radius:5px;padding:1px 7px;cursor:pointer">✕</button>' +
    '</div>' +
    '<div id="ac-f" style="display:grid;gap:4px"></div>' +
    '<button id="ac-all" style="margin-top:8px;width:100%;padding:7px;border:0;border-radius:7px;background:#2563eb;color:#fff;font-weight:600;cursor:pointer">▶ সব ধাপ অটো চালান</button>' +
    '<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:3px;margin-top:5px">' +
      '<button class="ac-b" data-s="1">১</button><button class="ac-b" data-s="2">২</button><button class="ac-b" data-s="3">৩</button><button class="ac-b" data-s="4">৪</button><button class="ac-b" data-s="5">৫</button>' +
    '</div>' +
    '<div id="ac-log" style="margin-top:7px;background:#1e293b;border-radius:7px;padding:6px;font-size:10.5px;line-height:1.45;max-height:150px;overflow:auto;color:#cbd5e1">প্রস্তুত।</div>';

  box.querySelector('#ac-title').textContent = ${safeTitleJson};

  const fields = [
    ['inst1', 'প্রতিষ্ঠান কোড (১)'],
    ['econ', 'অর্থনৈতিক কোড'],
    ['amount', 'টাকার পরিমাণ'],
    ['inst2', 'কলেজ কোড (৩)'],
    ['idNumber', 'সনাক্তকরণ নম্বর'],
    ['name', 'নাম'],
    ['address', 'ঠিকানা'],
    ['mobile', 'মোবাইল'],
    ['comment', 'মন্তব্য']
  ];
  const fWrap = box.querySelector('#ac-f');
  fields.forEach(([k, label]) => {
    const l = document.createElement('label');
    l.style.cssText = 'display:flex;flex-direction:column;gap:1px;color:#94a3b8;font-size:10.5px';
    l.textContent = label;
    const i = document.createElement('input');
    i.dataset.k = k;
    i.value = D[k] || '';
    i.style.cssText = 'width:100%;box-sizing:border-box;background:#1e293b;border:1px solid #475569;color:#f8fafc;border-radius:5px;padding:3px 6px;font-size:11.5px';
    l.appendChild(i);
    fWrap.appendChild(l);
  });
  box.querySelectorAll('.ac-b').forEach((b) => {
    b.style.cssText = 'padding:4px 0;border:1px solid #475569;border-radius:5px;background:#1e293b;color:#e2e8f0;cursor:pointer;font-weight:600';
  });
  document.body.appendChild(box);

  const logEl = box.querySelector('#ac-log');
  const log = (m) => {
    const d = document.createElement('div');
    d.textContent = m;
    logEl.appendChild(d);
    logEl.scrollTop = logEl.scrollHeight;
  };
  const getD = () => {
    const o = { ...D };
    box.querySelectorAll('input[data-k]').forEach((i) => { o[i.dataset.k] = i.value.trim(); });
    if (o.inst1 !== D.inst1) o.inst1Match = o.inst1 ? [o.inst1] : [];
    if (o.econ !== D.econ) o.econMatch = o.econ ? [o.econ] : [];
    if (o.inst2 !== D.inst2) o.inst2Match = o.inst2 ? [o.inst2] : [];
    return o;
  };
  box.querySelector('#ac-x').onclick = () => box.remove();

  const getDDs = () => [...document.querySelectorAll('.p-dropdown')].filter((e) => vis(e));

  const runStep = async (s, d) => {
    if (s === 1) {
      log('— ধাপ ১ —');
      clickText('সকল');
      await sleep(250);
      const dd1 = await waitFor(() => getDDs()[0], 5000);
      if (!(await pickPrimeDD(dd1, d.inst1, d.inst1Match, log, 'প্রতিষ্ঠান (১)'))) return false;
      await sleep(900);
      const dd2 = await waitFor(() => getDDs()[1], 5000);
      return await pickPrimeDD(dd2, d.econ, d.econMatch, log, 'অর্থনৈতিক কোড');
    }
    if (s === 2) {
      log('— ধাপ ২ —');
      const a = await waitFor(() =>
        [...document.querySelectorAll('table input:not([type="hidden"])')].find((e) => vis(e) && !e.readOnly && !e.disabled) ||
        findRowField(['টাকার পরিমাণ', d.econ], 'input'),
      8000);
      if (!a) { log('❌ টাকার ঘর পাইনি'); return false; }
      setVal(a, d.amount);
      log('✅ টাকা: ' + d.amount);
      return true;
    }
    if (s === 3) {
      log('— ধাপ ৩ —');
      if (!(await waitFor(() => clickText(d.payerType), 6000))) { log('⚠️ সরকারি প্রতিষ্ঠান বাটন পাইনি'); return false; }
      await sleep(700);
      const dd3 = await waitFor(() => getDDs()[2], 5000);
      if (dd3 && d.inst2) await pickPrimeDD(dd3, d.inst2, d.inst2Match, log, 'কলেজ (৩)');
      await sleep(600);
      clickText(d.idTab);
      await sleep(650);

      const findNameByPlaceholder = (excludeEls = []) =>
        allEditableFields('input', excludeEls).find((e) => {
          const ph = norm((e.placeholder || e.getAttribute?.('placeholder') || ''));
          return (
            ph.includes('ইংরেজিতে') ||
            ph.includes('ইংরেজীতে') ||
            ph.includes('সর্বোচ্চ ৫০') ||
            ph.includes('সর্বোচ্চ 50') ||
            ph.includes('in english')
          );
        }) || null;

      const findIdByLabel = (excludeEls = []) =>
        findRowField(
          ['সনাক্তকরণ নম্বর', 'সনাক্তকরণ', 'জাতীয় পরিচয়পত্র নম্বর', 'জন্মনিবন্ধন নম্বর', 'টিআইএন নম্বর'],
          'input',
          excludeEls,
        );

      const findNameField = (excludeEls = []) =>
        findNameByPlaceholder(excludeEls) || findRowField(['নাম'], 'input', excludeEls);

      const resolved = await waitFor(() => {
        const i0 = findIdByLabel([]);
        const n0 = findNameField(i0 ? [i0] : []);
        if (i0 && n0 && i0 !== n0) return { idEl: i0, nameEl: n0 };
        const n1 = findNameField([]);
        const i1 = findIdByLabel(n1 ? [n1] : []);
        if (i1 && n1 && i1 !== n1) return { idEl: i1, nameEl: n1 };
        return null;
      }, 4500);

      const idEl = resolved?.idEl || findIdByLabel([]);
      const nameEl = resolved?.nameEl || findNameField(idEl ? [idEl] : []);

      const addrEl =
        allEditableFields('textarea').find((e) =>
          norm(e.placeholder || e.getAttribute?.('placeholder') || '').includes('ঠিকানা'),
        ) || findRowField(['ঠিকানা'], 'textarea');

      if (idEl && d.idNumber) { setVal(idEl, d.idNumber); log('✅ সনাক্তকরণ নম্বর: ' + d.idNumber); }
      else log('⚠️ সনাক্তকরণ নম্বর পাইনি');

      if (nameEl && nameEl !== idEl && d.name) { setVal(nameEl, d.name); log('✅ নাম: ' + d.name); }
      else log('⚠️ নামের ঘর পাইনি');

      if (addrEl && d.address) { setVal(addrEl, d.address); log('✅ ঠিকানা: ' + d.address); }
      else log('⚠️ ঠিকানার ঘর পাইনি');

      return true;
    }
    if (s === 4) {
      log('— ধাপ ৪ —');
      const m =
        [...document.querySelectorAll('input[placeholder*="01x"]')].find((e) => vis(e)) ||
        findRowField(['মোবাইল নাম্বার', 'মোবাইল'], 'input');
      if (m && d.mobile) { setVal(m, d.mobile); log('✅ মোবাইল: ' + d.mobile); return true; }
      log('⚠️ মোবাইল পাইনি');
      return false;
    }
    if (s === 5) {
      log('— ধাপ ৫ —');
      clickText(d.payTab);
      await sleep(500);
      clickText(d.payOpt);
      await sleep(350);
      const c = await waitFor(() =>
        [...document.querySelectorAll('textarea[placeholder*="মন্তব্য"]')].find((e) => vis(e)) ||
        findRowField(['মন্তব্য'], 'textarea'),
      4000);
      if (c && d.comment) { setVal(c, d.comment); log('✅ মন্তব্য: ' + d.comment); }
      else log('⚠️ মন্তব্যের ঘর পাইনি');
      return true;
    }
    return false;
  };

  box.querySelector('#ac-all').onclick = async () => {
    logEl.innerHTML = '';
    const d = getD();
    for (const s of [1, 2, 3, 4, 5]) {
      const ok = await runStep(s, d);
      if (!ok && s === 1) { log('⛔ ধাপ ১ অসম্পূর্ণ থাকায় থামানো হলো'); return; }
      await sleep(500);
    }
    log('🎉 শেষ! যাচাই করে সংরক্ষণ চাপুন।');
  };
  box.querySelectorAll('.ac-b').forEach((b) => { b.onclick = () => runStep(Number(b.dataset.s), getD()); });
})();`;
}
