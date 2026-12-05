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

  return (
    <div className="island-header">
      <table>
        <thead>
          <tr>
            <th>順位</th>
            <th>人口</th>
            <th>資金</th>
            <th>食料</th>
            <th>面積</th>
            <th>農場規模</th>
            <th>工場規模</th>
            <th>採掘場規模</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{island.rank ?? "-"}</td>
            <td>
              {island.pop}
              {settings.unitPop}
            </td>
            <td>
              {island.money}
              {settings.unitMoney}
            </td>
            <td>
              {island.food}
              {settings.unitFood}
            </td>
            <td>
              {island.area}
              {settings.unitArea}
            </td>
            <td>{scale.farm}</td>
            <td>{scale.factory}</td>
            <td>{scale.mountain}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
