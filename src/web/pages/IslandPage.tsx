import { type FormEvent, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { IslandHeader } from "../components/IslandHeader";
import { IslandMap } from "../components/IslandMap";
import { LocalBbs } from "../components/LocalBbs";
import { LogList, renderLogParts } from "../components/LogList";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  type CamouflagedIslandResponse,
  ensureSettings,
  type IslandNameItem,
  type SummarySettings,
} from "../lib/api";

export function IslandPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { locale, resolveApiError } = useI18n();
  const [data, setData] = useState<CamouflagedIslandResponse | null>(null);
  const [settings, setSettings] = useState<SummarySettings | null>(null);
  const [islandNames, setIslandNames] = useState<IslandNameItem[]>([]);
  const [jumpTargetId, setJumpTargetId] = useState<string>(id ?? "");
  const [authVisit, setAuthVisit] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setError(null);
    setJumpTargetId(id);

    async function load() {
      try {
        const storedViewerId = Number.parseInt(
          localStorage.getItem("islandid") ?? "",
          10,
        );
        const storedPw = localStorage.getItem("password") ?? "";
        const useAuthVisit =
          authVisit && !Number.isNaN(storedViewerId) && storedPw.length > 0;
        const [loadedSettings, islandRes, namesRes] = await Promise.all([
          ensureSettings(),
          useAuthVisit
            ? apiClient.api.island[":id"].visit.$post({
                param: { id: id ?? "" },
                json: { viewerIslandId: storedViewerId, password: storedPw },
              })
            : apiClient.api.island[":id"].$get({ param: { id: id ?? "" } }),
          apiClient.api.islands.names.$get(),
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
        const namesData = namesRes.ok
          ? ((await namesRes.json()) as IslandNameItem[])
          : [];
        if (!cancelled) {
          setSettings(loadedSettings);
          setData(islandData);
          setIslandNames(namesData);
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
    authVisit,
    id,
    locale.ui.islandPage.loadFailed,
    locale.ui.islandPage.notFound,
    resolveApiError,
  ]);

  function handleJumpSubmit(e: FormEvent) {
    e.preventDefault();
    if (jumpTargetId && jumpTargetId !== id) {
      navigate(`/island/${jumpTargetId}`);
    }
  }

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
      {islandNames.length > 0 && (
        <form onSubmit={handleJumpSubmit} className="center mb-2">
          <label>
            {locale.ui.islandPage.jumpToIslandLabel}
            <select
              value={jumpTargetId}
              onChange={(e) => setJumpTargetId(e.target.value)}
            >
              {islandNames.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {locale.format.islandName(item.name)}
                </option>
              ))}
            </select>
          </label>{" "}
          <button type="submit" disabled={!jumpTargetId || jumpTargetId === id}>
            {locale.ui.islandPage.jumpToIslandButton}
          </button>{" "}
          <label className="ml-2 text-sm">
            <input
              type="checkbox"
              checked={authVisit}
              onChange={(e) => setAuthVisit(e.target.checked)}
            />{" "}
            {locale.ui.islandPage.authVisitToggle}
          </label>
        </form>
      )}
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
