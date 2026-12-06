import { expToLevel, lands as Lands } from "../../core/lands";
import type { LocaleBundle } from "../../i18n";
import type { LandCell, SummarySettings } from "./api";

export interface LandMeta {
  image: string;
  alt: string;
  symbol: string;
  tileClass: string;
  isFog?: boolean;
  isOwnShip?: boolean;
}

export interface LandMetaOptions {
  myhomeImage?: string;
  viewerIslandId?: number;
}

export const WEATHER_ICON_URLS: readonly string[] = [
  "/img/weather/kaisei.gif",
  "/img/weather/hare.gif",
  "/img/weather/kumori.gif",
  "/img/weather/noumu.gif",
  "/img/weather/ame.gif",
  "/img/weather/ooame.gif",
];

export function getUndergroundImage(kind: number): string {
  switch (kind) {
    case 1:
      return "/img/ug_hasigo.gif";
    case 4:
      return "/img/ug_tosi.gif";
    case 5:
      return "/img/ug_farm.gif";
    case 6:
      return "/img/ug_fact.gif";
    case 7:
      return "/img/ug_kiti.gif";
    case 8:
      return "/img/ug_oil.gif";
    default:
      return "/img/ug.gif";
  }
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
      return value >= 20
        ? "/img/cosmo6.gif"
        : value >= 10
          ? "/img/cosmo5.gif"
          : "/img/cosmo4.gif";
    case Lands.SpaceCity:
      return "/img/cosmo7.gif";
    case Lands.SpaceFarm:
      return "/img/cosmo10.gif";
    case Lands.SpaceFactory:
      return "/img/cosmo11.gif";
    case Lands.SpaceBase:
      return "/img/cosmo12.gif";
    case Lands.SpaceDefence:
      return "/img/cosmo14.gif";
    case Lands.SpaceSatellite:
      return `/img/cosmo2${Math.abs(value) % 5}.gif`;
    case Lands.Monster:
      return `/img/cmonster${(Math.floor(value / 100) % 4) + 1}.gif`;
    default:
      return "/img/cosmo1.gif";
  }
}

const MSHIP_AVAILABLE = new Set([1, 2, 3, 4, 5, 9, 10, 11, 13, 14, 15]);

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

const DEFENCE_SUFFIXES = ["", " S", " SS", " ST", " SST", " 霧", " S霧"];

export function getLandMeta(
  data: LandCell,
  settings: SummarySettings,
  locale: LocaleBundle,
  turn?: number,
  options?: LandMetaOptions,
): LandMeta {
  if (data.fog) {
    return {
      image: "/img/land54.gif",
      alt: locale.code === "ja" ? "濃霧" : "Dense Fog",
      symbol: locale.code === "ja" ? "霧" : "Fog",
      tileClass: "bg-[#cfd8dc] text-[#455a64] border-[#90a4ae]",
      isFog: true,
    };
  }
  const { kind, value } = data;
  const symbol = locale.lands.symbol(kind, value);

  if (kind === Lands.Sea) {
    if (value >= 10) {
      // 養殖場
      return {
        image: "/img/land17.gif",
        alt: `${locale.lands.name(kind, value)} (${value})`,
        symbol,
        tileClass: "bg-[#2288aa] text-[#ffffff] border-[#116688]",
      };
    }
    if (value === 1) {
      // 浅瀬
      return {
        image: "/img/land14.gif",
        alt: locale.lands.seaShallowAlt,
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
        alt: `${locale.lands.name(kind, value)} (Lv${value - 9})`,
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
      settings.baseLevelUp,
      settings.sBaseLevelUp,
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
      settings.baseLevelUp,
      settings.sBaseLevelUp,
    );
    return {
      image: "/img/land12.gif",
      alt: locale.format.sbaseAlt(level, value),
      symbol,
      tileClass: "bg-[#336699] text-[#ffffff] border-[#224477]",
    };
  }

  if (kind === Lands.Defence || kind === Lands.Haribote) {
    const suffix =
      kind === Lands.Defence && settings.ruleset === "qhako"
        ? (DEFENCE_SUFFIXES[value] ?? "")
        : "";
    return {
      image: "/img/land10.gif",
      alt: `${locale.lands.name(kind, value)}${suffix}`,
      symbol,
      tileClass:
        value >= 5 && kind === Lands.Defence
          ? "bg-[#77aaaa] text-[#ffffff] border-[#558888]"
          : "bg-[#66bb99] text-[#003322] border-[#449977]",
    };
  }

  if (kind === Lands.Oil) {
    const isSubFacility = value >= 5;
    const tileClass =
      value >= 35
        ? "bg-[#3377bb] text-[#ffffcc] border-[#115599]"
        : value >= 10
          ? "bg-[#339977] text-[#ffffff] border-[#117755]"
          : value === 5 || value === 6 || value === 7
            ? "bg-[#556688] text-[#ffffff] border-[#334466]"
            : "bg-[#444466] text-[#ffcc44] border-[#222244]";
    const oilImg =
      value >= 35
        ? "/img/land49.gif"
        : value >= 10
          ? "/img/land35.gif"
          : value >= 5
            ? "/img/land25.gif"
            : "/img/land16.gif";
    return {
      image: oilImg,
      alt: isSubFacility
        ? `${locale.lands.name(kind, value)} (${value})`
        : locale.lands.name(kind, value),
      symbol,
      tileClass,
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
    const name =
      locale.monsters[monsterKind] ?? settings.monsterName[monsterKind] ?? "";
    const specialTag =
      special !== undefined && special > 0 ? ` [Sp.${special}]` : "";
    return {
      image: `/img/${imgFile}`,
      alt: `${locale.format.monsterAlt(name, hp)}${specialTag}`,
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
    const baseName = locale.lands.name(kind, value);
    const detail =
      value > 0 &&
      (kind === Lands.Tower ||
        kind === Lands.Port ||
        kind === Lands.Fire ||
        kind === Lands.Osen ||
        kind === Lands.Deathtrap ||
        kind === Lands.Seisei ||
        kind === Lands.Trump ||
        kind === Lands.Flower)
        ? ` (${value})`
        : "";
    let image = QHAKO_LAND_IMAGE[kind] ?? `/img/land${kind}.gif`;
    if (kind === Lands.Myhome) {
      image = options?.myhomeImage || `/img/land${51 + (value % 3)}.gif`;
    } else if (kind === Lands.Megacity) {
      image =
        value >= 1000
          ? "/img/land43.gif"
          : value >= 500
            ? "/img/land42.gif"
            : "/img/land41.gif";
    } else if (kind === Lands.Megatower) {
      image = value >= 150 ? "/img/land46.gif" : "/img/land45.gif";
    } else if (kind === Lands.Fire && value > 0) {
      image = "/img/land37.gif";
    } else if (kind === Lands.Breakwater && value > 0) {
      image = "/img/land59_2.gif";
    } else if (kind === Lands.Flower) {
      image = `/img/flower${(value % 13) + 1}.gif`;
    } else if (kind === Lands.Trump) {
      image = `/img/trump${value % 15}.gif`;
    } else if (kind === Lands.KInora) {
      image = "/img/kinora.gif";
    } else if (kind === Lands.Fuji) {
      image = "/img/fuji/fuji1.gif";
    } else if (kind === Lands.SMonument) {
      image = `/img/smonument${value % 2}.gif`;
    }
    return {
      image,
      alt: `${baseName}${detail}`,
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
    const hp = Math.floor((value % 10000) / 1000);
    const ownerId = value % 1000;
    const isOwnShip =
      Boolean(options?.viewerIslandId) && ownerId === options?.viewerIslandId;
    const underHint =
      isOwnShip && data.kind2 !== undefined
        ? ` / ${locale.lands.name(data.kind2, data.value2 ?? 0)}`
        : "";
    const shipInfo =
      hp > 0 || ownerId > 0
        ? ` (HP:${hp}${ownerId > 0 ? ` #${ownerId}` : ""})`
        : "";
    const image =
      isOwnShip && MSHIP_AVAILABLE.has(shipIdx)
        ? `/img/mship${numStr}.gif`
        : kind === Lands.BalloonS
          ? "/img/ship161.gif"
          : kind === Lands.GhostShip
            ? "/img/ship08.gif"
            : `/img/ship${numStr}.gif`;
    return {
      image,
      alt: `${locale.lands.name(kind, value)}${shipInfo}${underHint}`,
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
