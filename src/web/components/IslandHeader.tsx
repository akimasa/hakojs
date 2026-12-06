import { parseWeather } from "../../core/weather";
import type { PublicMoney } from "../../i18n";
import { useI18n } from "../i18n/I18nContext";
import { formatIslandScale, type SummarySettings } from "../lib/api";
import { WEATHER_ICON_URLS } from "../lib/landMeta";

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
    ore?: number;
    oil?: number;
    weapon?: number;
    weather?: number;
    rankPoint?: number;
    sfarm?: number;
    tower?: number;
    seisei?: number;
    bank?: number;
    port?: number;
    fireStation?: number;
    police?: number;
    hospital?: number;
    windmill?: number;
    militaryPower?: number;
    shipCount?: number;
    spacePop?: number;
    forestRate?: number;
    seaRate?: number;
  };
  settings?: SummarySettings;
}

export function IslandHeader({ island, settings }: IslandHeaderProps) {
  const { locale } = useI18n();
  const scale = formatIslandScale(island, locale);
  const moneyText =
    typeof island.money === "number"
      ? locale.format.money(island.money)
      : locale.format.publicMoney(island.money);

  if (settings?.ruleset === "qhako") {
    const w = parseWeather(island.weather ?? 1114);
    const wNames = locale.ui.header.weatherNames;
    const weatherText = `${wNames[w.today] ?? "?"} (${w.whp})`;
    const forecastText = `${wNames[w.tomorrow] ?? "?"} → ${wNames[w.dayAfter] ?? "?"}`;

    return (
      <div className="island-header">
        <table>
          <thead>
            <tr>
              <th>{locale.ui.header.rank}</th>
              <th>{locale.ui.header.rankPoint}</th>
              <th>{locale.ui.header.pop}</th>
              <th>{locale.ui.header.area}</th>
              <th>{locale.ui.header.weather}</th>
              <th>{locale.ui.header.forecast}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{island.rank && island.rank > 0 ? island.rank : "-"}</td>
              <td>{island.rankPoint ?? 0}</td>
              <td>{locale.format.popWithUnit(island.pop)}</td>
              <td>{locale.format.area(island.area)}</td>
              <td>
                <span className="inline-flex items-center gap-1">
                  <img
                    src={WEATHER_ICON_URLS[w.today] ?? WEATHER_ICON_URLS[1]}
                    alt={wNames[w.today] ?? ""}
                    width={16}
                    height={16}
                    className="w-4 h-4 inline-block"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                  />
                  <span>{weatherText}</span>
                </span>
              </td>
              <td>{forecastText}</td>
            </tr>
          </tbody>
          <thead>
            <tr>
              {moneyText !== null && <th>{locale.ui.header.money}</th>}
              <th>{locale.ui.header.food}</th>
              <th>{locale.ui.header.ore}</th>
              <th>{locale.ui.header.oil}</th>
              <th>{locale.ui.header.weapon}</th>
              <th>{locale.ui.header.safety}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              {moneyText !== null && <td>{moneyText}</td>}
              <td>{locale.format.food(island.food)}</td>
              <td>{island.ore ?? 0}</td>
              <td>{island.oil ?? 0}</td>
              <td>{island.weapon ?? 0}</td>
              <td>
                {`${island.fireStation ?? 0}/${island.police ?? 0}/${island.hospital ?? 0}/${island.windmill ?? 0}`}
              </td>
            </tr>
          </tbody>
          <thead>
            <tr>
              <th>{locale.ui.header.farm}</th>
              <th>{locale.ui.header.sfarm}</th>
              <th>{locale.ui.header.factory}</th>
              <th>{locale.ui.header.mountain}</th>
              <th>{locale.ui.header.tower}</th>
              <th>
                {`${locale.ui.header.seisei}/${locale.ui.header.bank}/${locale.ui.header.port}`}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{scale.farm}</td>
              <td>{island.sfarm ?? 0}</td>
              <td>{scale.factory}</td>
              <td>{scale.mountain}</td>
              <td>{island.tower ?? 0}</td>
              <td>
                {`${island.seisei ?? 0}/${island.bank ?? 0}/${island.port ?? 0}`}
              </td>
            </tr>
          </tbody>
          <thead>
            <tr>
              <th>{locale.code === "ja" ? "軍事力" : "Military"}</th>
              <th>{locale.code === "ja" ? "艦船数" : "Ships"}</th>
              <th>{locale.code === "ja" ? "宇宙人口" : "Space Pop"}</th>
              <th>{locale.code === "ja" ? "森林率" : "Forest %"}</th>
              <th>{locale.code === "ja" ? "海底率" : "Sea %"}</th>
              <th>{locale.code === "ja" ? "島バランス" : "Balance"}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{island.militaryPower ?? 0}P</td>
              <td>{island.shipCount ?? 0}</td>
              <td>{locale.format.popWithUnit(island.spacePop ?? 0)}</td>
              <td>{`${island.forestRate ?? 0}%`}</td>
              <td>{`${island.seaRate ?? 0}%`}</td>
              <td>
                {locale.code === "ja"
                  ? `森${island.forestRate ?? 0}% / 海${island.seaRate ?? 0}%`
                  : `F ${island.forestRate ?? 0}% / S ${island.seaRate ?? 0}%`}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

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
