import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { PetMonster } from "../../core/Island";
import { sanitizePetImageUrl } from "../../core/lib";
import { RULESET_PRESETS } from "../../core/settings";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, type IslandNameItem } from "../lib/api";

export interface ExtendedPetMonster extends PetMonster {
  loses?: number;
  losses?: number;
  lose?: number;
  esa?: string | number;
  feed?: string | number;
  feedName?: string;
  bait?: string | number;
  stayIslandId?: number;
  stayIslandName?: string;
  opponentId?: number;
  opponentIslandName?: string;
  opponentName?: string;
  hardened?: boolean;
  skl?: number;
}

export interface MonsterEntry {
  islandId: number;
  islandName: string;
  monster: ExtendedPetMonster;
}

/**
 * monsterBattle.ts:464-610 の特殊技実装 (0..11) と完全一致するラベル配列。
 */
export const PET_SPECIAL_NAMES_JA: readonly string[] = [
  "通常攻撃", // 0
  "偶数ターン硬化", // 1
  "奇数ターン硬化", // 2
  "ジバクレイ転生", // 3
  "特殊なし", // 4
  "高速回避", // 5
  "鉄壁防御", // 6
  "必殺の一撃", // 7
  "自爆攻撃", // 8
  "必殺の隕石落し", // 9
  "能力無効", // 10
  "自動回復", // 11
];

export const PET_SPECIAL_NAMES_EN: readonly string[] = [
  "Normal", // 0
  "Even-Turn Harden", // 1
  "Odd-Turn Harden", // 2
  "Jibakurei Reincarnation", // 3
  "None", // 4
  "High-Speed Evade", // 5
  "Iron Guard", // 6
  "Critical Strike", // 7
  "Self-Destruct", // 8
  "Meteor Strike", // 9
  "Nullify Specials", // 10
  "Auto-Recover", // 11
];

export function resolvePetSpecialName(special: number, isJa: boolean): string {
  const labels = isJa ? PET_SPECIAL_NAMES_JA : PET_SPECIAL_NAMES_EN;
  return labels[special] ?? labels[0];
}

/**
 * Perl monsterlist.cgi:389, 402-408: 成長段階（幼年 < 12 / 壮年 < 25 / 老年 >= 25）
 */
export function resolveGrowthStageLabel(
  m: Pick<ExtendedPetMonster, "atk" | "def" | "spd" | "skl">,
  isJa: boolean,
): string {
  const total = m.atk + m.def + m.spd + (m.skl ?? 0);
  if (total < 12) return isJa ? "幼年" : "Young";
  if (total < 25) return isJa ? "壮年" : "Adult";
  return isJa ? "老年" : "Elder";
}

export function resolvePetLosses(m: ExtendedPetMonster): number | undefined {
  return m.loses ?? m.losses ?? m.lose;
}

export function resolveMonsterStatusAndOpponent(
  item: MonsterEntry,
  options: {
    islandNameMap: ReadonlyMap<number, string>;
    petByIslandId: ReadonlyMap<number, MonsterEntry>;
    formatIslandName: (name: string) => string;
    isJa: boolean;
  },
): { statusText: string; opponentText: string } {
  const { islandNameMap, petByIslandId, formatIslandName, isJa } = options;
  const m = item.monster;
  const oppId = m.opponentId ?? m.targetId;
  const hasOpp = oppId !== undefined && oppId > 0;
  const oppIslandRaw =
    m.opponentIslandName || (hasOpp ? islandNameMap.get(oppId) : undefined);
  const oppIslandLabel = oppIslandRaw
    ? formatIslandName(oppIslandRaw)
    : hasOpp
      ? `#${oppId}`
      : "";
  const oppPetName =
    m.opponentName ||
    (hasOpp ? petByIslandId.get(oppId)?.monster.name : "") ||
    "";

  if (!hasOpp && !m.away) {
    return {
      statusText: isJa ? "自島" : "Home",
      opponentText: "-",
    };
  }

  const stayIslandRaw =
    m.stayIslandName || (m.away ? oppIslandRaw : item.islandName);
  const stayIslandLabel = stayIslandRaw
    ? formatIslandName(stayIslandRaw)
    : m.away
      ? isJa
        ? "遠征先"
        : "Away"
      : formatIslandName(item.islandName);

  if (hasOpp) {
    const vsTarget = oppPetName || oppIslandLabel;
    return {
      statusText: isJa
        ? `${stayIslandLabel}で ${vsTarget} と戦闘中`
        : `Fighting ${vsTarget} at ${stayIslandLabel}`,
      opponentText:
        oppPetName && oppIslandLabel
          ? `${oppIslandLabel} (${oppPetName})`
          : oppPetName || oppIslandLabel,
    };
  }

  return {
    statusText: isJa ? "遠征中" : "Away",
    opponentText: "-",
  };
}

const QHAKO_MONSTER_IMAGES: readonly string[] =
  RULESET_PRESETS.qhako.monsterImage ?? [];
const QHAKO_MONSTER_IMAGES_HARD: readonly string[] =
  RULESET_PRESETS.qhako.monsterImage2 ?? [];
const QHAKO_MONSTER_SPECIAL: readonly number[] =
  RULESET_PRESETS.qhako.monsterSpecial ?? [];

function resolveMonsterImg(monster: ExtendedPetMonster, turn: number): string {
  const customUrl = sanitizePetImageUrl(monster.imageUrl);
  if (customUrl) {
    return customUrl;
  }
  const len = Math.max(1, QHAKO_MONSTER_IMAGES.length);
  const idx = Math.max(0, monster.kind) % len;
  const hardImg = QHAKO_MONSTER_IMAGES_HARD[idx] ?? "";
  const isHardened =
    Boolean(monster.hardened) ||
    (hardImg !== "" &&
      ((QHAKO_MONSTER_SPECIAL[idx] === 3 && turn % 2 === 1) ||
        (QHAKO_MONSTER_SPECIAL[idx] === 4 && turn % 2 === 0)));
  const file = isHardened && hardImg ? hardImg : QHAKO_MONSTER_IMAGES[idx];
  return `/img/${file || "monster0.gif"}`;
}

/**
 * Perl monsterlist.cgi:397: kind === 0（基本怪獣）のときは元怪獣名を空欄にする。
 */
export function resolveMonsterSpecies(
  kind: number,
  monsterNames: Readonly<Record<number, string>>,
): string {
  if (kind <= 0) {
    return "";
  }
  const len = Math.max(1, QHAKO_MONSTER_IMAGES.length);
  const idx = kind % len;
  return monsterNames[idx] ?? `#${kind}`;
}

export function MonstersPage() {
  const { localeCode, locale } = useI18n();
  const isJa = localeCode === "ja";
  const [monsters, setMonsters] = useState<MonsterEntry[] | null>(null);
  const [islands, setIslands] = useState<IslandNameItem[]>([]);
  const [turn, setTurn] = useState(1);

  useEffect(() => {
    async function load() {
      const [res, namesRes] = await Promise.all([
        apiClient.api.monsters.$get(),
        apiClient.api.islands.names.$get(),
      ]);
      if (res.ok) {
        const json = (await res.json()) as {
          monsters: MonsterEntry[];
          turn: number;
        };
        setMonsters(json.monsters);
        setTurn(json.turn);
      }
      if (namesRes.ok) {
        setIslands((await namesRes.json()) as IslandNameItem[]);
      }
    }
    void load();
  }, []);

  if (!monsters) {
    return <div>{locale.ui.loading}</div>;
  }

  const islandNameMap = new Map(islands.map((i) => [i.id, i.name]));
  const petByIslandId = new Map(monsters.map((item) => [item.islandId, item]));

  const resolveSpecies = (kind: number): string =>
    resolveMonsterSpecies(kind, locale.monsters);

  const resolveFeed = (m: ExtendedPetMonster): string => {
    const raw = m.esa ?? m.feedName ?? m.feed ?? m.bait;
    if (raw === undefined || raw === null || raw === "") {
      return isJa ? "無" : "None";
    }
    if (typeof raw === "number") {
      if (raw <= 0) return isJa ? "無" : "None";
      return resolveSpecies(raw);
    }
    return raw;
  };

  const resolveStatusAndOpponent = (
    item: MonsterEntry,
  ): { statusText: string; opponentText: string } =>
    resolveMonsterStatusAndOpponent(item, {
      islandNameMap,
      petByIslandId,
      formatIslandName: locale.format.islandName,
      isJa,
    });

  return (
    <div className="p-2">
      <h1>
        {locale.ui.layout.monsterList} (Turn {turn})
      </h1>
      {monsters.length === 0 ? (
        <p>{locale.ui.noRecords}</p>
      ) : (
        <div className="overflow-x-auto">
          <table>
            <thead>
              <tr>
                <th>{locale.ui.home.colIsland}</th>
                <th>{isJa ? "怪獣名" : "Monster"}</th>
                <th>{isJa ? "元怪獣" : "Species"}</th>
                <th>{isJa ? "成長" : "Growth"}</th>
                <th>{isJa ? "状況" : "Status"}</th>
                <th>{isJa ? "対戦相手" : "Opponent"}</th>
                <th>HP</th>
                <th>
                  {isJa ? "攻撃 / 守備 / 回避 / 命中" : "ATK / DEF / SPD / SKL"}
                </th>
                <th>{isJa ? "特殊技" : "Special"}</th>
                <th>{isJa ? "餌" : "Feed"}</th>
                <th>EXP</th>
                <th>{isJa ? "勝 / 負" : "W / L"}</th>
              </tr>
            </thead>
            <tbody>
              {monsters.map((item) => {
                const m = item.monster;
                const losses = resolvePetLosses(m);
                const growthLabel = resolveGrowthStageLabel(m, isJa);
                const { statusText, opponentText } =
                  resolveStatusAndOpponent(item);
                return (
                  <tr key={`pet-${item.islandId}`}>
                    <td>
                      <Link to={`/island/${item.islandId}`}>
                        {locale.format.islandName(item.islandName)}
                      </Link>
                    </td>
                    <td>
                      <span className="inline-flex items-center gap-1.5">
                        <img
                          src={resolveMonsterImg(m, turn)}
                          alt={m.name}
                          width={32}
                          height={32}
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                        />
                        <span>{m.name}</span>
                      </span>
                    </td>
                    <td className="text-xs">{resolveSpecies(m.kind)}</td>
                    <td className="text-xs whitespace-nowrap">{growthLabel}</td>
                    <td className="text-xs">{statusText}</td>
                    <td className="text-xs">{opponentText}</td>
                    <td className="font-mono">
                      {m.hp} / {m.maxHp}
                    </td>
                    <td className="font-mono whitespace-nowrap">
                      {m.atk} / {m.def} / {m.spd} / {m.skl ?? 0}
                    </td>
                    <td className="text-xs">
                      {resolvePetSpecialName(m.special, isJa)}
                    </td>
                    <td className="text-xs">{resolveFeed(m)}</td>
                    <td className="font-mono">
                      {m.exp} (Lv{m.stage + 1})
                    </td>
                    <td className="font-mono">
                      {m.wins} / {losses !== undefined ? losses : 0}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-[#666666] mt-2">
        {isJa
          ? "※ 表示されている怪獣の能力値は怪獣個人の能力です。実際の戦闘には元怪獣の能力が足されます。"
          : "Note: Displayed stats are individual monster stats; species base stats are added during battle."}
      </p>
    </div>
  );
}
