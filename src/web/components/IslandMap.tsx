import { useMemo, useState } from "react";
import { useI18n } from "../i18n/I18nContext";
import type {
  CommandDefMap,
  CommandItem,
  LandCell,
  SummarySettings,
} from "../lib/api";
import { getLandMeta } from "../lib/landMeta";

interface IslandMapProps {
  lands: LandCell[][];
  settings: SummarySettings;
  turn?: number;
  selectedPoint?: { x: number; y: number };
  onSelectPoint?: (x: number, y: number) => void;
  commands?: CommandItem[];
  commandsMap?: CommandDefMap | null;
}

export function IslandMap({
  lands,
  settings,
  turn,
  selectedPoint,
  onSelectPoint,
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
    const defs = Object.values(commandsMap);
    commands.forEach((cmd, idx) => {
      if (cmd.kind < 20) {
        const def = defs.find((item) => item.id === cmd.kind);
        if (!def) return;
        const cmdName = locale.commands[def.id] ?? def.name;
        const key = `${cmd.x},${cmd.y}`;
        const prev = map.get(key) ?? "";
        map.set(key, `${prev} [${idx + 1}]${cmdName}`);
      }
    });
    return map;
  }, [commands, commandsMap, locale]);

  if (!lands || lands.length !== size) {
    return <div>{locale.ui.map.loading}</div>;
  }

  const xbarSrc = "/img/xbar.gif";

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
              const tooltip = `(${x}, ${y}) ${meta.alt}${cmdHint}`;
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
                  onClick={() => onSelectPoint?.(x, y)}
                  onMouseEnter={() => setNaviText(tooltip)}
                  onMouseLeave={() => setNaviText("")}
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
      <div id="navi" className="min-h-5 text-sm text-[#333333] mt-1">
        {naviText}
      </div>
    </div>
  );
}
