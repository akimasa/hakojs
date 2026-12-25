import { type FormEvent, useEffect, useState } from "react";
import { RULESET_PRESETS } from "../../core/settings";
import { useI18n } from "../i18n/I18nContext";
import {
  getMaintenanceHeaders,
  isMaintenanceResponse,
  maintenanceFetch,
} from "../lib/api";
import { trackedFetch } from "../lib/cpuTime";

export interface AdminSettingsPayload {
  debug: number;
  logMax: number;
  topLogTurn: number;
  backupTurn: number;
  backupTimes: number;
  historyMax: number;
  weatherMax: number;
  lipdisp: number;
  lbbsAuth: number;
  lbbsAnon: number;
  lbbsSpeaker: number;
}

export interface MonsterLevelEntry {
  level: number;
  border: number;
  monsterIds: number[];
  monsterNames: string[];
}

export interface MonsterCatalogEntry {
  id: number;
  name: string;
  image: string;
  image2?: string;
  minHp: number;
  maxHp: number;
  exp: number;
  value: number;
  special: number;
  specialLabel: string;
}

export interface FlexTimeSlotPayload {
  startHour: number;
  endHour: number;
  unitTime: number;
}

export interface RulesPayload {
  ruleset: string;
  gameMode: string;
  unitTime: number;
  effectiveUnitTime: number;
  flexTime?: Array<number | FlexTimeSlotPayload>;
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
  allyFlg?: number;
  allyBbs?: number;
  allyDisp?: number;
  disHangen?: number;
  dBaseAuto?: number;
  maxExpPoint?: number;
  costChangeName?: number;
  giveupTurn?: number;
  colonyDelayTurns?: number;
  sSendMonsterDelayTurns?: number;
  sendMonsterDelayTurns?: number;
  warFlg?: number;
  survFlg?: number;
  tournamentMode?: number;
  bigcityFood?: number;
  bigCityMFlg?: number;
  disableBuyCommand?: boolean;
  spaceEfficiency?: number;
  spaceIncome?: number;
  winMoney?: number;
  winFood?: number;
  winWeapon?: number;
  disasters: Record<string, number>;
  monsterName?: string[];
  monumentName?: string[];
  monsterBorders?: number[];
  monsterLevels?: MonsterLevelEntry[];
  monsterCatalog?: MonsterCatalogEntry[];
  tournamentSchedule?: TournamentScheduleRow[];
  tournamentAlist?: string;
  adminSettings?: AdminSettingsPayload;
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
  akasio: "赤潮",
  vgHarvest: "大豊作",
  gHarvest: "豊作",
  bHarvest: "凶作",
  pirate: "海賊船出現 (disPirate)",
  treasureShip: "宝船出現 (disTreasureS)",
  tinka: "温泉地盤沈下 (disTinka)",
  aEruption: "温泉隣接山再噴火 (disAEruption)",
  pollution: "公害 (disPollution)",
  maxPollution: "公害最大確率 (maxdisPollution)",
  crime: "犯罪 (disCrime)",
  spaceHugeMeteo: "宇宙巨大隕石 (disSHugeMeteo)",
  sHugeMeteo: "宇宙巨大隕石 (disSHugeMeteo)",
  monster: "怪獣出現 (disMonster)",
  monsterU: "埋立いのら・海風船 (disMonsterU)",
  spaceMonster1: "宇宙怪獣 (怪獣有り)",
  spaceMonster2: "宇宙怪獣 (怪獣無し)",
  seaMonster: "海域怪獣 (disSeaMonster)",
  hangen: "災害率半減期モード (disHangen)",
};

const MONSTER_SPECIAL_LABELS_JA: Record<number, string> = {
  0: "特になし",
  1: "足が速い(最大2歩あるく)",
  2: "足がとても速い(最大何歩あるくか不明)",
  3: "奇数ターンは硬化",
  4: "偶数ターンは硬化",
  5: "常に硬化だが２５％であたる",
  6: "命令処理より先に移動(0-1歩)",
  7: "命令処理より先に移動(最大何歩あるくか不明)",
  8: "周囲１へクスに霧を出す",
  9: "回復する（毎ターンMAX）",
};

const MONSTER_SPECIAL_LABELS_EN: Record<number, string> = {
  0: "None",
  1: "Fast (up to 2 steps)",
  2: "Very fast (multi-step)",
  3: "Hardened on odd turns",
  4: "Hardened on even turns",
  5: "Always hardened (25% hit)",
  6: "Moves before commands (0-1 step)",
  7: "Moves before commands (multi-step)",
  8: "Emits 1-hex fog",
  9: "Regenerates to full HP each turn",
};

const PER_TEN_THOUSAND_KEYS = new Set([
  "tinka",
  "monster",
  "pollution",
  "crime",
]);

/**
 * Perl hako-make.cgi:1862-1923 の災害率換算ルールに合わせて表示する。
 * - 千分率 (* 0.1): 一般災害・maxPollution など
 * - 万分率 (* 0.01): tinka, monster, pollution, crime
 * - 0.0001% (* 0.0001): spaceHugeMeteo / sHugeMeteo
 * - 分母型: monsterU, spaceMonster1, spaceMonster2, seaMonster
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
    if (value === 2) {
      return isJa
        ? "有効 (100T周期半減・TOP表示)"
        : "Enabled (100T half-rate, shown on Top)";
    }
    if (value === 1) {
      return isJa
        ? "有効 (100T周期半減・TOP非表示)"
        : "Enabled (100T half-rate, hidden on Top)";
    }
    return isJa ? `無効 (${value})` : `Disabled (${value})`;
  }
  if (PER_TEN_THOUSAND_KEYS.has(key)) {
    const pct = (value * 0.01).toFixed(2);
    return `${pct}% (${value}/10000)`;
  }
  if (key === "spaceHugeMeteo" || key === "sHugeMeteo") {
    const pct = (value * 0.0001).toFixed(4);
    return isJa ? `${pct}% × 開発面積` : `${pct}% × area`;
  }
  if (key === "monsterU" || key === "seaMonster") {
    return isJa ? `${value} (1/${value})` : `1/${value}`;
  }
  if (key === "spaceMonster1" || key === "spaceMonster2") {
    return isJa ? `${value} / 開発面積` : `${value} / area`;
  }
  const pct = (value * 0.1).toFixed(1);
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
  alistText,
  isJa,
}: {
  schedule?: TournamentScheduleRow[];
  alistText?: string;
  isJa: boolean;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopyAlist() {
    if (!alistText) return;
    try {
      await navigator.clipboard?.writeText(alistText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors in non-browser/restricted environments
    }
  }

  if (schedule && schedule.length > 0) {
    return (
      <div className="space-y-3">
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
        {alistText && alistText.trim().length > 0 && (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="classic-btn text-xs"
                onClick={handleCopyAlist}
              >
                {copied
                  ? isJa
                    ? "コピーしました"
                    : "Copied"
                  : isJa
                    ? "クリップボードにコピー"
                    : "Copy to Clipboard"}
              </button>
            </div>
            <textarea
              name="ALIST"
              readOnly
              rows={5}
              value={alistText}
              aria-label={
                isJa
                  ? "トーナメント更新時間早見表 (ALIST)"
                  : "Tournament Schedule ALIST"
              }
              className="w-full font-mono text-xs p-1 border border-[var(--border-color)] bg-[var(--panel-bg)]"
            />
          </div>
        )}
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

export function AdminSettingsSection({
  adminSettings,
  isJa,
}: {
  adminSettings: AdminSettingsPayload;
  isJa: boolean;
}) {
  const adminRows: Array<[string, string | number]> = [
    [
      isJa ? "デバッグモード (debug)" : "Debug Mode (debug)",
      adminSettings.debug ? "ON (1)" : "OFF (0)",
    ],
    [
      isJa ? "ログ保持ターン数 (logMax)" : "Log Retention Turns (logMax)",
      adminSettings.logMax,
    ],
    [
      isJa
        ? "最近の出来事表示ターン数 (topLogTurn)"
        : "Top Log Turns (topLogTurn)",
      adminSettings.topLogTurn,
    ],
    [
      isJa ? "バックアップ間隔ターン (backupTurn)" : "Backup Turn Interval",
      adminSettings.backupTurn,
    ],
    [
      isJa ? "バックアップ保持回数 (backupTimes)" : "Backup Retention Count",
      adminSettings.backupTimes,
    ],
    [
      isJa ? "発見ログ保持行数 (historyMax)" : "History Max Rows (historyMax)",
      adminSettings.historyMax,
    ],
    [
      isJa ? "天気ログ保持行数 (weatherMax)" : "Weather Max Rows (weatherMax)",
      adminSettings.weatherMax,
    ],
    [
      isJa ? "IP表示 (lipdisp)" : "IP Display (lipdisp)",
      adminSettings.lipdisp ? "ON (1)" : "OFF (0)",
    ],
    [
      isJa
        ? "ローカル掲示板パスワード認証 (lbbsAuth)"
        : "Local BBS Auth (lbbsAuth)",
      adminSettings.lbbsAuth ? "ON (1)" : "OFF (0)",
    ],
    [
      isJa
        ? "ローカル掲示板匿名発言 (lbbsAnon)"
        : "Local BBS Anonymous (lbbsAnon)",
      adminSettings.lbbsAnon ? "ON (1)" : "OFF (0)",
    ],
    [
      isJa
        ? "ローカル掲示板発言者名表示 (lbbsSpeaker)"
        : "Local BBS Speaker (lbbsSpeaker)",
      adminSettings.lbbsSpeaker ? "ON (1)" : "OFF (0)",
    ],
  ];
  return (
    <section>
      <h2>
        {isJa
          ? "管理人用 運用設定確認データ"
          : "Administrator Operational Settings"}
      </h2>
      <table className="text-xs">
        <thead>
          <tr>
            <th>{isJa ? "項目" : "Setting"}</th>
            <th>{isJa ? "値" : "Value"}</th>
          </tr>
        </thead>
        <tbody>
          {adminRows.map(([k, v]) => (
            <tr key={`admin-${k}`}>
              <td>{k}</td>
              <td className="font-mono">{String(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function MonsterCatalogSection({
  monsterLevels,
  monsterCatalog,
  formatMoney,
  isJa,
}: {
  monsterLevels: MonsterLevelEntry[];
  monsterCatalog: MonsterCatalogEntry[];
  formatMoney: (value: number) => string;
  isJa: boolean;
}) {
  return (
    <section>
      <h2>
        {isJa
          ? `怪獣出現基準 & 全${monsterCatalog.length}種 野生怪獣図鑑`
          : `Monster Spawn Thresholds & ${monsterCatalog.length} Wild Monsters`}
      </h2>
      <div className="text-xs mb-2 space-y-1">
        {monsterLevels.map((lv) => (
          <div key={`mon-lv-${lv.level}`}>
            <span className="font-semibold">
              {isJa
                ? `Lv${lv.level} (基準人口 ${lv.border}百人): `
                : `Lv${lv.level} (Pop >= ${lv.border}00): `}
            </span>
            <span>{lv.monsterNames.filter(Boolean).join(" / ")}</span>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="text-xs">
          <thead>
            <tr>
              <th>#</th>
              <th>{isJa ? "外観" : "Icon"}</th>
              <th>{isJa ? "怪獣名" : "Name"}</th>
              <th>HP (min〜max)</th>
              <th>EXP</th>
              <th>{isJa ? "賞金" : "Bounty"}</th>
              <th>{isJa ? "基本的な能力" : "Trait"}</th>
            </tr>
          </thead>
          <tbody>
            {monsterCatalog.map((mon) => (
              <tr key={`wild-mon-${mon.id}`}>
                <td className="font-mono">{mon.id}</td>
                <td>
                  <img
                    src={`/img/${mon.image || "monster0.gif"}`}
                    alt={mon.name}
                    width={24}
                    height={24}
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                  />
                </td>
                <td>{mon.name}</td>
                <td className="font-mono">
                  {mon.minHp === mon.maxHp
                    ? `${mon.minHp}`
                    : `${mon.minHp}〜${mon.maxHp}`}
                </td>
                <td className="font-mono">{mon.exp}</td>
                <td className="font-mono">{formatMoney(mon.value)}</td>
                <td>
                  {isJa
                    ? mon.specialLabel ||
                      MONSTER_SPECIAL_LABELS_JA[mon.special] ||
                      `特性#${mon.special}`
                    : (MONSTER_SPECIAL_LABELS_EN[mon.special] ??
                      `Trait #${mon.special}`)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export interface RulesPageLabels {
  tournamentMode: string;
  warMode: string;
  survivalMode: string;
  allyMode: string;
  allyBbs: string;
  allyDisp: string;
  flexTime: string;
  giveupTurn: string;
  costChangeName: string;
  bigcityFood: string;
  bigcityFoodNormal: string;
  bigcityFoodTriple: string;
  bigCityMFlg: string;
  aidMinPopUnlimited: string;
  spaceEfficiency: string;
  spaceIncome: string;
  dBaseAuto: string;
  maxExpPoint: string;
  winMoney: string;
  winFood: string;
  winWeapon: string;
  colonyDelayTurns: string;
  sSendMonsterDelayTurns: string;
  sendMonsterDelayTurns: string;
  disableBuyCommand: string;
}

/**
 * ターン順に使われる更新間隔を並べる (Perl hako-top.cgi:49-52)。
 * 時間帯付きの指定でも startHour / endHour は使われないため、間隔だけを出す。
 */
function formatFlexTime(
  flexTime: NonNullable<RulesPayload["flexTime"]>,
): string {
  return flexTime
    .map((entry) =>
      typeof entry === "number" ? `${entry}h` : `${entry.unitTime / 3600}h`,
    )
    .join(", ");
}

export function buildPlayerRuleRows(
  rules: RulesPayload,
  isJa: boolean,
  labels: RulesPageLabels,
): Array<[string, string | number]> {
  const tournamentModeVal =
    rules.tournamentMode ??
    (rules.gameMode === "tournament_monster"
      ? 2
      : rules.gameMode === "tournament"
        ? 1
        : 0);
  const tournamentStr =
    tournamentModeVal === 2
      ? isJa
        ? "ON(怪獣付き)"
        : "ON (with monsters)"
      : tournamentModeVal === 1
        ? "ON"
        : "OFF";
  const warStr =
    (rules.warFlg ?? (rules.gameMode === "war" ? 1 : 0)) ? "ON" : "OFF";
  const survStr =
    (rules.survFlg ?? (rules.gameMode === "survival" ? 1 : 0)) ? "ON" : "OFF";
  const flexStr =
    rules.flexTime && rules.flexTime.length > 0
      ? formatFlexTime(rules.flexTime)
      : "OFF";
  const bigcityFoodStr = rules.bigcityFood
    ? labels.bigcityFoodNormal
    : labels.bigcityFoodTriple;
  const aidMinPopStr =
    rules.aidMinPop <= 0 ? labels.aidMinPopUnlimited : rules.aidMinPop;
  const spaceEff = rules.spaceEfficiency ?? 5;
  const spaceInc = rules.spaceIncome ?? 5;

  return [
    ["ruleset", rules.ruleset],
    ["gameMode", rules.gameMode],
    [labels.tournamentMode, tournamentStr],
    [labels.warMode, warStr],
    [labels.survivalMode, survStr],
    [labels.allyMode, rules.allyFlg ? "ON" : "OFF"],
    [
      labels.allyBbs,
      rules.allyBbs ? (isJa ? "できる" : "Yes") : isJa ? "できない" : "No",
    ],
    [labels.allyDisp, rules.allyDisp ? "ON" : "OFF"],
    ["unitTime (s)", rules.unitTime],
    ["effectiveUnitTime (s)", rules.effectiveUnitTime],
    [labels.flexTime, flexStr],
    ["lastTurn", rules.lastTurn],
    ["repeatTurn", rules.repeatTurn],
    [labels.giveupTurn, rules.giveupTurn ?? 0],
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
    [labels.costChangeName, rules.costChangeName ?? 0],
    ["unProtectionTurns", rules.unProtectionTurns],
    // Perl hako-make.cgi:1801: 単位は割合ではなくマス数
    [
      isJa ? "負けになる自島占有数" : "Defeat when own hexes fall below",
      rules.possessThreshold > 0
        ? isJa
          ? `${rules.possessThreshold}マス未満`
          : `${rules.possessThreshold} hexes`
        : isJa
          ? "0 (負けになりません)"
          : "0 (disabled)",
    ],
    [labels.winMoney, rules.winMoney ?? 99999],
    [labels.winFood, rules.winFood ?? 99999],
    [labels.winWeapon, rules.winWeapon ?? 9999],
    ["survivalInterval", rules.survivalInterval],
    // Perl には優勝賞金が無い (qhako では使わない)
    ...(rules.ruleset === "qhako"
      ? []
      : ([["survivalPrize", rules.survivalPrize]] as Array<[string, number]>)),
    ["aidMinPop", aidMinPopStr],
    ["attackRestrictTurn", rules.attackRestrictTurn],
    ["turnPrizeUnit", rules.turnPrizeUnit],
    ["eatenFood", rules.eatenFood],
    [labels.bigcityFood, bigcityFoodStr],
    [labels.bigCityMFlg, (rules.bigCityMFlg ?? 1) ? "ON" : "OFF"],
    ["treeValue", rules.treeValue],
    ["oilMoney", rules.oilMoney],
    ["oilRatio", rules.oilRatio],
    [labels.spaceEfficiency, isJa ? `${spaceEff}倍` : `${spaceEff}x`],
    [labels.spaceIncome, isJa ? `${spaceInc}億` : spaceInc],
    [
      labels.dBaseAuto,
      (rules.dBaseAuto ?? 1) ? (isJa ? "する" : "Yes") : isJa ? "しない" : "No",
    ],
    [labels.maxExpPoint, rules.maxExpPoint ?? 250],
    [labels.colonyDelayTurns, rules.colonyDelayTurns ?? 0],
    [labels.sSendMonsterDelayTurns, rules.sSendMonsterDelayTurns ?? 0],
    [labels.sendMonsterDelayTurns, rules.sendMonsterDelayTurns ?? 0],
    [labels.disableBuyCommand, rules.disableBuyCommand ? "ON" : "OFF"],
  ];
}

export function RulesPage() {
  const { locale, localeCode } = useI18n();
  const isJa = localeCode === "ja";
  const [rules, setRules] = useState<RulesPayload | null>(null);
  const [maintenance, setMaintenance] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);

  useEffect(() => {
    trackedFetch("/api/rules", { headers: getMaintenanceHeaders() })
      .then((res) => {
        if (isMaintenanceResponse(res)) setMaintenance(true);
        return res.ok ? res.json() : null;
      })
      .then((data: RulesPayload | null) => {
        if (data) setRules(data);
      })
      .catch(() => {});
  }, []);

  async function handleAdminAuth(e: FormEvent) {
    e.preventDefault();
    setAdminAuthError(null);
    try {
      const res = await maintenanceFetch("/api/rules", {
        headers: { "x-admin-password": adminPassword },
      });
      if (!res.ok) {
        setAdminAuthError(isJa ? "取得に失敗しました。" : "Request failed.");
        return;
      }
      const data = (await res.json()) as RulesPayload;
      setRules(data);
      if (!data.adminSettings) {
        setAdminAuthError(
          isJa
            ? "管理人パスワードが正しくありません。"
            : "Invalid admin password.",
        );
      }
    } catch {
      setAdminAuthError(isJa ? "通信エラーが発生しました。" : "Network error.");
    }
  }

  if (maintenance) {
    return <p className="err big">{locale.errors.MAINTENANCE}</p>;
  }

  if (!rules) {
    return <div>{locale.ui.rulesPage.loading}</div>;
  }

  const rows = buildPlayerRuleRows(rules, isJa, locale.ui.rulesPage.labels);

  // qhako 固有災害率をマージ表示（/api/rules 返却値を優先）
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
    ["tinka", qhakoExtra.disTinka ?? 9],
    ["aEruption", qhakoExtra.disAEruption ?? 4],
    ["monsterU", qhakoExtra.disMonsterU ?? 20000],
    ["spaceHugeMeteo", qhakoExtra.disSHugeMeteo ?? 25],
    ["hangen", qhakoExtra.disHangen ?? 0],
  ];
  for (const [k, v] of qhakoExtraDisasters) {
    if (
      !existingKeys.has(k) &&
      !(k === "spaceHugeMeteo" && existingKeys.has("sHugeMeteo")) &&
      v !== undefined
    ) {
      mergedDisasters.push([k, v]);
    }
  }

  // /api/rules の monsterLevels / monsterCatalog を優先し、未提供時のみプリセットへフォールバック
  const fallbackMonsterNames =
    rules.monsterName && rules.monsterName.length > 0
      ? rules.monsterName
      : (qhakoPreset.monsterName ?? []);
  const monsterCatalog: MonsterCatalogEntry[] =
    rules.monsterCatalog && rules.monsterCatalog.length > 0
      ? rules.monsterCatalog
      : fallbackMonsterNames.map((name, idx) => {
          const bhp = qhakoPreset.monsterBHP?.[idx] ?? 1;
          const dhp = qhakoPreset.monsterDHP?.[idx] ?? 0;
          const maxHp = dhp === 0 ? bhp : bhp + dhp - 1;
          const special = qhakoPreset.monsterSpecial?.[idx] ?? 0;
          return {
            id: idx,
            name,
            image: qhakoPreset.monsterImage?.[idx] ?? "monster0.gif",
            minHp: bhp,
            maxHp,
            exp: qhakoPreset.monsterExp?.[idx] ?? 0,
            value: qhakoPreset.monsterValue?.[idx] ?? 0,
            special,
            specialLabel: MONSTER_SPECIAL_LABELS_JA[special] ?? "特になし",
          };
        });

  const monsterLevels: MonsterLevelEntry[] =
    rules.monsterLevels && rules.monsterLevels.length > 0
      ? rules.monsterLevels
      : [
          qhakoPreset.disMonsBorder1 ?? 1000,
          qhakoPreset.disMonsBorder2 ?? 2500,
          qhakoPreset.disMonsBorder3 ?? 4000,
          qhakoPreset.disMonsBorder4 ?? 6000,
          qhakoPreset.disMonsBorder5 ?? 8000,
        ].map((border, idx) => {
          const ids = qhakoPreset.monsterLevels?.[idx] ?? [];
          return {
            level: idx + 1,
            border,
            monsterIds: ids,
            monsterNames: ids.map((id) => fallbackMonsterNames[id] ?? ""),
          };
        });

  return (
    <div className="p-2 space-y-6">
      <h1>{locale.ui.rulesPage.title}</h1>

      <section className="p-2 border border-[var(--border-color)] bg-[var(--panel-bg)]">
        <form
          onSubmit={handleAdminAuth}
          className="flex flex-wrap items-center gap-2 text-xs"
        >
          <span className="font-semibold">
            {isJa ? "管理人用設定確認:" : "Admin Settings View:"}
          </span>
          <input
            type="password"
            value={adminPassword}
            onChange={(e) => setAdminPassword(e.target.value)}
            placeholder={isJa ? "管理人パスワード" : "Admin Password"}
            className="w-40"
          />
          <button type="submit" className="classic-btn">
            {isJa ? "運用設定を表示" : "Show Admin Settings"}
          </button>
          {adminAuthError && (
            <span className="text-[#aa0000]">{adminAuthError}</span>
          )}
        </form>
      </section>

      {rules.adminSettings && (
        <AdminSettingsSection adminSettings={rules.adminSettings} isJa={isJa} />
      )}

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
          alistText={rules.tournamentAlist}
          isJa={isJa}
        />
      </section>

      <MonsterCatalogSection
        monsterLevels={monsterLevels}
        monsterCatalog={monsterCatalog}
        formatMoney={locale.format.money}
        isJa={isJa}
      />
    </div>
  );
}
