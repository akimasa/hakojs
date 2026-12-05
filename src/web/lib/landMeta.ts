import { expToLevel, lands as Lands } from "../../core/lands";
import type { LocaleBundle } from "../../i18n";
import type { LandCell, SummarySettings } from "./api";

export interface LandMeta {
  image: string;
  alt: string;
  symbol: string;
  tileClass: string;
}

export function getLandMeta(
  data: LandCell,
  settings: SummarySettings,
  locale: LocaleBundle,
  turn?: number,
): LandMeta {
  const { kind, value } = data;
  const symbol = locale.lands.symbol(kind, value);

  if (kind === Lands.Sea) {
    if (value === 1) {
      return {
        image: "/img/land14.gif",
        alt: locale.lands.seaShallowAlt,
        symbol,
        tileClass: "bg-[#66cccc] text-[#004466] border-[#44aaaa]",
      };
    }
    return {
      image: "/img/land0.gif",
      alt: locale.lands.name(kind, value),
      symbol,
      tileClass: "bg-[#3399cc] text-[#cceeff] border-[#2288bb]",
    };
  }

  if (kind === Lands.Waste) {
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
    return {
      image: "/img/land10.gif",
      alt: locale.lands.name(kind, value),
      symbol,
      tileClass: "bg-[#66bb99] text-[#003322] border-[#449977]",
    };
  }

  if (kind === Lands.Oil) {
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
    const monsterKind = Math.floor(value / 10);
    const hp = value - monsterKind * 10;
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
    return {
      image: `/img/${imgFile}`,
      alt: locale.format.monsterAlt(name, hp),
      symbol,
      tileClass: "bg-[#cc2222] text-[#ffffff] border-[#991111]",
    };
  }

  return {
    image: "/img/land0.gif",
    alt: String(kind),
    symbol: "?",
    tileClass: "bg-[#cccccc] text-[#333333] border-[#999999]",
  };
}
