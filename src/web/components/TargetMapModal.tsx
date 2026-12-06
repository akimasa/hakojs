import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { lands as Lands } from "../../core/lands";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  type CamouflagedIslandResponse,
  type CommandDefMap,
  type OwnerLoginResponse,
  type SummarySettings,
} from "../lib/api";
import { CommandPopupMenu, type PopupMenuMode } from "./CommandPopupMenu";
import { IslandHeader } from "./IslandHeader";
import { IslandMap, type MapPointAnchor } from "./IslandMap";

type TargetTab = "island" | "underground" | "space" | "ocean";

interface SpaceGridResponse {
  spaceMap: {
    size: number;
    grid: Array<Array<{ kind: number; value: number; nation?: number }>>;
  };
  topIds: number[];
}

interface OceanGridResponse {
  oceanMap: {
    size: number;
    grid: Array<Array<{ kind: number; value: number }>>;
  };
  islands: Array<{ id: number; name: string }>;
}

interface TargetMapModalProps {
  targetIslandId: number;
  ownIsland: OwnerLoginResponse["island"];
  ownTurn: number;
  settings: SummarySettings;
  commandsMap: CommandDefMap;
  onPickPoint: (x: number, y: number, tx?: number, ty?: number) => void;
  onQuickInsertAttack: (
    cmdId: number,
    x: number,
    y: number,
    overrideArg?: number,
    tx?: number,
    ty?: number,
  ) => string;
  onClose: () => void;
}

export function TargetMapModal({
  targetIslandId,
  ownIsland,
  ownTurn,
  settings,
  commandsMap,
  onPickPoint,
  onQuickInsertAttack,
  onClose,
}: TargetMapModalProps) {
  const { locale, resolveApiError } = useI18n();
  const [tab, setTab] = useState<TargetTab>("island");
  const [remoteData, setRemoteData] =
    useState<CamouflagedIslandResponse | null>(null);
  const [spaceData, setSpaceData] = useState<SpaceGridResponse | null>(null);
  const [oceanData, setOceanData] = useState<OceanGridResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickedPoint, setPickedPoint] = useState<{
    x: number;
    y: number;
    tx?: number;
    ty?: number;
    mode: PopupMenuMode;
    anchor: MapPointAnchor;
  } | null>(null);
  const [addedNotice, setAddedNotice] = useState<string | null>(null);

  const isOwnIsland = targetIslandId === ownIsland.id;
  const isQhako = settings.ruleset === "qhako";

  useEffect(() => {
    setPickedPoint(null);
    setAddedNotice(null);
    if (tab !== "island") return;
    if (isOwnIsland) {
      setRemoteData(null);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    async function loadTarget() {
      try {
        const res = await apiClient.api.island[":id"].$get({
          param: { id: String(targetIslandId) },
        });
        if (!res.ok) {
          const errJson = (await res.json()) as {
            errCode?: string;
            err?: string;
          };
          if (!cancelled) {
            setError(resolveApiError(errJson, locale.ui.islandPage.notFound));
          }
          return;
        }
        const payload = await res.json();
        if (!cancelled) {
          setRemoteData(payload);
        }
      } catch {
        if (!cancelled) {
          setError(locale.ui.islandPage.loadFailed);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadTarget();
    return () => {
      cancelled = true;
    };
  }, [
    isOwnIsland,
    locale.ui.islandPage.loadFailed,
    locale.ui.islandPage.notFound,
    resolveApiError,
    tab,
    targetIslandId,
  ]);

  useEffect(() => {
    if (tab === "space" && !spaceData) {
      void apiClient.api.space.$get().then(async (res) => {
        if (res.ok) setSpaceData((await res.json()) as SpaceGridResponse);
      });
    }
    if (tab === "ocean" && !oceanData) {
      void apiClient.api.ocean.$get().then(async (res) => {
        if (res.ok) setOceanData((await res.json()) as OceanGridResponse);
      });
    }
  }, [oceanData, spaceData, tab]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !pickedPoint) {
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, pickedPoint]);

  const handleClosePopup = useCallback(() => {
    setPickedPoint(null);
  }, []);

  const displayIsland = isOwnIsland ? ownIsland : remoteData?.island;
  const displayTurn = isOwnIsland ? ownTurn : remoteData?.turn;
  const displayName = displayIsland
    ? locale.format.islandName(displayIsland.name)
    : `#${targetIslandId}`;

  const oceanNameMap = new Map(
    (oceanData?.islands ?? []).map((i) => [i.id, i.name]),
  );

  return createPortal(
    <div
      className="target-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={locale.ui.loginPage.targetMapTitle(displayName)}
    >
      <div className="target-modal">
        <div className="flex items-center justify-between gap-4 mb-2">
          <div className="big">
            {locale.ui.loginPage.targetMapTitle(displayName)}
          </div>
          <button type="button" className="classic-btn" onClick={onClose}>
            {locale.ui.loginPage.targetMapClose}
          </button>
        </div>

        {isQhako && (
          <div className="flex gap-2 mb-2">
            {(
              [
                ["island", locale.ui.loginPage.targetModeIsland],
                ["underground", locale.ui.loginPage.targetModeUnderground],
                ["space", locale.ui.loginPage.targetModeSpace],
                ["ocean", locale.ui.loginPage.targetModeOcean],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className="classic-btn"
                style={
                  tab === key
                    ? { fontWeight: "bold", textDecoration: "underline" }
                    : undefined
                }
                onClick={() => {
                  setTab(key);
                  setPickedPoint(null);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <p className="text-sm mb-2">{locale.ui.loginPage.targetMapHint}</p>
        {addedNotice && (
          <p className="text-sm font-bold text-[#006600] mb-2">{addedNotice}</p>
        )}

        {tab === "island" && (
          <>
            {loading && <div>{locale.ui.loginPage.targetMapLoading}</div>}
            {error && <p className="err">{error}</p>}

            {!loading && !error && displayIsland && (
              <div className="space-y-2">
                <div className="flex justify-center">
                  <IslandHeader island={displayIsland} settings={settings} />
                </div>
                <div className="flex justify-center">
                  <IslandMap
                    lands={displayIsland.lands}
                    settings={settings}
                    turn={displayTurn}
                    selectedPoint={
                      pickedPoint
                        ? { x: pickedPoint.x, y: pickedPoint.y }
                        : undefined
                    }
                    onSelectPoint={(nx, ny, anchor) => {
                      onPickPoint(nx, ny);
                      setPickedPoint({
                        x: nx,
                        y: ny,
                        mode: "target",
                        anchor: anchor ?? {
                          clientX: window.innerWidth / 2,
                          clientY: window.innerHeight / 2,
                        },
                      });
                    }}
                  />
                </div>
              </div>
            )}
          </>
        )}

        {tab === "underground" && (
          <div className="my-2">
            {ownIsland.underground && ownIsland.underground.length > 0 ? (
              <div className="flex flex-wrap justify-center gap-4">
                {ownIsland.underground.map((slot, sIdx) => (
                  <div
                    key={`modal-ug-${sIdx}`}
                    className="border border-[#664422] bg-[#332211] p-2 text-xs text-[#eeddcc]"
                  >
                    <div className="mb-1 text-center font-mono">
                      ({slot.x}, {slot.y})
                    </div>
                    {slot.grid.map((row, rx) => (
                      <div key={`mug-r-${rx}`} className="flex">
                        {row.map((cell, ry) => (
                          <button
                            key={`mug-c-${rx}-${ry}`}
                            type="button"
                            onClick={(e) => {
                              onPickPoint(slot.x, slot.y, rx, ry);
                              setPickedPoint({
                                x: slot.x,
                                y: slot.y,
                                tx: rx,
                                ty: ry,
                                mode: "underground",
                                anchor: {
                                  clientX: e.clientX,
                                  clientY: e.clientY,
                                },
                              });
                            }}
                            className="w-8 h-8 border border-[#664422] bg-[#443322] hover:bg-[#664433] text-[#ffeedd] cursor-pointer"
                          >
                            {cell.kind === 0
                              ? "·"
                              : cell.kind === 1
                                ? "出"
                                : `F${cell.kind}`}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm">{locale.ui.noRecords}</p>
            )}
          </div>
        )}

        {tab === "space" && spaceData && (
          <div className="flex justify-center">
            <div className="inline-block border border-[#444488] bg-[#0c0c24] p-2">
              {Array.from({ length: spaceData.spaceMap.size }, (_, y) => (
                <div key={`tm-sp-r-${y}`} className="flex">
                  {Array.from({ length: spaceData.spaceMap.size }, (_, x) => {
                    const cell = spaceData.spaceMap.grid[x]?.[y] ?? {
                      kind: 0,
                      value: 0,
                    };
                    const occupied = cell.kind !== 0;
                    return (
                      <button
                        key={`tm-sp-${x}-${y}`}
                        type="button"
                        title={`(${x},${y}) ${locale.lands.symbol(cell.kind, cell.value)}`}
                        onClick={(e) => {
                          onPickPoint(x, y);
                          setPickedPoint({
                            x,
                            y,
                            mode: "space",
                            anchor: {
                              clientX: e.clientX,
                              clientY: e.clientY,
                            },
                          });
                        }}
                        className={`w-7 h-7 text-[11px] border cursor-pointer ${
                          occupied
                            ? "border-[#445588] bg-[#1a2244] text-[#cceeff]"
                            : "border-[#1a1a3a] bg-[#08081a] text-[#445577]"
                        }`}
                      >
                        {occupied
                          ? locale.lands.symbol(cell.kind, cell.value)
                          : "·"}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "ocean" && oceanData && (
          <div className="flex justify-center">
            <div className="inline-block border border-[#4488aa] bg-[#226699] p-2">
              {Array.from({ length: oceanData.oceanMap.size }, (_, y) => (
                <div key={`tm-oc-r-${y}`} className="flex">
                  {Array.from({ length: oceanData.oceanMap.size }, (_, x) => {
                    const cell = oceanData.oceanMap.grid[x]?.[y] ?? {
                      kind: 0,
                      value: 0,
                    };
                    const isPlayer = cell.kind === Lands.OceanPlayer;
                    const isMonster = cell.kind === Lands.OceanMonster;
                    const label = isPlayer
                      ? (oceanNameMap.get(cell.value) ?? `#${cell.value}`)
                      : isMonster
                        ? `K(${cell.value})`
                        : "~";
                    return (
                      <button
                        key={`tm-oc-${x}-${y}`}
                        type="button"
                        title={`(${x},${y}) ${label}`}
                        onClick={(e) => {
                          onPickPoint(x, y);
                          setPickedPoint({
                            x,
                            y,
                            mode: "ocean",
                            anchor: {
                              clientX: e.clientX,
                              clientY: e.clientY,
                            },
                          });
                        }}
                        className={`w-8 h-8 text-xs border border-[#3377aa] cursor-pointer ${
                          isPlayer
                            ? "bg-[#55bb55] text-white font-bold"
                            : isMonster
                              ? "bg-[#cc3333] text-white font-bold"
                              : "bg-[#3388bb] text-[#cceeff]"
                        }`}
                      >
                        {isPlayer ? label.slice(0, 2) : label}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}

        {pickedPoint && (
          <CommandPopupMenu
            anchor={pickedPoint.anchor}
            point={{ x: pickedPoint.x, y: pickedPoint.y }}
            point2={
              pickedPoint.tx !== undefined && pickedPoint.ty !== undefined
                ? { tx: pickedPoint.tx, ty: pickedPoint.ty }
                : undefined
            }
            mode={pickedPoint.mode}
            ruleset={settings.ruleset}
            commandsMap={commandsMap}
            onSelectCommand={(cmdId, overrideArg) => {
              const notice = onQuickInsertAttack(
                cmdId,
                pickedPoint.x,
                pickedPoint.y,
                overrideArg,
                pickedPoint.tx,
                pickedPoint.ty,
              );
              setAddedNotice(notice);
              setPickedPoint(null);
            }}
            onClose={handleClosePopup}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}
