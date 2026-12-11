import { type FormEvent, useEffect, useState } from "react";
import { parseWeather } from "../../core/weather";
import type { PublicMoney } from "../../i18n";
import { LogList } from "../components/LogList";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  ensureSettings,
  type LogEntryDto,
  type SummarySettings,
} from "../lib/api";
import { buildIslandSelectOptions } from "../lib/islandList";

interface DelayedCommandDto {
  executeTurn: number;
  turn2?: number;
  registeredTurn?: number;
  islandId: number;
  islandName?: string;
  kind: number;
  target: number;
  targetName?: string;
  x: number;
  y: number;
  arg?: number;
  tx?: number;
  ty?: number;
}

interface CampShareEntry {
  turn: number;
  shares: Record<string, number>;
}

export interface WorldStatRecord {
  turn: number;
  islandCount?: number;
  totalPop?: number;
  totalMoney?: number;
  totalArea?: number;
  totalBank?: number;
  totalMissileA?: number;
  totalFarm?: number;
  totalTower?: number;
  totalIndustry?: number;
  totalYousyoku?: number;
  totalForest?: number;
  // Legacy fallback fields
  pop?: number;
  area?: number;
  money?: number;
  food?: number;
  ore?: number;
  oil?: number;
  weapon?: number;
  farm?: number;
  factory?: number;
  mountain?: number;
  tower?: number;
}

export interface NormalizedWorldStatRecord {
  turn: number;
  islandCount: number;
  totalPop: number;
  totalMoney: number;
  totalArea: number;
  totalBank: number;
  totalMissileA: number;
  totalFarm: number;
  totalTower: number;
  totalIndustry: number;
  totalYousyoku: number;
  totalForest: number;
}

export interface StatsResponse {
  turn: number;
  islands: Array<{
    id: number;
    name: string;
    weather: number;
    weatherHistory?: number[];
    pop: number;
    area: number;
    money: PublicMoney | null;
    food: number;
    farm?: number;
    factory?: number;
    mountain?: number;
    tower?: number;
  }>;
  delayedCommands?: DelayedCommandDto[];
  worldStatsHistory?: WorldStatRecord[];
  worldHistory?: WorldStatRecord[];
  statHistory?: WorldStatRecord[];
}

export type WorldChartMetric =
  | "totalPop"
  | "totalMoney"
  | "totalArea"
  | "totalBank"
  | "totalMissileA"
  | "totalFarm"
  | "totalTower"
  | "totalIndustry"
  | "totalYousyoku"
  | "totalForest";

export function normalizeWorldStatsHistory(
  stats: StatsResponse | null,
): NormalizedWorldStatRecord[] {
  if (!stats) return [];
  const raw =
    stats.worldStatsHistory ?? stats.worldHistory ?? stats.statHistory;
  if (raw && raw.length > 0) {
    return raw.map((rec) => ({
      turn: rec.turn,
      islandCount: rec.islandCount ?? stats.islands.length,
      totalPop: rec.totalPop ?? rec.pop ?? 0,
      totalMoney: rec.totalMoney ?? rec.money ?? 0,
      totalArea: rec.totalArea ?? rec.area ?? 0,
      totalBank: rec.totalBank ?? 0,
      totalMissileA: rec.totalMissileA ?? 0,
      totalFarm: rec.totalFarm ?? rec.farm ?? 0,
      totalTower: rec.totalTower ?? rec.tower ?? 0,
      totalIndustry: rec.totalIndustry ?? rec.factory ?? 0,
      totalYousyoku: rec.totalYousyoku ?? 0,
      totalForest: rec.totalForest ?? 0,
    }));
  }
  if (stats.islands.length === 0) return [];
  const sum = (fn: (i: StatsResponse["islands"][number]) => number) =>
    stats.islands.reduce((acc, i) => acc + fn(i), 0);
  return [
    {
      turn: stats.turn,
      islandCount: stats.islands.length,
      totalPop: sum((i) => i.pop),
      totalMoney: sum((i) => i.money?.value ?? 0),
      totalArea: sum((i) => i.area),
      totalBank: 0,
      totalMissileA: 0,
      totalFarm: sum((i) => i.farm ?? 0),
      totalTower: sum((i) => i.tower ?? 0),
      totalIndustry: sum((i) => i.factory ?? 0),
      totalYousyoku: 0,
      totalForest: 0,
    },
  ];
}

/**
 * Perl history.cgi:344-354: weatherHistory stores up to 11 entries (currentTurn down to currentTurn - 10),
 * with index 0 being the latest turn.
 */
export function buildWeatherHistoryTurns(
  currentTurn: number,
  maxLen: number,
): number[] {
  const count = Math.min(11, Math.max(0, maxLen));
  const turns: number[] = [];
  for (let idx = 0; idx < count; idx++) {
    const t = currentTurn - idx;
    if (t < 1) break;
    turns.push(t);
  }
  return turns;
}

const WEATHER_BADGE_COLORS = [
  "bg-[#ffd966] text-[#332200]", // 0: 快晴
  "bg-[#ffe699] text-[#332200]", // 1: 晴れ
  "bg-[#d9d9d9] text-[#222222]", // 2: 曇り
  "bg-[#cbd5e1] text-[#1e293b]", // 3: 濃霧
  "bg-[#93c5fd] text-[#0f172a]", // 4: 雨
  "bg-[#60a5fa] text-[#ffffff]", // 5: 豪雨
];

const WEATHER_SYMBOLS = ["☀", "🌤", "☁", "🌫", "🌧", "⛈"];

const CAMP_BAR_COLORS = [
  "#94a3b8",
  "#ef4444",
  "#3b82f6",
  "#22c55e",
  "#f59e0b",
  "#a855f7",
  "#ec4899",
  "#14b8a6",
];

const DEFAULT_CAMP_NAMES_JA = ["無所属", "同盟軍", "連合軍", "帝国軍"];
const DEFAULT_CAMP_NAMES_EN = ["Unaligned", "Alliance", "Coalition", "Empire"];
const CAMP_MARKS = ["", "＋", "Й", "Ψ"] as const;

/**
 * Perl history.cgi:441-542: ワールド統計の1島平均（Math.floor 切り捨て、島数 < 1 は空欄）＋単位付加
 */
export function formatWorldStatCell(
  rawValue: number,
  islandCount: number,
  perIslandAvg: boolean,
  unit: string,
): string {
  if (perIslandAvg) {
    if (islandCount < 1) return "";
    return `${Math.floor(rawValue / islandCount)}${unit}`;
  }
  return `${rawValue}${unit}`;
}

/**
 * Perl history.cgi:711-717: 陣営履歴の過去アーカイブ世代（20ターン刻みで最大5世代分）
 */
export function buildCampArchiveTurns(
  currentTurn: number,
  unit = 20,
): number[] {
  const step = Math.max(1, unit);
  const turns: number[] = [];
  let logTurn = currentTurn - step - (currentTurn % step);
  for (let i = 0; i < 5 && logTurn > 0; i++) {
    turns.push(logTurn);
    logTurn -= step;
  }
  return turns;
}

export function filterCampSharesByArchive(
  shares: ReadonlyArray<{ turn: number; shares: Record<number, number> }>,
  archiveTurn: number,
  currentTurn: number,
  unit = 20,
): Array<{ turn: number; shares: Record<number, number> }> {
  const step = Math.max(1, unit);
  if (archiveTurn <= 0) {
    const latestStart = currentTurn - (currentTurn % step);
    return shares.filter((entry) => entry.turn >= latestStart);
  }
  return shares.filter(
    (entry) => entry.turn >= archiveTurn && entry.turn < archiveTurn + step,
  );
}

export const DEFAULT_TOP_LOG_TURN = 4;

/**
 * Perl history.cgi:293-303 ($HtopLogTurn): 最近の出来事クイックターン一覧（currentTurn から降順、1 以上）
 */
export function buildRecentLogTurns(
  currentTurn: number,
  topLogTurn = DEFAULT_TOP_LOG_TURN,
): number[] {
  if (!Number.isFinite(currentTurn) || !Number.isFinite(topLogTurn)) return [];
  const turn = Math.floor(currentTurn);
  const limit = Math.floor(topLogTurn);
  if (turn <= 0 || limit <= 0) return [];
  const count = Math.min(limit, turn);
  return Array.from({ length: count }, (_, i) => turn - i);
}

export function CampShareHistorySection({
  campShares,
  currentTurn,
  selectedArchive,
  onSelectArchive,
  isJa,
  turnPrizeVarious = 20,
}: {
  campShares: ReadonlyArray<{ turn: number; shares: Record<number, number> }>;
  currentTurn: number;
  selectedArchive: number;
  onSelectArchive: (archiveTurn: number) => void;
  isJa: boolean;
  turnPrizeVarious?: number;
}) {
  const step = Math.max(1, turnPrizeVarious);
  const archiveTurns = buildCampArchiveTurns(currentTurn, step);
  const visibleShares = filterCampSharesByArchive(
    campShares,
    selectedArchive,
    currentTurn,
    step,
  );
  const campNames = isJa ? DEFAULT_CAMP_NAMES_JA : DEFAULT_CAMP_NAMES_EN;

  return (
    <section>
      <h2>{isJa ? "陣営の履歴" : "Camp Population Share History"}</h2>
      <div className="space-y-1 max-w-3xl">
        {visibleShares.length === 0 ? (
          <p className="text-xs text-[#666666]">
            {isJa
              ? "指定期間の陣営履歴データがありません。"
              : "No camp history data for this archive window."}
          </p>
        ) : (
          visibleShares.map((entry) => {
            const entries = Object.entries(entry.shares).filter(
              ([, v]) => v > 0,
            );
            const total = Math.max(
              1,
              entries.reduce((acc, [, v]) => acc + v, 0),
            );
            return (
              <div
                key={`cs-${entry.turn}`}
                className="flex items-center gap-2 text-xs"
              >
                <span className="w-12 font-mono shrink-0">T{entry.turn}</span>
                <div className="flex-1 flex min-h-6 border border-[var(--border-color)] overflow-hidden">
                  {entries.map(([allyId, share]) => {
                    const allyNum = Number(allyId);
                    const color =
                      CAMP_BAR_COLORS[allyNum % CAMP_BAR_COLORS.length];
                    const pct = (share / total) * 100;
                    const label =
                      campNames[allyNum] ??
                      (isJa ? `陣営 #${allyNum}` : `Camp #${allyNum}`);
                    const mark = allyNum > 0 ? (CAMP_MARKS[allyNum] ?? "") : "";
                    const cellText = `${mark}${label} (${pct.toFixed(2)}%)`;
                    return (
                      <div
                        key={`${entry.turn}-${allyId}`}
                        style={{
                          width: `${pct}%`,
                          backgroundColor: color,
                        }}
                        className="px-1 text-[11px] leading-6 text-white whitespace-nowrap overflow-hidden text-ellipsis drop-shadow"
                        title={cellText}
                      >
                        {cellText}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
      <div className="mt-2 text-xs flex flex-wrap items-center gap-1">
        <span>{isJa ? "過去のデータ：" : "Past Archives:"}</span>
        <button
          type="button"
          className="classic-btn text-xs"
          style={selectedArchive === 0 ? { fontWeight: "bold" } : undefined}
          onClick={() => onSelectArchive(0)}
        >
          {isJa ? "[最新]" : "[Latest]"}
        </button>
        {archiveTurns.map((t) => (
          <button
            key={`ally-arch-${t}`}
            type="button"
            className="classic-btn text-xs"
            style={selectedArchive === t ? { fontWeight: "bold" } : undefined}
            onClick={() => onSelectArchive(t)}
          >
            [{t}]
          </button>
        ))}
      </div>
    </section>
  );
}

export const WORLD_CHART_METRICS: ReadonlyArray<{
  key: WorldChartMetric;
  labelJa: string;
  labelEn: string;
  color: string;
}> = [
  {
    key: "totalPop",
    labelJa: "総人口",
    labelEn: "Total Pop",
    color: "#3388cc",
  },
  {
    key: "totalMoney",
    labelJa: "総資金",
    labelEn: "Total Money",
    color: "#eab308",
  },
  {
    key: "totalArea",
    labelJa: "総面積",
    labelEn: "Total Area",
    color: "#14b8a6",
  },
  {
    key: "totalBank",
    labelJa: "総預金",
    labelEn: "Total Bank",
    color: "#f59e0b",
  },
  {
    key: "totalMissileA",
    labelJa: "総ミサイル発射数",
    labelEn: "Total Missiles",
    color: "#dc2626",
  },
  {
    key: "totalFarm",
    labelJa: "総農場",
    labelEn: "Total Farm",
    color: "#22c55e",
  },
  {
    key: "totalTower",
    labelJa: "総商業",
    labelEn: "Total Commerce",
    color: "#8b5cf6",
  },
  {
    key: "totalIndustry",
    labelJa: "総工業",
    labelEn: "Total Industry",
    color: "#64748b",
  },
  {
    key: "totalYousyoku",
    labelJa: "総養殖",
    labelEn: "Total Fishery",
    color: "#0ea5e9",
  },
  {
    key: "totalForest",
    labelJa: "総森林",
    labelEn: "Total Forest",
    color: "#15803d",
  },
];

/**
 * Perl history.cgi:632-670 (tempCommandLate):
 * ターン差命令を降順（発動ターン降順 → 登録ターン降順 → 元の格納順の逆順）で並べる。
 */
export function sortDelayedCommands<
  T extends { executeTurn: number; turn2?: number; registeredTurn?: number },
>(commands: ReadonlyArray<T>): T[] {
  return commands
    .map((cmd, idx) => ({ cmd, idx }))
    .sort(
      (a, b) =>
        b.cmd.executeTurn - a.cmd.executeTurn ||
        (b.cmd.turn2 ?? b.cmd.registeredTurn ?? 0) -
          (a.cmd.turn2 ?? a.cmd.registeredTurn ?? 0) ||
        b.idx - a.idx,
    )
    .map((entry) => entry.cmd);
}

export function DelayedCommandsSection({
  turn,
  commands,
  commandLabels,
  resolveIslandName,
  emptyMessage,
  isJa,
}: {
  turn: number;
  commands: ReadonlyArray<DelayedCommandDto>;
  commandLabels: Record<number, string>;
  resolveIslandName: (id: number, fallback?: string) => string;
  emptyMessage?: string;
  isJa: boolean;
}) {
  const sorted = sortDelayedCommands(commands);
  const emptyText =
    emptyMessage ??
    (isJa
      ? "現在、ターン差命令はありません。"
      : "There are currently no pending delayed commands.");

  return (
    <section>
      <h2>
        {isJa
          ? `ターン差命令一覧 (Turn ${turn})`
          : `Pending Delayed Commands (Turn ${turn})`}
      </h2>
      {sorted.length === 0 ? (
        <p className="text-xs text-[#666666]">{emptyText}</p>
      ) : (
        <>
          <table className="text-xs">
            <thead>
              <tr>
                <th>{isJa ? "発動T" : "Exec Turn"}</th>
                <th>{isJa ? "実行島" : "Actor"}</th>
                <th>{isJa ? "コマンド" : "Command"}</th>
                <th>{isJa ? "対象島" : "Target"}</th>
                <th>{isJa ? "座標" : "Coords"}</th>
                <th>{isJa ? "第2座標" : "Coords 2"}</th>
                <th>{isJa ? "数量" : "Qty"}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((dc, idx) => (
                <tr key={`dc-${dc.executeTurn}-${dc.islandId}-${idx}`}>
                  <td className="font-mono">
                    T{dc.executeTurn}
                    {(dc.turn2 ?? dc.registeredTurn) !== undefined
                      ? ` (${isJa ? "登録" : "Reg"} T${dc.turn2 ?? dc.registeredTurn})`
                      : ""}
                  </td>
                  <td>
                    {resolveIslandName(dc.islandId, dc.islandName) || "　"}
                  </td>
                  <td>{commandLabels[dc.kind] ?? `#${dc.kind}`}</td>
                  <td>{resolveIslandName(dc.target, dc.targetName) || "　"}</td>
                  <td className="font-mono">
                    ({dc.x}, {dc.y})
                  </td>
                  <td className="font-mono">
                    {dc.tx !== undefined && dc.ty !== undefined
                      ? `(${dc.tx}, ${dc.ty})`
                      : "-"}
                  </td>
                  <td className="font-mono">
                    {dc.arg !== undefined ? dc.arg : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-[#666666] mt-1">
            {isJa
              ? "※ 島名が表示されていない命令は、放棄等のために実行されません。"
              : "Note: Commands without an island name will not execute (e.g. abandoned island)."}
          </p>
        </>
      )}
    </section>
  );
}

export function HistoryPage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [logs, setLogs] = useState<LogEntryDto[]>([]);
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(100);
  const [logTotal, setLogTotal] = useState(0);
  const [logTotalPages, setLogTotalPages] = useState(1);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [turnFilter, setTurnFilter] = useState("");
  const [islandFilter, setIslandFilter] = useState("");
  const [secretPassword, setSecretPassword] = useState("");
  const [chartMetric, setChartMetric] = useState<WorldChartMetric>("totalPop");
  const [perIslandAvg, setPerIslandAvg] = useState(false);
  const [selectedCampArchive, setSelectedCampArchive] = useState(0);
  const [campShares, setCampShares] = useState<CampShareEntry[]>([]);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [settings, setSettings] = useState<SummarySettings | null>(null);

  useEffect(() => {
    async function load() {
      const [statsRes, logsRes, campRes, loadedSettings] = await Promise.all([
        apiClient.api.stats.$get(),
        apiClient.api.history.logs.$post({
          json: { page: 1, pageSize: 100 },
        }),
        apiClient.api.camp.$get(),
        ensureSettings(),
      ]);
      setSettings(loadedSettings);
      if (statsRes.ok) {
        setStats((await statsRes.json()) as StatsResponse);
      }
      if (logsRes.ok) {
        const j = (await logsRes.json()) as {
          logs: LogEntryDto[];
          total?: number;
          page?: number;
          pageSize?: number;
          totalPages?: number;
        };
        setLogs(j.logs);
        setLogTotal(j.total ?? j.logs.length);
        setLogPage(j.page ?? 1);
        setLogTotalPages(j.totalPages ?? 1);
      }
      if (campRes.ok) {
        const c = (await campRes.json()) as {
          shareHistory?: CampShareEntry[];
        };
        setCampShares(c.shareHistory ?? []);
      }
    }
    void load();
  }, []);

  async function fetchFilteredLogs(opts: {
    turn?: string;
    island?: string;
    pw?: string;
    page?: number;
    pageSize?: number;
  }) {
    const nextPage = opts.page ?? 1;
    const nextPageSize = opts.pageSize ?? logPageSize;
    setLoadingLogs(true);
    try {
      const res = await apiClient.api.history.logs.$post({
        json: {
          ...(opts.turn ? { turn: Number(opts.turn) } : {}),
          ...(opts.island ? { islandId: Number(opts.island) } : {}),
          ...(opts.pw ? { password: opts.pw } : {}),
          page: nextPage,
          pageSize: nextPageSize,
        },
      });
      if (res.ok) {
        const j = (await res.json()) as {
          logs: LogEntryDto[];
          total?: number;
          page?: number;
          pageSize?: number;
          totalPages?: number;
        };
        setLogs(j.logs);
        setLogTotal(j.total ?? j.logs.length);
        setLogPage(j.page ?? nextPage);
        setLogTotalPages(j.totalPages ?? 1);
      }
    } finally {
      setLoadingLogs(false);
    }
  }

  async function handleFilter(e: FormEvent) {
    e.preventDefault();
    await fetchFilteredLogs({
      turn: turnFilter,
      island: islandFilter,
      pw: secretPassword,
      page: 1,
    });
  }

  function renderLogPagination() {
    const goToPage = (targetPage: number) => {
      void fetchFilteredLogs({
        turn: turnFilter,
        island: islandFilter,
        pw: secretPassword,
        page: targetPage,
        pageSize: logPageSize,
      });
    };

    return (
      <div className="flex flex-wrap items-center justify-between gap-2 my-2 text-xs">
        <div>
          {isJa
            ? `全 ${logTotal} 件（${logPage} / ${logTotalPages} ページ）`
            : `${logTotal} logs (Page ${logPage} / ${logTotalPages})`}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            className="classic-btn"
            disabled={loadingLogs || logPage <= 1}
            onClick={() => goToPage(1)}
          >
            {isJa ? "« 最新" : "« Newest"}
          </button>
          <button
            type="button"
            className="classic-btn"
            disabled={loadingLogs || logPage <= 1}
            onClick={() => goToPage(logPage - 1)}
          >
            {isJa ? "‹ 新しいログ" : "‹ Newer"}
          </button>
          <button
            type="button"
            className="classic-btn"
            disabled={loadingLogs || logPage >= logTotalPages}
            onClick={() => goToPage(logPage + 1)}
          >
            {isJa ? "古いログ ›" : "Older ›"}
          </button>
          <button
            type="button"
            className="classic-btn"
            disabled={loadingLogs || logPage >= logTotalPages}
            onClick={() => goToPage(logTotalPages)}
          >
            {isJa ? "最古 »" : "Oldest »"}
          </button>
          <select
            aria-label={isJa ? "表示件数" : "Logs per page"}
            value={String(logPageSize)}
            disabled={loadingLogs}
            onChange={(e) => {
              const nextSize = Number(e.target.value);
              setLogPageSize(nextSize);
              void fetchFilteredLogs({
                turn: turnFilter,
                island: islandFilter,
                pw: secretPassword,
                page: 1,
                pageSize: nextSize,
              });
            }}
          >
            <option value="50">{isJa ? "50件/頁" : "50 / page"}</option>
            <option value="100">{isJa ? "100件/頁" : "100 / page"}</option>
            <option value="200">{isJa ? "200件/頁" : "200 / page"}</option>
          </select>
        </div>
      </div>
    );
  }

  const islandNameMap = new Map(
    (stats?.islands ?? []).map((i) => [i.id, i.name]),
  );
  const resolveIslandName = (id: number, fallback?: string): string => {
    if (!id) return "";
    const name = fallback || islandNameMap.get(id);
    return name ? locale.format.islandName(name) : "";
  };

  const maxPop = Math.max(1, ...(stats?.islands.map((i) => i.pop) ?? [1]));
  const wNames = locale.ui.header.weatherNames;

  const worldHistory = normalizeWorldStatsHistory(stats);
  const activeChartMetric =
    WORLD_CHART_METRICS.find((m) => m.key === chartMetric) ??
    WORLD_CHART_METRICS[0];
  const chartSeries = worldHistory.slice(-30).map((rec) => {
    const value = perIslandAvg
      ? rec.islandCount < 1
        ? 0
        : Math.floor(rec[chartMetric] / rec.islandCount)
      : rec[chartMetric];
    return {
      turn: rec.turn,
      value,
    };
  });
  const maxChartVal = Math.max(1, ...chartSeries.map((pt) => pt.value));

  const maxWeatherHistoryLen = Math.min(
    11,
    Math.max(
      0,
      ...(stats?.islands.map((i) => (i.weatherHistory ?? []).length) ?? [0]),
    ),
  );
  const weatherHistoryTurns = stats
    ? buildWeatherHistoryTurns(stats.turn, maxWeatherHistoryLen)
    : [];

  const recentLogTurns = stats
    ? buildRecentLogTurns(
        stats.turn,
        settings?.topLogTurn ?? DEFAULT_TOP_LOG_TURN,
      )
    : [];

  const showCampSection =
    ((settings as (SummarySettings & { allyFlg?: number }) | null)?.allyFlg ??
      1) > 0 && campShares.length > 0;

  return (
    <div className="p-2 space-y-4">
      <h1>{locale.ui.layout.history}</h1>

      {stats && (
        <>
          <section>
            <h2>
              {isJa
                ? `統計一覧 (Turn ${stats.turn})`
                : `Island Statistics (Turn ${stats.turn})`}
            </h2>
            <table>
              <thead>
                <tr>
                  <th>{locale.ui.home.colIsland}</th>
                  <th>{locale.ui.home.colPop}</th>
                  <th>{isJa ? "人口比" : "Pop Bar"}</th>
                  <th>{locale.ui.home.colArea}</th>
                  <th>{locale.ui.header.money}</th>
                  <th>{locale.ui.header.food}</th>
                  <th>{locale.ui.header.farm}</th>
                  <th>{locale.ui.header.factory}</th>
                  <th>{locale.ui.header.mountain}</th>
                  <th>{locale.ui.header.tower}</th>
                </tr>
              </thead>
              <tbody>
                {stats.islands.map((i) => (
                  <tr key={i.id}>
                    <td>{locale.format.islandName(i.name)}</td>
                    <td>{locale.format.popWithUnit(i.pop)}</td>
                    <td className="w-28">
                      <div className="w-full h-3 bg-[#ddeeee] border border-[var(--border-color)]">
                        <div
                          className="h-full bg-[#3388cc]"
                          style={{
                            width: `${Math.round((i.pop / maxPop) * 100)}%`,
                          }}
                        />
                      </div>
                    </td>
                    <td>{locale.format.area(i.area)}</td>
                    <td>{locale.format.publicMoney(i.money) ?? "-"}</td>
                    <td>{locale.format.food(i.food)}</td>
                    <td>{i.farm ?? 0}</td>
                    <td>{i.factory ?? 0}</td>
                    <td>{i.mountain ?? 0}</td>
                    <td>{i.tower ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {worldHistory.length > 0 && (
            <section>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h2 className="m-0">
                  {isJa
                    ? `ワールド統計時系列${perIslandAvg ? " (1島あたり)" : ""}`
                    : `World Statistics Time Series${perIslandAvg ? " (Per Island)" : ""}`}
                </h2>
                <label className="text-xs inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={perIslandAvg}
                    onChange={(e) => setPerIslandAvg(e.target.checked)}
                  />
                  <span>
                    {isJa ? "1島あたり平均で表示" : "Show per-island average"}
                  </span>
                </label>
              </div>
              <div className="overflow-x-auto">
                <table className="text-xs">
                  <thead>
                    <tr>
                      <th>{isJa ? "ターン" : "Turn"}</th>
                      <th>{isJa ? "総人口" : "Total Pop"}</th>
                      <th>{isJa ? "総資金" : "Total Money"}</th>
                      <th>{isJa ? "総面積" : "Total Area"}</th>
                      <th>{isJa ? "総預金" : "Total Bank"}</th>
                      <th>{isJa ? "総ミサイル発射数" : "Total Missiles"}</th>
                      <th>{isJa ? "総農場" : "Total Farm"}</th>
                      <th>{isJa ? "総商業" : "Total Comm"}</th>
                      <th>{isJa ? "総工業" : "Total Ind"}</th>
                      <th>{isJa ? "総養殖" : "Total Fish"}</th>
                      <th>{isJa ? "総森林" : "Total Forest"}</th>
                      <th>{isJa ? "島の数" : "Islands"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {worldHistory.map((rec) => (
                      <tr key={`wh-stat-${rec.turn}`}>
                        <td className="font-mono">T{rec.turn}</td>
                        <td className="text-right font-mono">
                          {formatWorldStatCell(
                            rec.totalPop,
                            rec.islandCount,
                            perIslandAvg,
                            isJa ? "百人" : "00",
                          )}
                        </td>
                        <td className="text-right font-mono">
                          {formatWorldStatCell(
                            rec.totalMoney,
                            rec.islandCount,
                            perIslandAvg,
                            isJa ? "億円" : "00M",
                          )}
                        </td>
                        <td className="text-right font-mono">
                          {formatWorldStatCell(
                            rec.totalArea,
                            rec.islandCount,
                            perIslandAvg,
                            isJa ? "百万坪" : "M tsubo",
                          )}
                        </td>
                        <td className="text-right font-mono">
                          {formatWorldStatCell(
                            rec.totalBank,
                            rec.islandCount,
                            perIslandAvg,
                            isJa ? "千億" : "00B",
                          )}
                        </td>
                        <td className="text-right font-mono">
                          {formatWorldStatCell(
                            rec.totalMissileA,
                            rec.islandCount,
                            perIslandAvg,
                            isJa ? "発" : "",
                          )}
                        </td>
                        <td className="text-right font-mono">
                          {formatWorldStatCell(
                            rec.totalFarm,
                            rec.islandCount,
                            perIslandAvg,
                            isJa ? "千規模" : "K",
                          )}
                        </td>
                        <td className="text-right font-mono">
                          {formatWorldStatCell(
                            rec.totalTower,
                            rec.islandCount,
                            perIslandAvg,
                            isJa ? "千規模" : "K",
                          )}
                        </td>
                        <td className="text-right font-mono">
                          {formatWorldStatCell(
                            rec.totalIndustry,
                            rec.islandCount,
                            perIslandAvg,
                            isJa ? "千規模" : "K",
                          )}
                        </td>
                        <td className="text-right font-mono">
                          {formatWorldStatCell(
                            rec.totalYousyoku,
                            rec.islandCount,
                            perIslandAvg,
                            isJa ? "百匹" : "00",
                          )}
                        </td>
                        <td className="text-right font-mono">
                          {formatWorldStatCell(
                            rec.totalForest,
                            rec.islandCount,
                            perIslandAvg,
                            isJa ? "百本" : "00",
                          )}
                        </td>
                        <td className="text-right font-mono">
                          {`${rec.islandCount}${isJa ? "島" : ""}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-3">
                <h3 className="text-sm font-semibold mb-1">
                  {isJa
                    ? `${activeChartMetric.labelJa}の推移グラフ${perIslandAvg ? " (1島あたり)" : ""}`
                    : `${activeChartMetric.labelEn} Time Series${perIslandAvg ? " (Per Island)" : ""}`}
                </h3>
                <div className="flex flex-wrap gap-1 mb-2">
                  {WORLD_CHART_METRICS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      className="classic-btn text-xs"
                      style={
                        chartMetric === opt.key
                          ? { fontWeight: "bold", textDecoration: "underline" }
                          : undefined
                      }
                      onClick={() => setChartMetric(opt.key)}
                    >
                      {isJa ? opt.labelJa : opt.labelEn}
                    </button>
                  ))}
                </div>
                <div className="overflow-x-auto border border-[var(--border-color)] bg-[#f8fbfb] p-2">
                  <div className="flex items-end gap-1 h-40 min-w-fit">
                    {chartSeries.map((pt) => {
                      const heightPx = Math.max(
                        2,
                        Math.round((pt.value / maxChartVal) * 128),
                      );
                      return (
                        <div
                          key={`vbar-${pt.turn}`}
                          className="flex flex-col items-center justify-end w-6"
                          title={`T${pt.turn}: ${pt.value}`}
                        >
                          <div
                            className="w-3.5 transition-all"
                            style={{
                              height: `${heightPx}px`,
                              backgroundColor: activeChartMetric.color,
                            }}
                          />
                          <span className="text-[10px] font-mono text-[#555555] mt-0.5">
                            {pt.turn}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          )}

          {showCampSection && (
            <CampShareHistorySection
              campShares={campShares}
              currentTurn={stats.turn}
              selectedArchive={selectedCampArchive}
              onSelectArchive={setSelectedCampArchive}
              isJa={isJa}
              turnPrizeVarious={settings?.turnPrizeVarious}
            />
          )}

          <section>
            <h2>
              {isJa
                ? "全島天気予報・過去履歴"
                : "Weather Forecast & Past History"}
            </h2>
            <div className="overflow-x-auto">
              <table className="text-xs">
                <thead>
                  <tr>
                    <th>{locale.ui.home.colIsland}</th>
                    <th>{isJa ? "本日(湿度)" : "Today (Hum)"}</th>
                    <th>
                      {isJa
                        ? "予報 (明日→明後日)"
                        : "Forecast (Tomorrow → Day After)"}
                    </th>
                    {weatherHistoryTurns.length > 0 ? (
                      weatherHistoryTurns.map((histTurn, idx) => (
                        <th key={`wh-th-${histTurn}`}>
                          {idx === 0
                            ? isJa
                              ? `T${histTurn}(現在)`
                              : `T${histTurn}(Now)`
                            : `T${histTurn}`}
                        </th>
                      ))
                    ) : (
                      <th>{isJa ? "過去天気推移" : "Past Weather Trend"}</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {stats.islands.map((i) => {
                    const w = parseWeather(i.weather);
                    const recentHist = (i.weatherHistory ?? []).slice(0, 11);
                    return (
                      <tr key={`w-${i.id}`}>
                        <td>{locale.format.islandName(i.name)}</td>
                        <td>
                          <span
                            className={`inline-block px-1 rounded ${WEATHER_BADGE_COLORS[w.today] ?? ""}`}
                          >
                            {WEATHER_SYMBOLS[w.today] ?? ""}{" "}
                            {wNames[w.today] ?? "?"} ({w.whp})
                          </span>
                        </td>
                        <td className="whitespace-nowrap">
                          {WEATHER_SYMBOLS[w.tomorrow] ?? ""}
                          {wNames[w.tomorrow] ?? "?"} →{" "}
                          {WEATHER_SYMBOLS[w.dayAfter] ?? ""}
                          {wNames[w.dayAfter] ?? "?"}
                        </td>
                        {weatherHistoryTurns.length > 0 ? (
                          weatherHistoryTurns.map((histTurn, idx) => {
                            const code = recentHist[idx];
                            return (
                              <td
                                key={`wh-${i.id}-${histTurn}`}
                                className="center"
                              >
                                {code !== undefined ? (
                                  <span
                                    className={`inline-block px-1 rounded ${WEATHER_BADGE_COLORS[code] ?? ""}`}
                                    title={wNames[code] ?? "?"}
                                  >
                                    {WEATHER_SYMBOLS[code] ?? ""}{" "}
                                    {wNames[code] ?? "?"}
                                  </span>
                                ) : (
                                  "-"
                                )}
                              </td>
                            );
                          })
                        ) : (
                          <td>-</td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <DelayedCommandsSection
            turn={stats.turn}
            commands={stats.delayedCommands ?? []}
            commandLabels={locale.commands}
            resolveIslandName={resolveIslandName}
            emptyMessage={locale.ui.historyPage.delayedCommandsEmpty}
            isJa={isJa}
          />
        </>
      )}

      <hr />
      <section>
        <h2>{isJa ? "ログ検索・絞り込み" : "Log Search & Filter"}</h2>
        {recentLogTurns.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 mb-2 text-xs">
            <span>{isJa ? "ターン指定:" : "Quick turn:"}</span>
            <button
              type="button"
              className="classic-btn"
              onClick={() => {
                setTurnFilter("");
                void fetchFilteredLogs({
                  turn: "",
                  island: islandFilter,
                  pw: secretPassword,
                });
              }}
            >
              {isJa ? "全ターン" : "All"}
            </button>
            {recentLogTurns.map((t) => (
              <button
                key={`qt-${t}`}
                type="button"
                className="classic-btn"
                onClick={() => {
                  const s = String(t);
                  setTurnFilter(s);
                  void fetchFilteredLogs({
                    turn: s,
                    island: islandFilter,
                    pw: secretPassword,
                  });
                }}
              >
                T{t}
              </button>
            ))}
          </div>
        )}
        <form onSubmit={handleFilter} className="flex flex-wrap gap-2 mb-2">
          <input
            type="number"
            placeholder="Turn"
            value={turnFilter}
            onChange={(e) => setTurnFilter(e.target.value)}
            className="w-24"
          />
          {stats && stats.islands.length > 0 ? (
            <select
              value={islandFilter}
              onChange={(e) => setIslandFilter(e.target.value)}
            >
              <option value="">{isJa ? "全ての島" : "All Islands"}</option>
              {buildIslandSelectOptions(stats.islands, {
                settings,
                formatName: locale.format.islandName,
              }).map((opt) => (
                <option key={`f-${opt.id}`} value={String(opt.id)}>
                  {opt.label}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="number"
              placeholder="Island ID"
              value={islandFilter}
              onChange={(e) => setIslandFilter(e.target.value)}
              className="w-24"
            />
          )}
          <input
            type="password"
            placeholder={
              isJa ? "機密ログ用パスワード(任意)" : "Secret log PW (optional)"
            }
            value={secretPassword}
            onChange={(e) => setSecretPassword(e.target.value)}
          />
          <button type="submit" className="classic-btn">
            {isJa ? "絞り込み" : "Filter"}
          </button>
        </form>
        {renderLogPagination()}
        <LogList logs={logs} />
        {logTotalPages > 1 && renderLogPagination()}
      </section>
    </div>
  );
}
