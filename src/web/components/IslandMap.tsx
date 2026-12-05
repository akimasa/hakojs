import { useState } from "react";
import type { LandCell, SummarySettings } from "../lib/api";
import { getLandMeta } from "../lib/landMeta";

interface IslandMapProps {
  lands: LandCell[][];
  settings: SummarySettings;
  turn?: number;
  selectedPoint?: { x: number; y: number };
  onSelectPoint?: (x: number, y: number) => void;
}

export function IslandMap({
  lands,
  settings,
  turn,
  selectedPoint,
  onSelectPoint,
}: IslandMapProps) {
  const [hovered, setHovered] = useState<{
    x: number;
    y: number;
    alt: string;
  } | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const size = settings.islandSize;

  if (!lands || lands.length !== size) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">
        マップデータを読み込み中...
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 shadow-lg">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="font-medium text-slate-300">
          {hovered ? (
            <span>
              座標{" "}
              <span className="font-mono text-amber-300">
                ({hovered.x}, {hovered.y})
              </span>{" "}
              — <span className="text-white">{hovered.alt}</span>
            </span>
          ) : selectedPoint ? (
            <span>
              選択中の座標:{" "}
              <span className="font-mono text-emerald-300">
                ({selectedPoint.x}, {selectedPoint.y})
              </span>
            </span>
          ) : (
            <span className="text-slate-400">
              マスにカーソルを合わせると地形詳細を表示します
            </span>
          )}
        </div>
        <div className="text-slate-500 font-mono">
          {size} × {size} Hex Grid
        </div>
      </div>

      <div className="overflow-x-auto pb-2">
        <div className="inline-block min-w-max rounded-xl bg-slate-950/90 p-3 border border-slate-800/80">
          <div className="flex items-center pl-10 mb-1">
            {Array.from({ length: size }, (_, x) => (
              <div
                key={`col-${x}`}
                className="w-8 text-center text-[10px] font-mono text-slate-500"
              >
                {x}
              </div>
            ))}
          </div>

          <div className="space-y-0.5">
            {Array.from({ length: size }, (_, y) => {
              const isEvenRow = y % 2 === 0;
              return (
                <div key={`row-${y}`} className="flex items-center">
                  <div className="w-6 text-right pr-1.5 text-[10px] font-mono text-slate-500 shrink-0">
                    {y}
                  </div>
                  <div className={`flex ${isEvenRow ? "ml-4" : ""}`}>
                    {Array.from({ length: size }, (_, x) => {
                      const cell = lands[x]?.[y] ?? { kind: 0, value: 0 };
                      const meta = getLandMeta(cell, settings, turn);
                      const isSelected =
                        selectedPoint !== undefined &&
                        selectedPoint.x === x &&
                        selectedPoint.y === y;
                      const showImage = !failedImages[meta.image];

                      return (
                        <button
                          key={`cell-${x}-${y}`}
                          type="button"
                          title={`(${x}, ${y}) ${meta.alt}`}
                          onClick={() => onSelectPoint?.(x, y)}
                          onMouseEnter={() =>
                            setHovered({ x, y, alt: meta.alt })
                          }
                          onMouseLeave={() => setHovered(null)}
                          className={`relative w-8 h-8 flex items-center justify-center border text-xs font-bold transition select-none ${
                            onSelectPoint
                              ? "cursor-pointer hover:z-10 hover:scale-110"
                              : "cursor-default"
                          } ${meta.tileClass} ${
                            isSelected
                              ? "ring-2 ring-amber-400 z-10 scale-105"
                              : ""
                          }`}
                        >
                          {showImage ? (
                            <img
                              src={meta.image}
                              alt={meta.alt}
                              className="w-full h-full object-cover block"
                              onError={() =>
                                setFailedImages((prev) =>
                                  prev[meta.image]
                                    ? prev
                                    : { ...prev, [meta.image]: true },
                                )
                              }
                            />
                          ) : (
                            <span className="leading-none">{meta.symbol}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
