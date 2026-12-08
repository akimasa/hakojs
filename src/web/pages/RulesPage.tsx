import { useEffect, useState } from "react";
import { RULESET_PRESETS } from "../../core/settings";
import { useI18n } from "../i18n/I18nContext";

export interface RulesPayload {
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
  monsterName?: string[];
  monumentName?: string[];
  tournamentSchedule?: TournamentScheduleRow[];
  tournamentAlist?: string;
}

export interface TournamentScheduleRow {
  turn: number;
  islandCount: number;
  phase: string;
  time: string;
}

const DISASTER_LABELS_JA: Record<string, string> = {
  earthquake: "地震",
  tsunami: "津波",
  typhoon: "台風",
  meteo: "隕石",
  hugeMeteo: "巨大隕石",
  eruption: "噴火",
  fire: "火災",
  maizo: "埋蔵金",
  fallBorder: "地盤沈下基準広さ",
  falldown: "地盤沈下",
  crime: "犯罪係数 (disCrime)",
  pirate: "海賊船出現 (disPirate)",
  tinka: "温泉地盤沈下 (disTinka)",
  aEruption: "温泉隣接山再噴火 (disAEruption)",
  monsterU: "埋立いのら・海風船 (disMonsterU)",
  sHugeMeteo: "宇宙巨大隕石 (disSHugeMeteo)",
  hangen: "災害率半減期モード (disHangen)",
};

const MONSTER_SPECIAL_LABELS_JA: Record<number, string> = {
  0: "通常",
  1: "2歩移動",
  2: "高速移動",
  3: "奇数ターン硬化",
  4: "偶数ターン硬化",
  5: "迎撃回避",
  6: "先移動",
  7: "先移動・2歩",
  8: "反撃/特殊",
  9: "回復",
};

/**
 * Perl init-game.cgi の災害率（千分率 0..1000）を % 換算表示する。
 * fallBorder（マス数）や hangen（モード番号）は % 換算しない。
 */
export function formatDisasterRate(
  key: string,
  value: number,
  isJa: boolean,
): string {
  if (key === "fallBorder") {
    return isJa ? `${value} マス` : `${value} hexes`;
  }
  if (key === "hangen") {
    return value === 2
      ? isJa
        ? "有効 (100T周期半減)"
        : "Enabled (100T half-rate)"
      : isJa
        ? `無効 (${value})`
        : `Disabled (${value})`;
  }
  const pct = (value / 10).toFixed(1);
  return `${pct}% (${value}/1000)`;
}

const DEFAULT_TOURNAMENT_SCHEDULE = [
  {
    phaseJa: "予選期間",
    phaseEn: "Qualifying",
    turns: "1 〜 100",
    intervalJa: "標準間隔",
    intervalEn: "Standard",
  },
  {
    phaseJa: "1回戦 開発期間",
    phaseEn: "Round 1 Develop",
    turns: "101 〜 150",
    intervalJa: "開発間隔",
    intervalEn: "Develop",
  },
  {
    phaseJa: "1回戦 戦闘期間",
    phaseEn: "Round 1 Battle",
    turns: "151 〜 200",
    intervalJa: "戦闘間隔",
    intervalEn: "Battle",
  },
  {
    phaseJa: "2回戦 開発・戦闘",
    phaseEn: "Round 2 Dev / Battle",
    turns: "201 〜 300",
    intervalJa: "開発/戦闘間隔",
    intervalEn: "Dev / Battle",
  },
  {
    phaseJa: "準決勝・決勝",
    phaseEn: "Semifinal / Final",
    turns: "301 〜 終了",
    intervalJa: "決勝間隔",
    intervalEn: "Final",
  },
];

export function TournamentScheduleTable({
  schedule,
  isJa,
}: {
  schedule?: TournamentScheduleRow[];
  isJa: boolean;
}) {
  if (schedule && schedule.length > 0) {
    return (
      <div className="overflow-x-auto max-h-96 overflow-y-auto">
        <table className="text-xs">
          <thead>
            <tr>
              <th>{isJa ? "ターン" : "Turn"}</th>
              <th>{isJa ? "島数" : "Islands"}</th>
              <th>{isJa ? "進行状態" : "Phase"}</th>
              <th>{isJa ? "更新時間" : "Update Time"}</th>
            </tr>
          </thead>
          <tbody>
            {schedule.map((item) => (
              <tr key={`ts-${item.turn}-${item.phase}`}>
                <td className="font-mono">{item.turn}</td>
                <td className="font-mono">{item.islandCount}</td>
                <td>{item.phase}</td>
                <td className="font-mono">{item.time}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <table className="text-xs">
      <thead>
        <tr>
          <th>{isJa ? "フェーズ" : "Phase"}</th>
          <th>{isJa ? "対象ターン" : "Turns"}</th>
          <th>{isJa ? "更新間隔" : "Update Interval"}</th>
        </tr>
      </thead>
      <tbody>
        {DEFAULT_TOURNAMENT_SCHEDULE.map((item, idx) => (
          <tr key={`dts-${idx}`}>
            <td>{isJa ? item.phaseJa : item.phaseEn}</td>
            <td className="font-mono">{item.turns}</td>
            <td>{isJa ? item.intervalJa : item.intervalEn}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function RulesPage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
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

  // qhako 固有災害率をマージ表示
  const qhakoPreset = RULESET_PRESETS.qhako;
  const mergedDisasters: Array<[string, number]> = [
    ...Object.entries(rules.disasters),
  ];
  const existingKeys = new Set(mergedDisasters.map(([k]) => k));
  const qhakoExtra = qhakoPreset as Partial<{
    disCrime: number;
    disPirate: number;
    disTinka: number;
    disAEruption: number;
    disMonsterU: number;
    disSHugeMeteo: number;
    disHangen: number;
  }>;
  const qhakoExtraDisasters: Array<[string, number | undefined]> = [
    ["crime", qhakoExtra.disCrime ?? 10],
    ["pirate", qhakoExtra.disPirate ?? 20],
    ["tinka", qhakoExtra.disTinka ?? 3],
    ["aEruption", qhakoExtra.disAEruption ?? 5],
    ["monsterU", qhakoExtra.disMonsterU ?? 20],
    ["sHugeMeteo", qhakoExtra.disSHugeMeteo ?? 25],
    ["hangen", qhakoExtra.disHangen ?? 0],
  ];
  for (const [k, v] of qhakoExtraDisasters) {
    if (!existingKeys.has(k) && v !== undefined) {
      mergedDisasters.push([k, v]);
    }
  }

  const monsterNames =
    rules.monsterName && rules.monsterName.length >= 36
      ? rules.monsterName
      : (qhakoPreset.monsterName ?? []);
  const monsterBHP = qhakoPreset.monsterBHP ?? [];
  const monsterDHP = qhakoPreset.monsterDHP ?? [];
  const monsterExp = qhakoPreset.monsterExp ?? [];
  const monsterValue = qhakoPreset.monsterValue ?? [];
  const monsterSpecial = qhakoPreset.monsterSpecial ?? [];
  const monsterImage = qhakoPreset.monsterImage ?? [];
  const monsterLevels = qhakoPreset.monsterLevel ?? [1000, 2500, 4000];
  const monsterLevel1 = monsterLevels[0] ?? 1000;
  const monsterLevel2 = monsterLevels[1] ?? 2500;
  const monsterLevel3 = monsterLevels[2] ?? 4000;

  return (
    <div className="p-2 space-y-6">
      <h1>{locale.ui.rulesPage.title}</h1>

      <section>
        <h2>{isJa ? "基本設定" : "Core Settings"}</h2>
        <table className="text-xs">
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
                <td className="font-mono">{String(v)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2>
          {isJa
            ? "災害発生率・qhako固有災害設定"
            : "Disaster Rates & qhako-Specific Settings"}
        </h2>
        <table className="text-xs">
          <thead>
            <tr>
              <th>{isJa ? "項目" : "Disaster"}</th>
              <th>{isJa ? "確率 / 設定値" : "Rate / Value"}</th>
            </tr>
          </thead>
          <tbody>
            {mergedDisasters.map(([dk, dv]) => (
              <tr key={`dis-${dk}`}>
                <td>
                  {isJa ? (DISASTER_LABELS_JA[dk] ?? `disaster.${dk}`) : dk}
                </td>
                <td className="font-mono">
                  {formatDisasterRate(dk, dv, isJa)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2>{isJa ? "トーナメント予定表" : "Tournament Schedule"}</h2>
        <TournamentScheduleTable
          schedule={rules.tournamentSchedule}
          isJa={isJa}
        />
      </section>

      <section>
        <h2>
          {isJa
            ? `怪獣出現基準 & 全${monsterNames.length}種 野生怪獣図鑑`
            : `Monster Spawn Thresholds & ${monsterNames.length} Wild Monsters`}
        </h2>
        <p className="text-xs mb-2">
          {isJa
            ? `出現レベル基準人口: Lv1=${monsterLevel1}百人 / Lv2=${monsterLevel2}百人 / Lv3=${monsterLevel3}百人`
            : `Spawn Pop Thresholds: Lv1=${monsterLevel1} / Lv2=${monsterLevel2} / Lv3=${monsterLevel3}`}
        </p>
        <div className="overflow-x-auto">
          <table className="text-xs">
            <thead>
              <tr>
                <th>#</th>
                <th>{isJa ? "外観" : "Icon"}</th>
                <th>{isJa ? "怪獣名" : "Name"}</th>
                <th>HP</th>
                <th>EXP</th>
                <th>{isJa ? "賞金" : "Bounty"}</th>
                <th>{isJa ? "特性" : "Trait"}</th>
              </tr>
            </thead>
            <tbody>
              {monsterNames.map((name, idx) => {
                const bhp = monsterBHP[idx] ?? 1;
                const dhp = monsterDHP[idx] ?? 0;
                const sp = monsterSpecial[idx] ?? 0;
                const img = monsterImage[idx] ?? "monster0.gif";
                return (
                  <tr key={`wild-mon-${idx}`}>
                    <td className="font-mono">{idx}</td>
                    <td>
                      <img
                        src={`/img/${img}`}
                        alt={name}
                        width={24}
                        height={24}
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    </td>
                    <td>{name}</td>
                    <td className="font-mono">
                      {dhp > 0 ? `${bhp}〜${bhp + dhp}` : `${bhp}`}
                    </td>
                    <td className="font-mono">{monsterExp[idx] ?? 0}</td>
                    <td className="font-mono">
                      {locale.format.money(monsterValue[idx] ?? 0)}
                    </td>
                    <td>
                      {isJa
                        ? (MONSTER_SPECIAL_LABELS_JA[sp] ?? `特性#${sp}`)
                        : `Trait #${sp}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
