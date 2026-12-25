import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { lands as Lands } from "../../core/lands";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  type CamouflagedIslandResponse,
  type CommandDefMap,
  type LogEntryDto,
  type OwnerLoginResponse,
  type SummarySettings,
} from "../lib/api";
import { getUndergroundCellLabel, getUndergroundImage } from "../lib/landMeta";
import { readTransparentOwnShips } from "../lib/myshipPrefs";
import { CommandPopupMenu, type PopupMenuMode } from "./CommandPopupMenu";
import { IslandHeader } from "./IslandHeader";
import { IslandMap, type MapPointAnchor } from "./IslandMap";
import { LogList, renderLogParts } from "./LogList";
import { SubmapGrid } from "./SubmapGrid";

export type TargetTab = "island" | "underground" | "space" | "ocean";

export function resolveTargetMapRecentLogs(params: {
  tab: TargetTab;
  isOwnIsland: boolean;
  ownLogs?: LogEntryDto[];
  remoteLogs?: LogEntryDto[];
  spaceLogs?: LogEntryDto[];
  oceanLogs?: LogEntryDto[];
}): LogEntryDto[] | null {
  if (params.tab === "underground") {
    return null;
  }
  if (params.tab === "space") {
    return params.spaceLogs ?? [];
  }
  if (params.tab === "ocean") {
    return params.oceanLogs ?? [];
  }
  const source = params.isOwnIsland ? params.ownLogs : params.remoteLogs;
  if (!source) return [];
  // Perl hako-js.cgi:1797 (tempRecent(0)): 目標マップの近況は公開ログのみ表示
  return source.filter((entry) => !entry.secret);
}

/**
 * 目標の地図 (島・地下) のデータを取る。
 * Perl hako-main.cgi:150, 240-262 / hako-js.cgi:1580-1581, 1791-1797: 自島を目標にしたときも開くたびに読み直し、
 * 島主向けの地図を出す。開発画面と同じ見え方にするため、自島は開発画面と同じ応答を使う。
 */
export async function fetchTargetMapIsland(
  targetIslandId: number,
  ownPassword: string | null,
) {
  const param = { id: String(targetIslandId) };
  if (ownPassword !== null) {
    const res = await apiClient.api.island[":id"].login.$post({
      param,
      json: { password: ownPassword },
    });
    return res.ok
      ? { own: await res.json() }
      : { error: (await res.json()) as { errCode?: string; err?: string } };
  }
  const res = await apiClient.api.island[":id"].$get({ param });
  return res.ok
    ? { remote: await res.json() }
    : { error: (await res.json()) as { errCode?: string; err?: string } };
}

/** 宇宙・海域の地図を取る。取れないときは、エラーの応答でも通信の失敗でも error を返す */
export async function fetchTargetSubmap(
  tab: "space" | "ocean",
): Promise<
  | { data: unknown; error?: undefined }
  | { data?: undefined; error: { errCode?: string; err?: string } }
> {
  try {
    const res = await apiClient.api[tab].$get();
    if (res.ok) return { data: await res.json() };
    return { error: (await res.json()) as { errCode?: string; err?: string } };
  } catch {
    return { error: {} };
  }
}

export function resolveTargetMapPick(
  x: number,
  y: number,
  current: { x: number; y: number; tx: number; ty: number },
  options: { xy1: boolean; xy2: boolean; isQhako: boolean },
): { x: number; y: number; tx: number; ty: number } {
  const apply1 = options.xy1 || !options.isQhako;
  const apply2 = options.xy2 && options.isQhako;
  return {
    x: apply1 ? x : current.x,
    y: apply1 ? y : current.y,
    tx: apply2 ? x : current.tx,
    ty: apply2 ? y : current.ty,
  };
}

interface SpaceGridResponse {
  spaceMap: {
    size: number;
    grid: Array<
      Array<{
        kind: number;
        value: number;
        value2?: number;
        nation?: number;
        dis?: number;
      }>
    >;
    food?: number;
    pop?: number;
    solarWindTurn?: number;
  };
  solarFlareTurn?: number;
  turn?: number;
  stats?: {
    pop?: number;
    food?: number;
  };
  topIds: number[];
  logs?: LogEntryDto[];
}

interface OceanGridResponse {
  turn?: number;
  oceanMap: {
    size: number;
    grid: Array<Array<{ kind: number; value: number }>>;
  };
  islands: Array<{ id: number; name: string }>;
  logs?: LogEntryDto[];
}

interface TargetMapModalProps {
  targetIslandId: number;
  ownIsland: OwnerLoginResponse["island"];
  ownPassword: string;
  ownLogs?: LogEntryDto[];
  ownTurn: number;
  settings: SummarySettings;
  commandsMap: CommandDefMap;
  initialTab?: TargetTab;
  islandNameMap?: ReadonlyMap<number, string>;
  coord1?: { x: number; y: number };
  coord2?: { tx: number; ty: number };
  lockCoord1?: boolean;
  lockCoord2?: boolean;
  onChangeLockCoord1?: (checked: boolean) => void;
  onChangeLockCoord2?: (checked: boolean) => void;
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
  ownPassword,
  ownLogs,
  ownTurn,
  settings,
  commandsMap,
  initialTab = "island",
  islandNameMap,
  coord1,
  coord2,
  lockCoord1,
  lockCoord2,
  onChangeLockCoord1,
  onChangeLockCoord2,
  onPickPoint,
  onQuickInsertAttack,
  onClose,
}: TargetMapModalProps) {
  const { locale, resolveApiError } = useI18n();
  const isJa = locale.code === "ja";
  const [tab, setTab] = useState<TargetTab>(initialTab);
  const [remoteData, setRemoteData] =
    useState<CamouflagedIslandResponse | null>(null);
  const [ownData, setOwnData] = useState<OwnerLoginResponse | null>(null);
  const [spaceData, setSpaceData] = useState<SpaceGridResponse | null>(null);
  const [oceanData, setOceanData] = useState<OceanGridResponse | null>(null);
  const [submapError, setSubmapError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localXy1, setLocalXy1] = useState(true);
  const [localXy2, setLocalXy2] = useState(false);
  const effectiveXy1 = lockCoord1 ?? localXy1;
  const effectiveXy2 = lockCoord2 ?? localXy2;
  const setXy1 = (checked: boolean) => {
    setLocalXy1(checked);
    onChangeLockCoord1?.(checked);
  };
  const setXy2 = (checked: boolean) => {
    setLocalXy2(checked);
    onChangeLockCoord2?.(checked);
  };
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
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setPickedPoint(null);
    setAddedNotice(null);
    if (tab !== "island" && tab !== "underground") return;

    let cancelled = false;
    setRemoteData(null);
    setOwnData(null);
    setLoading(true);
    setError(null);

    async function loadTarget() {
      try {
        const result = await fetchTargetMapIsland(
          targetIslandId,
          isOwnIsland ? ownPassword : null,
        );
        if (cancelled) return;
        if (result.error) {
          setError(
            resolveApiError(result.error, locale.ui.islandPage.notFound),
          );
        } else if (result.own) {
          setOwnData(result.own);
        } else {
          setRemoteData(result.remote);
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
    ownPassword,
    resolveApiError,
    tab,
    targetIslandId,
  ]);

  useEffect(() => {
    setSubmapError(null);
    if (tab !== "space" && tab !== "ocean") return;
    if (tab === "space" ? spaceData : oceanData) return;

    let cancelled = false;
    void fetchTargetSubmap(tab).then((result) => {
      if (cancelled) return;
      if (result.error) {
        setSubmapError(
          resolveApiError(
            result.error,
            isJa
              ? "マップの読み込みに失敗しました。"
              : "Failed to load the map.",
          ),
        );
      } else if (tab === "space") {
        setSpaceData(result.data as SpaceGridResponse);
      } else {
        setOceanData(result.data as OceanGridResponse);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isJa, oceanData, resolveApiError, spaceData, tab]);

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

  const freshOwnIsland = ownData?.island ?? ownIsland;
  const displayIsland = isOwnIsland ? freshOwnIsland : remoteData?.island;
  const displayTurn = isOwnIsland
    ? (ownData?.turn ?? ownTurn)
    : remoteData?.turn;
  const displayName = displayIsland
    ? locale.format.islandName(displayIsland.name)
    : `#${targetIslandId}`;

  const mergedNameMap = useMemo(() => {
    const map = new Map<number, string>();
    if (islandNameMap) {
      for (const [id, name] of islandNameMap.entries()) {
        map.set(id, name);
      }
    }
    for (const isl of oceanData?.islands ?? []) {
      map.set(isl.id, isl.name);
    }
    return map;
  }, [islandNameMap, oceanData]);

  const undergroundSlots =
    !loading && !error ? displayIsland?.underground : undefined;

  const modalTitle =
    tab === "space"
      ? isJa
        ? "宇宙マップ"
        : "Space Map"
      : tab === "ocean"
        ? isJa
          ? "海域マップ"
          : "Ocean Map"
        : tab === "underground"
          ? isJa
            ? `${displayName}（地下）`
            : `${displayName} (Underground)`
          : locale.ui.loginPage.targetMapTitle(displayName);

  const modalHint =
    tab === "space"
      ? isJa
        ? "入力した命令と地点が開発画面の予定命令と座標に反映されます。太陽風発生中は、全て命令が中止になります。"
        : "Selected commands and coordinates are applied to your plan. All space commands are cancelled while Solar Wind is active."
      : tab === "ocean"
        ? isJa
          ? "入力した命令と地点が開発画面の予定命令と座標に反映されます。"
          : "Selected commands and coordinates are applied to your plan."
        : tab === "underground"
          ? isJa
            ? "入力した命令と地点が開発画面の予定命令と座標１(土管)、座標２(地下座標)に反映されます。"
            : "Selected commands and coordinates are applied to Point 1 (Pipe) and Point 2 (Underground)."
          : locale.ui.loginPage.targetMapHint;

  const ugBaseCost =
    Object.values(commandsMap).find((def) => def.id === 86)?.cost ?? 800;

  const spaceInfo = useMemo(() => {
    if (!spaceData) return null;
    const spaceTurn = spaceData.turn ?? ownTurn;
    const solarWindTurn =
      spaceData.solarFlareTurn ?? spaceData.spaceMap.solarWindTurn ?? 0;
    const isSolarWindActive = solarWindTurn > 0 && solarWindTurn <= spaceTurn;
    let computedPop = 0;
    for (const col of spaceData.spaceMap.grid) {
      for (const cell of col) {
        if (cell.kind === Lands.SpaceCity) {
          computedPop += cell.value;
        }
      }
    }
    const pop = spaceData.stats?.pop ?? spaceData.spaceMap.pop ?? computedPop;
    const food = spaceData.stats?.food ?? spaceData.spaceMap.food ?? 0;
    return {
      turn: spaceTurn,
      solarWindTurn,
      isSolarWindActive,
      pop,
      food,
    };
  }, [ownTurn, spaceData]);

  const recentLogs = useMemo(
    () =>
      resolveTargetMapRecentLogs({
        tab,
        isOwnIsland,
        ownLogs: ownData?.logs ?? ownLogs,
        remoteLogs: remoteData?.logs,
        spaceLogs: spaceData?.logs,
        oceanLogs: oceanData?.logs,
      }),
    [
      isOwnIsland,
      oceanData?.logs,
      ownData?.logs,
      ownLogs,
      remoteData?.logs,
      spaceData?.logs,
      tab,
    ],
  );

  return createPortal(
    <div
      className="target-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
    >
      <div className="target-modal">
        <div className="flex items-center justify-between gap-4 mb-2">
          <div className="big">{modalTitle}</div>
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

        {isQhako && tab !== "underground" && (
          <div className="flex flex-wrap items-center gap-3 text-xs mb-2">
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={effectiveXy1}
                onChange={(e) => setXy1(e.target.checked)}
              />
              <span>
                {locale.ui.loginPage.lockCoord1}
                {coord1 ? ` (${coord1.x}, ${coord1.y})` : ""}
              </span>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={effectiveXy2}
                onChange={(e) => setXy2(e.target.checked)}
              />
              <span>
                {locale.ui.loginPage.lockCoord2}
                {coord2 ? ` (${coord2.tx}, ${coord2.ty})` : ""}
              </span>
            </label>
          </div>
        )}

        <p className="text-sm mb-2">{modalHint}</p>
        {addedNotice && (
          <p className="text-sm font-bold text-[#006600] mb-2">{addedNotice}</p>
        )}

        {tab === "island" && (
          <>
            {loading && <div>{locale.ui.loginPage.targetMapLoading}</div>}
            {error && <p className="err">{error}</p>}

            {!loading && !error && displayIsland && (
              <div className="space-y-2">
                {/* Perl hako-js.cgi:1748-1799: 目標の地図には島の情報 (人口・資金など) を出さない */}
                {!isQhako && (
                  <div className="flex justify-center">
                    <IslandHeader island={displayIsland} settings={settings} />
                  </div>
                )}
                <div className="flex justify-center">
                  <IslandMap
                    lands={displayIsland.lands}
                    settings={settings}
                    turn={displayTurn}
                    viewerIslandId={ownIsland.id}
                    islandNameMap={mergedNameMap}
                    transparentOwnShips={readTransparentOwnShips()}
                    selectedPoint={
                      pickedPoint
                        ? { x: pickedPoint.x, y: pickedPoint.y }
                        : coord1
                          ? { x: coord1.x, y: coord1.y }
                          : undefined
                    }
                    selectedPoint2={
                      effectiveXy2 && isQhako && coord2
                        ? { x: coord2.tx, y: coord2.ty }
                        : undefined
                    }
                    onSelectPoint={(nx, ny, anchor) => {
                      onPickPoint(nx, ny);
                      const resolved = resolveTargetMapPick(
                        nx,
                        ny,
                        {
                          x: coord1?.x ?? pickedPoint?.x ?? nx,
                          y: coord1?.y ?? pickedPoint?.y ?? ny,
                          tx: coord2?.tx ?? pickedPoint?.tx ?? nx,
                          ty: coord2?.ty ?? pickedPoint?.ty ?? ny,
                        },
                        { xy1: effectiveXy1, xy2: effectiveXy2, isQhako },
                      );
                      setPickedPoint({
                        x: resolved.x,
                        y: resolved.y,
                        tx: effectiveXy2 && isQhako ? resolved.tx : coord2?.tx,
                        ty: effectiveXy2 && isQhako ? resolved.ty : coord2?.ty,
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
            <div className="text-xs text-center mb-2">
              {isJa
                ? `地下建設コスト: ${locale.format.money(ugBaseCost)}（地下合成石油工場は ${locale.format.money(ugBaseCost * 3)}）`
                : `Underground build cost: ${locale.format.money(ugBaseCost)} (Underground Oil Plant: ${locale.format.money(ugBaseCost * 3)})`}
            </div>
            {loading && <div>{locale.ui.loginPage.targetMapLoading}</div>}
            {error && <p className="err">{error}</p>}
            {undergroundSlots && undergroundSlots.length > 0 ? (
              <div className="flex flex-wrap justify-center gap-4">
                {undergroundSlots.map((slot, sIdx) => (
                  <div
                    key={`modal-ug-${sIdx}`}
                    className="border border-[#664422] bg-[#332211] p-2 text-xs text-[#eeddcc]"
                  >
                    <div className="mb-1 text-center font-mono">
                      {isJa ? "地下" : "UG"}
                      {slot.no ?? sIdx}{" "}
                      {slot.x < 0 ? "(?, ?)" : `(${slot.x}, ${slot.y})`}
                    </div>
                    {[0, 1, 2].map((ry) => (
                      <div key={`mug-r-${ry}`} className="flex">
                        {[0, 1, 2].map((rx) => {
                          const cell = slot.grid[rx]?.[ry] ?? {
                            kind: 0,
                            value: 0,
                          };
                          const label = getUndergroundCellLabel(
                            cell.kind,
                            cell.value,
                            isJa,
                            settings.unitPop,
                          );
                          const title = `(${rx}, ${ry}) ${label}`;
                          return (
                            <button
                              key={`mug-c-${rx}-${ry}`}
                              type="button"
                              title={title}
                              onClick={(e) => {
                                if (slot.x >= 0) {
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
                                }
                              }}
                              className="relative w-8 h-8 border border-[#664422] bg-[#443322] hover:bg-[#664433] text-[#ffeedd] cursor-pointer overflow-hidden flex items-center justify-center p-0"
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
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ) : !loading && !error ? (
              <p className="text-sm">{locale.ui.noRecords}</p>
            ) : null}
          </div>
        )}

        {submapError && (tab === "space" || tab === "ocean") && (
          <p className="err">{submapError}</p>
        )}

        {tab === "space" && spaceData && (
          <div className="space-y-2">
            {spaceInfo && (
              <div className="flex flex-col items-center gap-1">
                <table className="text-xs">
                  <tbody>
                    <tr>
                      <th>{isJa ? "宇宙歴" : "Space Turn"}</th>
                      <td>
                        {isJa
                          ? `${spaceInfo.turn}ターン`
                          : `Turn ${spaceInfo.turn}`}
                      </td>
                      <th>{isJa ? "太陽風予報" : "Solar Wind"}</th>
                      <td>
                        {spaceInfo.isSolarWindActive ? (
                          <b className="text-[#cc0000]">
                            {isJa ? "発生中" : "Active"}
                          </b>
                        ) : spaceInfo.solarWindTurn > spaceInfo.turn ? (
                          isJa ? (
                            `${spaceInfo.solarWindTurn}ターンから`
                          ) : (
                            `From Turn ${spaceInfo.solarWindTurn}`
                          )
                        ) : (
                          "-"
                        )}
                      </td>
                      <th>{isJa ? "宇宙総人口" : "Space Pop"}</th>
                      <td>{locale.format.popWithUnit(spaceInfo.pop)}</td>
                      <th>{isJa ? "残食料" : "Remaining Food"}</th>
                      <td>
                        {spaceInfo.food <= 0
                          ? "0"
                          : locale.format.food(spaceInfo.food)}
                      </td>
                    </tr>
                  </tbody>
                </table>
                {spaceInfo.isSolarWindActive && (
                  <p className="text-xs font-bold text-[#cc0000]">
                    {isJa
                      ? "※ 太陽風発生中は、全て命令が中止になります。"
                      : "Warning: All space commands are cancelled while Solar Wind is active."}
                  </p>
                )}
              </div>
            )}
            <div className="flex justify-center">
              <SubmapGrid
                variant="space"
                size={spaceData.spaceMap.size}
                grid={spaceData.spaceMap.grid}
                islandNameMap={mergedNameMap}
                ownIslandId={ownIsland.id}
                highlightedIslandId={
                  targetIslandId !== ownIsland.id ? targetIslandId : null
                }
                topOwnerIds={new Set(spaceData.topIds)}
                showBottomNavi={true}
                baseLevelUp={settings.baseLevelUp}
                sBaseLevelUp={settings.sBaseLevelUp}
                onSelectCell={(x, y, _, anchor) => {
                  onPickPoint(x, y);
                  const resolved = resolveTargetMapPick(
                    x,
                    y,
                    {
                      x: coord1?.x ?? pickedPoint?.x ?? x,
                      y: coord1?.y ?? pickedPoint?.y ?? y,
                      tx: coord2?.tx ?? pickedPoint?.tx ?? x,
                      ty: coord2?.ty ?? pickedPoint?.ty ?? y,
                    },
                    { xy1: effectiveXy1, xy2: effectiveXy2, isQhako },
                  );
                  setPickedPoint({
                    x: resolved.x,
                    y: resolved.y,
                    tx: effectiveXy2 && isQhako ? resolved.tx : coord2?.tx,
                    ty: effectiveXy2 && isQhako ? resolved.ty : coord2?.ty,
                    mode: "space",
                    anchor,
                  });
                }}
              />
            </div>
          </div>
        )}

        {tab === "ocean" && oceanData && (
          <div className="flex justify-center">
            <SubmapGrid
              variant="ocean"
              size={oceanData.oceanMap.size}
              turn={oceanData.turn ?? ownTurn}
              grid={oceanData.oceanMap.grid}
              islandNameMap={mergedNameMap}
              showBottomNavi={true}
              onSelectCell={(x, y, _, anchor) => {
                onPickPoint(x, y);
                const resolved = resolveTargetMapPick(
                  x,
                  y,
                  {
                    x: coord1?.x ?? pickedPoint?.x ?? x,
                    y: coord1?.y ?? pickedPoint?.y ?? y,
                    tx: coord2?.tx ?? pickedPoint?.tx ?? x,
                    ty: coord2?.ty ?? pickedPoint?.ty ?? y,
                  },
                  { xy1: effectiveXy1, xy2: effectiveXy2, isQhako },
                );
                setPickedPoint({
                  x: resolved.x,
                  y: resolved.y,
                  tx: effectiveXy2 && isQhako ? resolved.tx : coord2?.tx,
                  ty: effectiveXy2 && isQhako ? resolved.ty : coord2?.ty,
                  mode: "ocean",
                  anchor,
                });
              }}
            />
          </div>
        )}

        {recentLogs !== null &&
          ((tab === "island" && !loading && !error && displayIsland) ||
            (tab === "space" && spaceData) ||
            (tab === "ocean" && oceanData)) && (
            <div className="mt-3 pt-2 border-t border-[var(--border-color)]">
              <div className="big mb-1">
                {tab === "space"
                  ? isJa
                    ? "宇宙の近況"
                    : "Recent Space Logs"
                  : tab === "ocean"
                    ? isJa
                      ? "海域の近況"
                      : "Recent Ocean Logs"
                    : renderLogParts(
                        locale.ui.islandPage.recentLogsTitle(displayName),
                      )}
              </div>
              <LogList logs={recentLogs} />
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
