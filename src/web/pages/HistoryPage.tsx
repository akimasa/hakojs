import { type FormEvent, useEffect, useState } from "react";
import { LogList } from "../components/LogList";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, type LogEntryDto } from "../lib/api";

export function HistoryPage() {
  const { locale } = useI18n();
  const [logs, setLogs] = useState<LogEntryDto[]>([]);
  const [turnFilter, setTurnFilter] = useState("");
  const [islandFilter, setIslandFilter] = useState("");
  const [stats, setStats] = useState<{
    turn: number;
    islands: Array<{
      id: number;
      name: string;
      weather: number;
      pop: number;
      area: number;
      money: number;
      food: number;
      ore: number;
      oil: number;
      weapon: number;
    }>;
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
      },
    });
    if (res.ok) {
      const j = (await res.json()) as { logs: LogEntryDto[] };
      setLogs(j.logs);
    }
  }

  return (
    <div className="p-2">
      <h1>{locale.ui.layout.history}</h1>
      {stats && (
        <table>
          <thead>
            <tr>
              <th>Island</th>
              <th>Pop</th>
              <th>Area</th>
              <th>Money</th>
              <th>Food</th>
              <th>Ore</th>
              <th>Oil</th>
              <th>Weapon</th>
            </tr>
          </thead>
          <tbody>
            {stats.islands.map((i) => (
              <tr key={i.id}>
                <td>{i.name}</td>
                <td>{i.pop}</td>
                <td>{i.area}</td>
                <td>{i.money}</td>
                <td>{i.food}</td>
                <td>{i.ore}</td>
                <td>{i.oil}</td>
                <td>{i.weapon}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <hr className="my-3" />
      <form onSubmit={handleFilter} className="space-x-2 mb-2">
        <input
          type="number"
          placeholder="Turn"
          value={turnFilter}
          onChange={(e) => setTurnFilter(e.target.value)}
          className="w-24"
        />
        <input
          type="number"
          placeholder="Island ID"
          value={islandFilter}
          onChange={(e) => setIslandFilter(e.target.value)}
          className="w-24"
        />
        <button type="submit">Filter</button>
      </form>
      <LogList logs={logs} />
    </div>
  );
}
