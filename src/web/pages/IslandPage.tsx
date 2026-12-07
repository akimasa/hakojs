import { type FormEvent, useEffect, useMemo, useState } from "react";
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
import { getUndergroundCellLabel, getUndergroundImage } from "../lib/landMeta";

export function IslandPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { locale, resolveApiError } = useI18n();
  const [data, setData] = useState<CamouflagedIslandResponse | null>(null);
  const [settings, setSettings] = useState<SummarySettings | null>(null);
  const [islandNames, setIslandNames] = useState<IslandNameItem[]>([]);
  const [jumpTargetId, setJumpTargetId] = useState<string>(id ?? "");
  const [authVisit, setAuthVisit] = useState(false);
  const [transparentOwnShips, setTransparentOwnShips] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const islandNameMap = useMemo(
    () => new Map(islandNames.map((item) => [item.id, item.name])),
    [islandNames],
  );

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

  const isJa = locale.code === "ja";
  const formattedIslandName = locale.format.islandName(data.island.name);
  const profile =
    data.island.profile && !data.island.profile.hideProfile
      ? data.island.profile
      : null;
  const customBg =
    profile?.customBg && (profile.useBgImage ?? true) ? profile.customBg : "";
  const customCss = profile?.customCss ?? "";
  const myhomeImage = profile?.myhomeImage ?? "";
  const storedViewerId = Number.parseInt(
    localStorage.getItem("islandid") ?? "",
    10,
  );
  const storedViewerPw = localStorage.getItem("password") ?? "";
  const activeViewerId =
    authVisit && !Number.isNaN(storedViewerId) && storedViewerId > 0
      ? storedViewerId
      : undefined;
  const pet = data.island.petMonster;

  return (
    <div
      className="island-custom-scope"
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
      {customCss && <style>{customCss}</style>}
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
          {authVisit && (
            <label className="ml-2 text-sm">
              <input
                type="checkbox"
                checked={transparentOwnShips}
                onChange={(e) => setTransparentOwnShips(e.target.checked)}
              />{" "}
              {isJa ? "自島船透過" : "Transparent Own Ships"}
            </label>
          )}
          {data.island.fogActive && (
            <span className="ml-2 px-1.5 py-0.5 text-xs bg-slate-200 text-slate-800 border border-slate-400">
              {isJa ? "濃霧発生中" : "Fog Active"}
            </span>
          )}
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
          myhomeImage={myhomeImage || undefined}
          viewerIslandId={activeViewerId}
          islandNameMap={islandNameMap}
          transparentOwnShips={authVisit && transparentOwnShips}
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
                {isJa ? `地下${sIdx}` : `UG${sIdx}`}{" "}
                {slot.x < 0 ? "(?, ?)" : `(${slot.x}, ${slot.y})`}
              </div>
              {[0, 1, 2].map((ry) => (
                <div key={`ug-r-${ry}`} className="flex">
                  {[0, 1, 2].map((rx) => {
                    const cell = slot.grid[rx]?.[ry] ?? { kind: 0, value: 0 };
                    const label = getUndergroundCellLabel(
                      cell.kind,
                      cell.value,
                      isJa,
                      settings.unitPop,
                    );
                    const title = `(${rx}, ${ry}) ${label}`;
                    return (
                      <div
                        key={`ug-c-${rx}-${ry}`}
                        title={title}
                        className="relative w-8 h-8 border border-[#553311] flex items-center justify-center overflow-hidden"
                      >
                        <img
                          src={getUndergroundImage(cell.kind)}
                          alt={title}
                          width={32}
                          height={32}
                          className="absolute inset-0 w-8 h-8 block"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                        />
                        <span className="relative z-[1] text-[10px] drop-shadow">
                          {cell.kind === 4 && cell.value > 0
                            ? `${cell.value}`
                            : ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {pet && (
        <div className="my-3 flex justify-center">
          <div className="border border-[#88aaaa] bg-[#f6fff6] px-3 py-2 text-xs min-w-[280px]">
            <div className="font-bold text-sm mb-1 flex items-center justify-between">
              <span>
                {isJa ? "育成怪獣" : "Pet Monster"}: {pet.name} (Stage{" "}
                {pet.stage})
              </span>
              {pet.away && (
                <span className="px-1 bg-amber-100 text-amber-800 border border-amber-400">
                  {isJa ? "遠征中" : "Away"}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3">
              {pet.imageUrl && (
                <img
                  src={pet.imageUrl}
                  alt={pet.name}
                  className="w-10 h-10 border border-[#88aaaa]"
                />
              )}
              <div className="grid grid-cols-3 gap-x-3 gap-y-0.5">
                <div>
                  HP: <b>{pet.hp}</b>/{pet.maxHp}
                </div>
                <div>
                  ATK: <b>{pet.atk}</b>
                </div>
                <div>
                  DEF: <b>{pet.def}</b>
                </div>
                <div>
                  SPD: <b>{pet.spd}</b>
                </div>
                <div>
                  EXP: <b>{pet.exp}</b>
                </div>
                <div>
                  {isJa ? "勝利" : "Wins"}: <b>{pet.wins}</b>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <LocalBbs
        islandId={data.island.id}
        islandName={data.island.name}
        bbs={data.island.bbs}
        settings={settings}
        mode="tourist"
        viewerIslandId={activeViewerId}
        viewerPassword={authVisit ? storedViewerPw : undefined}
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
