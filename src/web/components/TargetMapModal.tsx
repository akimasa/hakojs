import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  type CamouflagedIslandResponse,
  type CommandDefMap,
  type OwnerLoginResponse,
  type SummarySettings,
} from "../lib/api";
import { CommandPopupMenu } from "./CommandPopupMenu";
import { IslandHeader } from "./IslandHeader";
import { IslandMap, type MapPointAnchor } from "./IslandMap";

interface TargetMapModalProps {
  targetIslandId: number;
  ownIsland: OwnerLoginResponse["island"];
  ownTurn: number;
  settings: SummarySettings;
  commandsMap: CommandDefMap;
  onPickPoint: (x: number, y: number) => void;
  onQuickInsertAttack: (cmdId: number, x: number, y: number) => string;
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
  const [remoteData, setRemoteData] =
    useState<CamouflagedIslandResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickedPoint, setPickedPoint] = useState<{
    x: number;
    y: number;
    anchor: MapPointAnchor;
  } | null>(null);
  const [addedNotice, setAddedNotice] = useState<string | null>(null);

  const isOwnIsland = targetIslandId === ownIsland.id;

  useEffect(() => {
    setPickedPoint(null);
    setAddedNotice(null);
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
    targetIslandId,
  ]);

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
        <p className="text-sm mb-2">{locale.ui.loginPage.targetMapHint}</p>
        {addedNotice && (
          <p className="text-sm font-bold text-[#006600] mb-2">{addedNotice}</p>
        )}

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

        {pickedPoint && (
          <CommandPopupMenu
            anchor={pickedPoint.anchor}
            point={{ x: pickedPoint.x, y: pickedPoint.y }}
            mode="target"
            commandsMap={commandsMap}
            onSelectCommand={(cmdId) => {
              const notice = onQuickInsertAttack(
                cmdId,
                pickedPoint.x,
                pickedPoint.y,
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
