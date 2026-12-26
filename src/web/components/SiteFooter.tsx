import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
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
  ruleset?: string;
}

/** 移植元の版の番号 (Perl hako-main.cgi:11) */
const QHAKO_VERSION = "version5.54e";

/** 画像の配布元 (Perl hako-main.cgi:2528-2531) */
const IMAGE_CREDITS = [
  ["K.Y studio", "http://www.propel.ne.jp/~yysky/"],
  ["Hakoniwa R.A.", "http://www5b.biglobe.ne.jp/~k-e-i/i.html"],
  ["箱庭QooLand", "http://www.qoonet.com/hakoniwa.html"],
  ["P L U S +", "http://color.2.pro.tok2.com/"],
] as const;

/** 参考元・画像配布元 (Perl hako-main.cgi:2526-2531) */
function QhakoCredits({ isJa }: { isJa: boolean }) {
  return (
    <>
      <div>
        {isJa ? "参考元：究想の箱庭開発" : "Reference: 究想の箱庭開発"}(
        <a href="http://www8.plala.or.jp/nayupon/">
          http://www8.plala.or.jp/nayupon/
        </a>
        )
      </div>
      <div>
        {isJa ? "箱庭諸島のページ" : "Hakoniwa Islands"}(
        <a href="http://t.pos.to/hako/">http://t.pos.to/hako/</a>)
      </div>
      <div>
        {isJa ? "画像配布元：" : "Images: "}
        {IMAGE_CREDITS.map(([name, url], i) => (
          <Fragment key={url}>
            {i > 0 && "/"}
            <a href={url}>{name}</a>
          </Fragment>
        ))}
      </div>
    </>
  );
}

/**
 * ページ下部の管理者名・連絡先と CPU 時間 (Perl hako-main.cgi:2520-2551)。無い項目は出さない。
 * qhako では hakojs が参考にした元の版の番号と、参考元・画像の配布元も出す。
 */
export function SiteFooterView({
  info,
  cpu,
  adminLabel,
  isJa = true,
}: {
  info: SiteInfo | null;
  cpu: CpuTime | null;
  adminLabel: string;
  isJa?: boolean;
}) {
  const name = info?.adminName ?? "";
  const email = info?.adminEmail ?? "";
  const hasAdmin = name !== "" || email !== "";
  const isQhako = info?.ruleset === "qhako";
  if (!hasAdmin && !cpu && !isQhako) return null;
  const mail = email && <a href={`mailto:${email}`}>{email}</a>;
  return (
    <>
      <hr />
      {(hasAdmin || isQhako) && (
        <div id="LinkFoot">
          {isQhako && (
            <div>
              {isJa
                ? `hakojs（参考：究想の箱庭「みんなで歩む箱庭進化論」${QHAKO_VERSION}）`
                : `hakojs (inspired by 究想の箱庭「みんなで歩む箱庭進化論」${QHAKO_VERSION})`}
            </div>
          )}
          {hasAdmin && (
            <div>
              {adminLabel}
              {name}
              {name && mail ? <>({mail})</> : mail}
            </div>
          )}
          {isQhako && <QhakoCredits isJa={isJa} />}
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
      isJa={localeCode === "ja"}
    />
  );
}
