import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { IslandHeader } from "../components/IslandHeader";
import { IslandMap } from "../components/IslandMap";
import { LocalBbs } from "../components/LocalBbs";
import { LogList, renderLogParts } from "../components/LogList";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  type CamouflagedIslandResponse,
  ensureSettings,
  type SummarySettings,
} from "../lib/api";

export function IslandPage() {
  const { id } = useParams<{ id: string }>();
  const { locale, resolveApiError } = useI18n();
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
          const errJson = (await islandRes.json()) as {
            errCode?: string;
            err?: string;
          };
          if (!cancelled) {
            setError(resolveApiError(errJson, locale.ui.islandPage.notFound));
          }
          return;
        }
        const islandData = await islandRes.json();
        if (!cancelled) {
          setSettings(loadedSettings);
          setData(islandData);
        }
      } catch {
        if (!cancelled) setError(locale.ui.islandPage.loadFailed);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    id,
    locale.ui.islandPage.loadFailed,
    locale.ui.islandPage.notFound,
    resolveApiError,
  ]);

  if (error) {
    return <p className="err big">{error}</p>;
  }

  if (!data || !settings) {
    return <div>{locale.ui.loading}</div>;
  }

  const formattedIslandName = locale.format.islandName(data.island.name);

  return (
    <div>
      <div className="big center mb-2">
        {renderLogParts(locale.ui.islandPage.welcomeTitle(formattedIslandName))}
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
        {renderLogParts(
          locale.ui.islandPage.recentLogsTitle(formattedIslandName),
        )}
      </div>
      <LogList logs={data.logs} />
    </div>
  );
}
