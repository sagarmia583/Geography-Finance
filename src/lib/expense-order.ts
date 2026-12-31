const BENGALI_DIGITS = "০১২৩৪৫৬৭৮৯";

const formatBnSerial = (index: number) =>
  String(index + 1).replace(/\d/g, (digit) => BENGALI_DIGITS[Number(digit)]!);

/** যেকোনো id-যুক্ত সারির ক্রম পরিবর্তন (ড্র্যাগ অ্যান্ড ড্রপ) */
export function moveRowById<T extends { id: string }>(
  rows: T[],
  id: string,
  targetIndex: number,
): T[] {
  if (!Number.isInteger(targetIndex)) return rows;

  const sourceIndex = rows.findIndex((row) => row.id === id);
  const destinationIndex = Math.max(0, Math.min(rows.length - 1, targetIndex));
  if (sourceIndex < 0 || sourceIndex === destinationIndex) return rows;

  const movedRow = rows[sourceIndex];
  if (!movedRow) return rows;

  const reordered = [...rows];
  reordered.splice(sourceIndex, 1);
  reordered.splice(destinationIndex, 0, movedRow);
  return reordered;
}

/** ব্যয়ের সারি সরানো ও বাংলা ক্রমিক নম্বর (১, ২, ৩…) পুনর্নির্ধারণ */
export function moveExpenseRow<T extends { id: string; voucherNo: string }>(
  rows: T[],
  id: string,
  targetIndex: number,
): T[] {
  const reordered = moveRowById(rows, id, targetIndex);
  if (reordered === rows) return rows;

  return reordered.map((row, index) => ({
    ...row,
    voucherNo: formatBnSerial(index),
  }));
}

/** অটো-ক্রমিক নম্বর (১, ২, …) থাকলে পুনর্নির্ধারণ করে, নতুবা কাস্টম ভাউচার নম্বর অক্ষুণ্ণ রাখে */
export function moveNumberedRowPreservingCustom<T extends { id: string; voucherNo: string }>(
  rows: T[],
  id: string,
  targetIndex: number,
): T[] {
  const isSequential = rows.every(
    (row, index) => !row.voucherNo.trim() || row.voucherNo.trim() === formatBnSerial(index),
  );
  return isSequential ? moveExpenseRow(rows, id, targetIndex) : moveRowById(rows, id, targetIndex);
}
