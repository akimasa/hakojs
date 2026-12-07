import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, type CommandItem, type IslandNameItem } from "../lib/api";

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

interface HqAllyItem {
  id: number;
  name: string;
  ownerName?: string;
  money: number;
  food: number;
  ore: number;
  oil: number;
  weapon: number;
  missileK?: number;
  missileA?: number;
  missileCount?: number;
  commands?: CommandItem[];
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

/**
 * Normalize a ShareRecord's values to population share percentages (0..100).
 * If values appear to be raw counts/areas (sum > 100.5 or any value > 100),
 * normalize them by total so the display is always a valid percentage.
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
  const [camps, setCamps] = useState<CampSummary[]>([]);
  const [shareHistory, setShareHistory] = useState<ShareRecord[]>([]);
  const [islands, setIslands] = useState<IslandNameItem[]>([]);
  const [islandId, setIslandId] = useState(
    () => localStorage.getItem("islandid") ?? "1",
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

  const load = useCallback(async () => {
    const [res, namesRes] = await Promise.all([
      apiClient.api.camp.$get(),
      apiClient.api.islands.names.$get(),
    ]);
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

  const islandNameOf = (id: number): string => {
    if (!id) return "-";
    const found = islands.find((i) => i.id === id);
    return found ? locale.format.islandName(found.name) : `#${id}`;
  };

  async function handleHqAuth(e: FormEvent) {
    e.preventDefault();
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
              {islands.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {locale.format.islandName(item.name)}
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
          <select
            value={joinAlly}
            onChange={(e) => setJoinAlly(e.target.value)}
            aria-label={isJa ? "所属陣営" : "Camp"}
          >
            <option value="0">{isJa ? "無所属 (脱退)" : "None (Leave)"}</option>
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
                  isJa ? "陣営変更に失敗しました。" : "Failed to update camp.",
                );
              }
            }}
          >
            {isJa ? "陣営参加/脱退" : "Join/Leave Camp"}
          </button>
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
                  const missileText =
                    a.missileK !== undefined || a.missileA !== undefined
                      ? `${a.missileA ?? 0} / ${a.missileK ?? 0}`
                      : a.missileCount !== undefined
                        ? String(a.missileCount)
                        : "-";
                  return (
                    <tr key={a.id}>
                      <td>
                        <Link to={`/island/${a.id}`} className="underline">
                          {locale.format.islandName(a.name)}
                        </Link>
                      </td>
                      <td className="text-xs">{a.ownerName || "-"}</td>
                      <td>{a.money}</td>
                      <td>{a.food}</td>
                      <td>{a.ore}</td>
                      <td>{a.oil}</td>
                      <td>{a.weapon}</td>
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
                return (
                  <div
                    key={`hq-cmd-${a.id}`}
                    className="border border-[var(--border-color)] p-2"
                  >
                    <div className="font-semibold text-xs mb-1">
                      {locale.format.islandName(a.name)}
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
                            <th>#</th>
                            <th>{isJa ? "コマンド" : "Command"}</th>
                            <th>{isJa ? "目標島" : "Target"}</th>
                            <th>{isJa ? "座標" : "Coord"}</th>
                            <th>{isJa ? "第2座標" : "Coord 2"}</th>
                            <th>{isJa ? "数量" : "Qty"}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cmds.map((cmd, idx) => (
                            <tr key={`hq-cmd-${a.id}-${idx}`}>
                              <td>{idx + 1}</td>
                              <td>
                                {locale.commands[cmd.kind] ?? `#${cmd.kind}`}
                              </td>
                              <td>
                                {cmd.target ? islandNameOf(cmd.target) : "-"}
                              </td>
                              <td className="font-mono">
                                ({cmd.x}, {cmd.y})
                              </td>
                              <td className="font-mono">
                                {cmd.tx !== undefined && cmd.ty !== undefined
                                  ? `(${cmd.tx}, ${cmd.ty})`
                                  : "-"}
                              </td>
                              <td className="font-mono">{cmd.arg}</td>
                            </tr>
                          ))}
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
