import { useEffect, useState, useSyncExternalStore } from "react";
import { useLocation } from "react-router";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";
import {
  type CpuTime,
  getCpuTime,
  resetCpuTime,
  subscribeCpuTime,
} from "../lib/cpuTime";

export interface SiteInfo {
  adminName: string;
  adminEmail: string;
}

/** ページ下部の管理者名・連絡先と CPU 時間 (Perl hako-main.cgi:2520-2551)。無い項目は出さない */
export function SiteFooterView({
  info,
  cpu,
  adminLabel,
}: {
  info: SiteInfo | null;
  cpu: CpuTime | null;
  adminLabel: string;
}) {
  const name = info?.adminName ?? "";
  const email = info?.adminEmail ?? "";
  const hasAdmin = name !== "" || email !== "";
  if (!hasAdmin && !cpu) return null;
  const mail = email && <a href={`mailto:${email}`}>{email}</a>;
  return (
    <>
      <hr />
      {hasAdmin && (
        <div id="LinkFoot">
          {adminLabel}
          {name}
          {name && mail ? <>({mail})</> : mail}
        </div>
      )}
      {cpu && (
        <div className="text-right">
          <small>
            {`CPU(${(cpu.user + cpu.system).toFixed(3)}) : user(${cpu.user.toFixed(3)}) system(${cpu.system.toFixed(3)})`}
          </small>
        </div>
      )}
    </>
  );
}

export function SiteFooter() {
  const { pathname } = useLocation();
  const { localeCode } = useI18n();
  const [info, setInfo] = useState<SiteInfo | null>(null);
  const cpu = useSyncExternalStore(subscribeCpuTime, getCpuTime, getCpuTime);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 画面を移るたびに合計を戻す
  useEffect(() => {
    resetCpuTime();
  }, [pathname]);

  useEffect(() => {
    apiClient.api["site-info"]
      .$get()
      .then(async (res) => {
        if (res.ok) setInfo(await res.json());
      })
      .catch(() => {});
  }, []);

  return (
    <SiteFooterView
      info={info}
      cpu={cpu}
      adminLabel={localeCode === "ja" ? "管理者：" : "Administrator: "}
    />
  );
}
