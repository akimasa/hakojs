import { lands as Lands } from "../../core/lands";
import type { LocaleBundle } from "../../i18n";

export interface SubmapCell {
  kind: number;
  value: number;
  nation?: number;
}

export interface SubmapCellMeta {
  image: string;
  alt: string;
  symbol: string;
  tileClass: string;
}

export function getOceanCellMeta(
  cell: SubmapCell,
  islandNameMap: ReadonlyMap<number, string>,
  locale: LocaleBundle,
): SubmapCellMeta {
  const { kind, value } = cell;

  if (kind === Lands.OceanIsland) {
    return {
      image: "/img/ocean_10.gif",
      alt: locale.lands.name(kind, value),
      symbol: locale.lands.symbol(kind, value),
      tileClass: "bg-[#66aa66] text-white border-[#448844]",
    };
  }

  if (kind === Lands.OceanPlayer) {
    const islandName = islandNameMap.get(value) ?? `#${value}`;
    return {
      image: "/img/ocean_20.gif",
      alt: islandName,
      symbol: islandName.slice(0, 2),
      tileClass: "bg-[#55bb55] text-white font-bold border-[#3377aa]",
    };
  }

  if (kind === Lands.OceanMonster) {
    return {
      image: "/img/monster6.gif",
      alt: `${locale.lands.name(kind, value)} (HP:${value})`,
      symbol: `K(${value})`,
      tileClass: "bg-[#cc3333] text-white font-bold border-[#991111]",
    };
  }

  if (kind === Lands.Monster) {
    return {
      image: "/img/monster0.gif",
      alt: locale.lands.name(kind, value),
      symbol: locale.lands.symbol(kind, value),
      tileClass: "bg-[#cc3333] text-white font-bold border-[#991111]",
    };
  }

  return {
    image: "/img/land0.gif",
    alt: locale.lands.name(Lands.Sea, 0),
    symbol: "~",
    tileClass: "bg-[#3388bb] text-[#cceeff] border-[#3377aa]",
  };
}

export function getSpaceCellMeta(
  cell: SubmapCell,
  locale: LocaleBundle,
  islandNameMap?: ReadonlyMap<number, string>,
): SubmapCellMeta {
  const { kind, value, nation } = cell;
  const symbol = locale.lands.symbol(kind, value);
  const ownerSuffix = nation
    ? ` (${islandNameMap?.get(nation) ?? `#${nation}`})`
    : "";

  if (kind === Lands.Sea) {
    return {
      image: "/img/cosmo1.gif",
      alt: locale.code === "ja" ? "虚無" : "Void",
      symbol: "·",
      tileClass: "border-[#1a1a3a] bg-[#08081a] text-[#445577]",
    };
  }

  if (kind === Lands.SpaceEarth) {
    return {
      image: "/img/cosmo2.gif",
      alt: locale.lands.name(kind, value),
      symbol,
      tileClass: "border-[#4488cc] bg-[#113366] text-[#cceeff]",
    };
  }

  if (kind === Lands.SpaceUnit) {
    const image =
      value === 20
        ? "/img/cosmo6.gif"
        : value === 1
          ? "/img/cosmo4.gif"
          : value === 10
            ? "/img/cosmo5.gif"
            : "/img/cosmo3.gif";
    return {
      image,
      alt: `${locale.lands.name(kind, value)}${ownerSuffix}`,
      symbol,
      tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
    };
  }

  if (kind === Lands.SpaceCity) {
    const image =
      value < 30
        ? "/img/cosmo7.gif"
        : value < 100
          ? "/img/cosmo8.gif"
          : "/img/cosmo9.gif";
    return {
      image,
      alt: `${locale.lands.name(kind, value)} (${value})${ownerSuffix}`,
      symbol,
      tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
    };
  }

  if (kind === Lands.SpaceFarm) {
    return {
      image: "/img/cosmo10.gif",
      alt: `${locale.lands.name(kind, value)} (${value})${ownerSuffix}`,
      symbol,
      tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
    };
  }

  if (kind === Lands.SpaceFactory) {
    return {
      image: "/img/cosmo11.gif",
      alt: `${locale.lands.name(kind, value)} (${value})${ownerSuffix}`,
      symbol,
      tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
    };
  }

  if (kind === Lands.SpaceBase) {
    return {
      image: "/img/cosmo12.gif",
      alt: `${locale.lands.name(kind, value)}${ownerSuffix}`,
      symbol,
      tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
    };
  }

  if (kind === Lands.SpaceDefence) {
    return {
      image: "/img/cosmo14.gif",
      alt: `${locale.lands.name(kind, value)}${ownerSuffix}`,
      symbol,
      tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
    };
  }

  if (kind === Lands.SpaceSatellite) {
    const rawIdx = value >= 1000 ? Math.floor(value / 1000) : value;
    const satIdx = Math.max(0, Math.min(4, rawIdx));
    return {
      image: `/img/cosmo${20 + satIdx}.gif`,
      alt: `${locale.lands.name(kind, value)}${ownerSuffix}`,
      symbol,
      tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
    };
  }

  if (kind === Lands.Monster) {
    const cIdx = (Math.floor(value / 100) % 4) + 1;
    return {
      image: `/img/cmonster${cIdx}.gif`,
      alt: `${locale.lands.name(kind, value)}${ownerSuffix}`,
      symbol,
      tileClass: "border-[#883344] bg-[#331122] text-[#ffcccc]",
    };
  }

  return {
    image: "/img/cosmo1.gif",
    alt: `${locale.lands.name(kind, value)}${ownerSuffix}`,
    symbol,
    tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
  };
}
