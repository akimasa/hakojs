import { expToLevel, lands as Lands } from "../../core/lands";
import settings, { RULESET_PRESETS } from "../../core/settings";
import type { LocaleBundle } from "../../i18n";
import { monsterTraitSuffix } from "./monsterSpecial";

export interface SubmapCell {
  kind: number;
  value: number;
  value2?: number;
  nation?: number;
  dis?: number;
  dissatisfaction?: number;
}

export interface SubmapCellMeta {
  image: string;
  alt: string;
  symbol: string;
  tileClass: string;
}

export interface SpaceCellMetaOptions {
  baseLevelUp?: number[];
  sBaseLevelUp?: number[];
}

const SAT_NAMES_JA: readonly string[] = [
  "気象衛星",
  "観測衛星",
  "迎撃衛星",
  "軍事衛星",
  "防衛衛星",
];

const SAT_NAMES_EN: readonly string[] = [
  "Weather Satellite",
  "Recon Satellite",
  "Intercept Satellite",
  "Military Satellite",
  "Defence Satellite",
];

// Perl hako-map.cgi:2008-2011 MONSTER32..35 準拠
const SPACE_MONSTER_DESC_JA: Readonly<Record<number, string>> = {
  32: "ごく一般的な宇宙怪獣",
  33: "動きが素早くそこそこ耐久力がある宇宙怪獣",
  34: "動きがとても素早い宇宙怪獣",
  35: "耐久力が高い宇宙怪獣",
};

const SPACE_MONSTER_DESC_EN: Readonly<Record<number, string>> = {
  32: "Typical space monster",
  33: "Fast-moving space monster with moderate durability",
  34: "Very fast-moving space monster",
  35: "High-durability space monster",
};

const DEFAULT_BASE_LEVEL_UP = [20, 60, 120, 200, 250];
const DEFAULT_SBASE_LEVEL_UP = [50, 200, 250];

function formatDissatisfaction(dis: number, isJa: boolean): string {
  if (dis > 100) return isJa ? "(不満頂点)" : " (Critical Unrest)";
  if (dis > 45) return isJa ? "(不満)" : " (Unrest)";
  if (dis > 30) return isJa ? "(やや不満)" : " (Mild Unrest)";
  return "";
}

// Perl hako-map.cgi:1067-1075: 所有する島がもう無いときは「所属不明島」
function formatOwnerName(name: string | undefined, locale: LocaleBundle) {
  if (name) return locale.format.islandName(name);
  return locale.code === "ja"
    ? locale.format.islandName("所属不明")
    : "Unknown";
}

export function getOceanCellMeta(
  cell: SubmapCell,
  islandNameMap: ReadonlyMap<number, string>,
  locale: LocaleBundle,
  turn?: number,
  showMonsterTraits = false,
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
    // Perl hako-map.cgi:1689-1695
    const islandName = formatOwnerName(islandNameMap.get(value), locale);
    return {
      image: "/img/ocean_20.gif",
      alt: islandName,
      symbol: islandName.slice(0, 2),
      tileClass: "bg-[#55bb55] text-white font-bold border-[#3377aa]",
    };
  }

  if (kind === Lands.OceanMonster) {
    // Perl hako-map.cgi:1616-1638 / submaps.ts:472-474: mKind * 100 + hp をデコード
    // レガシー未エンコード値 (< 100) はシーいのら (kind=9) として扱う
    const encoded = value >= 100;
    const mKind = encoded ? Math.floor(value / 100) : 9;
    const hp = encoded ? value % 100 : value;
    const qhakoPreset = RULESET_PRESETS.qhako;
    const monsterImages =
      settings.monsterImage.length > mKind
        ? settings.monsterImage
        : (qhakoPreset.monsterImage ?? []);
    const monsterImages2 =
      settings.monsterImage2.length > mKind
        ? settings.monsterImage2
        : (qhakoPreset.monsterImage2 ?? []);
    const monsterSpecials =
      settings.monsterSpecial.length > mKind
        ? settings.monsterSpecial
        : (qhakoPreset.monsterSpecial ?? []);
    const monsterNames =
      settings.monsterName.length > mKind
        ? settings.monsterName
        : (qhakoPreset.monsterName ?? []);

    const special = monsterSpecials[mKind] ?? 0;
    let imgFile = monsterImages[mKind] ?? "monster10.gif";
    if (
      turn !== undefined &&
      ((special === 3 && turn % 2 === 1) || (special === 4 && turn % 2 === 0))
    ) {
      imgFile = monsterImages2[mKind] || imgFile;
    }
    const name =
      locale.monsters[mKind] ??
      monsterNames[mKind] ??
      locale.lands.name(kind, value);
    const trait = showMonsterTraits
      ? monsterTraitSuffix(mKind, special, locale.code === "ja")
      : "";
    return {
      image: `/img/${imgFile}`,
      alt: `${locale.format.monsterAlt(name, hp)}${trait}`,
      symbol: `K(${hp})`,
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

  // Perl hako-map.cgi:1082-1089: 海域マップの海セルで nation > 0 なら 海(○○島) を表示
  const ownerId = cell.nation ?? 0;
  const seaBase = locale.lands.name(Lands.Sea, 0);
  let seaAlt = seaBase;
  if (ownerId > 0) {
    const ownerLabel = formatOwnerName(islandNameMap?.get(ownerId), locale);
    seaAlt = `${seaBase}(${ownerLabel})`;
  }
  return {
    image: "/img/land0.gif",
    alt: seaAlt,
    symbol: "~",
    tileClass: "bg-[#3388bb] text-[#cceeff] border-[#3377aa]",
  };
}

export function getSpaceCellMeta(
  cell: SubmapCell,
  locale: LocaleBundle,
  islandNameMap?: ReadonlyMap<number, string>,
  options?: SpaceCellMetaOptions,
): SubmapCellMeta {
  const { kind, value, nation } = cell;
  const isJa = locale.code === "ja";
  const symbol = locale.lands.symbol(kind, value);
  // Perl hako-map.cgi:1723-1778: 施設名・数値・所有者の間に空白を入れない(基地の「レベル」の前だけ入る)
  const sp = isJa ? "" : " ";
  const ownerSuffix = nation
    ? `${sp}(${formatOwnerName(islandNameMap?.get(nation), locale)})`
    : "";
  // Perl hako-map.cgi:1780-1789 / submaps.ts:80-86:
  // SpaceSatellite は value2 に燃料を保持するため dis のみ参照し、他の宇宙施設は value2 の不満度も参照する
  const disValue =
    kind === Lands.SpaceSatellite
      ? (cell.dis ?? cell.dissatisfaction ?? 0)
      : (cell.dis ?? cell.dissatisfaction ?? cell.value2 ?? 0);
  const disSuffix = formatDissatisfaction(disValue, isJa);

  if (kind === Lands.Sea) {
    return {
      image: "/img/cosmo1.gif",
      alt: isJa ? "虚無" : "Void",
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
    const unitName =
      value === 20
        ? isJa
          ? "宇宙破壊ユニット"
          : "Space Demolition Unit"
        : value === 1
          ? isJa
            ? "宇宙建設中ユニット"
            : "Space Unit (Building)"
          : value === 10
            ? isJa
              ? "宇宙ユニット"
              : "Space Unit"
            : isJa
              ? "宇宙基礎ユニット"
              : "Space Base Unit";
    return {
      image,
      alt: `${unitName}${ownerSuffix}${disSuffix}`,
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
    const cityName =
      value < 30
        ? isJa
          ? "宇宙村"
          : "Space Village"
        : value < 100
          ? isJa
            ? "宇宙町"
            : "Space Town"
          : isJa
            ? "宇宙都市"
            : "Space City";
    return {
      image,
      alt: `${cityName}${sp}(${isJa ? locale.format.pop(value) : `${value}00`})${ownerSuffix}${disSuffix}`,
      symbol,
      tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
    };
  }

  if (kind === Lands.SpaceFarm) {
    return {
      image: "/img/cosmo10.gif",
      alt: `${isJa ? "宇宙農場" : "Space Farm"}${sp}(${isJa ? `${value}000人規模` : `${value}000`})${ownerSuffix}${disSuffix}`,
      symbol,
      tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
    };
  }

  if (kind === Lands.SpaceFactory) {
    return {
      image: "/img/cosmo11.gif",
      alt: `${isJa ? "宇宙工場" : "Space Factory"}${sp}(${isJa ? `${value}000人規模` : `${value}000`})${ownerSuffix}${disSuffix}`,
      symbol,
      tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
    };
  }

  if (kind === Lands.SpaceBase) {
    const level = expToLevel(
      Lands.SpaceBase,
      value,
      options?.baseLevelUp ?? DEFAULT_BASE_LEVEL_UP,
      options?.sBaseLevelUp ?? DEFAULT_SBASE_LEVEL_UP,
      false,
    );
    return {
      image: "/img/cosmo12.gif",
      alt: `${isJa ? "宇宙ミサイル基地" : "Space Missile Base"} (${isJa ? `レベル ${level}/経験値` : `Lv${level}/EXP`} ${value})${ownerSuffix}${disSuffix}`,
      symbol,
      tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
    };
  }

  if (kind === Lands.SpaceDefence) {
    return {
      image: "/img/cosmo14.gif",
      alt: `${isJa ? "宇宙防衛施設" : "Space Defence"}${ownerSuffix}${disSuffix}`,
      symbol,
      tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
    };
  }

  if (kind === Lands.SpaceSatellite) {
    // Perl hako-map.cgi:1766-1774 / submaps.ts:
    // hakojs 標準は value=satIdx(0..4), value2=EN。Perl 形式 (value>=1000) 互換も維持する
    const isPerlEncoded = value >= 1000;
    const rawIdx = isPerlEncoded ? Math.floor(value / 1000) : value;
    const satIdx = Math.max(0, Math.min(4, rawIdx));
    const energy =
      cell.value2 !== undefined
        ? cell.value2
        : isPerlEncoded
          ? value % 1000
          : 0;
    const satName = (isJa ? SAT_NAMES_JA : SAT_NAMES_EN)[satIdx];
    return {
      image: `/img/cosmo${20 + satIdx}.gif`,
      alt: `${satName}${sp}(${energy}EN)${ownerSuffix}${disSuffix}`,
      symbol,
      tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
    };
  }

  if (kind === Lands.Monster) {
    const mKind = Math.floor(value / 100);
    const hp = value % 100;
    const cIdx = (mKind % 4) + 1;
    const monsterName =
      locale.monsters[mKind] ?? (isJa ? "宇宙怪獣" : "Space Monster");
    const desc = (isJa ? SPACE_MONSTER_DESC_JA : SPACE_MONSTER_DESC_EN)[mKind];
    const descSuffix = desc ? ` - ${desc}` : "";
    return {
      image: `/img/cmonster${cIdx}.gif`,
      alt: `${monsterName} (${isJa ? `体力${hp}` : `HP:${hp}`})${ownerSuffix}${descSuffix}`,
      symbol,
      tileClass: "border-[#883344] bg-[#331122] text-[#ffcccc]",
    };
  }

  return {
    image: "/img/cosmo1.gif",
    alt: `${locale.lands.name(kind, value)}${ownerSuffix}${disSuffix}`,
    symbol,
    tileClass: "border-[#445588] bg-[#1a2244] text-[#cceeff]",
  };
}
