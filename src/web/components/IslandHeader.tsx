import { formatIslandScale, type SummarySettings } from "../lib/api";

interface IslandHeaderProps {
  island: {
    name: string;
    pop: number;
    money: number;
    food: number;
    area: number;
    farm: number;
    factory: number;
    mountain: number;
    rank?: number;
  };
  settings: SummarySettings;
}

export function IslandHeader({ island, settings }: IslandHeaderProps) {
  const scale = formatIslandScale(island, settings);

  const metrics = [
    ...(island.rank !== undefined
      ? [{ label: "順位", value: `${island.rank}位` }]
      : []),
    { label: "人口", value: `${island.pop}${settings.unitPop}` },
    { label: "資金", value: `${island.money}${settings.unitMoney}` },
    { label: "食料", value: `${island.food}${settings.unitFood}` },
    { label: "面積", value: `${island.area}${settings.unitArea}` },
    { label: "農場規模", value: scale.farm },
    { label: "工場規模", value: scale.factory },
    { label: "採掘場規模", value: scale.mountain },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
      {metrics.map((metric) => (
        <div
          key={metric.label}
          className="rounded-xl bg-slate-900/80 border border-slate-800 px-3.5 py-2.5"
        >
          <div className="text-xs text-slate-400">{metric.label}</div>
          <div className="mt-0.5 text-sm sm:text-base font-semibold text-slate-100 tabular-nums">
            {metric.value}
          </div>
        </div>
      ))}
    </div>
  );
}
