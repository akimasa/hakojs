import { expToLevel, lands as Lands } from "../../core/lands";
import { parseWeather } from "../../core/weather";
import type { PublicMoney } from "../../i18n";
import { useI18n } from "../i18n/I18nContext";
import {
  formatIslandScale,
  type LandCell,
  type SummarySettings,
} from "../lib/api";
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
    lands?: LandCell[][];
    missileK?: number;
    missileA?: number;
    allex?: number;
    warExp?: number;
  };
  settings?: SummarySettings;
}

function computeMilitaryStats(
  island: IslandHeaderProps["island"],
  settings?: SummarySettings,
): { missileK: number; missileA: number; allex: number } {
  let missileK = island.missileK ?? 0;
  let allex = island.allex ?? island.warExp ?? 0;
  if (
    island.lands &&
    (island.missileK === undefined ||
      (island.allex === undefined && island.warExp === undefined))
  ) {
    let calcK = 0;
    let calcExp = 0;
    const baseTable = settings?.baseLevelUp ?? [20, 60, 120, 200, 250];
    const sbaseTable = settings?.sBaseLevelUp ?? [50, 200, 250];
    for (const col of island.lands) {
      for (const cell of col) {
        if (cell.kind === Lands.Base) {
          calcK += expToLevel(Lands.Base, cell.value, baseTable, sbaseTable);
          calcExp += cell.value;
        } else if (cell.kind === Lands.Sbase) {
          calcK += expToLevel(Lands.Sbase, cell.value, baseTable, sbaseTable);
          calcExp += cell.value;
        } else if (cell.kind === Lands.Defence && cell.value === 3) {
          calcK += 1;
        } else if (cell.kind === Lands.Dokan) {
          calcK += cell.value % 100;
        }
      }
    }
    if (island.missileK === undefined) missileK = calcK;
    if (island.allex === undefined && island.warExp === undefined) {
      allex = calcExp;
    }
  }
  return {
    missileK,
    missileA: island.missileA ?? 0,
    allex,
  };
}

export function IslandHeader({ island, settings }: IslandHeaderProps) {
  const { locale } = useI18n();
  const isJa = locale.code === "ja";
  const scale = formatIslandScale(island, locale);
  const isOwner = typeof island.money === "number";
  const secretText = isJa ? "機密" : "Classified";
  const noneText = isJa ? "保有せず" : "None";
  const hideMode = settings?.hideMoneyMode ?? 1;

  const rawMoneyText = isOwner
    ? locale.format.money(island.money as number)
    : locale.format.publicMoney(island.money as PublicMoney | null);
  const moneyDisplay =
    rawMoneyText !== null ? rawMoneyText : hideMode === 0 ? secretText : null;

  if (settings?.ruleset === "qhako") {
    const w = parseWeather(island.weather ?? 1114);
    const wNames = locale.ui.header.weatherNames;
    const weatherText = `${wNames[w.today] ?? "?"} (${w.whp})`;
    const forecastText = `${wNames[w.tomorrow] ?? "?"} → ${wNames[w.dayAfter] ?? "?"}`;

    const { missileK, missileA, allex } = computeMilitaryStats(
      island,
      settings,
    );
    const showExactMilitary = isOwner || hideMode === 1;
    const missileKText = showExactMilitary ? String(missileK) : secretText;
    const missileAText = showExactMilitary ? String(missileA) : secretText;

    const sfarmVal = island.sfarm ?? 0;
    const towerVal = island.tower ?? 0;
    const portVal = island.port ?? 0;
    const oreVal = island.ore ?? 0;
    const oilVal = island.oil ?? 0;
    const weaponVal = island.weapon ?? 0;

    // 食料最大生産 = 農場*10 + 養殖場
    const maxFoodProd = island.farm * 10 + sfarmVal;
    const maxFoodProdText =
      maxFoodProd === 0
        ? isJa
          ? "無し"
          : "None"
        : locale.format.food(maxFoodProd);

    // 総職数 = int((工場 + 港 + 採掘場 + 商業 + 農場 + 養殖場/10) * 10)
    const totalJobs = Math.floor(
      (island.factory +
        portVal +
        island.mountain +
        towerVal +
        island.farm +
        sfarmVal / 10) *
        10,
    );
    const totalJobsText =
      totalJobs === 0 ? noneText : locale.format.popWithUnit(totalJobs);

    const oreText =
      oreVal === 0 ? noneText : isJa ? `${oreVal}トン` : `${oreVal}t`;
    const oilText =
      oilVal === 0 ? noneText : isJa ? `${oilVal}バレル` : `${oilVal}bbl`;
    const weaponText =
      weaponVal === 0 ? noneText : isJa ? `${weaponVal}発` : `${weaponVal}`;
    const sfarmText =
      sfarmVal === 0 ? noneText : isJa ? `${sfarmVal}00匹` : `${sfarmVal}00`;
    const towerText = towerVal === 0 ? noneText : locale.format.scale(towerVal);
    const portText = portVal === 0 ? noneText : locale.format.scale(portVal);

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
              <th>{locale.ui.header.money}</th>
              <th>{locale.ui.header.food}</th>
              <th>{locale.ui.header.ore}</th>
              <th>{locale.ui.header.oil}</th>
              <th>{locale.ui.header.weapon}</th>
              <th>{locale.ui.header.safety}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{moneyDisplay ?? secretText}</td>
              <td>{locale.format.food(island.food)}</td>
              <td>{oreText}</td>
              <td>{oilText}</td>
              <td>{weaponText}</td>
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
              <td>{sfarmText}</td>
              <td>{scale.factory}</td>
              <td>{scale.mountain}</td>
              <td>{towerText}</td>
              <td>{`${island.seisei ?? 0}/${island.bank ?? 0}/${portText}`}</td>
            </tr>
          </tbody>
          <thead>
            <tr>
              <th>{isJa ? "食料最大生産" : "Max Food Prod"}</th>
              <th>{isJa ? "総職数" : "Total Jobs"}</th>
              <th>{isJa ? "ミサイル発射可能数" : "Missile Cap"}</th>
              <th>{isJa ? "発射ミサイル数" : "Fired Missiles"}</th>
              <th>{isJa ? "総獲得経験値" : "Total EXP"}</th>
              <th>{isJa ? "宇宙人口 / 艦船" : "Space / Ships"}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{maxFoodProdText}</td>
              <td>{totalJobsText}</td>
              <td>{missileKText}</td>
              <td>{missileAText}</td>
              <td>{allex}</td>
              <td>
                {`${locale.format.popWithUnit(island.spacePop ?? 0)} / ${island.shipCount ?? 0}`}
              </td>
            </tr>
          </tbody>
          <thead>
            <tr>
              <th>{isJa ? "軍事力" : "Military"}</th>
              <th>{isJa ? "森林率" : "Forest %"}</th>
              <th>{isJa ? "海底率" : "Sea %"}</th>
              <th colSpan={3}>{isJa ? "島バランス" : "Balance"}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{island.militaryPower ?? 0}P</td>
              <td>{`${island.forestRate ?? 0}%`}</td>
              <td>{`${island.seaRate ?? 0}%`}</td>
              <td colSpan={3}>
                {isJa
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
            <th>{locale.ui.header.money}</th>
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
            <td>{moneyDisplay ?? secretText}</td>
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
