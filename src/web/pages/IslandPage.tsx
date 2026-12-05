import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { IslandHeader } from "../components/IslandHeader";
import { IslandMap } from "../components/IslandMap";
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
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 p-4 text-sm text-rose-200">
          {error}
        </div>
        <Link
          to="/"
          className="inline-block text-sm text-sky-400 hover:underline"
        >
          ← トップへ戻る
        </Link>
      </div>
    );
  }

  if (!data || !settings) {
    return (
      <div className="py-12 text-center text-slate-400">
        島の情報を読み込み中...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-400">
            ターン {data.turn} — 観光モード
          </p>
          <h1 className="text-2xl font-bold text-white">
            {data.island.name}島
          </h1>
        </div>
        <Link
          to="/"
          className="rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-sm text-slate-200 transition"
        >
          ← トップへ戻る
        </Link>
      </div>

      <IslandHeader island={data.island} settings={settings} />

      <IslandMap
        lands={data.island.lands}
        settings={settings}
        turn={data.turn}
      />
    </div>
  );
}
