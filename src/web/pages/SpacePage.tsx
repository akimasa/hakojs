import { type FormEvent, useCallback, useEffect, useState } from "react";
import { SubmapGrid } from "../components/SubmapGrid";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

interface SpaceData {
  spaceMap: {
    size: number;
    grid: Array<Array<{ kind: number; value: number; nation?: number }>>;
    bbs: string[];
  };
  solarFlareTurn?: number;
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
  const islandNameMap = new Map(data.islands.map((i) => [i.id, i.name]));

  return (
    <div className="p-2">
      <h1>
        {locale.ui.layout.spaceMap} (Turn {data.turn})
      </h1>
      {typeof data.solarFlareTurn === "number" && data.solarFlareTurn > 0 && (
        <div className="mb-2 text-xs">
          <strong>
            {locale.code === "ja" ? "太陽風予報" : "Solar Wind Forecast"}:
          </strong>{" "}
          {data.solarFlareTurn <= data.turn
            ? locale.code === "ja"
              ? "太陽風発生中（宇宙施設・衛星に注意）"
              : "Solar Wind Active"
            : locale.code === "ja"
              ? `あと ${data.solarFlareTurn - data.turn} ターン (Turn ${data.solarFlareTurn})`
              : `In ${data.solarFlareTurn - data.turn} turns (Turn ${data.solarFlareTurn})`}
        </div>
      )}
      <SubmapGrid
        variant="space"
        size={size}
        grid={data.spaceMap.grid}
        islandNameMap={islandNameMap}
        topOwnerIds={topSet}
      />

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
