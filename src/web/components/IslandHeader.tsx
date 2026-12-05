import type { PublicMoney } from "../../i18n";
import { useI18n } from "../i18n/I18nContext";
import { formatIslandScale, type SummarySettings } from "../lib/api";

interface IslandHeaderProps {
  island: {
    name: string;
    pop: number;
    money: number | PublicMoney | null;
    food: number;
    area: number;
    farm: number;
    factory: number;
    mountain: number;
    rank?: number;
  };
  settings?: SummarySettings;
}

export function IslandHeader({ island }: IslandHeaderProps) {
  const { locale } = useI18n();
  const scale = formatIslandScale(island, locale);
  const moneyText =
    typeof island.money === "number"
      ? locale.format.money(island.money)
      : locale.format.publicMoney(island.money);

  return (
    <div className="island-header">
      <table>
        <thead>
          <tr>
            <th>{locale.ui.header.rank}</th>
            <th>{locale.ui.header.pop}</th>
            {moneyText !== null && <th>{locale.ui.header.money}</th>}
            <th>{locale.ui.header.food}</th>
            <th>{locale.ui.header.area}</th>
            <th>{locale.ui.header.farm}</th>
            <th>{locale.ui.header.factory}</th>
            <th>{locale.ui.header.mountain}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{island.rank && island.rank > 0 ? island.rank : "-"}</td>
            <td>{locale.format.popWithUnit(island.pop)}</td>
            {moneyText !== null && <td>{moneyText}</td>}
            <td>{locale.format.food(island.food)}</td>
            <td>{locale.format.area(island.area)}</td>
            <td>{scale.farm}</td>
            <td>{scale.factory}</td>
            <td>{scale.mountain}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
