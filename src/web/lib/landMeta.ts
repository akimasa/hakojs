import {
  bigMonsterSpec,
  expToLevel,
  lands as Lands,
  shipSpec,
} from "../../core/lands";
import {
  getEffectiveBaseLevelUp,
  getEffectiveSBaseLevelUp,
} from "../../core/settings";
import type { LocaleBundle } from "../../i18n";
import type { LandCell, SummarySettings } from "./api";
import { monsterTraitSuffix } from "./monsterSpecial";

export interface LandMeta {
  image: string;
  alt: string;
  symbol: string;
  tileClass: string;
  isFog?: boolean;
  isOwnShip?: boolean;
}

export interface LandMetaOptions {
  viewerIslandId?: number;
  islandNameMap?: ReadonlyMap<number, string>;
  /** 観光画面。Perl のマウスを乗せたときの案内(tempNavi)の文言にする */
  tourist?: boolean;
}

export { WEATHER_ICON_URLS } from "./weatherIcons";

const UNDERGROUND_IMAGES: readonly string[] = [
  "/img/ug.gif",
  "/img/ug_dokan.gif",
  "/img/ug_hasigo.gif",
  "/img/ug_road.gif",
  "/img/ug_tosi.gif",
  "/img/ug_farm.gif",
  "/img/ug_fact.gif",
  "/img/ug_kiti.gif",
  "/img/ug_oil.gif",
];

const UNDERGROUND_NAMES_JA: readonly string[] = [
  "地下空間",
  "地下出口",
  "地下梯子",
  "地下",
  "地下都市",
  "地下農場",
  "地下工場",
  "地下ミサイル基地",
  "地下合成石油工場",
];

const UNDERGROUND_NAMES_EN: readonly string[] = [
  "Underground",
  "Exit",
  "Ladder",
  "Tunnel",
  "Underground City",
  "Underground Farm",
  "Underground Factory",
  "Underground Missile Base",
  "Underground Synthetic Oil Plant",
];

export function getUndergroundImage(kind: number): string {
  return UNDERGROUND_IMAGES[kind] ?? "/img/ug.gif";
}

export function getUndergroundCellLabel(
  kind: number,
  value: number,
  isJa: boolean,
  unitPop = "00人",
): string {
  const base =
    (isJa ? UNDERGROUND_NAMES_JA[kind] : UNDERGROUND_NAMES_EN[kind]) ??
    (isJa ? "地下空間" : "Underground");
  if (kind === 4) {
    return isJa ? `${base}(${value}${unitPop})` : `${base} (${value}00)`;
  }
  return base;
}

export function getOceanImage(kind: number): string {
  if (kind === Lands.OceanIsland) return "/img/ocean_10.gif";
  if (kind === Lands.OceanPlayer) return "/img/ocean_20.gif";
  if (kind === Lands.OceanMonster) return "/img/monster22.gif";
  return "/img/land0.gif";
}

export function getSpaceImage(kind: number, value: number): string {
  switch (kind) {
    case Lands.SpaceEarth:
      return "/img/cosmo2.gif";
    case Lands.SpaceUnit:
      return value === 20
        ? "/img/cosmo6.gif"
        : value === 1
          ? "/img/cosmo4.gif"
          : value === 10
            ? "/img/cosmo5.gif"
            : "/img/cosmo3.gif";
    case Lands.SpaceCity:
      return value < 30
        ? "/img/cosmo7.gif"
        : value < 100
          ? "/img/cosmo8.gif"
          : "/img/cosmo9.gif";
    case Lands.SpaceFarm:
      return "/img/cosmo10.gif";
    case Lands.SpaceFactory:
      return "/img/cosmo11.gif";
    case Lands.SpaceBase:
      return "/img/cosmo12.gif";
    case Lands.SpaceDefence:
      return "/img/cosmo14.gif";
    case Lands.SpaceSatellite: {
      const rawIdx = value >= 1000 ? Math.floor(value / 1000) : value;
      const satIdx = Math.max(0, Math.min(4, rawIdx));
      return `/img/cosmo${20 + satIdx}.gif`;
    }
    case Lands.Monster:
      return `/img/cmonster${(Math.floor(value / 100) % 4) + 1}.gif`;
    default:
      return "/img/cosmo1.gif";
  }
}

const MSHIP_AVAILABLE = new Set([1, 2, 3, 4, 5, 9, 10, 11, 13, 14, 15]);

const SHIP_ORDERS_JA: readonly string[] = [
  "特殊",
  "移動",
  "防御",
  "撤退",
  "攻撃",
];
const SHIP_ORDERS_EN: readonly string[] = [
  "Special",
  "Move",
  "Defend",
  "Retreat",
  "Attack",
];

export const WARP_DIRS_JA: readonly string[] = [
  "",
  "右上",
  "右",
  "右下",
  "左下",
  "左",
  "左上",
];
export const WARP_DIRS_EN: readonly string[] = [
  "",
  "NE",
  "E",
  "SE",
  "SW",
  "W",
  "NW",
];

const MEGA_DIRS_JA: readonly string[] = [
  "",
  "南西",
  "西",
  "北西",
  "北東",
  "東",
  "南東",
];
const MEGA_DIRS_EN: readonly string[] = ["", "SW", "W", "NW", "NE", "E", "SE"];

const QHAKO_LAND_IMAGE: Readonly<Record<number, string>> = {
  [Lands.Osen]: "/img/land21.gif",
  [Lands.Slum]: "/img/land22.gif",
  [Lands.Tower]: "/img/land23.gif",
  [Lands.Seisei]: "/img/land24.gif",
  [Lands.Bank]: "/img/land26.gif",
  [Lands.Stadium]: "/img/land27.gif",
  [Lands.Amusement]: "/img/land28.gif",
  [Lands.Casino]: "/img/land29.gif",
  [Lands.Park]: "/img/land30.gif",
  [Lands.School]: "/img/land31.gif",
  [Lands.Dome]: "/img/land32.gif",
  [Lands.Airport]: "/img/land33.gif",
  [Lands.Fire]: "/img/land34.gif",
  [Lands.Warp]: "/img/land36.gif",
  [Lands.Zoo]: "/img/land38.gif",
  [Lands.Bigcity]: "/img/land39.gif",
  [Lands.Expo]: "/img/land40.gif",
  [Lands.Megacity]: "/img/land41.gif",
  [Lands.Megatower]: "/img/land45.gif",
  [Lands.MegaFact]: "/img/land47.gif",
  [Lands.Deathtrap]: "/img/land48.gif",
  [Lands.Windmill]: "/img/land50.gif",
  [Lands.Myhome]: "/img/land51.gif",
  [Lands.WarpR]: "/img/land36.gif",
  [Lands.Port]: "/img/land55.gif",
  [Lands.Police]: "/img/land56.gif",
  [Lands.Dokan]: "/img/land57.gif",
  [Lands.Tcity]: "/img/land58.gif",
  [Lands.MegaFarm]: "/img/land65.gif",
  [Lands.Hugecity]: "/img/land60.gif",
  [Lands.Breakwater]: "/img/land59.gif",
  [Lands.Hospital]: "/img/land66.gif",
};

function getDefenceLabel(
  value: number,
  isJa: boolean,
  fallback: string,
): string {
  switch (value) {
    case 2:
      return isJa ? "S防衛施設" : "S Defence";
    case 3:
      return isJa ? "SS防衛施設" : "SS Defence";
    case 10:
      return isJa ? "ST防衛施設" : "ST Defence";
    case 11:
      return isJa ? "SST防衛施設" : "SST Defence";
    case 20:
      return isJa ? "霧付き防衛施設" : "Fog Defence";
    case 21:
      return isJa ? "S霧付き防衛施設" : "S Fog Defence";
    default:
      return fallback;
  }
}

export function getLandMeta(
  data: LandCell,
  settings: SummarySettings,
  locale: LocaleBundle,
  turn?: number,
  options?: LandMetaOptions,
): LandMeta {
  const isJa = locale.code === "ja";
  if (data.fog) {
    return {
      image: "/img/land54.gif",
      alt: isJa ? "濃霧" : "Dense Fog",
      symbol: isJa ? "霧" : "Fog",
      tileClass: "bg-[#cfd8dc] text-[#455a64] border-[#90a4ae]",
      isFog: true,
    };
  }
  const { kind, value } = data;
  const symbol = locale.lands.symbol(kind, value);
  // Perl hako-map.cgi:1326-1330: 海底都市は、案内だけ「規模」が付く
  const seaCitySuffix = options?.tourist ? "規模" : "";

  if (kind === Lands.Sea) {
    if (data.kind2 === Lands.Town) {
      const pop = data.value2 ?? 0;
      return {
        image: "/img/land19.gif",
        alt: isJa
          ? `海底都市(${pop}${settings.unitPop}${seaCitySuffix})`
          : `Undersea City (${pop}00)`,
        symbol: locale.lands.symbol(Lands.Town, pop),
        tileClass: "bg-[#3377bb] text-[#ffffcc] border-[#115599]",
      };
    }
    if (data.kind2 === Lands.Farm) {
      const scale = data.value2 ?? 0;
      return {
        image: "/img/land20.gif",
        alt: isJa
          ? `海底農場(${scale}0${settings.unitPop}規模)`
          : `Undersea Farm (${scale}000)`,
        symbol: locale.lands.symbol(Lands.Farm, scale),
        tileClass: "bg-[#339977] text-[#ffffff] border-[#117755]",
      };
    }
    if (value >= 10) {
      // 養殖場
      return {
        image: "/img/land17.gif",
        alt: isJa ? `養殖場(${value}00匹)` : `Fish Farm (${value}00)`,
        symbol,
        tileClass: "bg-[#2288aa] text-[#ffffff] border-[#116688]",
      };
    }
    if (value === 1) {
      // 浅瀬
      return {
        image: "/img/land14.gif",
        // Perl hako-map.cgi:1100
        alt:
          isJa && settings.ruleset === "qhako"
            ? "海(浅瀬)"
            : locale.lands.seaShallowAlt,
        symbol,
        tileClass: "bg-[#66cccc] text-[#004466] border-[#44aaaa]",
      };
    }
    // 海
    return {
      image: "/img/land0.gif",
      alt: locale.lands.name(kind, value),
      symbol,
      tileClass: "bg-[#3399cc] text-[#cceeff] border-[#2288bb]",
    };
  }

  if (kind === Lands.Waste) {
    if (value >= 10) {
      // 温泉
      return {
        image: "/img/land18.gif",
        alt: isJa ? `温泉(毎秒${value}リットル)` : `Hot Spring (${value} L/s)`,
        symbol,
        tileClass: "bg-[#eeaa77] text-[#552200] border-[#cc8855]",
      };
    }
    // 荒地（value === 1 は着弾点）
    return {
      image: value === 1 ? "/img/land13.gif" : "/img/land1.gif",
      alt: locale.lands.name(kind, value),
      symbol,
      tileClass: "bg-[#d2b48c] text-[#553311] border-[#b09068]",
    };
  }

  if (kind === Lands.Plains) {
    return {
      image: "/img/land2.gif",
      alt: locale.lands.name(kind, value),
      symbol,
      tileClass: "bg-[#99ee99] text-[#115511] border-[#77cc77]",
    };
  }

  if (kind === Lands.Forest) {
    return {
      image: "/img/land6.gif",
      alt: locale.format.forestAlt(value),
      symbol,
      tileClass: "bg-[#339933] text-[#ffffff] border-[#227722]",
    };
  }

  if (kind === Lands.Town) {
    let image = "/img/land3.gif";
    if (value >= 100) {
      image = "/img/land5.gif";
    } else if (value >= 30) {
      image = "/img/land4.gif";
    }
    const label = locale.lands.name(kind, value);
    return {
      image,
      alt: locale.format.townAlt(label, value),
      symbol,
      tileClass: "bg-[#ffcc66] text-[#663300] border-[#ddaa44]",
    };
  }

  if (kind === Lands.Base) {
    const level = expToLevel(
      Lands.Base,
      value,
      getEffectiveBaseLevelUp(settings),
      getEffectiveSBaseLevelUp(settings),
      false,
    );
    return {
      image: "/img/land9.gif",
      alt: locale.format.baseAlt(level, value),
      symbol,
      tileClass: "bg-[#dd6666] text-[#ffffff] border-[#bb4444]",
    };
  }

  if (kind === Lands.Mountain) {
    if (value > 0) {
      return {
        image: "/img/land15.gif",
        alt: locale.format.mountainMineAlt(value),
        symbol,
        tileClass: "bg-[#998877] text-[#ffffcc] border-[#776655]",
      };
    }
    return {
      image: "/img/land11.gif",
      alt: locale.lands.name(kind, value),
      symbol,
      tileClass: "bg-[#888888] text-[#ffffff] border-[#666666]",
    };
  }

  if (kind === Lands.Farm) {
    return {
      image: "/img/land7.gif",
      alt: locale.format.facilityAlt(locale.lands.name(kind, value), value),
      symbol,
      tileClass: "bg-[#aadd55] text-[#224400] border-[#88bb33]",
    };
  }

  if (kind === Lands.Factory) {
    return {
      image: "/img/land8.gif",
      alt: locale.format.facilityAlt(locale.lands.name(kind, value), value),
      symbol,
      tileClass: "bg-[#bbbbcc] text-[#222233] border-[#9999aa]",
    };
  }

  if (kind === Lands.Sbase) {
    const level = expToLevel(
      Lands.Sbase,
      value,
      getEffectiveBaseLevelUp(settings),
      getEffectiveSBaseLevelUp(settings),
      false,
    );
    return {
      image: "/img/land12.gif",
      alt: locale.format.sbaseAlt(level, value),
      symbol,
      tileClass: "bg-[#336699] text-[#ffffff] border-[#224477]",
    };
  }

  if (kind === Lands.Defence) {
    const baseName = locale.lands.name(kind, value);
    const alt =
      settings.ruleset === "qhako"
        ? getDefenceLabel(value, isJa, baseName)
        : baseName;
    const isFogDefence = value === 20 || value === 21;
    return {
      image: "/img/land10.gif",
      alt,
      symbol,
      tileClass: isFogDefence
        ? "bg-[#77aaaa] text-[#ffffff] border-[#558888]"
        : "bg-[#66bb99] text-[#003322] border-[#449977]",
    };
  }

  if (kind === Lands.Haribote) {
    if (value > 0 && settings.ruleset === "qhako") {
      const monsterKind = Math.floor(value / 100);
      const hp = value - monsterKind * 100;
      const special = settings.monsterSpecial[monsterKind];
      let imgFile = settings.monsterImage[monsterKind] ?? "monster0.gif";
      if (
        turn !== undefined &&
        ((special === 3 && turn % 2 === 1) || (special === 4 && turn % 2 === 0))
      ) {
        imgFile = settings.monsterImage2[monsterKind] || imgFile;
      }
      // Perl hako-map.cgi:1298-1310: オーナー画面のハリボテいのら(kind=26含む)は怪獣名(体力HP)を表示し荒地擬態しない
      const name =
        locale.monsters[monsterKind] ?? settings.monsterName[monsterKind] ?? "";
      const trait = options?.tourist
        ? monsterTraitSuffix(monsterKind, special, isJa)
        : "";
      return {
        image: `/img/${imgFile}`,
        alt: `${locale.format.monsterAlt(name, hp)}${trait}`,
        symbol,
        tileClass: "bg-[#66bb99] text-[#003322] border-[#449977]",
      };
    }
    return {
      image: "/img/land10.gif",
      alt: locale.lands.name(kind, value),
      symbol,
      tileClass: "bg-[#66bb99] text-[#003322] border-[#449977]",
    };
  }

  if (kind === Lands.Oil) {
    if (value === 5) {
      return {
        image: "/img/land25.gif",
        alt: isJa ? "海底防衛施設" : "Undersea Defence",
        symbol,
        tileClass: "bg-[#556688] text-[#ffffff] border-[#334466]",
      };
    }
    if (value === 6) {
      return {
        image: "/img/land49.gif",
        alt: isJa ? "海底デストラップ" : "Undersea Deathtrap",
        symbol,
        tileClass: "bg-[#556688] text-[#ffffff] border-[#334466]",
      };
    }
    if (value === 7) {
      return {
        image: "/img/land35.gif",
        alt: isJa ? "海底消防署" : "Undersea Fire Station",
        symbol,
        tileClass: "bg-[#556688] text-[#ffffff] border-[#334466]",
      };
    }
    if (value >= 35) {
      return {
        image: "/img/land19.gif",
        alt: isJa
          ? `海底都市(${value}${settings.unitPop}${seaCitySuffix})`
          : `Undersea City (${value}00)`,
        symbol,
        tileClass: "bg-[#3377bb] text-[#ffffcc] border-[#115599]",
      };
    }
    if (value >= 10) {
      return {
        image: "/img/land20.gif",
        alt: isJa
          ? `海底農場(${value}0${settings.unitPop}規模)`
          : `Undersea Farm (${value}000)`,
        symbol,
        tileClass: "bg-[#339977] text-[#ffffff] border-[#117755]",
      };
    }
    return {
      image: "/img/land16.gif",
      alt: locale.lands.name(kind, value),
      symbol,
      tileClass: "bg-[#444466] text-[#ffcc44] border-[#222244]",
    };
  }

  if (kind === Lands.Monument) {
    return {
      image: `/img/${settings.monumentImage[value] ?? "monument0.gif"}`,
      alt: locale.monuments[value] ?? locale.monumentFallback,
      symbol,
      tileClass: "bg-[#cc99ee] text-[#330055] border-[#aa77cc]",
    };
  }

  if (kind === Lands.Monster) {
    const stride = settings.ruleset === "qhako" ? 100 : 10;
    const monsterKind = Math.floor(value / stride);
    const hp = value - monsterKind * stride;
    const special = settings.monsterSpecial[monsterKind];
    let imgFile = settings.monsterImage[monsterKind] ?? "monster0.gif";
    if (
      turn !== undefined &&
      ((special === 3 && turn % 2 === 1) || (special === 4 && turn % 2 === 0))
    ) {
      imgFile = settings.monsterImage2[monsterKind] || imgFile;
    }
    if (settings.ruleset === "qhako" && monsterKind === 26) {
      // 迷彩いのら: 観光・オーナー問わず荒地擬態
      return {
        image: `/img/${imgFile}`,
        alt: isJa ? "荒地" : "Wasteland",
        symbol: locale.lands.symbol(Lands.Waste, 0),
        tileClass: "bg-[#d2b48c] text-[#553311] border-[#b09068]",
      };
    }
    const name =
      locale.monsters[monsterKind] ?? settings.monsterName[monsterKind] ?? "";
    const trait =
      options?.tourist && settings.ruleset === "qhako"
        ? monsterTraitSuffix(monsterKind, special, isJa)
        : "";
    return {
      image: `/img/${imgFile}`,
      alt: `${locale.format.monsterAlt(name, hp)}${trait}`,
      symbol,
      tileClass: "bg-[#cc2222] text-[#ffffff] border-[#991111]",
    };
  }

  if (kind >= 15 && kind <= 51) {
    const isSeaFacility = kind === Lands.Breakwater || kind === Lands.SMonument;
    const isHazard =
      kind === Lands.Osen ||
      kind === Lands.Slum ||
      kind === Lands.KInora ||
      kind === Lands.Deathtrap;
    let alt = locale.lands.name(kind, value);
    let image = QHAKO_LAND_IMAGE[kind] ?? `/img/land${kind}.gif`;

    if (kind === Lands.Slum) {
      alt = isJa
        ? `スラム街(${value}${settings.unitPop})`
        : `Slum (${value}00)`;
    } else if (kind === Lands.Tower) {
      alt = isJa
        ? // Perl hako-map.cgi:1181-1183: 案内の見出しは「商業」
          `${options?.tourist ? "商業" : "商業ビル"}(${value}0${settings.unitPop}規模)`
        : `Commercial Tower (${value}000)`;
    } else if (kind === Lands.Port) {
      alt = isJa
        ? `港(${value}0${settings.unitPop}規模)`
        : `Port (${value}000)`;
    } else if (kind === Lands.Tcity) {
      alt = isJa
        ? `商業都市(300${settings.unitPop} ${value}0${settings.unitPop}規模)`
        : `Commercial City (30000 / ${value}000)`;
    } else if (kind === Lands.Seisei) {
      if (value === 10) {
        alt = isJa ? "銅精製場" : "Copper Refinery";
      } else if (value === 30) {
        alt = isJa ? "金精製場" : "Gold Refinery";
      } else {
        alt = isJa ? "石炭精製場" : "Coal Refinery";
      }
    } else if (kind === Lands.Bank) {
      alt = isJa
        ? `銀行(投資額${value}000${settings.unitMoney})`
        : `Bank (Investment ${value}000)`;
    } else if (kind === Lands.Fire) {
      if (value >= 10) {
        image = "/img/land37.gif";
        alt = isJa ? "S消防署" : "S Fire Station";
      } else {
        image = "/img/land34.gif";
        alt = isJa ? "消防署" : "Fire Station";
      }
    } else if (kind === Lands.Breakwater) {
      image = value === 1 ? "/img/land59.gif" : "/img/land59_2.gif";
      alt = isJa ? "防波堤" : "Breakwater";
    } else if (kind === Lands.Myhome) {
      if (value > 10) {
        image = "/img/land53.gif";
        alt = isJa ? "マイホーム(豪邸)" : "My Home (Mansion)";
      } else if (value > 5) {
        image = "/img/land52.gif";
        alt = isJa ? "マイホーム(池付)" : "My Home (With Pond)";
      } else {
        image = "/img/land51.gif";
        alt = isJa ? "マイホーム(２階建)" : "My Home (2-Story)";
      }
    } else if (kind === Lands.Warp) {
      if (value > 0) {
        const destName = options?.islandNameMap?.get(value);
        // Perl hako-map.cgi:1254: 行き先の島がもう無いときは、名前が空のまま「島」だけが出る
        const destLabel =
          destName || options?.islandNameMap
            ? locale.format.islandName(destName ?? "").trim()
            : `#${value}`;
        alt = isJa ? `転移装置 (${destLabel})` : `Warp Gate (${destLabel})`;
      } else {
        alt = isJa ? "転移装置" : "Warp Gate";
      }
    } else if (kind === Lands.WarpR) {
      const dir = (isJa ? WARP_DIRS_JA : WARP_DIRS_EN)[value];
      alt = dir
        ? isJa
          ? `転移先装置 (${dir})`
          : `Warp Receiver (${dir})`
        : isJa
          ? "転移先装置"
          : "Warp Receiver";
    } else if (kind === Lands.Osen) {
      alt = isJa ? `汚染土壌(LV${value})` : `Polluted Soil (LV${value})`;
    } else if (kind === Lands.Deathtrap) {
      alt = isJa ? `デストラップ(LV${value})` : `Deathtrap (LV${value})`;
    } else if (kind === Lands.KInora) {
      const spec = bigMonsterSpec(value);
      image =
        spec.landKind >= 0 &&
        spec.landKind <= 2 &&
        spec.pos >= 0 &&
        spec.pos <= 6
          ? `/img/kinora${spec.landKind}${spec.pos}.gif`
          : "/img/kinora.gif";
      alt =
        spec.pos === 0
          ? isJa
            ? `怪獣究想いのら(体力${spec.hp})(残${spec.limit})`
            : `K-Inora (HP:${spec.hp}, Left:${spec.limit})`
          : isJa
            ? "怪獣究想いのら"
            : "K-Inora";
    } else if (kind === Lands.Hugecity) {
      if (value < 50) {
        image = "/img/land60.gif";
        alt = isJa ? "超巨大都市(中心)" : "Huge City (Center)";
      } else if (value < 60) {
        image = "/img/land61.gif";
        alt = isJa ? "超巨大都市(都市)" : "Huge City (Urban)";
      } else if (value < 70) {
        image = "/img/land62.gif";
        alt = isJa ? "超巨大都市(工場)" : "Huge City (Factory)";
      } else if (value < 80) {
        image = "/img/land63.gif";
        alt = isJa ? "超巨大都市(商業)" : "Huge City (Commercial)";
      } else {
        image = "/img/land64.gif";
        alt = isJa ? "超巨大都市(農場)" : "Huge City (Farm)";
      }
    } else if (kind === Lands.Megacity) {
      if (value >= 1 && value <= 6) {
        const dir = (isJa ? MEGA_DIRS_JA : MEGA_DIRS_EN)[value];
        image =
          value === 1 || value === 4
            ? "/img/land42.gif"
            : value === 3 || value === 6
              ? "/img/land43.gif"
              : "/img/land41.gif";
        alt = isJa ? `巨大都市−${dir}` : `Mega City (${dir})`;
      } else {
        image =
          value >= 1000
            ? "/img/land43.gif"
            : value >= 500
              ? "/img/land42.gif"
              : "/img/land41.gif";
      }
    } else if (kind === Lands.Megatower) {
      if (value >= 1 && value <= 6) {
        const dir = (isJa ? MEGA_DIRS_JA : MEGA_DIRS_EN)[value];
        image =
          value === 2
            ? "/img/land45.gif"
            : value === 5
              ? "/img/land44.gif"
              : "/img/land46.gif";
        alt = isJa ? `巨大ビル−${dir}` : `Mega Tower (${dir})`;
      } else {
        image = "/img/land46.gif";
      }
    } else if (kind === Lands.MegaFact) {
      if (value >= 1 && value <= 6) {
        const dir = (isJa ? MEGA_DIRS_JA : MEGA_DIRS_EN)[value];
        alt = isJa ? `巨大工場−${dir}` : `Mega Factory (${dir})`;
      }
    } else if (kind === Lands.MegaFarm) {
      if (value >= 1 && value <= 6) {
        const dir = (isJa ? MEGA_DIRS_JA : MEGA_DIRS_EN)[value];
        alt = isJa ? `巨大農場−${dir}` : `Mega Farm (${dir})`;
      }
    } else if (kind === Lands.Trump) {
      if (value < 1 || value > 14) {
        image = "/img/trump0.gif";
        alt = isJa ? "トランプ裏" : "Trump (Back)";
      } else {
        image = `/img/trump${value}.gif`;
        alt =
          value === 14
            ? isJa
              ? "トランプジョーカー"
              : "Trump Joker"
            : isJa
              ? `トランプ${value}`
              : `Trump ${value}`;
      }
    } else if (kind === Lands.Flower) {
      const lv = value < 1 || value > 13 ? 1 : value;
      image = `/img/flower${lv}.gif`;
      alt = lv === 13 ? (isJa ? "サボテン" : "Cactus") : isJa ? "花" : "Flower";
    } else if (kind === Lands.Fuji) {
      const lv = Math.max(0, Math.min(2, value));
      image = `/img/fuji/fuji${lv + 1}.gif`;
    } else if (kind === Lands.SMonument) {
      image = `/img/smonument${value % 2}.gif`;
    }

    return {
      image,
      alt,
      symbol,
      tileClass: isSeaFacility
        ? "bg-[#3377aa] text-[#ffffff] border-[#225588]"
        : isHazard
          ? "bg-[#884444] text-[#ffffff] border-[#662222]"
          : "bg-[#77bb77] text-[#113311] border-[#559955]",
    };
  }

  if (kind >= 101 && kind <= 116) {
    const shipIdx = kind - 100;
    const numStr = String(shipIdx).padStart(2, "0");
    const { order, hp, ownerId } = shipSpec(value);
    const isOwnShip =
      Boolean(options?.viewerIslandId) &&
      ownerId > 0 &&
      ownerId === options?.viewerIslandId;
    const orderLabel =
      (isJa ? SHIP_ORDERS_JA : SHIP_ORDERS_EN)[order] ?? String(order);
    const underName =
      data.kind2 === Lands.Town
        ? locale.lands.name(Lands.Oil, Math.max(35, data.value2 ?? 35))
        : data.kind2 === Lands.Farm
          ? locale.lands.name(
              Lands.Oil,
              Math.min(34, Math.max(10, data.value2 ?? 10)),
            )
          : data.kind2 !== undefined
            ? locale.lands.name(data.kind2, data.value2 ?? 0)
            : "";
    const underHint = isOwnShip && underName ? ` / ${underName}` : "";

    if (kind === Lands.GhostShip) {
      return {
        image: "/img/land0.gif",
        alt: locale.lands.name(Lands.Sea, 0),
        symbol: locale.lands.symbol(Lands.Sea, 0),
        tileClass: "bg-[#3399cc] text-[#cceeff] border-[#2288bb]",
        isOwnShip: false,
      };
    }

    if (kind === Lands.BalloonS) {
      const bIdx = Math.max(1, Math.min(6, hp || 1));
      return {
        image: `/img/ship16${bIdx}.gif`,
        alt: locale.lands.name(kind, value),
        symbol,
        tileClass: "bg-[#226699] text-[#ffffff] border-[#114477]",
        isOwnShip: false,
      };
    }

    const baseName = locale.lands.name(kind, value);
    let alt: string;
    if (isOwnShip) {
      const ownerName = options?.islandNameMap?.get(ownerId);
      const ownerLabel = ownerName
        ? locale.format.islandName(ownerName)
        : `#${ownerId}`;
      alt = `${baseName}(${ownerLabel} H${hp})(${orderLabel})${underHint}`;
    } else {
      // 他島船は所属IDを隠し、HPと指令状態のみ表示
      alt = `${baseName}(H${hp})(${orderLabel})`;
    }

    const image =
      isOwnShip && MSHIP_AVAILABLE.has(shipIdx)
        ? `/img/mship${numStr}.gif`
        : `/img/ship${numStr}.gif`;

    return {
      image,
      alt,
      symbol,
      tileClass: isOwnShip
        ? "bg-[#1e88a8] text-[#e0f7fa] border-[#00acc1]"
        : "bg-[#226699] text-[#ffffff] border-[#114477]",
      isOwnShip,
    };
  }

  return {
    image: "/img/land0.gif",
    alt: String(kind),
    symbol: "?",
    tileClass: "bg-[#cccccc] text-[#333333] border-[#999999]",
  };
}
