import { lands as Lands } from "../../core/lands";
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
  turn?: number,
): LandMeta {
  const { kind, value } = data;

  if (kind === Lands.Sea) {
    if (value === 1) {
      return {
        image: "/img/land14.gif",
        alt: "海（浅瀬）",
        symbol: "浅",
        tileClass: "bg-cyan-700/80 text-cyan-100 border-cyan-500/40",
      };
    }
    return {
      image: "/img/land0.gif",
      alt: "海",
      symbol: "海",
      tileClass: "bg-sky-950/90 text-sky-400/70 border-sky-800/40",
    };
  }

  if (kind === Lands.Waste) {
    return {
      image: value === 1 ? "/img/land13.gif" : "/img/land1.gif",
      alt: "荒地",
      symbol: "荒",
      tileClass: "bg-stone-700/80 text-stone-200 border-stone-500/40",
    };
  }

  if (kind === Lands.Plains) {
    return {
      image: "/img/land2.gif",
      alt: "平地",
      symbol: "平",
      tileClass: "bg-lime-700/70 text-lime-100 border-lime-500/40",
    };
  }

  if (kind === Lands.Forest) {
    return {
      image: "/img/land6.gif",
      alt: value > 0 ? `森(${value}${settings.unitTree})` : "森",
      symbol: "森",
      tileClass: "bg-emerald-800/90 text-emerald-100 border-emerald-500/50",
    };
  }

  if (kind === Lands.Town) {
    let image = "/img/land3.gif";
    let label = "村";
    if (value >= 100) {
      image = "/img/land5.gif";
      label = "都市";
    } else if (value >= 3) {
      image = "/img/land4.gif";
      label = "町";
    }
    return {
      image,
      alt: `${label}(${value}${settings.unitPop})`,
      symbol: label[0],
      tileClass: "bg-amber-600/80 text-amber-50 border-amber-400/50",
    };
  }

  if (kind === Lands.Base) {
    return {
      image: "/img/land9.gif",
      alt: `ミサイル基地 (レベル/経験値 ${value})`,
      symbol: "基",
      tileClass: "bg-rose-800/85 text-rose-100 border-rose-500/50",
    };
  }

  if (kind === Lands.Mountain) {
    if (value > 0) {
      return {
        image: "/img/land15.gif",
        alt: `山(採掘場${value}0${settings.unitPop}規模)`,
        symbol: "鉱",
        tileClass: "bg-zinc-600/90 text-amber-200 border-amber-400/40",
      };
    }
    return {
      image: "/img/land11.gif",
      alt: "山",
      symbol: "山",
      tileClass: "bg-zinc-700/90 text-zinc-200 border-zinc-500/40",
    };
  }

  if (kind === Lands.Farm) {
    return {
      image: "/img/land7.gif",
      alt: `農場(${value}0${settings.unitPop}規模)`,
      symbol: "農",
      tileClass: "bg-green-600/80 text-green-50 border-green-400/50",
    };
  }

  if (kind === Lands.Factory) {
    return {
      image: "/img/land8.gif",
      alt: `工場(${value}0${settings.unitPop}規模)`,
      symbol: "工",
      tileClass: "bg-slate-600/90 text-slate-100 border-slate-400/50",
    };
  }

  if (kind === Lands.Sbase) {
    return {
      image: "/img/land12.gif",
      alt: `海底基地 (レベル/経験値 ${value})`,
      symbol: "潜",
      tileClass: "bg-indigo-900/90 text-indigo-100 border-indigo-400/50",
    };
  }

  if (kind === Lands.Defence || kind === Lands.Haribote) {
    return {
      image: "/img/land10.gif",
      alt: kind === Lands.Defence ? "防衛施設" : "ハリボテ",
      symbol: kind === Lands.Defence ? "防" : "張",
      tileClass: "bg-teal-700/85 text-teal-100 border-teal-400/50",
    };
  }

  if (kind === Lands.Oil) {
    return {
      image: "/img/land16.gif",
      alt: "海底油田",
      symbol: "油",
      tileClass: "bg-yellow-800/85 text-yellow-200 border-yellow-500/50",
    };
  }

  if (kind === Lands.Monument) {
    return {
      image: `/img/${settings.monumentImage[value] ?? "monument0.gif"}`,
      alt: settings.monumentName[value] ?? "記念碑",
      symbol: "碑",
      tileClass: "bg-purple-700/85 text-purple-100 border-purple-400/50",
    };
  }

  if (kind === Lands.Monster) {
    const monsterKind = Math.floor(value / 10);
    const special = settings.monsterSpecial[monsterKind];
    let imgFile = settings.monsterImage[monsterKind] ?? "monster0.gif";
    if (
      turn !== undefined &&
      ((special === 3 && turn % 2 === 1) || (special === 4 && turn % 2 === 0))
    ) {
      imgFile = settings.monsterImage2[monsterKind] || imgFile;
    }
    return {
      image: `/img/${imgFile}`,
      alt: settings.monsterName[monsterKind] ?? "怪獣",
      symbol: "獣",
      tileClass: "bg-red-700/90 text-red-100 border-red-400/60",
    };
  }

  return {
    image: "/img/land0.gif",
    alt: String(kind),
    symbol: "?",
    tileClass: "bg-slate-800 text-slate-300 border-slate-600",
  };
}
