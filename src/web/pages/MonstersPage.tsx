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

export function MonstersPage() {
  const { locale } = useI18n();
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
              <th>Name</th>
              <th>HP</th>
              <th>ATK / DEF / SPD</th>
              <th>EXP / Stage</th>
              <th>Wins</th>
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
                <td>{item.monster.name}</td>
                <td>
                  {item.monster.hp} / {item.monster.maxHp}
                </td>
                <td>
                  {item.monster.atk} / {item.monster.def} / {item.monster.spd}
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
