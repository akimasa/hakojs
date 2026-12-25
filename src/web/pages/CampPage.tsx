import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { LocaleBundle } from "../../i18n";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  type CommandItem,
  ensureSettings,
  type IslandNameItem,
  isMaintenanceResponse,
  type SummarySettings,
} from "../lib/api";
import { buildIslandSelectOptions } from "../lib/islandList";

interface CampSummary {
  ally: number;
  name?: string;
  mark?: string;
  count: number;
  totalPop: number;
  totalArea: number;
  islands: Array<{ id: number; name: string; pop: number; area: number }>;
}

interface ShareRecord {
  turn: number;
  shares: Record<number, number>;
}

export interface HqCommandItem extends CommandItem {
  targetName?: string;
}

export interface HqAllyItem {
  id: number;
  name: string;
  ownerName?: string;
  absent?: number;
  money: number;
  food: number;
  ore: number;
  oil: number;
  weapon: number;
  missileK?: number;
  missileA?: number;
  missileCount?: number;
  commands?: HqCommandItem[];
}

const DEFAULT_CAMP_NAMES_JA = ["無所属", "同盟軍", "連合軍", "帝国軍"];
const DEFAULT_CAMP_NAMES_EN = ["Unaligned", "Alliance", "Coalition", "Empire"];
const DEFAULT_CAMP_MARKS = ["", "＋", "Й", "Ψ"];

function formatCampLabel(
  ally: number,
  isJa: boolean,
  customName?: string,
  customMark?: string,
): string {
  const names = isJa ? DEFAULT_CAMP_NAMES_JA : DEFAULT_CAMP_NAMES_EN;
  const name =
    customName || names[ally] || (isJa ? `陣営 #${ally}` : `Camp #${ally}`);
  const mark = customMark ?? DEFAULT_CAMP_MARKS[ally] ?? "";
  return mark ? `${mark} ${name} (#${ally})` : `${name} (#${ally})`;
}

export interface CampTargetDisplay {
  exists: boolean;
  label: string;
}

/**
 * Perl hako-camp.cgi:188-194:
 * $HidToName{$target} が空（target <= 0 または消滅済みの島）のときは
 * リンクなしの "-------" として表示する。
 */
export function resolveCampTargetDisplay(
  targetId: number,
  targetName: string | undefined,
  islands: ReadonlyArray<Pick<IslandNameItem, "id" | "name">>,
  formatIslandName: (name: string) => string = (name) => name,
): CampTargetDisplay {
  if (targetId <= 0) {
    return { exists: false, label: "-------" };
  }
  if (targetName !== undefined) {
    if (targetName === "") {
      return { exists: false, label: "-------" };
    }
    return { exists: true, label: formatIslandName(targetName) };
  }
  const found = islands.find((i) => i.id === targetId);
  if (!found) {
    return { exists: false, label: "-------" };
  }
  return { exists: true, label: formatIslandName(found.name) };
}

/**
 * Perl hako-camp.cgi:163: ミサイル発射数は MissileK (発射可能数) を表示する。
 * missileA が未提供のときに "0 / <missileK>" と誤表示しないよう制御する。
 */
export function formatCampMissileText(ally: {
  missileK?: number;
  missileA?: number;
  missileCount?: number;
}): string {
  if (ally.missileA !== undefined && ally.missileK !== undefined) {
    return `${ally.missileA} / ${ally.missileK}`;
  }
  if (ally.missileK !== undefined) {
    return String(ally.missileK);
  }
  if (ally.missileA !== undefined) {
    return String(ally.missileA);
  }
  if (ally.missileCount !== undefined) {
    return String(ally.missileCount);
  }
  return "-";
}

/** Perl hako-camp.cgi:158-162: 資金・食料・鉱石・原油・兵器に単位を付ける */
export function formatCampResources(
  ally: Pick<HqAllyItem, "money" | "food" | "ore" | "oil" | "weapon">,
  format: Pick<
    LocaleBundle["format"],
    "money" | "food" | "ore" | "oil" | "arms"
  >,
): Array<[key: string, text: string]> {
  return [
    ["money", format.money(ally.money)],
    ["food", format.food(ally.food)],
    ["ore", format.ore(ally.ore)],
    ["oil", format.oil(ally.oil)],
    ["weapon", format.arms(ally.weapon)],
  ];
}

/**
 * Normalize a ShareRecord's values to population share percentages (0..100).
 */
function normalizeSharePercentages(
  shares: Record<number, number>,
): Record<number, number> {
  const entries = Object.entries(shares);
  const total = entries.reduce((acc, [, v]) => acc + Math.max(v, 0), 0);
  if (total <= 0) return {};
  const needsNormalize = total > 100.5 || entries.some(([, v]) => v > 100);
  const result: Record<number, number> = {};
  for (const [k, v] of entries) {
    const val = Math.max(v, 0);
    result[Number(k)] = needsNormalize ? (val / total) * 100 : val;
  }
  return result;
}

export function CampPage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [settings, setSettings] = useState<SummarySettings | null>(null);
  const [camps, setCamps] = useState<CampSummary[]>([]);
  const [shareHistory, setShareHistory] = useState<ShareRecord[]>([]);
  const [islands, setIslands] = useState<IslandNameItem[]>([]);
  const [searchParams] = useSearchParams();
  // 開発画面の「陣営画面へ」から来たときの自島の番号
  const hqParam = searchParams.get("hq");
  const [islandId, setIslandId] = useState(
    () => hqParam ?? localStorage.getItem("islandid") ?? "1",
  );
  const [password, setPassword] = useState(
    () => localStorage.getItem("password") ?? "",
  );
  const [hqData, setHqData] = useState<{
    ally: number;
    allies: HqAllyItem[];
    bbs: Array<{ turn: number; author: string; message: string }>;
  } | null>(null);
  const [hqError, setHqError] = useState<string | null>(null);
  const [bbsAuthor, setBbsAuthor] = useState("");
  const [bbsMessage, setBbsMessage] = useState("");
  const [joinAlly, setJoinAlly] = useState("1");
  const [joinMsg, setJoinMsg] = useState<string | null>(null);

  const [maintenance, setMaintenance] = useState(false);
  const load = useCallback(async () => {
    const [res, namesRes, loadedSettings] = await Promise.all([
      apiClient.api.camp.$get(),
      apiClient.api.islands.names.$get(),
      ensureSettings(),
    ]);
    if (isMaintenanceResponse(res)) {
      setMaintenance(true);
      return;
    }
    setSettings(loadedSettings);
    if (res.ok) {
      const json = (await res.json()) as {
        camps: CampSummary[];
        shareHistory?: ShareRecord[];
      };
      setCamps(json.camps);
      setShareHistory(json.shareHistory ?? []);
    }
    if (namesRes.ok) {
      setIslands((await namesRes.json()) as IslandNameItem[]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 開いた直後に1回だけ認証する
  useEffect(() => {
    // Perl hako-map.cgi:2058-2061, 2119-2121: 今のパスワードを送り、そのまま陣営画面を開く
    if (hqParam && password) void openHq();
  }, []);

  async function handleHqAuth(e: FormEvent) {
    e.preventDefault();
    await openHq();
  }

  async function openHq() {
    setHqError(null);
    const res = await apiClient.api.camp.hq.$post({
      json: { islandId: Number(islandId), password },
    });
    if (res.ok) {
      setHqData(
        (await res.json()) as {
          ally: number;
          allies: HqAllyItem[];
          bbs: Array<{ turn: number; author: string; message: string }>;
        },
      );
    } else {
      setHqData(null);
      setHqError(
        isJa
          ? "作戦本部の認証に失敗しました（無所属の島やパスワード誤りの可能性があります）。"
          : "Failed to open HQ (unaligned island or invalid password).",
      );
    }
  }

  async function handleBbsPost(e: FormEvent) {
    e.preventDefault();
    const res = await apiClient.api.camp.bbs.$post({
      json: {
        islandId: Number(islandId),
        password,
        author: bbsAuthor,
        message: bbsMessage,
      },
    });
    if (res.ok) {
      const json = (await res.json()) as {
        bbs: Array<{ turn: number; author: string; message: string }>;
      };
      setBbsMessage("");
      setHqData((prev) => (prev ? { ...prev, bbs: json.bbs } : prev));
    }
  }

  if (maintenance) {
    return <p className="err big">{locale.errors.MAINTENANCE}</p>;
  }

  if (
    (settings as (SummarySettings & { allyFlg?: number }) | null)?.allyFlg === 0
  ) {
    return (
      <div className="p-2 space-y-2">
        <h1>{locale.ui.layout.camp}</h1>
        <p className="text-sm text-[#666666]">
          {isJa
            ? "現在、陣営機能は無効に設定されています。"
            : "The camp/alliance feature is currently disabled."}
        </p>
      </div>
    );
  }

  const grandTotalPop = camps.reduce((acc, c) => acc + c.totalPop, 0);

  return (
    <div className="p-2 space-y-4">
      <h1>{locale.ui.layout.camp}</h1>
      <table>
        <thead>
          <tr>
            <th>{isJa ? "陣営" : "Camp"}</th>
            <th>{isJa ? "島数" : "Count"}</th>
            <th>{isJa ? "総人口" : "Total Pop"}</th>
            <th>{isJa ? "人口占有率" : "Pop Share"}</th>
            <th>{isJa ? "総面積" : "Total Area"}</th>
            <th>{isJa ? "所属島" : "Islands"}</th>
          </tr>
        </thead>
        <tbody>
          {camps.map((c) => {
            const share =
              grandTotalPop > 0
                ? ((c.totalPop / grandTotalPop) * 100).toFixed(1)
                : "0.0";
            return (
              <tr key={c.ally}>
                <td className="whitespace-nowrap font-semibold">
                  {formatCampLabel(c.ally, isJa, c.name, c.mark)}
                </td>
                <td>{c.count}</td>
                <td>{locale.format.popWithUnit(c.totalPop)}</td>
                <td>{share}%</td>
                <td>{locale.format.area(c.totalArea)}</td>
                <td>
                  <div className="flex flex-wrap gap-2">
                    {c.islands.map((isl) => (
                      <Link key={isl.id} to={`/island/${isl.id}`}>
                        {locale.format.islandName(isl.name)}
                      </Link>
                    ))}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {shareHistory.length > 0 && (
        <div>
          <h2>
            {isJa
              ? "陣営人口占有率推移 (%)"
              : "Camp Population Share History (%)"}
          </h2>
          <table>
            <thead>
              <tr>
                <th>Turn</th>
                {camps.map((c) => (
                  <th key={`sh-h-${c.ally}`}>
                    {formatCampLabel(c.ally, isJa, c.name, c.mark)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shareHistory.slice(-10).map((rec) => {
                const pcts = normalizeSharePercentages(rec.shares);
                return (
                  <tr key={`sh-${rec.turn}`}>
                    <td>T{rec.turn}</td>
                    {camps.map((c) => (
                      <td key={`sh-${rec.turn}-${c.ally}`}>
                        {(pcts[c.ally] ?? 0).toFixed(1)}%
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <hr />
      <div>
        <h2>{isJa ? "陣営作戦本部" : "Camp Headquarters"}</h2>
        <form onSubmit={handleHqAuth} className="flex flex-wrap gap-2 my-2">
          {islands.length > 0 ? (
            <select
              value={islandId}
              onChange={(e) => setIslandId(e.target.value)}
            >
              {buildIslandSelectOptions(islands, {
                settings,
                formatName: locale.format.islandName,
              }).map((opt) => (
                <option key={opt.id} value={String(opt.id)}>
                  {opt.label}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="number"
              value={islandId}
              onChange={(e) => setIslandId(e.target.value)}
              className="w-20"
            />
          )}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={locale.ui.loginPage.passwordField}
          />
          <button type="submit" className="classic-btn">
            {isJa ? "作戦本部を開く" : "Open HQ"}
          </button>
          {settings !== null && settings.ruleset !== "qhako" && (
            <>
              <select
                value={joinAlly}
                onChange={(e) => setJoinAlly(e.target.value)}
                aria-label={isJa ? "所属陣営" : "Camp"}
              >
                <option value="0">
                  {isJa ? "無所属 (脱退)" : "None (Leave)"}
                </option>
                {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                  <option key={`ally-${n}`} value={String(n)}>
                    {formatCampLabel(n, isJa)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="classic-btn"
                onClick={async () => {
                  setJoinMsg(null);
                  const res = await apiClient.api.camp.join.$post({
                    json: {
                      islandId: Number(islandId),
                      password,
                      ally: Number(joinAlly),
                    },
                  });
                  if (res.ok) {
                    setJoinMsg(
                      isJa
                        ? `所属陣営を ${formatCampLabel(Number(joinAlly), isJa)} に変更しました。`
                        : `Updated camp membership to ${formatCampLabel(Number(joinAlly), isJa)}.`,
                    );
                    await load();
                  } else {
                    setJoinMsg(
                      isJa
                        ? "陣営変更に失敗しました。"
                        : "Failed to update camp.",
                    );
                  }
                }}
              >
                {isJa ? "陣営参加/脱退" : "Join/Leave Camp"}
              </button>
            </>
          )}
        </form>
        {joinMsg && <div className="text-xs my-1">{joinMsg}</div>}
        {hqError && <p className="err text-xs my-1">{hqError}</p>}

        {hqData && (
          <div className="mt-3 space-y-4">
            <h3>
              {isJa
                ? `作戦本部 (${formatCampLabel(hqData.ally, isJa)})`
                : `HQ (${formatCampLabel(hqData.ally, isJa)})`}
            </h3>
            <p className="text-xs text-[#666666]">
              {isJa
                ? "※ ほとんどの内政は、目標が他の島であっても自島に対して実行されます。"
                : "Note: Most domestic commands execute on your own island even if another island is selected as target."}
            </p>
            <table>
              <thead>
                <tr>
                  <th>{locale.ui.home.colIsland}</th>
                  <th>{isJa ? "オーナー" : "Owner"}</th>
                  <th>{locale.ui.header.money}</th>
                  <th>{locale.ui.header.food}</th>
                  <th>{locale.ui.header.ore}</th>
                  <th>{locale.ui.header.oil}</th>
                  <th>{locale.ui.header.weapon}</th>
                  <th>{isJa ? "ミサイル発射数" : "Missiles"}</th>
                </tr>
              </thead>
              <tbody>
                {hqData.allies.map((a) => {
                  const missileText = formatCampMissileText(a);
                  const absentTurns = a.absent ?? 0;
                  return (
                    <tr key={a.id}>
                      <td>
                        <Link to={`/island/${a.id}`} className="underline">
                          {locale.format.islandName(a.name)}
                        </Link>
                        {absentTurns > 0 && (
                          <span
                            className="ml-1 text-xs font-mono text-[#cc3333]"
                            title={
                              isJa
                                ? `連続放置 ${absentTurns} ターン`
                                : `Absent ${absentTurns} turns`
                            }
                          >
                            ({absentTurns})
                          </span>
                        )}
                      </td>
                      <td className="text-xs">{a.ownerName || "-"}</td>
                      {formatCampResources(a, locale.format).map(
                        ([key, text]) => (
                          <td key={key}>{text}</td>
                        ),
                      )}
                      <td className="text-xs font-mono">{missileText}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="space-y-3">
              <h4>
                {isJa
                  ? "陣営予定コマンド一覧 (最大15件)"
                  : "Planned Commands (Top 15)"}
              </h4>
              {hqData.allies.map((a) => {
                const cmds = (a.commands ?? []).slice(0, 15);
                const absentTurns = a.absent ?? 0;
                return (
                  <div
                    key={`hq-cmd-${a.id}`}
                    className="border border-[var(--border-color)] p-2"
                  >
                    <div className="font-semibold text-xs mb-1">
                      <Link to={`/island/${a.id}`} className="underline">
                        {locale.format.islandName(a.name)}
                      </Link>
                      {absentTurns > 0 && (
                        <span className="ml-1 font-mono text-[#cc3333]">
                          ({absentTurns})
                        </span>
                      )}
                      {a.ownerName ? ` (${a.ownerName})` : ""}
                    </div>
                    {cmds.length === 0 ? (
                      <div className="text-xs text-[#666666]">
                        {locale.ui.noRecords}
                      </div>
                    ) : (
                      <table className="text-xs w-full">
                        <thead>
                          <tr>
                            <th>NO</th>
                            <th>{isJa ? "命令" : "Command"}</th>
                            <th>{isJa ? "目標" : "Target"}</th>
                            <th>{isJa ? "座標１" : "Coord 1"}</th>
                            <th>{isJa ? "数量" : "Qty"}</th>
                            <th>{isJa ? "座標２" : "Coord 2"}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cmds.map((cmd, idx) => {
                            const targetDisplay = resolveCampTargetDisplay(
                              cmd.target,
                              cmd.targetName,
                              islands,
                              locale.format.islandName,
                            );
                            return (
                              <tr key={`hq-cmd-${a.id}-${idx}`}>
                                <td className="font-mono">
                                  {String(idx + 1).padStart(2, "0")}
                                </td>
                                <td>
                                  {locale.commands[cmd.kind] ?? `#${cmd.kind}`}
                                </td>
                                <td>
                                  {targetDisplay.exists ? (
                                    <Link
                                      to={`/island/${cmd.target}`}
                                      className="underline"
                                    >
                                      {targetDisplay.label}
                                    </Link>
                                  ) : (
                                    targetDisplay.label
                                  )}
                                </td>
                                <td className="font-mono">
                                  ({cmd.x},{cmd.y})
                                </td>
                                <td className="font-mono">{cmd.arg}</td>
                                <td className="font-mono">
                                  {cmd.tx !== undefined && cmd.ty !== undefined
                                    ? `(${cmd.tx},${cmd.ty})`
                                    : "-"}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={handleBbsPost}
              className="flex flex-wrap gap-2 my-2"
            >
              <input
                type="text"
                placeholder={locale.ui.bbs.nameCol}
                value={bbsAuthor}
                onChange={(e) => setBbsAuthor(e.target.value)}
              />
              <input
                type="text"
                placeholder={isJa ? "陣営極秘メッセージ" : "Secret message"}
                size={40}
                value={bbsMessage}
                onChange={(e) => setBbsMessage(e.target.value)}
              />
              <button type="submit" className="classic-btn">
                {locale.ui.bbs.postButton}
              </button>
            </form>
            <div>
              {hqData.bbs.map((b, idx) => (
                <div key={`camp-bbs-${idx}`}>
                  <b>T{b.turn}</b> {b.author} &gt; {b.message}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
