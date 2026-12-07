import { type FormEvent, useEffect, useState } from "react";
import { parseWeather } from "../../core/weather";
import { LogList } from "../components/LogList";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, type LogEntryDto } from "../lib/api";

interface DelayedCommandDto {
  executeTurn: number;
  registeredTurn?: number;
  islandId: number;
  kind: number;
  target: number;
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

interface WorldStatRecord {
  turn: number;
  islandCount?: number;
  pop: number;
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

interface StatsResponse {
  turn: number;
  islands: Array<{
    id: number;
    name: string;
    weather: number;
    weatherHistory?: number[];
    pop: number;
    area: number;
    money: number;
    food: number;
    ore: number;
    oil: number;
    weapon: number;
    farm?: number;
    factory?: number;
    mountain?: number;
    tower?: number;
  }>;
  delayedCommands?: DelayedCommandDto[];
  worldHistory?: WorldStatRecord[];
  statHistory?: WorldStatRecord[];
}

type StatMetric = "pop" | "money" | "food" | "ore" | "oil" | "weapon" | "area";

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

export function HistoryPage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [logs, setLogs] = useState<LogEntryDto[]>([]);
  const [turnFilter, setTurnFilter] = useState("");
  const [islandFilter, setIslandFilter] = useState("");
  const [secretPassword, setSecretPassword] = useState("");
  const [metric, setMetric] = useState<StatMetric>("pop");
  const [perIslandAvg, setPerIslandAvg] = useState(false);
  const [campShares, setCampShares] = useState<CampShareEntry[]>([]);
  const [stats, setStats] = useState<StatsResponse | null>(null);

  useEffect(() => {
    async function load() {
      const [statsRes, logsRes, campRes] = await Promise.all([
        apiClient.api.stats.$get(),
        apiClient.api.history.logs.$post({ json: {} }),
        apiClient.api.camp.$get(),
      ]);
      if (statsRes.ok) {
        setStats((await statsRes.json()) as StatsResponse);
      }
      if (logsRes.ok) {
        const j = (await logsRes.json()) as { logs: LogEntryDto[] };
        setLogs(j.logs);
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
  }) {
    const res = await apiClient.api.history.logs.$post({
      json: {
        ...(opts.turn ? { turn: Number(opts.turn) } : {}),
        ...(opts.island ? { islandId: Number(opts.island) } : {}),
        ...(opts.pw ? { password: opts.pw } : {}),
      },
    });
    if (res.ok) {
      const j = (await res.json()) as { logs: LogEntryDto[] };
      setLogs(j.logs);
    }
  }

  async function handleFilter(e: FormEvent) {
    e.preventDefault();
    await fetchFilteredLogs({
      turn: turnFilter,
      island: islandFilter,
      pw: secretPassword,
    });
  }

  const islandNameMap = new Map(
    (stats?.islands ?? []).map((i) => [i.id, i.name]),
  );
  const resolveIslandName = (id: number): string => {
    if (!id) return "-";
    const name = islandNameMap.get(id);
    return name ? locale.format.islandName(name) : `#${id}`;
  };

  const maxPop = Math.max(1, ...(stats?.islands.map((i) => i.pop) ?? [1]));
  const maxMetric = Math.max(
    1,
    ...(stats?.islands.map((i) => i[metric]) ?? [1]),
  );
  const wNames = locale.ui.header.weatherNames;
  const metricOptions: Array<{
    key: StatMetric;
    label: string;
    color: string;
  }> = [
    { key: "pop", label: locale.ui.home.colPop, color: "#3388cc" },
    { key: "money", label: locale.ui.header.money, color: "#eab308" },
    { key: "food", label: locale.ui.header.food, color: "#22c55e" },
    { key: "ore", label: locale.ui.header.ore, color: "#64748b" },
    { key: "oil", label: locale.ui.header.oil, color: "#334155" },
    { key: "weapon", label: locale.ui.header.weapon, color: "#dc2626" },
    { key: "area", label: locale.ui.home.colArea, color: "#14b8a6" },
  ];
  const activeMetric =
    metricOptions.find((m) => m.key === metric) ?? metricOptions[0];

  const worldHistory: WorldStatRecord[] = (() => {
    const raw = stats?.worldHistory ?? stats?.statHistory;
    if (raw && raw.length > 0) return raw;
    if (!stats || stats.islands.length === 0) return [];
    const sum = (fn: (i: StatsResponse["islands"][number]) => number) =>
      stats.islands.reduce((acc, i) => acc + fn(i), 0);
    return [
      {
        turn: stats.turn,
        islandCount: stats.islands.length,
        pop: sum((i) => i.pop),
        area: sum((i) => i.area),
        money: sum((i) => i.money),
        food: sum((i) => i.food),
        ore: sum((i) => i.ore),
        oil: sum((i) => i.oil),
        weapon: sum((i) => i.weapon),
        farm: sum((i) => i.farm ?? 0),
        factory: sum((i) => i.factory ?? 0),
        mountain: sum((i) => i.mountain ?? 0),
        tower: sum((i) => i.tower ?? 0),
      },
    ];
  })();

  const maxWeatherHistoryLen = Math.min(
    10,
    Math.max(
      0,
      ...(stats?.islands.map((i) => (i.weatherHistory ?? []).length) ?? [0]),
    ),
  );

  const recentLogTurns = stats
    ? Array.from({ length: Math.min(10, stats.turn) }, (_, i) => stats.turn - i)
    : [];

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
                  <th>{locale.ui.header.ore}</th>
                  <th>{locale.ui.header.oil}</th>
                  <th>{locale.ui.header.weapon}</th>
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
                    <td>{i.money}</td>
                    <td>{i.food}</td>
                    <td>{i.ore}</td>
                    <td>{i.oil}</td>
                    <td>{i.weapon}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {worldHistory.length > 0 && (
            <section>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h2 className="m-0">
                  {isJa ? "ワールド統計時系列" : "World Statistics Time Series"}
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
              <table className="text-xs">
                <thead>
                  <tr>
                    <th>Turn</th>
                    <th>{isJa ? "島数" : "Islands"}</th>
                    <th>{locale.ui.home.colPop}</th>
                    <th>{locale.ui.home.colArea}</th>
                    <th>{locale.ui.header.money}</th>
                    <th>{locale.ui.header.food}</th>
                    <th>{locale.ui.header.ore}</th>
                    <th>{locale.ui.header.oil}</th>
                    <th>{locale.ui.header.weapon}</th>
                    <th>{isJa ? "農場" : "Farm"}</th>
                    <th>{isJa ? "工場" : "Factory"}</th>
                    <th>{isJa ? "採掘" : "Mine"}</th>
                    <th>{isJa ? "商業" : "Comm"}</th>
                  </tr>
                </thead>
                <tbody>
                  {worldHistory.slice(-20).map((rec) => {
                    const div =
                      perIslandAvg &&
                      (rec.islandCount ?? stats.islands.length) > 0
                        ? (rec.islandCount ?? stats.islands.length)
                        : 1;
                    const fmt = (v?: number) =>
                      v !== undefined ? Math.round(v / div) : "-";
                    return (
                      <tr key={`wh-stat-${rec.turn}`}>
                        <td className="font-mono">T{rec.turn}</td>
                        <td>{rec.islandCount ?? stats.islands.length}</td>
                        <td>
                          {locale.format.popWithUnit(Math.round(rec.pop / div))}
                        </td>
                        <td>
                          {rec.area !== undefined
                            ? locale.format.area(Math.round(rec.area / div))
                            : "-"}
                        </td>
                        <td>{fmt(rec.money)}</td>
                        <td>{fmt(rec.food)}</td>
                        <td>{fmt(rec.ore)}</td>
                        <td>{fmt(rec.oil)}</td>
                        <td>{fmt(rec.weapon)}</td>
                        <td>{fmt(rec.farm)}</td>
                        <td>{fmt(rec.factory)}</td>
                        <td>{fmt(rec.mountain)}</td>
                        <td>{fmt(rec.tower)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}

          <section>
            <h2>{isJa ? "指標別比較グラフ" : "Metric Comparison Graph"}</h2>
            <div className="flex flex-wrap gap-1 mb-2">
              {metricOptions.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className="classic-btn"
                  style={
                    metric === opt.key
                      ? { fontWeight: "bold", textDecoration: "underline" }
                      : undefined
                  }
                  onClick={() => setMetric(opt.key)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="space-y-1 max-w-2xl">
              {[...stats.islands]
                .sort((a, b) => b[metric] - a[metric])
                .map((i) => {
                  const val = i[metric];
                  const pct = Math.round((val / maxMetric) * 100);
                  return (
                    <div
                      key={`g-${i.id}`}
                      className="flex items-center gap-2 text-xs"
                    >
                      <div className="w-28 truncate">
                        {locale.format.islandName(i.name)}
                      </div>
                      <div className="flex-1 h-4 bg-[#eef6f6] border border-[var(--border-color)]">
                        <div
                          className="h-full"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: activeMetric.color,
                          }}
                        />
                      </div>
                      <div className="w-16 text-right font-mono">{val}</div>
                    </div>
                  );
                })}
            </div>
          </section>

          {campShares.length > 0 && (
            <section>
              <h2>
                {isJa
                  ? "陣営人口占有率推移グラフ"
                  : "Camp Population Share History"}
              </h2>
              <div className="space-y-1 max-w-2xl">
                {campShares.slice(-15).map((entry) => {
                  const entries = Object.entries(entry.shares).filter(
                    ([, v]) => v > 0,
                  );
                  const total = Math.max(
                    1,
                    entries.reduce((acc, [, v]) => acc + v, 0),
                  );
                  const campNames = isJa
                    ? DEFAULT_CAMP_NAMES_JA
                    : DEFAULT_CAMP_NAMES_EN;
                  return (
                    <div
                      key={`cs-${entry.turn}`}
                      className="flex items-center gap-2 text-xs"
                    >
                      <span className="w-12 font-mono">T{entry.turn}</span>
                      <div className="flex-1 flex h-4 border border-[var(--border-color)] overflow-hidden">
                        {entries.map(([allyId, share]) => {
                          const allyNum = Number(allyId);
                          const color =
                            CAMP_BAR_COLORS[allyNum % CAMP_BAR_COLORS.length];
                          const pct = (share / total) * 100;
                          const label =
                            campNames[allyNum] ??
                            (isJa ? `陣営 #${allyNum}` : `Camp #${allyNum}`);
                          return (
                            <div
                              key={`${entry.turn}-${allyId}`}
                              style={{
                                width: `${pct}%`,
                                backgroundColor: color,
                              }}
                              title={`${label}: ${pct.toFixed(1)}%`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section>
            <h2>
              {isJa
                ? "全島天気予報・過去履歴"
                : "Weather Forecast & Past History"}
            </h2>
            <table className="text-xs">
              <thead>
                <tr>
                  <th>{locale.ui.home.colIsland}</th>
                  <th>{isJa ? "本日(湿度)" : "Today (Hum)"}</th>
                  <th>{locale.ui.header.forecast}</th>
                  {maxWeatherHistoryLen > 0 ? (
                    Array.from({ length: maxWeatherHistoryLen }, (_, idx) => {
                      const histTurn = Math.max(1, stats.turn - 1 - idx);
                      return <th key={`wh-th-${idx}`}>T{histTurn}</th>;
                    })
                  ) : (
                    <th>{isJa ? "過去天気推移" : "Past Weather Trend"}</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {stats.islands.map((i) => {
                  const w = parseWeather(i.weather);
                  const recentHist = (i.weatherHistory ?? [])
                    .slice(-maxWeatherHistoryLen)
                    .reverse();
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
                      <td>
                        {WEATHER_SYMBOLS[w.tomorrow] ?? ""}
                        {wNames[w.tomorrow] ?? "?"} →{" "}
                        {WEATHER_SYMBOLS[w.dayAfter] ?? ""}
                        {wNames[w.dayAfter] ?? "?"}
                      </td>
                      {maxWeatherHistoryLen > 0 ? (
                        Array.from(
                          { length: maxWeatherHistoryLen },
                          (_, idx) => {
                            const code = recentHist[idx];
                            return (
                              <td key={`wh-${i.id}-${idx}`} className="center">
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
                          },
                        )
                      ) : (
                        <td>-</td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {stats.delayedCommands && stats.delayedCommands.length > 0 && (
            <section>
              <h2>{isJa ? "発動待ち遅延命令" : "Pending Delayed Commands"}</h2>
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
                  {stats.delayedCommands.map((dc, idx) => (
                    <tr key={`dc-${idx}`}>
                      <td className="font-mono">
                        T{dc.executeTurn}
                        {dc.registeredTurn !== undefined
                          ? ` (${isJa ? "登録" : "Reg"} T${dc.registeredTurn})`
                          : ""}
                      </td>
                      <td>{resolveIslandName(dc.islandId)}</td>
                      <td>{locale.commands[dc.kind] ?? `#${dc.kind}`}</td>
                      <td>{resolveIslandName(dc.target)}</td>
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
            </section>
          )}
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
              {stats.islands.map((i) => (
                <option key={`f-${i.id}`} value={String(i.id)}>
                  {locale.format.islandName(i.name)}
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
        <LogList logs={logs} />
      </section>
    </div>
  );
}
