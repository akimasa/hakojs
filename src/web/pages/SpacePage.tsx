import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

interface SpaceData {
  spaceMap: {
    size: number;
    grid: Array<Array<{ kind: number; value: number; nation?: number }>>;
    bbs: string[];
  };
  topIds: number[];
  islands: Array<{
    id: number;
    name: string;
    satellites: number[];
    spaceDissatisfaction: number;
  }>;
  turn: number;
}

export function SpacePage() {
  const { locale } = useI18n();
  const [data, setData] = useState<SpaceData | null>(null);
  const [bbsName, setBbsName] = useState("");
  const [bbsMessage, setBbsMessage] = useState("");

  const load = useCallback(async () => {
    const res = await apiClient.api.space.$get();
    if (res.ok) {
      setData((await res.json()) as SpaceData);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handlePostBbs(e: FormEvent) {
    e.preventDefault();
    if (!bbsName.trim() || !bbsMessage.trim()) return;
    const res = await apiClient.api.space.bbs.$post({
      json: { name: bbsName, message: bbsMessage },
    });
    if (res.ok) {
      const json = (await res.json()) as { bbs: string[] };
      setBbsMessage("");
      setData((prev) =>
        prev
          ? { ...prev, spaceMap: { ...prev.spaceMap, bbs: json.bbs } }
          : prev,
      );
    }
  }

  if (!data) {
    return <div>{locale.ui.loading}</div>;
  }

  const size = data.spaceMap.size;
  const topSet = new Set(data.topIds);

  return (
    <div className="p-2">
      <h1>
        {locale.ui.layout.spaceMap} (Turn {data.turn})
      </h1>
      <div className="inline-block border border-[#444488] bg-[#0c0c24] p-2">
        {Array.from({ length: size }, (_, y) => (
          <div key={`space-row-${y}`} className="flex">
            {Array.from({ length: size }, (_, x) => {
              const cell = data.spaceMap.grid[x]?.[y] ?? {
                kind: 0,
                value: 0,
              };
              const isOccupied = cell.kind !== 0;
              const isTopOwner = cell.nation ? topSet.has(cell.nation) : false;
              return (
                <div
                  key={`space-${x}-${y}`}
                  title={`(${x},${y}) ${locale.lands.symbol(cell.kind, cell.value)}`}
                  className={`w-7 h-7 text-[11px] flex items-center justify-center border ${
                    isTopOwner
                      ? "border-[#ffcc44] bg-[#222266] text-[#ffee88]"
                      : isOccupied
                        ? "border-[#445588] bg-[#1a2244] text-[#cceeff]"
                        : "border-[#1a1a3a] bg-[#08081a] text-[#445577]"
                  }`}
                >
                  {isOccupied
                    ? locale.lands.symbol(cell.kind, cell.value)
                    : "·"}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {data.islands.length > 0 && (
        <div className="my-3">
          <table>
            <thead>
              <tr>
                <th>{locale.ui.home.colIsland}</th>
                <th>Satellites (5)</th>
                <th>Dissatisfaction</th>
              </tr>
            </thead>
            <tbody>
              {data.islands.map((isl) => (
                <tr key={`sp-isl-${isl.id}`}>
                  <td>
                    {topSet.has(isl.id) ? "★ " : ""}
                    {locale.format.islandName(isl.name)}
                  </td>
                  <td className="font-mono text-xs">
                    {isl.satellites.join(" / ")}
                  </td>
                  <td>{isl.spaceDissatisfaction}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <hr className="my-3" />
      <form onSubmit={handlePostBbs} className="space-x-2 mb-2">
        <input
          type="text"
          placeholder={locale.ui.bbs.nameCol}
          value={bbsName}
          onChange={(e) => setBbsName(e.target.value)}
        />
        <input
          type="text"
          placeholder={locale.ui.bbs.messageCol}
          value={bbsMessage}
          onChange={(e) => setBbsMessage(e.target.value)}
        />
        <button type="submit">{locale.ui.bbs.postButton}</button>
      </form>
      <div>
        {data.spaceMap.bbs.map((line, idx) => (
          <div key={`space-bbs-${idx}`}>{line}</div>
        ))}
      </div>
    </div>
  );
}
