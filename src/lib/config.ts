import { atomWithStorage } from "jotai/utils";

export const DEFAULT_SHEET_ID = "12jwGEEMkGD30FGppS9giFt5H6jb9kAaPJugnCyJYwBw";
export const DEFAULT_SCRIPT_URL =
  "https://script.google.com/macros/s/AKfycbx5QfSPC4oYlrc_1ykHESKc1sW2Y32jvMUugN3pFMw_D0GAPBOUpD90DlFiKixxkKy-/exec";

export function getSheetId(): string {
  const envVal = (import.meta.env["VITE_SHEET_ID"] as string | undefined)?.trim();
  return envVal || DEFAULT_SHEET_ID;
}

export function getScriptUrl(): string {
  const envVal = (import.meta.env["VITE_SCRIPT_URL"] as string | undefined)?.trim();
  return envVal || DEFAULT_SCRIPT_URL;
}

export type OrgInfo = {
  dept: string;
  college: string;
  phone: string;
  email: string;
  web: string;
};

export const DEFAULT_ORG_INFO: OrgInfo = {
  dept: "",
  college: "",
  phone: "",
  email: "",
  web: "",
};

export const orgInfoAtom = atomWithStorage<OrgInfo>("kgc-org-info-v2", DEFAULT_ORG_INFO);

const ORG_CREDENTIAL_PATTERN =
  /password|passwd|passphrase|secret|token|auth|credential|apikey|privatekey|পাসওয়ার্ড|পাসওয়ার্ড|পাসওয়ারড|গোপন/;

function classifyOrgKey(rawKey?: string): keyof OrgInfo | null {
  const raw = (rawKey || "").normalize("NFC").toLowerCase();
  const fullNormalized = raw.replace(/[\s:：_-]/g, "");
  if (!fullNormalized || ORG_CREDENTIAL_PATTERN.test(fullNormalized)) return null;

  const key = raw.replace(/\([^)]*\)/g, "").replace(/[\s:：_/-]/g, "");
  if (/^(dept|department|departmentname|বিভাগ|বিভাগেরনাম)$/.test(key)) {
    return "dept";
  }
  if (
    /^(college|collegename|institution|institutionname|কলেজ|কলেজেরনাম|প্রতিষ্ঠান|প্রতিষ্ঠানেরনাম)$/.test(
      key,
    )
  ) {
    return "college";
  }
  if (
    /^(mobile|mobilenumber|phone|phonenumber|telephone|contact|মোবাইল|মোবাইলনম্বর|ফোন|যোগাযোগ)$/.test(
      key,
    )
  ) {
    return "phone";
  }
  if (/^(email|emailaddress|mail|ইমেইল|ইমেল|ইমেইলঠিকানা)$/.test(key)) {
    return "email";
  }
  if (/^(web|webaddress|website|websiteurl|url|ওয়েব|ওয়েব|ওয়েবসাইট|ওয়েবসাইট)$/.test(key)) {
    return "web";
  }
  return null;
}

export function parseOrgSettings(rows: string[][]): Partial<OrgInfo> {
  const result: Partial<OrgInfo> = {};
  if (!rows || rows.length === 0) return result;

  // Option 1: Header row with at least two distinct recognized organization columns
  const row0 = rows[0];
  const row1 = rows[1];
  if (row0 && row1) {
    const headerFields = row0.map((h) => classifyOrgKey(h));
    if (new Set(headerFields.filter((f): f is keyof OrgInfo => f !== null)).size >= 2) {
      headerFields.forEach((field, idx) => {
        if (field) result[field] = (row1[idx] || "").trim();
      });
      return result;
    }
  }

  // Option 2: Key-value rows (Column A is Key, Column B is Value)
  for (const row of rows) {
    if (!row || row.length < 2) continue;
    const field = classifyOrgKey(row[0]);
    if (field) result[field] = (row[1] || "").trim();
  }

  return result;
}

export function resolveOrgSettings(rows: string[][]): OrgInfo {
  return { ...DEFAULT_ORG_INFO, ...parseOrgSettings(rows) };
}
