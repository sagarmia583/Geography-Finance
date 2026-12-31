import { useEffect } from "react";
import { useAtom } from "jotai";
import { orgInfoAtom, resolveOrgSettings, type OrgInfo } from "@/lib/config";
import { getPublicOrgSettings } from "@/lib/sheets.functions";

/** Syncs public organization settings from Google Sheets while leaving absent fields blank. */
export function useOrgInfoSync(): OrgInfo {
  const [orgInfo, setOrgInfo] = useAtom(orgInfoAtom);

  useEffect(() => {
    let cancelled = false;
    void getPublicOrgSettings()
      .then((res) => {
        if (!cancelled && res.ok) {
          setOrgInfo(resolveOrgSettings(res.settings));
        }
      })
      .catch(() => {
        /* keep current orgInfo when offline */
      });
    return () => {
      cancelled = true;
    };
  }, [setOrgInfo]);

  return orgInfo;
}
