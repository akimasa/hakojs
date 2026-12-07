import { type FormEvent, useEffect, useState } from "react";
import { parseWeather } from "../../core/weather";
import { LogList } from "../components/LogList";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, type LogEntryDto } from "../lib/api";

interface DelayedCommandDto {
  executeTurn: number;
  islandId: number;
  kind: number;
  target: number;
  x: number;
  y: number;
}

interface CampShareEntry {
  turn: number;
  shares: Record<string, number>;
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

export function HistoryPage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [logs, setLogs] = useState<LogEntryDto[]>([]);
  const [turnFilter, setTurnFilter] = useState("");
  const [islandFilter, setIslandFilter] = useState("");
  const [secretPassword, setSecretPassword] = useState("");
  const [metric, setMetric] = useState<StatMetric>("pop");
  const [campShares, setCampShares] = useState<CampShareEntry[]>([]);
  const [stats, setStats] = useState<{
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
  } | null>(null);

  useEffect(() => {
    async function load() {
      const [statsRes, logsRes, campRes] = await Promise.all([
        apiClient.api.stats.$get(),
        apiClient.api.history.logs.$post({ json: {} }),
        apiClient.api.camp.$get(),
      ]);
      if (statsRes.ok) setStats(await statsRes.json());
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

  async function handleFilter(e: FormEvent) {
    e.preventDefault();
    const res = await apiClient.api.history.logs.$post({
      json: {
        ...(turnFilter ? { turn: Number(turnFilter) } : {}),
        ...(islandFilter ? { islandId: Number(islandFilter) } : {}),
        ...(secretPassword ? { password: secretPassword } : {}),
      },
    });
    if (res.ok) {
      const j = (await res.json()) as { logs: LogEntryDto[] };
      setLogs(j.logs);
    }
  }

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
              <h2>{isJa ? "陣営シェア推移グラフ" : "Camp Share History"}</h2>
              <div className="space-y-1 max-w-2xl">
                {campShares.slice(-15).map((entry) => {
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
                      <span className="w-12 font-mono">T{entry.turn}</span>
                      <div className="flex-1 flex h-4 border border-[var(--border-color)] overflow-hidden">
                        {entries.map(([allyId, share]) => {
                          const color =
                            CAMP_BAR_COLORS[
                              Number(allyId) % CAMP_BAR_COLORS.length
                            ];
                          return (
                            <div
                              key={`${entry.turn}-${allyId}`}
                              style={{
                                width: `${(share / total) * 100}%`,
                                backgroundColor: color,
                              }}
                              title={`Camp ${allyId}: ${share}%`}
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
            <table>
              <thead>
                <tr>
                  <th>{locale.ui.home.colIsland}</th>
                  <th>{isJa ? "本日(湿度)" : "Today (Hum)"}</th>
                  <th>{locale.ui.header.forecast}</th>
                  <th>{isJa ? "過去天気推移" : "Past Weather Trend"}</th>
                </tr>
              </thead>
              <tbody>
                {stats.islands.map((i) => {
                  const w = parseWeather(i.weather);
                  return (
                    <tr key={`w-${i.id}`}>
                      <td>{locale.format.islandName(i.name)}</td>
                      <td>
                        <span
                          className={`inline-block px-1 rounded text-xs ${WEATHER_BADGE_COLORS[w.today] ?? ""}`}
                        >
                          {wNames[w.today] ?? "?"} ({w.whp})
                        </span>
                      </td>
                      <td>
                        {wNames[w.tomorrow] ?? "?"} →{" "}
                        {wNames[w.dayAfter] ?? "?"}
                      </td>
                      <td className="text-xs">
                        {(i.weatherHistory ?? []).length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {(i.weatherHistory ?? []).map((code, idx) => (
                              <span
                                key={`wh-${i.id}-${idx}`}
                                className={`inline-block px-1 rounded ${WEATHER_BADGE_COLORS[code] ?? ""}`}
                              >
                                {wNames[code] ?? "?"}
                              </span>
                            ))}
                          </div>
                        ) : (
                          "-"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {stats.delayedCommands && stats.delayedCommands.length > 0 && (
            <section>
              <h2>{isJa ? "発動待ち遅延命令" : "Pending Delayed Commands"}</h2>
              <table>
                <thead>
                  <tr>
                    <th>{isJa ? "発動T" : "Exec Turn"}</th>
                    <th>{isJa ? "コマンド" : "Command"}</th>
                    <th>{isJa ? "対象島" : "Target"}</th>
                    <th>{isJa ? "座標" : "Coords"}</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.delayedCommands.map((dc, idx) => (
                    <tr key={`dc-${idx}`}>
                      <td>T{dc.executeTurn}</td>
                      <td>{locale.commands[dc.kind] ?? `#${dc.kind}`}</td>
                      <td>#{dc.target}</td>
                      <td>
                        ({dc.x}, {dc.y})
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
