import { useState } from "react";
import { lands as Lands } from "../../core/lands";
import { useI18n } from "../i18n/I18nContext";
import {
  getOceanCellMeta,
  getSpaceCellMeta,
  type SubmapCell,
} from "../lib/submapMeta";
import type { MapPointAnchor } from "./IslandMap";

export type SpaceCellBorderKind = "own" | "highlighted" | "neutral" | "void";

export function getSpaceCellBorderKind(
  cell: SubmapCell,
  options?: {
    ownIslandId?: number | null;
    highlightedIslandId?: number | null;
    topOwnerIds?: ReadonlySet<number>;
  },
): SpaceCellBorderKind {
  const nation = cell.nation ?? 0;
  if (cell.kind === Lands.Sea || cell.kind === Lands.SpaceEarth) {
    return "void";
  }
  if (
    options?.ownIslandId &&
    options.ownIslandId > 0 &&
    nation === options.ownIslandId
  ) {
    return "own";
  }
  if (
    nation > 0 &&
    ((options?.highlightedIslandId &&
      options.highlightedIslandId > 0 &&
      nation === options.highlightedIslandId) ||
      Boolean(options?.topOwnerIds?.has(nation)))
  ) {
    return "highlighted";
  }
  if (nation === 0) {
    return "neutral";
  }
  return "void";
}

export function getSpaceCellBorderClass(
  kind: SpaceCellBorderKind,
  hasExplicitHighlight: boolean,
): string {
  switch (kind) {
    case "own":
      return "ring-2 ring-inset ring-[#3399ff]";
    case "highlighted":
      return hasExplicitHighlight
        ? "ring-2 ring-inset ring-[#ff5555]"
        : "ring-1 ring-inset ring-[#ffcc44]";
    case "neutral":
      return "ring-1 ring-inset ring-[#999999]";
    default:
      return "";
  }
}

interface SubmapGridProps {
  variant: "ocean" | "space";
  size: number;
  grid: SubmapCell[][];
  islandNameMap?: ReadonlyMap<number, string>;
  ownIslandId?: number | null;
  highlightedIslandId?: number | null;
  topOwnerIds?: ReadonlySet<number>;
  onSelectCell?: (
    x: number,
    y: number,
    cell: SubmapCell,
    anchor: MapPointAnchor,
  ) => void;
  isCellClickable?: (cell: SubmapCell) => boolean;
  showBottomNavi?: boolean;
  turn?: number;
  baseLevelUp?: number[];
  sBaseLevelUp?: number[];
  /** 海域の怪獣に特徴の説明を付ける(Perl は観光用の海域マップだけ) */
  showMonsterTraits?: boolean;
}

const EMPTY_NAME_MAP: ReadonlyMap<number, string> = new Map();

export function SubmapGrid({
  variant,
  size,
  grid,
  islandNameMap = EMPTY_NAME_MAP,
  ownIslandId,
  highlightedIslandId,
  topOwnerIds,
  onSelectCell,
  isCellClickable,
  showBottomNavi = true,
  turn,
  baseLevelUp,
  sBaseLevelUp,
  showMonsterTraits = false,
}: SubmapGridProps) {
  const { locale } = useI18n();
  const [naviText, setNaviText] = useState("");
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const isSpace = variant === "space";
  const xbarSrc = isSpace
    ? size === 16
      ? "/img/sxbar15.gif"
      : "/img/xbar.gif"
    : size === 16
      ? "/img/xbar15.gif"
      : size === 14
        ? "/img/xbar13.gif"
        : "/img/xbar.gif";

  const markFailed = (src: string) => {
    setFailedImages((prev) => (prev[src] ? prev : { ...prev, [src]: true }));
  };

  return (
    <div className="island-map select-none">
      <div
        className={`inline-block border p-1 ${
          isSpace
            ? "border-[#444488] bg-[#0c0c24]"
            : "border-[#4488aa] bg-[#226699]"
        }`}
      >
        <div className="leading-none">
          {!failedImages[xbarSrc] ? (
            <img
              src={xbarSrc}
              alt={locale.ui.map.xAxisAlt}
              className="block max-w-none"
              onError={() => markFailed(xbarSrc)}
            />
          ) : (
            <div
              className={`inline-flex items-end border-b pl-4 ${
                isSpace
                  ? "bg-[#111133] border-[#333366]"
                  : "bg-[#ccffcc] border-[#88aaaa]"
              }`}
            >
              {Array.from({ length: size }, (_, x) => (
                <span
                  key={`submap-xbar-${x}`}
                  className={`inline-block w-8 text-center text-[11px] font-mono ${
                    isSpace ? "text-[#aaaaff]" : "text-[#004400]"
                  }`}
                >
                  {x}
                </span>
              ))}
            </div>
          )}
        </div>

        {Array.from({ length: size }, (_, y) => {
          const ybarSrc = isSpace
            ? `/img/sspace${y}.gif`
            : `/img/space${y}.gif`;
          const isEvenRow = y % 2 === 0;
          const ybarElem = !failedImages[ybarSrc] ? (
            <img
              src={ybarSrc}
              alt={`Y=${y}`}
              className="shrink-0 max-w-none block"
              onError={() => markFailed(ybarSrc)}
            />
          ) : (
            <span
              className={`inline-block shrink-0 w-4 h-8 text-[10px] leading-8 text-center font-mono ${
                isSpace
                  ? "bg-[#111133] text-[#aaaaff]"
                  : "bg-[#ccffcc] text-[#004400]"
              }`}
            >
              {y}
            </span>
          );

          return (
            <div
              key={`submap-row-${y}`}
              className="flex items-end whitespace-nowrap leading-none"
            >
              {isEvenRow && ybarElem}
              {Array.from({ length: size }, (_, x) => {
                const cell = grid[x]?.[y] ?? { kind: 0, value: 0 };
                const meta = isSpace
                  ? getSpaceCellMeta(cell, locale, islandNameMap, {
                      baseLevelUp,
                      sBaseLevelUp,
                    })
                  : getOceanCellMeta(
                      cell,
                      islandNameMap,
                      locale,
                      turn,
                      showMonsterTraits,
                    );
                const tooltip = `(${x}, ${y}) ${meta.alt}`;
                const clickable =
                  Boolean(onSelectCell) &&
                  (isCellClickable ? isCellClickable(cell) : true);
                const spaceBorderKind = isSpace
                  ? getSpaceCellBorderKind(cell, {
                      ownIslandId,
                      highlightedIslandId,
                      topOwnerIds,
                    })
                  : undefined;
                const spaceBorderClass = spaceBorderKind
                  ? getSpaceCellBorderClass(
                      spaceBorderKind,
                      Boolean(highlightedIslandId && highlightedIslandId > 0),
                    )
                  : "";
                const imgFailed = failedImages[meta.image];

                return (
                  <button
                    key={`submap-cell-${x}-${y}`}
                    type="button"
                    title={tooltip}
                    data-space-border={spaceBorderKind}
                    onClick={(e) => {
                      if (!clickable || !onSelectCell) return;
                      onSelectCell(x, y, cell, {
                        clientX: e.clientX,
                        clientY: e.clientY,
                      });
                    }}
                    onMouseEnter={() => setNaviText(tooltip)}
                    onMouseLeave={() => setNaviText("")}
                    className={`relative p-0 border-0 bg-transparent shrink-0 inline-block w-8 h-8 leading-none ${
                      clickable ? "cursor-pointer" : "cursor-default"
                    } ${spaceBorderClass}`}
                  >
                    {!imgFailed ? (
                      <img
                        src={meta.image}
                        alt={meta.alt}
                        width={32}
                        height={32}
                        className="w-8 h-8 block max-w-none"
                        onError={() => markFailed(meta.image)}
                      />
                    ) : (
                      <span
                        className={`inline-flex w-8 h-8 items-center justify-center border text-[11px] font-bold ${meta.tileClass}`}
                      >
                        {meta.symbol}
                      </span>
                    )}
                  </button>
                );
              })}
              {!isEvenRow && ybarElem}
            </div>
          );
        })}
      </div>

      {showBottomNavi && (
        <div className="min-h-5 text-sm text-[#333333] mt-1">{naviText}</div>
      )}
    </div>
  );
}
