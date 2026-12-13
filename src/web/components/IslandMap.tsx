import { useMemo, useState } from "react";
import { lands as Lands } from "../../core/lands";
import { useI18n } from "../i18n/I18nContext";
import type {
  CommandDefMap,
  CommandItem,
  LandCell,
  SummarySettings,
} from "../lib/api";
import { formatCellCommands } from "../lib/commandEditor";
import { getLandMeta } from "../lib/landMeta";

export interface MapPointAnchor {
  clientX: number;
  clientY: number;
}

export interface HoveredCellInfo {
  x: number;
  y: number;
  landText: string;
  commandsText: string;
}

interface IslandMapProps {
  lands: LandCell[][];
  settings: SummarySettings;
  turn?: number;
  selectedPoint?: { x: number; y: number };
  selectedPoint2?: { x: number; y: number };
  onSelectPoint?: (x: number, y: number, anchor?: MapPointAnchor) => void;
  onHoverCell?: (info: HoveredCellInfo | null) => void;
  showBottomNavi?: boolean;
  showFloatingNavi?: boolean;
  commands?: CommandItem[];
  commandsMap?: CommandDefMap | null;
  myhomeImage?: string;
  viewerIslandId?: number;
  islandNameMap?: ReadonlyMap<number, string>;
  transparentOwnShips?: boolean;
}

export function IslandMap({
  lands,
  settings,
  turn,
  selectedPoint,
  selectedPoint2,
  onSelectPoint,
  onHoverCell,
  showBottomNavi = true,
  showFloatingNavi = false,
  commands,
  commandsMap,
  myhomeImage,
  viewerIslandId,
  islandNameMap,
  transparentOwnShips = false,
}: IslandMapProps) {
  const { locale } = useI18n();
  const [naviText, setNaviText] = useState("");
  const [floatNavi, setFloatNavi] = useState<{
    text: string;
    cmdText: string;
    x: number;
    y: number;
  } | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const size = settings.islandSize;

  const commandHints = useMemo(() => {
    const map = new Map<string, string>();
    if (!commands || !commandsMap) return map;
    for (let px = 0; px < size; px++) {
      for (let py = 0; py < size; py++) {
        const formatted = formatCellCommands(
          commands,
          commandsMap,
          px,
          py,
          locale,
          viewerIslandId,
        );
        if (formatted) {
          map.set(`${px},${py}`, formatted);
        }
      }
    }
    return map;
  }, [commands, commandsMap, locale, size, viewerIslandId]);

  if (!lands || lands.length !== size) {
    return <div>{locale.ui.map.loading}</div>;
  }

  const xbarSrc =
    size === 16
      ? "/img/xbar15.gif"
      : size === 14
        ? "/img/xbar13.gif"
        : "/img/xbar.gif";

  return (
    <div className="island-map select-none">
      <div className="leading-none">
        {!failedImages[xbarSrc] ? (
          <img
            src={xbarSrc}
            alt={locale.ui.map.xAxisAlt}
            className="block max-w-none"
            onError={() =>
              setFailedImages((prev) =>
                prev[xbarSrc] ? prev : { ...prev, [xbarSrc]: true },
              )
            }
          />
        ) : (
          <div className="inline-flex items-end bg-[#ccffcc] border-b border-[#88aaaa] pl-4">
            {Array.from({ length: size }, (_, x) => (
              <span
                key={`xbar-${x}`}
                className="inline-block w-8 text-center text-[11px] font-mono text-[#004400]"
              >
                {x}
              </span>
            ))}
          </div>
        )}
      </div>
      {Array.from({ length: size }, (_, y) => {
        const spaceSrc = `/img/space${y}.gif`;
        const spaceFailed = failedImages[spaceSrc];
        const isEvenRow = y % 2 === 0;

        const spaceElem = !spaceFailed ? (
          <img
            src={spaceSrc}
            alt={`Y=${y}`}
            className="shrink-0 max-w-none block"
            onError={() =>
              setFailedImages((prev) =>
                prev[spaceSrc] ? prev : { ...prev, [spaceSrc]: true },
              )
            }
          />
        ) : (
          <span className="inline-block shrink-0 w-4 h-8 bg-[#ccffcc] text-[10px] leading-8 text-center font-mono text-[#004400]">
            {y}
          </span>
        );

        return (
          <div
            key={`row-${y}`}
            className="flex items-end whitespace-nowrap leading-none"
          >
            {isEvenRow && spaceElem}
            {Array.from({ length: size }, (_, x) => {
              const cell = lands[x]?.[y] ?? { kind: 0, value: 0 };
              const meta = getLandMeta(cell, settings, locale, turn, {
                myhomeImage,
                viewerIslandId,
                islandNameMap,
              });
              const underCell =
                cell.kind2 === Lands.Town || cell.kind2 === Lands.Farm
                  ? {
                      kind: Lands.Sea,
                      value: 0,
                      kind2: cell.kind2,
                      value2: cell.value2 ?? 0,
                    }
                  : cell.kind2 !== undefined
                    ? { kind: cell.kind2, value: cell.value2 ?? 0 }
                    : null;
              const underMeta =
                transparentOwnShips && meta.isOwnShip && underCell !== null
                  ? getLandMeta(underCell, settings, locale, turn, {
                      myhomeImage,
                      viewerIslandId,
                      islandNameMap,
                    })
                  : null;
              const cmdHint = commandHints.get(`${x},${y}`) ?? "";
              const landText = `(${x}, ${y}) ${meta.alt}`;
              const tooltip = cmdHint ? `${landText} ${cmdHint}` : landText;
              const isSelected =
                selectedPoint !== undefined &&
                selectedPoint.x === x &&
                selectedPoint.y === y;
              const isSelected2 =
                selectedPoint2 !== undefined &&
                selectedPoint2.x === x &&
                selectedPoint2.y === y;
              const imgFailed = failedImages[meta.image];

              return (
                <button
                  key={`cell-${x}-${y}`}
                  type="button"
                  title={tooltip}
                  onClick={(e) =>
                    onSelectPoint?.(x, y, {
                      clientX: e.clientX,
                      clientY: e.clientY,
                    })
                  }
                  onMouseEnter={(e) => {
                    setNaviText(tooltip);
                    onHoverCell?.({
                      x,
                      y,
                      landText,
                      commandsText: cmdHint,
                    });
                    if (showFloatingNavi) {
                      setFloatNavi({
                        text: landText,
                        cmdText: cmdHint,
                        x: e.clientX,
                        y: e.clientY,
                      });
                    }
                  }}
                  onMouseMove={(e) => {
                    if (showFloatingNavi) {
                      setFloatNavi({
                        text: landText,
                        cmdText: cmdHint,
                        x: e.clientX,
                        y: e.clientY,
                      });
                    }
                  }}
                  onMouseLeave={() => {
                    setNaviText("");
                    setFloatNavi(null);
                    onHoverCell?.(null);
                  }}
                  className={`relative p-0 border-0 bg-transparent shrink-0 inline-block w-8 h-8 leading-none ${
                    onSelectPoint ? "cursor-pointer" : "cursor-default"
                  } ${
                    isSelected
                      ? "outline-2 outline-[#ff0000] -outline-offset-2 z-10"
                      : isSelected2
                        ? "outline-2 outline-[#0044ff] -outline-offset-2 z-10"
                        : ""
                  }`}
                >
                  {underMeta && (
                    <span
                      className={`absolute inset-0 inline-flex w-8 h-8 items-center justify-center border text-[10px] font-bold ${underMeta.tileClass}`}
                    >
                      {underMeta.symbol}
                    </span>
                  )}
                  {!imgFailed ? (
                    <img
                      src={meta.image}
                      alt={meta.alt}
                      width={32}
                      height={32}
                      className={`w-8 h-8 block max-w-none ${
                        transparentOwnShips && meta.isOwnShip
                          ? "opacity-55 ring-1 ring-inset ring-cyan-300 relative z-[1]"
                          : ""
                      }`}
                      onError={() =>
                        setFailedImages((prev) =>
                          prev[meta.image]
                            ? prev
                            : { ...prev, [meta.image]: true },
                        )
                      }
                    />
                  ) : (
                    <span
                      className={`inline-flex w-8 h-8 items-center justify-center border text-xs font-bold ${meta.tileClass} ${
                        transparentOwnShips && meta.isOwnShip
                          ? "opacity-60 ring-1 ring-inset ring-cyan-300 relative z-[1]"
                          : ""
                      }`}
                    >
                      {meta.symbol}
                    </span>
                  )}
                  {meta.isFog && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-slate-200/35"
                    />
                  )}
                </button>
              );
            })}
            {!isEvenRow && spaceElem}
          </div>
        );
      })}
      {showBottomNavi && (
        <div id="navi" className="min-h-5 text-sm text-[#333333] mt-1">
          {naviText}
        </div>
      )}
      {showFloatingNavi && floatNavi && (
        <div
          className="fixed z-50 pointer-events-none px-2 py-1 text-xs border border-[var(--border-color)] bg-[var(--panel-bg)] shadow"
          style={{
            left: `${Math.min(floatNavi.x + 14, window.innerWidth - 240)}px`,
            top: `${Math.min(floatNavi.y + 14, window.innerHeight - 60)}px`,
          }}
        >
          <div className="font-bold">{floatNavi.text}</div>
          {floatNavi.cmdText && (
            <div className="text-[#006600]">{floatNavi.cmdText}</div>
          )}
        </div>
      )}
    </div>
  );
}
