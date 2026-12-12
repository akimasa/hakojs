import { expToLevel, lands as Lands } from "../../core/lands";
import {
  getEffectiveBaseLevelUp,
  getEffectiveSBaseLevelUp,
} from "../../core/settings";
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
    id?: number;
    name: string;
    isBattleField?: boolean;
    ally?: number;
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
    yousyoku?: number;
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
    popspace?: number;
    forestRate?: number;
    seaRate?: number;
    lands?: LandCell[][];
    missileK?: number;
    missileA?: number;
    allex?: number;
    warExp?: number;
    turnsu?: number;
    zyuni?: number;
    prevRank?: number;
    solarWindActive?: boolean;
  };
  settings?: SummarySettings;
  solarWindActive?: boolean;
}

export function formatSolarWindIndicator(
  active: boolean | undefined,
  isJa: boolean,
): string | null {
  if (!active) return null;
  return isJa ? "(太陽風発生中)" : "(Solar Wind Active)";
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
    const baseTable = settings
      ? getEffectiveBaseLevelUp(settings)
      : [20, 60, 120, 200, 250];
    const sbaseTable = settings
      ? getEffectiveSBaseLevelUp(settings)
      : [50, 200, 250];
    for (const col of island.lands) {
      for (const cell of col) {
        if (cell.kind === Lands.Base) {
          calcK += expToLevel(
            Lands.Base,
            cell.value,
            baseTable,
            sbaseTable,
            false,
          );
          calcExp += cell.value;
        } else if (cell.kind === Lands.Sbase) {
          calcK += expToLevel(
            Lands.Sbase,
            cell.value,
            baseTable,
            sbaseTable,
            false,
          );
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

export function IslandHeader({
  island,
  settings,
  solarWindActive,
}: IslandHeaderProps) {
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

  const CAMP_MARKS = ["", "＋", "Й", "Ψ"] as const;
  const CAMP_NAMES_JA = ["無所属", "同盟軍", "連合軍", "帝国軍"] as const;
  const CAMP_NAMES_EN = ["None", "Alliance", "Coalition", "Empire"] as const;

  if (settings?.ruleset === "qhako") {
    const w = parseWeather(island.weather ?? 14);
    const wNames = locale.ui.header.weatherNames;

    const isBattleField =
      Boolean(island.isBattleField) ||
      (island.id !== undefined && island.id > 90);

    if (isBattleField) {
      return (
        <div className="island-header">
          <table>
            <tbody>
              <tr>
                <th>ID</th>
                <td>{island.id ?? "-"}</td>
                <th>{locale.ui.header.weather}</th>
                <th className="sub-label">{isJa ? "今日" : "Today"}</th>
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
                    <span>{wNames[w.today] ?? "?"}</span>
                  </span>
                </td>
                <th className="sub-label">{isJa ? "明日" : "Tomorrow"}</th>
                <td>{wNames[w.tomorrow] ?? "?"}</td>
                <th className="sub-label">{isJa ? "明後日" : "Day After"}</th>
                <td>{wNames[w.dayAfter] ?? "?"}</td>
                <th className="sub-label">{isJa ? "湿度" : "Humidity"}</th>
                <td>{w.whp}</td>
              </tr>
            </tbody>
          </table>
          <div className="text-xs text-[#aa0000] mt-1 text-center">
            {isJa
              ? "注意：Battle Fieldへのノーマル、PPミサイル、記念碑落し、移民、怪獣派遣以外の命令は無視されます。"
              : "Note: Only Normal/PP Missiles, Monument Drop, Emigration, and Send Monster commands take effect on Battle Field."}
          </div>
        </div>
      );
    }

    const allyId = island.ally ?? 0;
    const showAlly =
      ((settings as { allyFlg?: number }).allyFlg ?? 0) > 0 &&
      settings.gameMode !== "tournament" &&
      settings.gameMode !== "tournament_monster" &&
      allyId > 0;
    const allyMark = CAMP_MARKS[allyId] ?? "";
    const allyName =
      (isJa ? CAMP_NAMES_JA[allyId] : CAMP_NAMES_EN[allyId]) ??
      (isJa ? `陣営 #${allyId}` : `Camp #${allyId}`);

    const { missileK, missileA, allex } = computeMilitaryStats(
      island,
      settings,
    );
    // Perl hako-map.cgi:753-770: 管理人認証観光等でサーバーから missileK/missileA が数値返却されている場合も実値表示
    const hasServerMissileK = typeof island.missileK === "number";
    const hasServerMissileA = typeof island.missileA === "number";
    const missileKText =
      isOwner || hideMode === 1 || hasServerMissileK
        ? String(missileK)
        : secretText;
    const missileAText =
      isOwner || hideMode === 1 || hasServerMissileA
        ? String(missileA)
        : secretText;

    // Perl hako-map.cgi:708-709, 807: 新規島(turnsu===0 && pop===10)は順位 "-"、順位欄は "${rank}(${zyuni})"
    const isNewIsland = island.turnsu === 0 && island.pop === 10;
    const baseRankText = isNewIsland
      ? "-"
      : island.rank && island.rank > 0
        ? String(island.rank)
        : "-";
    const rankSubValue = island.zyuni ?? island.prevRank;
    const rankDisplay =
      rankSubValue !== undefined
        ? `${baseRankText}(${rankSubValue})`
        : baseRankText;

    // Perl hako-map.cgi:727, 743-748: 養殖場規模 ($island->{'yousyoku'})
    let yousyokuVal = island.yousyoku;
    if (yousyokuVal === undefined && island.lands) {
      let calcYousyoku = 0;
      for (const col of island.lands) {
        for (const cell of col) {
          if (cell.kind === Lands.Sea && cell.value >= 10) {
            calcYousyoku += cell.value;
          }
        }
      }
      yousyokuVal = calcYousyoku;
    }
    const resolvedYousyoku = yousyokuVal ?? island.sfarm ?? 0;

    const towerVal = island.tower ?? 0;
    const portVal = island.port ?? 0;
    const oreVal = island.ore ?? 0;
    const oilVal = island.oil ?? 0;
    const weaponVal = island.weapon ?? 0;
    const popspaceVal = island.spacePop ?? island.popspace ?? 0;

    // Perl hako-map.cgi:732, 746, 749: 食料最大生産 = 農場*10 + 養殖場
    const maxFoodProd = island.farm * 10 + resolvedYousyoku;
    const maxFoodProdText =
      maxFoodProd === 0
        ? isJa
          ? "無し"
          : "None"
        : locale.format.food(maxFoodProd);

    // Perl hako-map.cgi:731, 742: 総職数 = int((工場 + 港 + 採掘場 + 商業 + 農場 + 養殖場/10) * 10)
    const totalJobs = Math.floor(
      (island.factory +
        portVal +
        island.mountain +
        towerVal +
        island.farm +
        resolvedYousyoku / 10) *
        10,
    );
    const totalJobsText =
      totalJobs === 0 ? noneText : locale.format.popWithUnit(totalJobs);

    // Perl hako-map.cgi:734-748, init-game.cgi:122-130
    const farmText = locale.format.scale(island.farm);
    const factoryText = locale.format.scale(island.factory);
    const mountainText = locale.format.scale(island.mountain);
    const portText = locale.format.scale(portVal);
    const towerText = locale.format.scale(towerVal);
    const oreText =
      oreVal === 0 ? noneText : isJa ? `${oreVal}トン` : `${oreVal}t`;
    const oilText =
      oilVal === 0 ? noneText : isJa ? `${oilVal}万バレル` : `${oilVal}0k bbl`;
    const weaponText =
      weaponVal === 0
        ? noneText
        : isJa
          ? `${weaponVal}万トン`
          : `${weaponVal}0k t`;
    const yousyokuText =
      resolvedYousyoku === 0
        ? noneText
        : isJa
          ? `${resolvedYousyoku}00匹`
          : `${resolvedYousyoku}00`;
    // Perl hako-map.cgi:771-772: 宇宙民は 0 以下のとき全角スペース
    const popspaceText =
      popspaceVal > 0 ? locale.format.popWithUnit(popspaceVal) : "\u3000";

    const solarWindText = formatSolarWindIndicator(
      solarWindActive ?? (isOwner ? island.solarWindActive : false),
      isJa,
    );

    const emptyCell = "\u3000";

    return (
      <div className="island-header">
        {solarWindText && (
          <div className="text-xs text-center mb-1 font-bold text-[#cc3333]">
            {solarWindText}
          </div>
        )}
        {showAlly && (
          <div className="text-xs text-center mb-1 font-bold">
            {isJa ? "所属陣営" : "Camp"}: {allyMark} {allyName}
          </div>
        )}
        <table className="qhako-island-info">
          <thead>
            <tr>
              <th colSpan={2}>{isJa ? "成績" : "Stats"}</th>
              <th colSpan={2}>{isJa ? "天候" : "Weather"}</th>
              <th colSpan={2}>{isJa ? "資産" : "Assets"}</th>
              <th colSpan={2}>{isJa ? "一次産業" : "Primary"}</th>
              <th colSpan={2}>{isJa ? "二次産業" : "Secondary"}</th>
              <th colSpan={2}>{isJa ? "三次産業" : "Tertiary"}</th>
              <th colSpan={2}>{isJa ? "軍事力" : "Military"}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th className="sub-label">{isJa ? "順　位" : "Rank"}</th>
              <td>{rankDisplay}</td>
              <th className="sub-label">{isJa ? "今日" : "Today"}</th>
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
                  <span>{wNames[w.today] ?? "?"}</span>
                </span>
              </td>
              <th className="sub-label">{isJa ? "資金" : "Funds"}</th>
              <td>{moneyDisplay ?? secretText}</td>
              <th className="sub-label">{isJa ? "農業規模" : "Farms"}</th>
              <td>{farmText}</td>
              <th className="sub-label">{isJa ? "工場" : "Factories"}</th>
              <td>{factoryText}</td>
              <th className="sub-label">{isJa ? "商業" : "Commerce"}</th>
              <td>{towerText}</td>
              <th className="sub-label">
                {isJa ? "ミサイル発射可能数" : "Missile Cap"}
              </th>
              <td>{missileKText}</td>
            </tr>
            <tr>
              <th className="sub-label">{isJa ? "総人口" : "Pop"}</th>
              <td>{locale.format.popWithUnit(island.pop)}</td>
              <th className="sub-label">{isJa ? "明日" : "Tomorrow"}</th>
              <td>{wNames[w.tomorrow] ?? "?"}</td>
              <th className="sub-label">{isJa ? "食料" : "Food"}</th>
              <td>{locale.format.food(island.food)}</td>
              <th className="sub-label">
                {isJa ? "養殖場規模" : "Aquaculture"}
              </th>
              <td>{yousyokuText}</td>
              <th className="sub-label">{isJa ? "港" : "Ports"}</th>
              <td>{portText}</td>
              <th className="sub-label">{emptyCell}</th>
              <td>{emptyCell}</td>
              <th className="sub-label">{isJa ? "兵器量" : "Weapons"}</th>
              <td>{weaponText}</td>
            </tr>
            <tr>
              <th className="sub-label">{isJa ? "宇宙民" : "Space Pop"}</th>
              <td>{popspaceText}</td>
              <th className="sub-label">{isJa ? "明後日" : "Day After"}</th>
              <td>{wNames[w.dayAfter] ?? "?"}</td>
              <th className="sub-label">{isJa ? "鉱石" : "Ore"}</th>
              <td>{oreText}</td>
              <th className="sub-label">{emptyCell}</th>
              <td>{emptyCell}</td>
              <th className="sub-label">{isJa ? "採掘場" : "Mines"}</th>
              <td>{mountainText}</td>
              <th className="sub-label">{emptyCell}</th>
              <td>{emptyCell}</td>
              <th className="sub-label">
                {isJa ? "発射ミサイル数" : "Fired Missiles"}
              </th>
              <td>{missileAText}</td>
            </tr>
            <tr>
              <th className="sub-label">{isJa ? "面積" : "Area"}</th>
              <td>{locale.format.area(island.area)}</td>
              <th className="sub-label">{isJa ? "湿度" : "Humidity"}</th>
              <td>{w.whp}</td>
              <th className="sub-label">{isJa ? "原油" : "Oil"}</th>
              <td>{oilText}</td>
              <th className="sub-label">
                {isJa ? "食料最大生産" : "Max Food"}
              </th>
              <td>{maxFoodProdText}</td>
              <th className="sub-label">{emptyCell}</th>
              <td>{emptyCell}</td>
              <th className="sub-label">{isJa ? "総職数" : "Total Jobs"}</th>
              <td>{totalJobsText}</td>
              <th className="sub-label">
                {isJa ? "総獲得経験値" : "Total EXP"}
              </th>
              <td>{allex}</td>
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
