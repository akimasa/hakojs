import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { PetMonster } from "../../core/Island";
import { useI18n } from "../i18n/I18nContext";
import { apiClient } from "../lib/api";

interface MonsterEntry {
  islandId: number;
  islandName: string;
  monster: PetMonster;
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

function resolveMonsterImg(monster: PetMonster): string {
  if (monster.imageUrl && /^https?:\/\//i.test(monster.imageUrl)) {
    return monster.imageUrl;
  }
  const idx = Math.max(0, monster.kind) % 36;
  if (idx >= 32) {
    return `/img/cmonster${idx - 31}.gif`;
  }
  return `/img/monster${idx}.gif`;
}

export function MonstersPage() {
  const { localeCode, locale } = useI18n();
  const isJa = localeCode === "ja";
  const [monsters, setMonsters] = useState<MonsterEntry[] | null>(null);
  const [turn, setTurn] = useState(1);

  useEffect(() => {
    async function load() {
      const res = await apiClient.api.monsters.$get();
      if (res.ok) {
        const json = (await res.json()) as {
          monsters: MonsterEntry[];
          turn: number;
        };
        setMonsters(json.monsters);
        setTurn(json.turn);
      }
    }
    void load();
  }, []);

  if (!monsters) {
    return <div>{locale.ui.loading}</div>;
  }

  const specialLabels = isJa ? PET_SPECIAL_NAMES_JA : PET_SPECIAL_NAMES_EN;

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
              <th>{isJa ? "状態" : "Status"}</th>
              <th>HP</th>
              <th>ATK / DEF / SPD</th>
              <th>{isJa ? "特殊技" : "Special"}</th>
              <th>EXP / Stage</th>
              <th>{isJa ? "勝数" : "Wins"}</th>
            </tr>
          </thead>
          <tbody>
            {monsters.map((item) => (
              <tr key={`pet-${item.islandId}`}>
                <td>
                  <Link to={`/island/${item.islandId}`}>
                    {locale.format.islandName(item.islandName)}
                  </Link>
                </td>
                <td>
                  <span className="inline-flex items-center gap-1">
                    <img
                      src={resolveMonsterImg(item.monster)}
                      alt={item.monster.name}
                      width={24}
                      height={24}
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                    <span>{item.monster.name}</span>
                  </span>
                </td>
                <td>
                  {item.monster.away
                    ? isJa
                      ? "遠征中"
                      : "Away"
                    : isJa
                      ? "待機中"
                      : "Home"}
                </td>
                <td>
                  {item.monster.hp} / {item.monster.maxHp}
                </td>
                <td>
                  {item.monster.atk} / {item.monster.def} / {item.monster.spd}
                </td>
                <td>
                  {specialLabels[item.monster.special % specialLabels.length] ??
                    specialLabels[0]}
                </td>
                <td>
                  {item.monster.exp} (Lv{item.monster.stage + 1})
                </td>
                <td>{item.monster.wins}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
