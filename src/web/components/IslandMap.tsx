import { useMemo, useState } from "react";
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
  onSelectPoint?: (x: number, y: number, anchor?: MapPointAnchor) => void;
  onHoverCell?: (info: HoveredCellInfo | null) => void;
  showBottomNavi?: boolean;
  commands?: CommandItem[];
  commandsMap?: CommandDefMap | null;
}

export function IslandMap({
  lands,
  settings,
  turn,
  selectedPoint,
  onSelectPoint,
  onHoverCell,
  showBottomNavi = true,
  commands,
  commandsMap,
}: IslandMapProps) {
  const { locale } = useI18n();
  const [naviText, setNaviText] = useState("");
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const size = settings.islandSize;

  // 開発画面：座標付きコマンド(kind < 20)をマップへ表示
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
        );
        if (formatted) {
          map.set(`${px},${py}`, formatted);
        }
      }
    }
    return map;
  }, [commands, commandsMap, locale, size]);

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
      {/* 座標(上)を出力 */}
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
            {/* 偶数行目なら番号を出力 */}
            {isEvenRow && spaceElem}
            {Array.from({ length: size }, (_, x) => {
              const cell = lands[x]?.[y] ?? { kind: 0, value: 0 };
              const meta = getLandMeta(cell, settings, locale, turn);
              const cmdHint = commandHints.get(`${x},${y}`) ?? "";
              const landText = `(${x}, ${y}) ${meta.alt}`;
              const tooltip = cmdHint ? `${landText} ${cmdHint}` : landText;
              const isSelected =
                selectedPoint !== undefined &&
                selectedPoint.x === x &&
                selectedPoint.y === y;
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
                  onMouseEnter={() => {
                    setNaviText(tooltip);
                    onHoverCell?.({
                      x,
                      y,
                      landText,
                      commandsText: cmdHint,
                    });
                  }}
                  onMouseLeave={() => {
                    setNaviText("");
                    onHoverCell?.(null);
                  }}
                  className={`p-0 border-0 bg-transparent shrink-0 inline-block w-8 h-8 leading-none ${
                    onSelectPoint ? "cursor-pointer" : "cursor-default"
                  } ${isSelected ? "outline-2 outline-[#ff0000] -outline-offset-2 relative z-10" : ""}`}
                >
                  {!imgFailed ? (
                    <img
                      src={meta.image}
                      alt={meta.alt}
                      width={32}
                      height={32}
                      className="w-8 h-8 block max-w-none"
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
                      className={`inline-flex w-8 h-8 items-center justify-center border text-xs font-bold ${meta.tileClass}`}
                    >
                      {meta.symbol}
                    </span>
                  )}
                </button>
              );
            })}
            {/* 奇数行目なら番号を出力 */}
            {!isEvenRow && spaceElem}
          </div>
        );
      })}
      {showBottomNavi && (
        <div id="navi" className="min-h-5 text-sm text-[#333333] mt-1">
          {naviText}
        </div>
      )}
    </div>
  );
}
