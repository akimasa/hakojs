import { useEffect, useState } from "react";
import { useI18n } from "../i18n/I18nContext";

interface RulesPayload {
  ruleset: string;
  gameMode: string;
  unitTime: number;
  effectiveUnitTime: number;
  lastTurn: number;
  repeatTurn: number;
  maxIsland: number;
  islandSize: number;
  commandMax: number;
  initialMoney: number;
  initialFood: number;
  maxMoney: number;
  maxFood: number;
  maxOre: number;
  maxOil: number;
  maxWeapon: number;
  unProtectionTurns: number;
  possessThreshold: number;
  survivalInterval: number;
  survivalPrize: number;
  aidMinPop: number;
  attackRestrictTurn: number;
  turnPrizeUnit: number;
  eatenFood: number;
  treeValue: number;
  oilMoney: number;
  oilRatio: number;
  disasters: Record<string, number>;
}

export function RulesPage() {
  const { locale } = useI18n();
  const [rules, setRules] = useState<RulesPayload | null>(null);

  useEffect(() => {
    fetch("/api/rules")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: RulesPayload | null) => {
        if (data) setRules(data);
      })
      .catch(() => {});
  }, []);

  if (!rules) {
    return <div>{locale.ui.rulesPage.loading}</div>;
  }

  const rows: Array<[string, string | number]> = [
    ["ruleset", rules.ruleset],
    ["gameMode", rules.gameMode],
    ["unitTime (s)", rules.unitTime],
    ["effectiveUnitTime (s)", rules.effectiveUnitTime],
    ["lastTurn", rules.lastTurn],
    ["repeatTurn", rules.repeatTurn],
    ["maxIsland", rules.maxIsland],
    ["islandSize", rules.islandSize],
    ["commandMax", rules.commandMax],
    ["initialMoney", rules.initialMoney],
    ["initialFood", rules.initialFood],
    ["maxMoney", rules.maxMoney],
    ["maxFood", rules.maxFood],
    ["maxOre", rules.maxOre],
    ["maxOil", rules.maxOil],
    ["maxWeapon", rules.maxWeapon],
    ["unProtectionTurns", rules.unProtectionTurns],
    ["possessThreshold (%)", rules.possessThreshold],
    ["survivalInterval", rules.survivalInterval],
    ["survivalPrize", rules.survivalPrize],
    ["aidMinPop", rules.aidMinPop],
    ["attackRestrictTurn", rules.attackRestrictTurn],
    ["turnPrizeUnit", rules.turnPrizeUnit],
    ["eatenFood", rules.eatenFood],
    ["treeValue", rules.treeValue],
    ["oilMoney", rules.oilMoney],
    ["oilRatio", rules.oilRatio],
  ];

  return (
    <div className="space-y-4">
      <h1>{locale.ui.rulesPage.title}</h1>
      <table>
        <thead>
          <tr>
            <th>Key</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <td>{k}</td>
              <td>{String(v)}</td>
            </tr>
          ))}
          {Object.entries(rules.disasters).map(([dk, dv]) => (
            <tr key={`dis-${dk}`}>
              <td>disaster.{dk}</td>
              <td>{dv}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
