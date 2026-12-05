import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { IslandHeader } from "../components/IslandHeader";
import { IslandMap } from "../components/IslandMap";
import { LocalBbs } from "../components/LocalBbs";
import { LogList } from "../components/LogList";
import {
  apiClient,
  type CamouflagedIslandResponse,
  ensureSettings,
  type SummarySettings,
} from "../lib/api";

export function IslandPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<CamouflagedIslandResponse | null>(null);
  const [settings, setSettings] = useState<SummarySettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;

    async function load() {
      try {
        const [loadedSettings, islandRes] = await Promise.all([
          ensureSettings(),
          apiClient.api.island[":id"].$get({ param: { id: id ?? "" } }),
        ]);
        if (!islandRes.ok) {
          const errJson = (await islandRes.json()) as { err?: string };
          if (!cancelled) setError(errJson.err ?? "島が見つかりませんでした。");
          return;
        }
        const islandData = await islandRes.json();
        if (!cancelled) {
          setSettings(loadedSettings);
          setData(islandData);
        }
      } catch {
        if (!cancelled) setError("島のデータの読み込みに失敗しました。");
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (error) {
    return <p className="err big">{error}</p>;
  }

  if (!data || !settings) {
    return <div>読み込み中...</div>;
  }

  return (
    <div>
      <div className="big center mb-2">
        <span className="name">「{data.island.name}島」</span>へようこそ！！
      </div>
      <div className="mb-2 flex justify-center">
        <IslandHeader island={data.island} settings={settings} />
      </div>
      <div className="flex justify-center">
        <IslandMap
          lands={data.island.lands}
          settings={settings}
          turn={data.turn}
        />
      </div>

      <LocalBbs
        islandId={data.island.id}
        islandName={data.island.name}
        bbs={data.island.bbs}
        settings={settings}
        mode="tourist"
        onUpdateBbs={(nextBbs) =>
          setData((prev) =>
            prev ? { ...prev, island: { ...prev.island, bbs: nextBbs } } : prev,
          )
        }
      />

      <hr />
      <div className="big">
        <span className="name">{data.island.name}島</span>の近況
      </div>
      <LogList logs={data.logs} />
    </div>
  );
}
