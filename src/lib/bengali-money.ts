const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

const BN_TO_EN: Record<string, string> = {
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

export function toBnDigits(value: string | number): string {
  return String(value ?? "").replace(/\d/g, (digit) => BN_DIGITS[Number(digit)]!);
}

export function toEnDigits(value: string | number): string {
  return String(value ?? "").replace(/[০-৯]/g, (digit) => BN_TO_EN[digit] || digit);
}

export const toBn = toBnDigits;

export function money(n: number): string {
  const safe = Number.isFinite(n) ? n : 0;
  const rounded = Math.round((safe + Number.EPSILON) * 100) / 100;
  return toBnDigits(
    rounded.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  );
}

const ONES = [
  "",
  "এক",
  "দুই",
  "তিন",
  "চার",
  "পাঁচ",
  "ছয়",
  "সাত",
  "আট",
  "নয়",
  "দশ",
  "এগারো",
  "বারো",
  "তেরো",
  "চৌদ্দ",
  "পনেরো",
  "ষোলো",
  "সতেরো",
  "আঠারো",
  "উনিশ",
  "বিশ",
  "একুশ",
  "বাইশ",
  "তেইশ",
  "চব্বিশ",
  "পঁচিশ",
  "ছাব্বিশ",
  "সাতাশ",
  "আটাশ",
  "ঊনত্রিশ",
  "ত্রিশ",
  "একত্রিশ",
  "বত্রিশ",
  "তেত্রিশ",
  "চৌত্রিশ",
  "পঁয়ত্রিশ",
  "ছত্রিশ",
  "সাঁইত্রিশ",
  "আটত্রিশ",
  "ঊনচল্লিশ",
  "চল্লিশ",
  "একচল্লিশ",
  "বিয়াল্লিশ",
  "তেতাল্লিশ",
  "চুয়াল্লিশ",
  "পঁয়তাল্লিশ",
  "ছেচল্লিশ",
  "সাতচল্লিশ",
  "আটচল্লিশ",
  "ঊনপঞ্চাশ",
  "পঞ্চাশ",
  "একান্ন",
  "বায়ান্ন",
  "তিপ্পান্ন",
  "চুয়ান্ন",
  "পঞ্চান্ন",
  "ছাপ্পান্ন",
  "সাতান্ন",
  "আটান্ন",
  "ঊনষাট",
  "ষাট",
  "একষট্টি",
  "বাষট্টি",
  "তেষট্টি",
  "চৌষট্টি",
  "পঁয়ষট্টি",
  "ছেষট্টি",
  "সাতষট্টি",
  "আটষট্টি",
  "ঊনসত্তর",
  "সত্তর",
  "একাত্তর",
  "বাহাত্তর",
  "তিয়াত্তর",
  "চুয়াত্তর",
  "পঁচাত্তর",
  "ছিয়াত্তর",
  "সাতাত্তর",
  "আটাত্তর",
  "ঊনআশি",
  "আশি",
  "একাশি",
  "বিরাশি",
  "তিরাশি",
  "চুরাশি",
  "পঁচাশি",
  "ছিয়াশি",
  "সাতাশি",
  "আটাশি",
  "ঊননব্বই",
  "নব্বই",
  "একানব্বই",
  "বিরানব্বই",
  "তিরানব্বই",
  "চুরানব্বই",
  "পঁচানব্বই",
  "ছিয়ানব্বই",
  "সাতানব্বই",
  "আটানব্বই",
  "নিরানব্বই",
];

function below100(n: number): string {
  return ONES[n] ?? "";
}

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${below100(h)}শত`);
  if (r) parts.push(below100(r));
  return parts.join(" ");
}

/** সংখ্যাকে বাংলা কথায় রূপান্তর (টাকা/পয়সা সহ) */
export function bnWords(amount: number): string {
  if (!Number.isFinite(amount)) return "শূন্য টাকা মাত্র।";
  const neg = amount < 0;
  const abs = Math.abs(Math.round((amount + Number.EPSILON) * 100) / 100);
  let taka = Math.floor(abs);
  const poisha = Math.round((abs - taka) * 100);
  if (taka === 0 && poisha === 0) return "শূন্য টাকা মাত্র।";

  const chunks: string[] = [];
  const crore = Math.floor(taka / 10000000);
  taka %= 10000000;
  const lakh = Math.floor(taka / 100000);
  taka %= 100000;
  const thousand = Math.floor(taka / 1000);
  taka %= 1000;

  if (crore) chunks.push(`${below1000(crore)} কোটি`);
  if (lakh) chunks.push(`${below100(lakh)} লক্ষ`);
  if (thousand) chunks.push(`${below100(thousand)} হাজার`);
  if (taka) chunks.push(below1000(taka));

  let out = chunks.filter(Boolean).join(" ").trim();
  out = out ? `${out} টাকা` : "শূন্য টাকা";
  if (poisha) out += ` ${below100(poisha)} পয়সা`;
  return `${neg ? "ঋণাত্মক " : ""}${out} মাত্র।`;
}
