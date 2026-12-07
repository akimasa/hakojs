import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { PetMonster } from "../../core/Island";
import { RULESET_PRESETS } from "../../core/settings";
import { useI18n } from "../i18n/I18nContext";
import { apiClient, type IslandNameItem } from "../lib/api";

interface ExtendedPetMonster extends PetMonster {
  losses?: number;
  lose?: number;
  feed?: string | number;
  feedName?: string;
  bait?: string | number;
  opponentId?: number;
  opponentName?: string;
  hardened?: boolean;
  skl?: number;
}

interface MonsterEntry {
  islandId: number;
  islandName: string;
  monster: ExtendedPetMonster;
}

const PET_SPECIAL_NAMES_JA: readonly string[] = [
  "通常攻撃",
  "連続攻撃",
  "痛恨の一撃",
  "鉄壁防御",
  "先制回避",
  "吸血回復",
  "猛毒攻撃",
  "闘志高揚",
  "自爆攻撃",
  "自己再生",
  "逆転の一撃",
];

const PET_SPECIAL_NAMES_EN: readonly string[] = [
  "Normal",
  "Double Hit",
  "Critical",
  "Iron Guard",
  "Evade",
  "Lifesteal",
  "Poison",
  "Battle Cry",
  "Self-Destruct",
  "Regenerate",
  "Comeback",
];

const QHAKO_MONSTER_IMAGES: readonly string[] =
  RULESET_PRESETS.qhako.monsterImage ?? [];
const QHAKO_MONSTER_IMAGES_HARD: readonly string[] =
  RULESET_PRESETS.qhako.monsterImage2 ?? [];
const QHAKO_MONSTER_SPECIAL: readonly number[] =
  RULESET_PRESETS.qhako.monsterSpecial ?? [];

function resolveMonsterImg(monster: ExtendedPetMonster, turn: number): string {
  if (monster.imageUrl && /^https?:\/\//i.test(monster.imageUrl)) {
    return monster.imageUrl;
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

  const specialLabels = isJa ? PET_SPECIAL_NAMES_JA : PET_SPECIAL_NAMES_EN;
  const islandNameMap = new Map(islands.map((i) => [i.id, i.name]));

  const resolveMonsterSpecies = (kind: number): string => {
    const len = Math.max(1, QHAKO_MONSTER_IMAGES.length);
    const idx = Math.max(0, kind) % len;
    return locale.monsters[idx] ?? `#${kind}`;
  };

  const resolveFeed = (m: ExtendedPetMonster): string => {
    if (m.feedName) return m.feedName;
    const raw = m.feed ?? m.bait;
    if (raw === undefined || raw === null || raw === "") return "-";
    if (typeof raw === "number") {
      return raw >= 0 ? resolveMonsterSpecies(raw) : "-";
    }
    return raw;
  };

  const resolveOpponent = (m: ExtendedPetMonster): string => {
    if (m.opponentName) return locale.format.islandName(m.opponentName);
    const oppId = m.opponentId ?? m.targetId;
    if (oppId !== undefined && oppId > 0) {
      const name = islandNameMap.get(oppId);
      return name ? locale.format.islandName(name) : `#${oppId}`;
    }
    return "-";
  };

  return (
    <div className="p-2">
      <h1>
        {locale.ui.layout.monsterList} (Turn {turn})
      </h1>
      {monsters.length === 0 ? (
        <p>{locale.ui.noRecords}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>{locale.ui.home.colIsland}</th>
              <th>{isJa ? "怪獣" : "Monster"}</th>
              <th>{isJa ? "元怪獣" : "Species"}</th>
              <th>{isJa ? "状態" : "Status"}</th>
              <th>{isJa ? "対戦相手" : "Opponent"}</th>
              <th>HP</th>
              <th>ATK / DEF / SPD</th>
              <th>{isJa ? "特殊技" : "Special"}</th>
              <th>{isJa ? "餌" : "Feed"}</th>
              <th>EXP / Stage</th>
              <th>{isJa ? "勝 / 負" : "W / L"}</th>
            </tr>
          </thead>
          <tbody>
            {monsters.map((item) => {
              const m = item.monster;
              const losses = m.losses ?? m.lose;
              return (
                <tr key={`pet-${item.islandId}`}>
                  <td>
                    <Link to={`/island/${item.islandId}`}>
                      {locale.format.islandName(item.islandName)}
                    </Link>
                  </td>
                  <td>
                    <span className="inline-flex items-center gap-1">
                      <img
                        src={resolveMonsterImg(m, turn)}
                        alt={m.name}
                        width={24}
                        height={24}
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                      <span>{m.name}</span>
                    </span>
                  </td>
                  <td className="text-xs">{resolveMonsterSpecies(m.kind)}</td>
                  <td>
                    {m.away
                      ? isJa
                        ? "遠征中"
                        : "Away"
                      : isJa
                        ? "待機中"
                        : "Home"}
                  </td>
                  <td className="text-xs">{resolveOpponent(m)}</td>
                  <td>
                    {m.hp} / {m.maxHp}
                  </td>
                  <td>
                    {m.atk} / {m.def} / {m.spd}
                    {m.skl !== undefined ? ` / ${m.skl}` : ""}
                  </td>
                  <td>
                    {specialLabels[m.special % specialLabels.length] ??
                      specialLabels[0]}
                  </td>
                  <td className="text-xs">{resolveFeed(m)}</td>
                  <td>
                    {m.exp} (Lv{m.stage + 1})
                  </td>
                  <td>
                    {m.wins} / {losses !== undefined ? losses : "-"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
