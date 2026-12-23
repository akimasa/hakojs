import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { Land } from "../../core/Island";
import { IslandMap } from "../components/IslandMap";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  ensureSettings,
  type IslandNameItem,
  type SummarySettings,
} from "../lib/api";

export interface MonsterKillRow {
  id: number;
  name: string;
  count: number;
  points?: number;
  own?: number[];
  ext?: number[];
  breakdown?: Record<string, number>;
}

export interface PrizeMoneyDetail {
  id: number;
  name?: string;
  total: number;
  breakdown?: Record<string, number>;
}

export interface ShipSinkDetail {
  id: number;
  name?: string;
  count?: number;
  points?: number;
  byShip?: number[];
  byMissile?: number[];
  breakdown?: Record<string, number>;
}

export interface RankingData {
  turn?: number;
  startTurn?: number;
  monsterKills: MonsterKillRow[];
  vprizes: Array<{
    id: number;
    name: string;
    vprizes?: number[];
    total: number;
    rankPoint: number;
  }>;
  maxPop: Array<{
    id: number;
    name: string;
    pop: number;
    turn: number;
    alive?: boolean;
  }>;
  prizeMoney?: Record<number, number>;
  prizeMoneyRanking?: PrizeMoneyDetail[];
  prizeMoneyDetails?: PrizeMoneyDetail[];
  shipSinks?: Record<number, number>;
  shipSinkRanking?: ShipSinkDetail[];
  shipSinkDetails?: ShipSinkDetail[];
}

export interface TournamentMatchRecord {
  turn: number;
  phase: string;
  round?: number;
  winnerId: number;
  winnerName: string;
  loserId: number;
  loserName: string;
  winnerPop?: number;
  loserPop?: number;
  outcome?: string;
  kind?: "match" | "bye" | "qualifying_out" | "consolation" | "sink";
  note?: string;
}

export interface TournamentRoundGroup {
  round: number;
  records: TournamentMatchRecord[];
}

export interface TournamentFightData {
  phase: string;
  round: number;
  logs: string[];
  matchRecords: TournamentMatchRecord[];
  loserMapIds: number[];
}

interface FightMapSnap {
  islandId: number;
  islandName: string;
  turn: number;
  phase: string;
  lands: Land[][];
}

const VPRIZE_NAMES_JA = [
  "農業王",
  "工業王",
  "商業王",
  "水産王",
  "森林王",
  "ミサイル王",
  "ハリボテ王",
  "怪獣王",
  "石油王",
  "災害王",
  "船舶王",
  "記念碑王",
  "宇宙王",
  "園芸王",
] as const;

const VPRIZE_NAMES_EN = [
  "Farm",
  "Industry",
  "Commerce",
  "Fishery",
  "Forest",
  "Missile",
  "Decoy",
  "Monster",
  "Oil",
  "Disaster",
  "Ship",
  "Monument",
  "Space",
  "Garden",
] as const;

const PRIZE_CATEGORY_LABELS_JA: Record<string, string> = {
  monster: "怪獣撃退",
  treasure: "埋蔵金等",
  onsen: "温泉等",
  treasureShip: "宝船",
  balloon: "海風船",
  trump: "トランプ",
};

const PRIZE_CATEGORY_LABELS_EN: Record<string, string> = {
  monster: "Monster",
  treasure: "Treasure",
  onsen: "Onsen",
  treasureShip: "Treasure Ship",
  balloon: "Sea Balloon",
  trump: "Trump",
};

// Perl ranking.cgi:643-652, 662-674 に準拠し予備枠 index 4, 5 を除外した14艦種 (SHIP_RANKING_POINTS と 1対1 対応)
export const SHIP_NAMES_JA = [
  "海賊船",
  "海獣掃討艇",
  "イージス艦",
  "海底探査船",
  "幽霊船",
  "宝船",
  "小型漁船",
  "中型漁船",
  "大型漁船",
  "翼竜",
  "流氷",
  "夫婦岩",
  "豪華客船",
  "海風船",
] as const;

export const SHIP_NAMES_EN = [
  "Pirate",
  "Sweeper",
  "Aegis",
  "Explorer",
  "Ghost",
  "Treasure",
  "Sm Fish",
  "Md Fish",
  "Lg Fish",
  "Wing Dragon",
  "Drift Ice",
  "Couple Rock",
  "Cruise",
  "Balloon",
] as const;

export function formatBreakdown(
  breakdown?: Record<string, number>,
  labelMap?: Record<string, string>,
): string {
  if (!breakdown) return "-";
  const parts = Object.entries(breakdown)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${labelMap?.[k] ?? k}:${v}`);
  return parts.length > 0 ? parts.join(", ") : "-";
}

export function formatMonsterKillBreakdown(
  row: MonsterKillRow,
  monsterNames: readonly string[],
): string {
  if (row.own || row.ext) {
    const len = Math.max(row.own?.length ?? 0, row.ext?.length ?? 0);
    const parts: string[] = [];
    for (let i = 0; i < len; i++) {
      const o = row.own?.[i] ?? 0;
      const e = row.ext?.[i] ?? 0;
      if (o > 0 || e > 0) {
        const extraNames: Record<number, string> = {
          32: "宇宙怪獣(緑)",
          33: "宇宙怪獣(黄)",
          34: "宇宙怪獣(赤)",
          35: "宇宙怪獣(青)",
          36: "究想いのら",
        };
        const label = monsterNames[i] ?? extraNames[i] ?? `#${i}`;
        parts.push(e > 0 ? `${label}:${o}(${e})` : `${label}:${o}`);
      }
    }
    if (parts.length > 0) return parts.join(", ");
  }
  return formatBreakdown(row.breakdown);
}

export function formatShipSinkBreakdown(
  row: ShipSinkDetail,
  isJa: boolean,
): string {
  const names = isJa ? SHIP_NAMES_JA : SHIP_NAMES_EN;
  if (row.byShip || row.byMissile) {
    const len = Math.max(row.byShip?.length ?? 0, row.byMissile?.length ?? 0);
    const parts: string[] = [];
    for (let i = 0; i < len; i++) {
      const sv = row.byShip?.[i] ?? 0;
      const mv = row.byMissile?.[i] ?? 0;
      if (sv > 0 || mv > 0) {
        const label = names[i] ?? `#${i}`;
        parts.push(mv > 0 ? `${label}:${sv}(${mv})` : `${label}:${sv}`);
      }
    }
    if (parts.length > 0) return parts.join(", ");
  }
  return formatBreakdown(row.breakdown);
}

export function sortMonsterKillRows(
  rows: ReadonlyArray<MonsterKillRow>,
): MonsterKillRow[] {
  // Perl ranking.cgi:261: 同点時は配列順 ($a <=> $b) を維持
  return [...rows].sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
}

export function sortVprizeRows(
  rows: RankingData["vprizes"],
): RankingData["vprizes"] {
  // Perl ranking.cgi:331: 同点時は rankPoint ではなく配列順 ($a <=> $b) を維持
  return [...rows].sort((a, b) => b.total - a.total);
}

export function normalizePrizeMoneyRows(data: RankingData): PrizeMoneyDetail[] {
  const list = data.prizeMoneyRanking ?? data.prizeMoneyDetails;
  if (list) {
    // Perl ranking.cgi:297, 540-578: 0円でも活動中の島は除外せず、同点時は配列順を維持
    return [...list].sort((a, b) => b.total - a.total);
  }
  return Object.entries(data.prizeMoney ?? {})
    .map(([id, amount]) => ({ id: Number(id), total: amount }))
    .sort((a, b) => b.total - a.total);
}

export function normalizeShipSinkRows(
  data: RankingData,
): Array<ShipSinkDetail & { resolvedCount: number | null }> {
  const list = data.shipSinkRanking ?? data.shipSinkDetails;
  if (list) {
    // Perl ranking.cgi:376, 654-676: 0ptでも活動中の島は除外せず、同点時は配列順を維持
    return list
      .map((r) => {
        const shipSum = (r.byShip ?? []).reduce((a, b) => a + b, 0);
        const missileSum = (r.byMissile ?? []).reduce((a, b) => a + b, 0);
        const hasArrays = r.byShip !== undefined || r.byMissile !== undefined;
        const resolvedCount =
          r.count !== undefined
            ? r.count
            : hasArrays
              ? shipSum + missileSum
              : null;
        return { ...r, resolvedCount };
      })
      .sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
  }
  // Fallback: data.shipSinks stores points (not count), so never misdisplay points as sunk count
  return Object.entries(data.shipSinks ?? {})
    .map(([id, points]) => ({
      id: Number(id),
      points,
      resolvedCount: null as number | null,
    }))
    .sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
}

export function RankingTurnFooter({
  turn,
  startTurn,
  isJa,
}: {
  turn?: number;
  startTurn?: number;
  isJa: boolean;
}) {
  if (turn === undefined) return null;
  const fromTurn = startTurn ?? 1;
  return (
    <p className="text-xs text-[#666666] mt-2">
      {isJa
        ? `${turn}ターン時点(${fromTurn}ターンからデータを取得)`
        : `As of Turn ${turn} (data from Turn ${fromTurn})`}
    </p>
  );
}

export function classifyFightLog(log: string): {
  tag: "qualifying_out" | "bye" | "consolation" | "sink" | "match";
  badgeJa: string;
  badgeEn: string;
  colorClass: string;
} {
  if (log.includes("予選落ち")) {
    return {
      tag: "qualifying_out",
      badgeJa: "予選落ち",
      badgeEn: "Qualifying Out",
      colorClass: "bg-[#fee2e2] text-[#991b1b]",
    };
  }
  if (log.includes("不戦勝")) {
    return {
      tag: "bye",
      badgeJa: "不戦勝",
      badgeEn: "Bye",
      colorClass: "bg-[#dbeafe] text-[#1e40af]",
    };
  }
  if (log.includes("敗者復活")) {
    return {
      tag: "consolation",
      badgeJa: "敗者復活",
      badgeEn: "Consolation",
      colorClass: "bg-[#fef3c7] text-[#92400e]",
    };
  }
  if (log.includes("相手沈没")) {
    return {
      tag: "sink",
      badgeJa: "相手沈没",
      badgeEn: "Opponent Sunk",
      colorClass: "bg-[#ede9fe] text-[#5b21b6]",
    };
  }
  return {
    tag: "match",
    badgeJa: "対戦",
    badgeEn: "Match",
    colorClass: "bg-[#dcfce7] text-[#166534]",
  };
}

/**
 * Perl hako-map.cgi:3400-3405 準拠:
 * レコードの round 番号 (0=予選落ち, 1..N=N回戦, 99=決勝戦) を解決する。
 */
export function resolveFightRound(record: TournamentMatchRecord): number {
  if (typeof record.round === "number") {
    return record.round;
  }
  if (
    record.phase === "qualifying" ||
    record.kind === "qualifying_out" ||
    record.outcome === "lose_out"
  ) {
    return 0;
  }
  if (record.phase === "final") {
    return 99;
  }
  return 1;
}

/**
 * Perl hako-map.cgi:3403 準拠:
 * ($line == 0) ? "予選落ち" : ($line == 99) ? "決勝戦" : $line."回戦"
 */
export function formatFightRoundLabel(round: number, isJa: boolean): string {
  if (round === 0) {
    return isJa ? "予選落ち" : "Qualifying Out";
  }
  if (round === 99) {
    return isJa ? "決勝戦" : "Final";
  }
  return isJa ? `${round}回戦` : `Round ${round}`;
}

/**
 * 対戦記録を round ごとにグループ化する（出現順＝最新ラウンド優先を維持）。
 */
export function groupMatchRecordsByRound(
  records: TournamentMatchRecord[],
): TournamentRoundGroup[] {
  const groups: TournamentRoundGroup[] = [];
  const byRound = new Map<number, TournamentRoundGroup>();
  for (const record of records) {
    const round = resolveFightRound(record);
    let group = byRound.get(round);
    if (!group) {
      group = { round, records: [] };
      byRound.set(round, group);
      groups.push(group);
    }
    group.records.push(record);
  }
  return groups;
}

export function FightViewMatchGroups({
  matchRecords,
  loserMapIds,
  isJa,
  formatIslandName,
  formatPop,
  onSelectLoserMap,
}: {
  matchRecords: TournamentMatchRecord[];
  loserMapIds: number[];
  isJa: boolean;
  formatIslandName: (name: string) => string;
  formatPop?: (pop: number) => string;
  onSelectLoserMap: (loserId: number) => void;
}) {
  const groups = groupMatchRecordsByRound(matchRecords);
  const renderPop =
    formatPop ?? ((pop: number) => (isJa ? `${pop}00人` : `${pop * 100}`));
  const dashPop = isJa ? "－" : "-";
  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={`round-${group.round}`} className="space-y-1">
          <hr />
          <h3 className="text-base font-bold">
            {formatFightRoundLabel(group.round, isJa)}
          </h3>
          <table>
            <thead>
              <tr>
                <th>Turn</th>
                <th>{isJa ? "フェーズ" : "Phase"}</th>
                <th>{isJa ? "種別" : "Type"}</th>
                <th>{isJa ? "勝者 / 対象" : "Winner / Island"}</th>
                <th>{isJa ? "勝者人口" : "Winner Pop"}</th>
                <th>{isJa ? "敗者（マップ閲覧）" : "Loser (View Map)"}</th>
                <th>{isJa ? "敗者人口" : "Loser Pop"}</th>
              </tr>
            </thead>
            <tbody>
              {group.records.map((m, idx) => {
                const isBye =
                  m.kind === "bye" || m.outcome === "bye" || m.loserId === -1;
                const isSunk =
                  m.kind === "sink" ||
                  m.outcome === "opponent_sunk" ||
                  m.loserId === -2;
                const isQualifyingOut =
                  m.kind === "qualifying_out" || m.outcome === "lose_out";
                const isConsolation =
                  m.kind === "consolation" || m.outcome === "consolation";
                const kindLabel = isBye
                  ? isJa
                    ? "不戦勝"
                    : "Bye"
                  : isQualifyingOut
                    ? isJa
                      ? "予選落ち"
                      : "Qualifying Out"
                    : isConsolation
                      ? isJa
                        ? "敗者復活"
                        : "Consolation"
                      : isSunk
                        ? isJa
                          ? "相手沈没"
                          : "Opponent Sunk"
                        : isJa
                          ? "対戦"
                          : "Match";
                const winnerPopText =
                  m.winnerName && m.winnerPop !== undefined
                    ? renderPop(m.winnerPop)
                    : dashPop;
                const loserPopText =
                  isBye || isSunk || isConsolation
                    ? dashPop
                    : m.loserName && m.loserPop !== undefined
                      ? renderPop(m.loserPop)
                      : dashPop;
                return (
                  <tr key={`tf-${group.round}-${m.turn}-${m.loserId}-${idx}`}>
                    <td>T{m.turn}</td>
                    <td>{m.phase}</td>
                    <td className="text-xs">{kindLabel}</td>
                    <td>
                      {m.winnerName ? formatIslandName(m.winnerName) : "-"}
                    </td>
                    <td>{winnerPopText}</td>
                    <td>
                      {isBye ? (
                        isJa ? (
                          "不戦勝"
                        ) : (
                          "Bye"
                        )
                      ) : isSunk ? (
                        isJa ? (
                          "沈没"
                        ) : (
                          "Sunk"
                        )
                      ) : m.loserId > 0 && loserMapIds.includes(m.loserId) ? (
                        <button
                          type="button"
                          onClick={() => onSelectLoserMap(m.loserId)}
                        >
                          {formatIslandName(m.loserName)}
                        </button>
                      ) : m.loserName ? (
                        formatIslandName(m.loserName)
                      ) : (
                        "-"
                      )}
                    </td>
                    <td>{loserPopText}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

export function RankingPage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [data, setData] = useState<RankingData | null>(null);
  const [fights, setFights] = useState<TournamentFightData | null>(null);
  const [selectedMap, setSelectedMap] = useState<FightMapSnap | null>(null);
  const [mapSettings, setMapSettings] = useState<SummarySettings | null>(null);
  const [islands, setIslands] = useState<IslandNameItem[]>([]);

  useEffect(() => {
    async function load() {
      const [res, namesRes] = await Promise.all([
        apiClient.api.ranking.$get(),
        apiClient.api.islands.names.$get(),
      ]);
      if (res.ok) {
        setData((await res.json()) as RankingData);
      }
      if (namesRes.ok) {
        setIslands((await namesRes.json()) as IslandNameItem[]);
      }
      const s = await ensureSettings();
      setMapSettings(s);
      const fightsRes = await fetch("/api/tournament/fights");
      if (fightsRes.ok) {
        setFights((await fightsRes.json()) as TournamentFightData);
      }
    }
    void load();
  }, []);

  if (!data) return <div>{locale.ui.loading}</div>;

  const islandNameOf = (id: number, fallbackName?: string) => {
    if (fallbackName) return locale.format.islandName(fallbackName);
    const found = islands.find((i) => i.id === id);
    return found ? locale.format.islandName(found.name) : `#${id}`;
  };

  const monsterNames = mapSettings?.monsterName ?? [];

  const hasMonsterPoints = data.monsterKills.some(
    (r) => r.points !== undefined,
  );
  const hasMonsterBreakdown = data.monsterKills.some(
    (r) =>
      r.own?.some((v) => v > 0) ||
      r.ext?.some((v) => v > 0) ||
      (r.breakdown && Object.keys(r.breakdown).length > 0),
  );
  const monsterKillsSorted = sortMonsterKillRows(data.monsterKills);

  const vprizesSorted = sortVprizeRows(data.vprizes);

  const maxPopSorted = [...data.maxPop].sort((a, b) => b.pop - a.pop);

  const prizeMoneyRows = normalizePrizeMoneyRows(data);
  const hasPrizeBreakdown = prizeMoneyRows.some(
    (r) => r.breakdown && Object.values(r.breakdown).some((v) => v > 0),
  );
  const prizeCatLabels = isJa
    ? PRIZE_CATEGORY_LABELS_JA
    : PRIZE_CATEGORY_LABELS_EN;

  const shipSinkRows = normalizeShipSinkRows(data);
  const hasShipPoints = shipSinkRows.some((r) => r.points !== undefined);
  const hasShipCount = shipSinkRows.some((r) => r.resolvedCount !== null);
  const hasShipBreakdown = shipSinkRows.some(
    (r) =>
      r.byShip?.some((v) => v > 0) ||
      r.byMissile?.some((v) => v > 0) ||
      (r.breakdown && Object.keys(r.breakdown).length > 0),
  );

  const vprizeLabels = isJa ? VPRIZE_NAMES_JA : VPRIZE_NAMES_EN;
  const hasFightContent =
    Boolean(fights) &&
    ((fights?.matchRecords.length ?? 0) > 0 || (fights?.logs.length ?? 0) > 0);

  return (
    <div className="p-2 space-y-4">
      <h1>{locale.ui.layout.ranking}</h1>

      <section>
        <h2>{isJa ? "1. 怪獣撃退ランキング" : "1. Monster Kills"}</h2>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>{locale.ui.home.colIsland}</th>
              {hasMonsterPoints && <th>{isJa ? "ポイント" : "Points"}</th>}
              <th>{isJa ? "撃退数" : "Kills"}</th>
              {hasMonsterBreakdown && <th>{isJa ? "内訳" : "Breakdown"}</th>}
            </tr>
          </thead>
          <tbody>
            {monsterKillsSorted.map((r, idx) => (
              <tr key={`mk-${r.id}`}>
                <td>{idx + 1}</td>
                <td>
                  <Link to={`/island/${r.id}`}>
                    {locale.format.islandName(r.name)}
                  </Link>
                </td>
                {hasMonsterPoints && (
                  <td className="font-mono">{r.points ?? 0}</td>
                )}
                <td>{r.count}</td>
                {hasMonsterBreakdown && (
                  <td className="text-xs">
                    {formatMonsterKillBreakdown(r, monsterNames)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-[#666666] mt-1">
          {isJa
            ? "※ ( )内は他の島の怪獣を倒した数を表しています。ポイントは自分の島の怪獣を倒したものの半分が加算されます。STミサイルで倒した怪獣は加算されません。"
            : "Note: Numbers in parentheses indicate monsters defeated on other islands (half points). Stealth missile kills are excluded."}
        </p>
      </section>

      <section>
        <h2>
          {isJa
            ? "2. 部門賞・順位点ランキング"
            : "2. Department Prizes & Rank Points"}
        </h2>
        <div className="overflow-x-auto">
          <table className="text-xs">
            <thead>
              <tr>
                <th>#</th>
                <th>{locale.ui.home.colIsland}</th>
                <th>{isJa ? "総部門賞数" : "Total Prizes"}</th>
                <th>{locale.ui.header.rankPoint}</th>
                {vprizeLabels.map((label, idx) => (
                  <th key={`vph-${idx}`} className="whitespace-nowrap">
                    <span className="inline-flex items-center gap-0.5">
                      <img
                        src={`/img/Vprize${idx + 1}.gif`}
                        alt={label}
                        width={16}
                        height={16}
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                      <span>{label}</span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {vprizesSorted.map((r, idx) => (
                <tr key={`vp-${r.id}`}>
                  <td>{idx + 1}</td>
                  <td className="whitespace-nowrap">
                    <Link to={`/island/${r.id}`}>
                      {locale.format.islandName(r.name)}
                    </Link>
                  </td>
                  <td className={r.total > 0 ? "font-bold" : "text-[#999999]"}>
                    {r.total}
                  </td>
                  <td className={r.rankPoint === 0 ? "text-[#999999]" : ""}>
                    {r.rankPoint}
                  </td>
                  {vprizeLabels.map((_, pIdx) => {
                    const cnt = r.vprizes?.[pIdx] ?? 0;
                    return (
                      <td
                        key={`vp-${r.id}-${pIdx}`}
                        className={
                          cnt > 0 ? "center font-bold" : "center text-[#999999]"
                        }
                      >
                        {cnt}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>{isJa ? "3. 獲得賞金ランキング" : "3. Prize Money"}</h2>
        {prizeMoneyRows.length === 0 ? (
          <p>{locale.ui.noRecords}</p>
        ) : (
          <>
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>{locale.ui.home.colIsland}</th>
                  <th>{isJa ? "総獲得賞金額" : "Total Prize Money"}</th>
                  {hasPrizeBreakdown && <th>{isJa ? "内訳" : "Breakdown"}</th>}
                </tr>
              </thead>
              <tbody>
                {prizeMoneyRows.map((r, idx) => (
                  <tr key={`pm-${r.id}`}>
                    <td>{idx + 1}</td>
                    <td>
                      <Link to={`/island/${r.id}`}>
                        {islandNameOf(r.id, r.name)}
                      </Link>
                    </td>
                    <td>{locale.format.money(r.total)}</td>
                    {hasPrizeBreakdown && (
                      <td className="text-xs">
                        {formatBreakdown(r.breakdown, prizeCatLabels)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-[#666666] mt-1">
              {isJa
                ? "※ 埋蔵金等には金鉱脈の収入も含まれます。温泉等には、油田(資金生産時のみ)、精製場の収入も含まれます。"
                : "Note: Treasure includes gold veins; Onsen includes oil fields (money mode) and refineries."}
            </p>
          </>
        )}
      </section>

      <section>
        <h2>{isJa ? "4. 艦船撃沈ランキング" : "4. Ships Sunk"}</h2>
        {shipSinkRows.length === 0 ? (
          <p>{locale.ui.noRecords}</p>
        ) : (
          <>
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>{locale.ui.home.colIsland}</th>
                  {hasShipPoints && <th>{isJa ? "ポイント" : "Points"}</th>}
                  {hasShipCount && <th>{isJa ? "撃沈数" : "Sunk"}</th>}
                  {hasShipBreakdown && <th>{isJa ? "内訳" : "Breakdown"}</th>}
                </tr>
              </thead>
              <tbody>
                {shipSinkRows.map((r, idx) => (
                  <tr key={`ss-${r.id}`}>
                    <td>{idx + 1}</td>
                    <td>
                      <Link to={`/island/${r.id}`}>
                        {islandNameOf(r.id, r.name)}
                      </Link>
                    </td>
                    {hasShipPoints && (
                      <td className="font-mono">{r.points ?? 0}</td>
                    )}
                    {hasShipCount && (
                      <td className="font-mono">
                        {r.resolvedCount !== null ? r.resolvedCount : "-"}
                      </td>
                    )}
                    {hasShipBreakdown && (
                      <td className="text-xs">
                        {formatShipSinkBreakdown(r, isJa)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-[#666666] mt-1">
              {isJa
                ? "※ ( )内はミサイルで撃沈させた数を表しています。ポイントは船系で船系を撃沈させたものの半分が加算されます。STミサイルで撃沈させた船系は加算されません。"
                : "Note: Numbers in parentheses indicate ships sunk by missiles (half points). Stealth missile kills are excluded."}
            </p>
          </>
        )}
      </section>

      <section>
        <h2>{isJa ? "5. 歴代最大人口ランキング" : "5. All-Time Max Pop"}</h2>
        {maxPopSorted.length === 0 ? (
          <p>{locale.ui.noRecords}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{locale.ui.home.colIsland}</th>
                <th>{locale.ui.home.colPop}</th>
                <th>Turn</th>
              </tr>
            </thead>
            <tbody>
              {maxPopSorted.map((r, idx) => (
                <tr key={`mp-${r.id}-${r.turn}-${idx}`}>
                  <td>{idx + 1}</td>
                  <td>
                    {r.alive ? (
                      <Link to={`/island/${r.id}`}>
                        {locale.format.islandName(r.name)}
                      </Link>
                    ) : (
                      locale.format.islandName(r.name)
                    )}
                  </td>
                  <td>{locale.format.popWithUnit(r.pop)}</td>
                  <td>T{r.turn}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section>
        <h2>
          {isJa
            ? "6. トーナメント対戦記録（FightView）"
            : "6. Tournament Fight Log"}
        </h2>
        {!hasFightContent || !fights ? (
          <p>{locale.ui.noRecords}</p>
        ) : (
          <div className="space-y-3">
            {fights.matchRecords.length > 0 && (
              <FightViewMatchGroups
                matchRecords={fights.matchRecords}
                loserMapIds={fights.loserMapIds}
                isJa={isJa}
                formatIslandName={locale.format.islandName}
                formatPop={locale.format.popWithUnit}
                onSelectLoserMap={(loserId) => {
                  fetch(`/api/tournament/fight-map/${loserId}`)
                    .then((r) => (r.ok ? r.json() : null))
                    .then((snap) => {
                      if (snap) setSelectedMap(snap as FightMapSnap);
                    })
                    .catch(() => {});
                }}
              />
            )}

            {fights.logs.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold mb-1">
                  {isJa
                    ? "進行ログ（予選落ち・不戦勝・敗者復活含む）"
                    : "Tournament Progression Log (Qualifying / Bye / Consolation)"}
                </h3>
                <ul className="space-y-1 text-xs">
                  {fights.logs.map((log, idx) => {
                    const cls = classifyFightLog(log);
                    return (
                      <li
                        key={`tlog-${idx}`}
                        className="flex items-center gap-2"
                      >
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded font-semibold ${cls.colorClass}`}
                        >
                          {isJa ? cls.badgeJa : cls.badgeEn}
                        </span>
                        <span>{log}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {selectedMap && mapSettings && (
              <div style={{ marginTop: "1rem" }}>
                <h3>
                  {isJa
                    ? `敗戦時マップ: ${selectedMap.islandName} (T${selectedMap.turn} / ${selectedMap.phase})`
                    : `Defeat Map: ${selectedMap.islandName} (T${selectedMap.turn} / ${selectedMap.phase})`}
                </h3>
                <IslandMap lands={selectedMap.lands} settings={mapSettings} />
              </div>
            )}
          </div>
        )}
      </section>

      <RankingTurnFooter
        turn={data.turn}
        startTurn={data.startTurn}
        isJa={isJa}
      />
    </div>
  );
}
