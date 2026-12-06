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
  const [customBg, setCustomBg] = useState<string>("");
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
        const [loadedSettings, islandRes, namesRes, profilesRes] =
          await Promise.all([
            ensureSettings(),
            useAuthVisit
              ? apiClient.api.island[":id"].visit.$post({
                  param: { id: id ?? "" },
                  json: { viewerIslandId: storedViewerId, password: storedPw },
                })
              : apiClient.api.island[":id"].$get({ param: { id: id ?? "" } }),
            apiClient.api.islands.names.$get(),
            fetch("/api/profiles"),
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
        let nextCustomBg = "";
        if (profilesRes.ok) {
          const profilesData = (await profilesRes.json()) as {
            profiles?: Array<{
              islandId: number;
              customBg?: string;
              hideProfile?: boolean;
            }>;
          };
          const matched = (profilesData.profiles ?? []).find(
            (p) => String(p.islandId) === String(id) && !p.hideProfile,
          );
          nextCustomBg = matched?.customBg ?? "";
        }
        if (!cancelled) {
          setSettings(loadedSettings);
          setData(islandData);
          setIslandNames(namesData);
          setCustomBg(nextCustomBg);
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
    <div
      style={
        customBg
          ? {
              backgroundImage: `url(${customBg})`,
              backgroundSize: "cover",
              backgroundPosition: "center",
              padding: "8px",
            }
          : undefined
      }
    >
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
          showFloatingNavi={true}
        />
      </div>

      {(() => {
        const counts = new Map<string, number>();
        for (const col of data.island.lands) {
          for (const cell of col) {
            const label = locale.lands.name(cell.kind, cell.value);
            counts.set(label, (counts.get(label) ?? 0) + 1);
          }
        }
        const entries = Array.from(counts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 12);
        return (
          <div className="my-2 flex flex-wrap justify-center gap-1.5 text-xs">
            {entries.map(([label, cnt]) => (
              <span
                key={`occ-${label}`}
                className="px-1.5 py-0.5 border border-[var(--border-color)] bg-[var(--panel-bg)]"
              >
                {label}: <b>{cnt}</b>
              </span>
            ))}
          </div>
        );
      })()}

      {data.island.underground && data.island.underground.length > 0 && (
        <div className="my-3 flex flex-wrap justify-center gap-4">
          {data.island.underground.map((slot, sIdx) => (
            <div
              key={`ug-slot-${sIdx}`}
              className="border border-[#664422] bg-[#332211] p-2 text-xs text-[#eeddcc]"
            >
              <div className="mb-1 text-center">
                {slot.x < 0 ? "(?, ?)" : `(${slot.x}, ${slot.y})`}
              </div>
              {slot.grid.map((row, rx) => (
                <div key={`ug-r-${rx}`} className="flex">
                  {row.map((cell, ry) => (
                    <div
                      key={`ug-c-${rx}-${ry}`}
                      className="w-7 h-7 border border-[#553311] flex items-center justify-center"
                    >
                      {cell.kind === 0
                        ? "·"
                        : cell.kind === 1
                          ? "出"
                          : (locale.ui.loginPage.ugFacilityNames[
                              cell.kind - 4
                            ]?.slice(0, 2) ?? `F${cell.kind}`)}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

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
