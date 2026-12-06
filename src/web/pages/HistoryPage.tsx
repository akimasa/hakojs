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

export function HistoryPage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [logs, setLogs] = useState<LogEntryDto[]>([]);
  const [turnFilter, setTurnFilter] = useState("");
  const [islandFilter, setIslandFilter] = useState("");
  const [secretPassword, setSecretPassword] = useState("");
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
      const [statsRes, logsRes] = await Promise.all([
        apiClient.api.stats.$get(),
        apiClient.api.history.logs.$post({ json: {} }),
      ]);
      if (statsRes.ok) setStats(await statsRes.json());
      if (logsRes.ok) {
        const j = (await logsRes.json()) as { logs: LogEntryDto[] };
        setLogs(j.logs);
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
  const wNames = locale.ui.header.weatherNames;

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
                  <th>{isJa ? "過去天気" : "Past Weather"}</th>
                </tr>
              </thead>
              <tbody>
                {stats.islands.map((i) => {
                  const w = parseWeather(i.weather);
                  return (
                    <tr key={`w-${i.id}`}>
                      <td>{locale.format.islandName(i.name)}</td>
                      <td>
                        {wNames[w.today] ?? "?"} ({w.whp})
                      </td>
                      <td>
                        {wNames[w.tomorrow] ?? "?"} →{" "}
                        {wNames[w.dayAfter] ?? "?"}
                      </td>
                      <td className="text-xs">
                        {(i.weatherHistory ?? [])
                          .map((code) => wNames[code] ?? "?")
                          .join(" / ") || "-"}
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
