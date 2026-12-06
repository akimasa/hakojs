import { lands } from "../../core/lands";
import type {
  ErrorCode,
  LocaleBundle,
  LogPart,
  Point,
  PublicMoney,
} from "../types";

const pName = (text: string): LogPart => ({ style: "name", text });
const pCmd = (text: string): LogPart => ({ style: "command", text });
const pPt = (text: string): LogPart => ({ style: "point", text });
const pDis = (text: string): LogPart => ({ style: "disaster", text });
const pBold = (text: string): LogPart => ({ style: "bold", text });

const fmtPoint = ([x, y]: Point): string => `(${x}, ${y})`;
const fmtIsland = (name: string): string => `${name}島`;
const fmtMoney = (v: number): string => `${v}億円`;
const fmtFood = (v: number): string => `${v}00トン`;
const fmtPop = (v: number): string => `${v}00人`;
const fmtArea = (v: number): string => `${v}00万坪`;
const fmtTree = (v: number): string => `${v}00本`;

const commands: Record<number, string> = {
  // 整地系
  1: "整地",
  2: "地ならし",
  3: "埋め立て",
  4: "掘削",
  5: "伐採",
  // 作る系
  11: "植林",
  12: "農場整備",
  13: "工場建設",
  14: "採掘場整備",
  15: "ミサイル基地建設",
  16: "防衛施設建設",
  17: "海底基地建設",
  18: "記念碑建造",
  19: "ハリボテ設置",
  // 発射系
  31: "ミサイル発射",
  32: "PPミサイル発射",
  33: "STミサイル発射",
  34: "陸地破壊弾発射",
  35: "怪獣派遣",
  // 運営系
  41: "資金繰り",
  42: "食料輸出",
  43: "資金援助",
  44: "食糧援助",
  45: "誘致活動",
  46: "島の放棄",
  // 自動入力系
  61: "整地自動入力",
  62: "地ならし自動入力",
  63: "全計画を白紙撤回",
};

const monsters: Record<number, string> = {
  0: "メカいのら", // 0(人造)
  1: "いのら",
  2: "サンジラ",
  3: "レッドいのら",
  4: "ダークいのら",
  5: "いのらゴースト",
  6: "クジラ",
  7: "キングいのら",
};

const monuments: Record<number, string> = {
  0: "モノリス",
  1: "平和記念碑",
  2: "戦いの碑",
};

const monumentFallback = "記念碑";

const prizes: Record<number, string> = {
  0: "ターン杯",
  1: "繁栄賞",
  2: "超繁栄賞",
  3: "究極繁栄賞",
  4: "平和賞",
  5: "超平和賞",
  6: "究極平和賞",
  7: "災難賞",
  8: "超災難賞",
  9: "究極災難賞",
};

function getCmdName(id: number): string {
  return commands[id] ?? `コマンド#${id}`;
}

function getMonsterName(kind: number): string {
  return monsters[kind] ?? "";
}

// 地形の呼び方
function getLandName(kind: number, value: number): string {
  if (kind === lands.Sea) return value === 1 ? "浅瀬" : "海";
  if (kind === lands.Waste) return "荒地";
  if (kind === lands.Plains) return "平地";
  if (kind === lands.Town) {
    if (value < 30) return "村";
    if (value < 100) return "町";
    return "都市";
  }
  if (kind === lands.Forest) return "森";
  if (kind === lands.Farm) return "農場";
  if (kind === lands.Factory) return "工場";
  if (kind === lands.Base) return "ミサイル基地";
  if (kind === lands.Defence) return "防衛施設";
  if (kind === lands.Mountain) return "山";
  if (kind === lands.Monster) return getMonsterName(Math.floor(value / 10));
  if (kind === lands.Sbase) return "海底基地";
  if (kind === lands.Oil) return "海底油田";
  if (kind === lands.Monument) return monuments[value] ?? monumentFallback;
  if (kind === lands.Haribote) return "ハリボテ";
  return "不明";
}

function getLandSymbol(kind: number, value: number): string {
  if (kind === lands.Sea) return value === 1 ? "浅" : "海";
  if (kind === lands.Waste) return "荒";
  if (kind === lands.Plains) return "平";
  if (kind === lands.Town) {
    if (value >= 100) return "都";
    if (value >= 30) return "町";
    return "村";
  }
  if (kind === lands.Forest) return "森";
  if (kind === lands.Farm) return "農";
  if (kind === lands.Factory) return "工";
  if (kind === lands.Base) return "基";
  if (kind === lands.Defence) return "防";
  if (kind === lands.Mountain) return value > 0 ? "鉱" : "山";
  if (kind === lands.Monster) return "獣";
  if (kind === lands.Sbase) return "潜";
  if (kind === lands.Oil) return "油";
  if (kind === lands.Monument) return "碑";
  if (kind === lands.Haribote) return "張";
  return "?";
}

const errors: Record<ErrorCode, string> = {
  ISLAND_FULL: "申し訳ありません、島が一杯で登録できません！！",
  ISLAND_NAME_REQUIRED: "島につける名前が必要です。",
  ISLAND_NAME_INVALID:
    "',?()<>$'とか入ってたり、「無人島」とかいった変な名前はやめましょうよ〜",
  ISLAND_NAME_TAKEN: "その島ならすでに発見されています。",
  PASSWORD_REQUIRED: "パスワードが必要です。",
  PASSWORD_MISMATCH: "パスワードが違います。",
  PASSWORD_INVALID: "パスワードが違います。",
  ISLAND_NOT_FOUND: "島が見つかりません。",
  INSUFFICIENT_MONEY: "資金不足のため変更できません",
  CHANGE_EMPTY: "名前、パスワードともに空欄です",
  BBS_EMPTY: "名前または内容の欄が空欄です。",
  BBS_DISABLED: "観光者通信は無効です。",
  INVALID_COMMAND: "不正なコマンドです。",
  FORBIDDEN: "アクセス権限がありません。",
  DEBUG_DISABLED: "デバッグモードが無効です。",
  MASTER_PASSWORD_INVALID: "マスターパスワードが違います。",
  BACKUP_NOT_FOUND: "バックアップが見つかりません。",
};

function missileActor(island: string | undefined): LogPart {
  return island ? pName(fmtIsland(island)) : pBold("何者か");
}

function missilePrefix(
  island: string | undefined,
  target: string,
  point: Point,
  comId: number,
): LogPart[] {
  return [
    missileActor(island),
    "が",
    pName(`${fmtIsland(target)}${fmtPoint(point)}`),
    "地点に向けて",
    pCmd(getCmdName(comId)),
  ];
}

export const ja = {
  code: "ja",
  label: "日本語",
  dateLocale: "ja-JP",
  format: {
    islandName: fmtIsland,
    money: fmtMoney,
    publicMoney: (pm: PublicMoney | null): string | null => {
      if (!pm) return null;
      if (pm.kind === "exact") return fmtMoney(pm.value);
      if (pm.kind === "below") return `推定${fmtMoney(pm.value)}未満`;
      return `推定${fmtMoney(pm.value)}`;
    },
    pop: fmtPop,
    popWithUnit: fmtPop,
    food: fmtFood,
    area: fmtArea,
    tree: fmtTree,
    scale: (v: number): string => (v > 0 ? `${v}000人` : "保有せず"),
    remainingTime: (days, hours, minutes, seconds) =>
      `(残り ${days}日${hours}時間${minutes}分${seconds}秒)`,
    turn: (n) => `ターン${n}`,
    turnPrize: (turnNum) => `${turnNum}${prizes[0]}`,
    commandWithCost: (name, cost) => {
      if (cost === 0) return `${name}(無料)`;
      if (cost < 0) return `${name}(${fmtFood(-cost)})`;
      return `${name}(${fmtMoney(cost)})`;
    },
    missileArg: (arg) => (arg > 0 ? `${arg}発` : "無制限"),
    budget: (amount) => `予算${fmtMoney(amount)}`,
    repeatCount: (n) => `${n}回`,
    baseAlt: (level, exp) => `ミサイル基地 (レベル ${level}/経験値 ${exp})`,
    sbaseAlt: (level, exp) => `海底基地 (レベル ${level}/経験値 ${exp})`,
    forestAlt: (value) => (value > 0 ? `森(${fmtTree(value)})` : "森"),
    townAlt: (label, value) => `${label}(${fmtPop(value)})`,
    mountainMineAlt: (value) => `山(採掘場${value}0${fmtPop(0).slice(1)}規模)`,
    facilityAlt: (label, value) =>
      `${label}(${value}0${fmtPop(0).slice(1)}規模)`,
    monsterAlt: (name, hp) => `怪獣${name}(体力${hp})`,
  },
  commands,
  lands: {
    name: getLandName,
    symbol: getLandSymbol,
    seaShallowAlt: "海（浅瀬）",
  },
  monsters,
  monuments,
  monumentFallback,
  prizes,
  errors,
  logs: {
    "command.cancel.noMoney": (e) => [
      pName(fmtIsland(e.island)),
      "で予定されていた",
      pCmd(getCmdName(e.comId)),
      "は、資金不足のため中止されました。",
    ],
    "command.cancel.noFood": (e) => [
      pName(fmtIsland(e.island)),
      "で予定されていた",
      pCmd(getCmdName(e.comId)),
      "は、備蓄食料不足のため中止されました。",
    ],
    "command.cancel.landFail": (e) => [
      pName(fmtIsland(e.island)),
      "で予定されていた",
      pCmd(getCmdName(e.comId)),
      "は、予定地の",
      pPt(fmtPoint(e.point)),
      "が",
      pBold(getLandName(e.landKind, e.landValue)),
      "だったため中止されました。",
    ],
    "command.cancel.noLandAround": (e) => [
      pName(fmtIsland(e.island)),
      "で予定されていた",
      pCmd(getCmdName(e.comId)),
      "は、予定地の",
      pPt(fmtPoint(e.point)),
      "の周辺に陸地がなかったため中止されました。",
    ],
    "command.cancel.noTargetPeople": (e) => [
      pName(fmtIsland(e.island)),
      "で予定されていた",
      pCmd(getCmdName(e.comId)),
      "は、目標の島に人が見当たらないため中止されました。",
    ],
    "command.cancel.noTarget": (e) => [
      pName(fmtIsland(e.island)),
      "で予定されていた",
      pCmd(getCmdName(e.comId)),
      "は、対象の島が見つからないため中止されました。",
    ],
    "command.landSuccess": (e) => {
      const ptStr =
        e.point === "hidden"
          ? "(?, ?)"
          : e.point !== undefined
            ? fmtPoint(e.point)
            : "";
      return [
        pName(`${fmtIsland(e.island)}${ptStr}`),
        "で",
        pCmd(getCmdName(e.comId)),
        "が行われました。",
      ];
    },
    "command.plantPublic": (e) => [
      "こころなしか、",
      pName(fmtIsland(e.island)),
      "の",
      pBold("森"),
      "が増えたようです。",
    ],
    "command.maizo": (e) => [
      pName(fmtIsland(e.island)),
      "での",
      pCmd(getCmdName(e.comId)),
      "中に、",
      pBold(`${fmtMoney(e.amount)}もの埋蔵金`),
      "が発見されました。",
    ],
    "command.oilFound": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "で",
      pBold(fmtMoney(e.budget)),
      "の予算をつぎ込んだ",
      pCmd(getCmdName(e.comId)),
      "が行われ、",
      pBold("油田が掘り当てられました"),
    ],
    "command.oilNotFound": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "で",
      pBold(fmtMoney(e.budget)),
      "の予算をつぎ込んだ",
      pCmd(getCmdName(e.comId)),
      "が行われましたが、油田は見つかりませんでした。",
    ],
    "command.dbaseSelfDestructSet": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "の",
      pBold("自爆装置がセット"),
      "されました。",
    ],
    "command.monumentLaunch": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "が",
      pBold("轟音とともに飛び立ちました"),
      "。",
    ],
    "command.sendMonster": (e) => [
      pName(fmtIsland(e.island)),
      "が",
      pBold("人造怪獣"),
      "を建造。",
      pName(fmtIsland(e.target)),
      "へ送りこみました。",
    ],
    "command.sellFood": (e) => [
      pName(fmtIsland(e.island)),
      "が",
      pBold(fmtFood(e.amount)),
      "の",
      pCmd(getCmdName(e.comId)),
      "を行いました。",
    ],
    "command.aid": (e) => [
      pName(fmtIsland(e.island)),
      "が",
      pName(fmtIsland(e.target)),
      "へ",
      pBold(e.resource === "food" ? fmtFood(e.amount) : fmtMoney(e.amount)),
      "の",
      pCmd(getCmdName(e.comId)),
      "を行いました。",
    ],
    "command.giveup": (e) => [
      pName(fmtIsland(e.island)),
      "は放棄され、",
      pBold("無人島"),
      "となりました。",
    ],
    "missile.noBase": (e) => [
      pName(fmtIsland(e.island)),
      "で予定されていた",
      pCmd(getCmdName(e.comId)),
      "は、",
      pBold("ミサイル設備を保有していない"),
      "ために実行できませんでした。",
    ],
    "missile.outOfBounds": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      "を行いましたが、",
      pBold("領域外の海"),
      "に落ちた模様です。",
    ],
    "missile.caught": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      "を行いましたが、",
      pName(fmtPoint(e.targetPoint)),
      "地点上空にて力場に捉えられ、",
      pBold("空中爆発"),
      "しました。",
    ],
    "missile.noDamage": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      "を行いましたが、",
      pName(fmtPoint(e.targetPoint)),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "に落ちたので被害がありませんでした。",
    ],
    "missile.ldMountain": (e) => {
      const lName = getLandName(e.landKind, e.landValue);
      return [
        ...missilePrefix(e.island, e.target, e.point, e.comId),
        "を行い",
        pName(fmtPoint(e.targetPoint)),
        "の",
        pBold(lName),
        "に命中。",
        pBold(lName),
        "は消し飛び、荒地と化しました。",
      ];
    },
    "missile.ldSbase": (e) => {
      const lName = getLandName(e.landKind, e.landValue);
      return [
        ...missilePrefix(e.island, e.target, e.point, e.comId),
        "を行い",
        pName(fmtPoint(e.targetPoint)),
        "の",
        pBold(lName),
        "に着水後爆発、同地点にあった",
        pBold(lName),
        "は跡形もなく吹き飛びました。",
      ];
    },
    "missile.ldMonster": (e) => {
      const mName = getMonsterName(e.monsterKind);
      return [
        ...missilePrefix(e.island, e.target, e.point, e.comId),
        "を行い",
        pName(fmtPoint(e.targetPoint)),
        "の",
        pBold(mName),
        "に着弾し爆発。陸地は",
        pBold(`怪獣${mName}`),
        "もろとも水没しました。",
      ];
    },
    "missile.ldSea": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      "を行い",
      pName(fmtPoint(e.targetPoint)),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "に着弾。海底がえぐられました。",
    ],
    "missile.ldLand": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      "を行い",
      pName(fmtPoint(e.targetPoint)),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "に着弾。陸地は水没しました。",
    ],
    "missile.waste": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      "を行いましたが、",
      pName(fmtPoint(e.targetPoint)),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "に落ちました。",
    ],
    "missile.monsterHard": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      "を行い、",
      pName(fmtPoint(e.targetPoint)),
      "の",
      pBold(`怪獣${getMonsterName(e.monsterKind)}`),
      "に命中、しかし硬化状態だったため効果がありませんでした。",
    ],
    "missile.monsterKill": (e) => {
      const label = `怪獣${getMonsterName(e.monsterKind)}`;
      return [
        ...missilePrefix(e.island, e.target, e.point, e.comId),
        "を行い、",
        pName(fmtPoint(e.targetPoint)),
        "の",
        pBold(label),
        "に命中。",
        pBold(label),
        "は力尽き、倒れました。",
      ];
    },
    "missile.monsterDamage": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      "を行い、",
      pName(fmtPoint(e.targetPoint)),
      "の",
      pBold(`怪獣${getMonsterName(e.monsterKind)}`),
      "に命中。",
      pBold(`怪獣${getMonsterName(e.monsterKind)}`),
      "は苦しそうに咆哮しました。",
    ],
    "missile.hit": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      "を行い、",
      pName(fmtPoint(e.targetPoint)),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "に命中、一帯が壊滅しました。",
    ],
    "missile.monsterMoney": (e) => [
      pBold(`怪獣${getMonsterName(e.monsterKind)}`),
      "の残骸には、",
      pBold(fmtMoney(e.amount)),
      "の値が付きました。",
    ],
    "missile.refugees": (e) => [
      pName(fmtIsland(e.island)),
      "にどこからともなく",
      pBold(`${fmtPop(e.amount)}もの難民`),
      "が漂着しました。",
      pName(fmtIsland(e.island)),
      "は快く受け入れたようです。",
    ],
    "growth.dbaseSelfDestruct": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "の",
      pDis("自爆装置作動！！"),
    ],
    "growth.oilIncome": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "から、",
      pBold(fmtMoney(e.amount)),
      "の収益が上がりました。",
    ],
    "growth.oilDry": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "は枯渇したようです",
    ],
    "growth.monsterDbaseTrigger": (e) => {
      const lName = getLandName(e.landKind, e.landValue);
      return [
        pBold(`怪獣${getMonsterName(e.monsterKind)}`),
        "が",
        pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
        "の",
        pBold(lName),
        "へ到達、",
        pBold(`${lName}の自爆装置が作動！！`),
      ];
    },
    "growth.monsterTrample": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "が",
      pBold(`怪獣${getMonsterName(e.monsterKind)}`),
      "に踏み荒らされました。",
    ],
    "disaster.fire": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "が",
      pDis("火災"),
      "により壊滅しました。",
    ],
    "wideDamage.vanish": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "は跡形もなくなりました。",
    ],
    "wideDamage.monsterSink": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の陸地は",
      pBold(`怪獣${getMonsterName(e.monsterKind)}`),
      "もろとも水没しました。",
    ],
    "wideDamage.sink": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "は",
      pBold("水没"),
      "しました。",
    ],
    "wideDamage.monsterBlown": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(`怪獣${getMonsterName(e.monsterKind)}`),
      "は消し飛びました。",
    ],
    "wideDamage.waste": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "は一瞬にして",
      pBold("荒地"),
      "と化しました。",
    ],
    "disaster.earthquakeStart": (e) => [
      pName(fmtIsland(e.island)),
      "で大規模な",
      pDis("地震"),
      "が発生！！",
    ],
    "disaster.earthquakeHit": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "は",
      pDis("地震"),
      "により壊滅しました。",
    ],
    "disaster.starvationStart": (e) => [
      pName(fmtIsland(e.island)),
      "の",
      pDis("食料が不足"),
      "しています！！",
    ],
    "disaster.starvationHit": (e) => {
      const lName = getLandName(e.landKind, e.landValue);
      return [
        pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
        "の",
        pBold(lName),
        "に",
        pBold("食料を求めて住民が殺到"),
        "。",
        pBold(lName),
        "は壊滅しました。",
      ];
    },
    "disaster.tsunamiStart": (e) => [
      pName(fmtIsland(e.island)),
      "付近で",
      pDis("津波"),
      "発生！！",
    ],
    "disaster.tsunamiHit": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "は",
      pDis("津波"),
      "により崩壊しました。",
    ],
    "disaster.monsterAppear": (e) => [
      pName(fmtIsland(e.island)),
      "に",
      pBold(`怪獣${getMonsterName(e.monsterKind)}`),
      "出現！！",
      pName(fmtPoint(e.point)),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "が踏み荒らされました。",
    ],
    "disaster.falldownStart": (e) => [
      pName(fmtIsland(e.island)),
      "で",
      pDis("地盤沈下"),
      "が発生しました！！",
    ],
    "disaster.falldownHit": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "は海の中へ沈みました。",
    ],
    "disaster.typhoonStart": (e) => [
      pName(fmtIsland(e.island)),
      "に",
      pDis("台風"),
      "上陸！！",
    ],
    "disaster.typhoonHit": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "は",
      pDis("台風"),
      "で飛ばされました。",
    ],
    "disaster.hugeMeteo": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "地点に",
      pDis("巨大隕石"),
      "が落下！！",
    ],
    "disaster.bigMissile": (e) => [
      pBold("何かとてつもないもの"),
      "が",
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "地点に落下しました！！",
    ],
    "disaster.meteoSea": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "に",
      pDis("隕石"),
      "が落下しました。",
    ],
    "disaster.meteoMountain": (e) => {
      const lName = getLandName(e.landKind, e.landValue);
      return [
        pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
        "の",
        pBold(lName),
        "に",
        pDis("隕石"),
        "が落下、",
        pBold(lName),
        "は消し飛びました。",
      ];
    },
    "disaster.meteoSbase": (e) => {
      const lName = getLandName(e.landKind, e.landValue);
      return [
        pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
        "の",
        pBold(lName),
        "に",
        pDis("隕石"),
        "が落下、",
        pBold(lName),
        "は崩壊しました。",
      ];
    },
    "disaster.meteoMonster": (e) => {
      const label = `怪獣${getMonsterName(e.monsterKind)}`;
      return [
        pBold(label),
        "がいた",
        pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
        "地点に",
        pDis("隕石"),
        "が落下、陸地は",
        pBold(label),
        "もろとも水没しました。",
      ];
    },
    "disaster.meteoShallow": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "地点に",
      pDis("隕石"),
      "が落下、海底がえぐられました。",
    ],
    "disaster.meteoLand": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "地点の",
      pBold(getLandName(e.landKind, e.landValue)),
      "に",
      pDis("隕石"),
      "が落下、一帯が水没しました。",
    ],
    "disaster.eruptionStart": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "地点で",
      pDis("火山が噴火"),
      "、",
      pBold("山"),
      "が出来ました。",
    ],
    "disaster.eruptionLand": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "地点の",
      pBold(getLandName(e.landKind, e.landValue)),
      "は、",
      pDis("噴火"),
      "の影響で陸地になりました。",
    ],
    "disaster.eruptionShallow": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "地点の",
      pBold(getLandName(e.landKind, e.landValue)),
      "は、",
      pDis("噴火"),
      "の影響で海底が隆起、浅瀬になりました。",
    ],
    "disaster.eruptionDamage": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "地点の",
      pBold(getLandName(e.landKind, e.landValue)),
      "は、",
      pDis("噴火"),
      "の影響で壊滅しました。",
    ],
    "island.prize": (e) => {
      const label =
        e.turnPrize !== undefined
          ? `${e.turnPrize}${prizes[0]}`
          : (prizes[e.prizeKind] ?? "");
      return [
        pName(fmtIsland(e.island)),
        "が",
        pBold(label),
        "を受賞しました。",
      ];
    },
    "island.dead": (e) => [
      pName(fmtIsland(e.island)),
      "から人がいなくなり、",
      pBold("無人島"),
      "になりました。",
    ],
  },
  history: {
    "history.discover": (e) => [pName(fmtIsland(e.island)), "が発見される。"],
    "history.rename": (e) => [
      pName(fmtIsland(e.oldName)),
      "、名称を",
      pName(fmtIsland(e.newName)),
      "に変更する。",
    ],
    "history.giveup": (e) => [
      pName(fmtIsland(e.island)),
      "、放棄され",
      pBold("無人島"),
      "となる。",
    ],
    "history.dead": (e) => [
      pName(fmtIsland(e.island)),
      "、人がいなくなり",
      pBold("無人島"),
      "となる。",
    ],
    "history.prize": (e) => {
      const label =
        e.turnPrize !== undefined
          ? `${e.turnPrize}${prizes[0]}`
          : (prizes[e.prizeKind] ?? "");
      return [pName(fmtIsland(e.island)), "、", pBold(label), "を受賞"];
    },
  },
  ui: {
    appTitle: "箱庭諸島",
    loading: "読み込み中...",
    noRecords: "記録はありません。",
    layout: {
      backToTop: "トップへ戻る",
      maintenance: "メンテナンス",
      languageLabel: "言語",
    },
    header: {
      rank: "順位",
      pop: "人口",
      money: "資金",
      food: "食料",
      area: "面積",
      farm: "農場規模",
      factory: "工場規模",
      mountain: "採掘場規模",
    },
    map: {
      loading: "マップを読み込み中...",
      xAxisAlt: "X座標",
    },
    logList: {
      turnPrefix: (turn) => `ターン${turn}`,
      secretBadge: "(機密)",
      separator: "：",
    },
    bbs: {
      titleSuffix: "観光者通信",
      nameCol: "名前",
      messageCol: "内容",
      actionCol: "動作",
      postButton: "記帳する",
      passwordLabel: "パスワード：",
      indexLabel: "番号：",
      deleteButton: "削除する",
      indexCol: "番号",
      entriesCol: "記帳内容",
      emptyEntry: "(空)",
      postedOk: "記帳を行いました",
      postFailed: "記帳に失敗しました。",
      deletedOk: "記帳内容を削除しました",
      deleteFailed: "削除に失敗しました。",
    },
    home: {
      fetchError: "サーバーからのデータ取得に失敗しました。",
      advanceTurn: "ターンを進める",
      advancingTurn: "進行中...",
      nextUpdatePrefix: "次回の更新時間：",
      loginHeading: "自分の島へ",
      loginIslandPrompt: "あなたの島の名前は？",
      noIslandsOption: "登録されている島がありません",
      loginPasswordPrompt: "パスワードをどうぞ！！",
      loginSubmit: "開発しに行く",
      loginSubmitNewWindow: "新しい画面で開発",
      islandsHeading: "諸島の状況",
      islandsHintBefore: "島の名前をクリックすると、",
      islandsHintBold: "観光",
      islandsHintAfter: "することができます。",
      colRank: "順位",
      colIsland: "島",
      colPop: "人口",
      colArea: "面積",
      colMoney: "資金",
      colFood: "食料",
      colFarm: "農場規模",
      colFactory: "工場規模",
      colMountain: "採掘場規模",
      commentLabel: "コメント：",
      commentUnregistered: "(未登録)",
      newIslandHeading: "新しい島を探す",
      newIslandNamePrompt: "どんな名前をつける予定？",
      newIslandSuffix: "島",
      newIslandPasswordPrompt: "パスワードは？",
      newIslandPasswordConfirmPrompt: "念のためパスワードをもう一回",
      newIslandSubmit: "探しに行く",
      newIslandFull: "島の数が最大数です・・・現在登録できません。",
      newIslandFailed: "島の作成に失敗しました。",
      changeHeading: "島の名前とパスワードの変更",
      changeCostNotice: (costText) =>
        `(注意)名前の変更には${costText}かかります。`,
      changeIslandPrompt: "どの島ですか？",
      changeNamePrompt: "どんな名前に変えますか？(変更する場合のみ)",
      changeNameSuffix: "島",
      changeOldPasswordPrompt: "パスワードは？(必須)",
      changeNewPasswordPrompt: "新しいパスワードは？(変更する時のみ)",
      changeNewPasswordConfirmPrompt:
        "念のためパスワードをもう一回(変更する時のみ)",
      changeSubmit: "変更する",
      changeSubmitting: "変更中...",
      changeSuccess: "変更完了しました",
      changeFailed: "変更に失敗しました。",
      recentLogsHeading: "最近の出来事",
      historyHeading: "発見の記録",
    },
    islandPage: {
      notFound: "島が見つかりませんでした。",
      loadFailed: "島のデータの読み込みに失敗しました。",
      jumpToIslandLabel: "他島へジャンプ：",
      jumpToIslandButton: "観光",
      welcomeTitle: (formatted) => [
        pName(`「${formatted}」`),
        "へようこそ！！",
      ],
      recentLogsTitle: (formatted) => [pName(formatted), "の近況"],
      categoryAll: "全種類",
      categoryDevelop: "整地・開発",
      categoryBuild: "建設",
      categoryAttack: "発射・攻撃",
      categoryManage: "運営",
      categoryAuto: "自動入力",
      hidePopupLabel: "非表示",
      closeMenu: "メニューを閉じる",
      allWasteShort: "ALL",
      popupDevelopTitle: "開発",
      popupBuildTitle: "建設",
      popupAttackTitle: "攻撃・発射",
      moveCommandField: "コマンド移動",
      moveUpLabel: "▲",
      moveDownLabel: "▼",
      dragHint: "ドラッグで順序変更 / 枠外ドロップで削除",
      dragDropDeleteHint: "枠外で離すと削除",
      dblClickQtyHint: "行ダブルクリックで数量変更",
      quantityPopupTitle: "数量変更",
      showTargetMap: "表示",
      selectOwnIsland: "自島",
      selectPrevTarget: "前選択",
      targetMapTitle: (islandName) => `${islandName} 目標捕捉`,
      targetMapHint:
        "攻撃する地点をクリックして下さい。クリックした地点に攻撃コマンドを入力できます。",
      targetMapClose: "画面を閉じる",
      targetMapLoading: "マップを読み込み中...",
      targetMapAdded: (slot, cmdName, x, y) =>
        `#${slot} に ${cmdName} (${x}, ${y}) を挿入しました。`,
      autoCommandLabel: "自動系",
      autoExecuteButton: "自動系実行",
      mapStatusPlaceholder:
        "マップ上のマスにカーソルを合わせると情報を表示します。",
      submitReminder: "最後に計画送信ボタンを押すのを忘れないように。",
      unsavedLeaveWarning:
        "未送信の開発計画があります。このままページを離れますか？",
      shortcutHeading: "キー入力簡易説明",
      shortcutLines: [
        "0-9=数量  Del=削除  BS=1つ前削除  Ins=資金繰り",
        "Z=地ならし  E=整地  S=植林  U=埋め立て",
        "K=掘削  N=農場  F=工場  B=ミサイル基地",
        "D=防衛施設  M=PPミサイル  A=誘致  Esc=閉じる",
      ],
    },
    newIslandPage: {
      discovered: "島を発見しました！！",
      named: (formatted) => [pName(`「${formatted}」`), "と命名します。"],
    },
    loginPage: {
      selectIslandToLogin: "開発する島を選択してログインしてください。",
      invalidPassword: "パスワードが正しくありません。",
      loginFailed: "ログイン処理に失敗しました。",
      uninhabited: "無人",
      unknownCommand: (id) => `コマンド#${id}`,
      submitFailed: "送信に失敗しました。",
      commentUpdated: "コメントを更新しました",
      commentUpdateFailed: "コメント更新に失敗しました。",
      loginHeading: "自分の島へ",
      islandLabel: "島：",
      selectPrompt: "選択してください",
      passwordLabel: "パスワード：",
      loginSubmit: "開発しに行く",
      planTitle: (formatted) => [pName(formatted), "開発計画"],
      submitPlan: "計画送信",
      submittingPlan: "送信中...",
      passwordField: "パスワード",
      slotField: "計画番号",
      commandField: "開発計画",
      commandInputField: "コマンド入力",
      addButton: "追加",
      overwriteButton: "上書き",
      deleteButton: "削除",
      pointField: "座標",
      amountField: "数量",
      targetField: "目標の島",
      unsentBanner: "－－－－－未送信－－－－－",
      sentBanner: "－－－－ 送信済み －－－－",
      formatSlotMissile: (targetIsland, x, y, cmdName) => [
        `${targetIsland}`,
        `(${x}, ${y})`,
        `へ${cmdName}`,
      ],
      formatSlotTarget: (targetIsland, cmdName) => [
        `${targetIsland}へ${cmdName}`,
      ],
      formatSlotPoint: (x, y, cmdName) => [`(${x}, ${y})`, `で${cmdName}`],
      commentHeading: "コメント更新",
      commentLabel: "コメント ",
      commentSubmit: "コメント更新",
      commentSubmitting: "更新中...",
      recentLogsTitle: (formatted) => [pName(formatted), "の近況"],
      categoryAll: "全種類",
      categoryDevelop: "整地・開発",
      categoryBuild: "建設",
      categoryAttack: "発射・攻撃",
      categoryManage: "運営",
      categoryAuto: "自動入力",
      hidePopupLabel: "非表示",
      closeMenu: "メニューを閉じる",
      allWasteShort: "ALL",
      popupDevelopTitle: "開発",
      popupBuildTitle: "建設",
      popupAttackTitle: "攻撃・発射",
      moveCommandField: "コマンド移動",
      moveUpLabel: "▲",
      moveDownLabel: "▼",
      dragHint: "ドラッグで順序変更 / 枠外ドロップで削除",
      dragDropDeleteHint: "枠外で離すと削除",
      dblClickQtyHint: "行ダブルクリックで数量変更",
      quantityPopupTitle: "数量変更",
      showTargetMap: "表示",
      selectOwnIsland: "自島",
      selectPrevTarget: "前選択",
      targetMapTitle: (islandName) => `${islandName} 目標捕捉`,
      targetMapHint:
        "攻撃する地点をクリックして下さい。クリックした地点に攻撃コマンドを入力できます。",
      targetMapClose: "画面を閉じる",
      targetMapLoading: "マップを読み込み中...",
      targetMapAdded: (slot, cmdName, x, y) =>
        `#${slot} に ${cmdName} (${x}, ${y}) を挿入しました。`,
      autoCommandLabel: "自動系",
      autoExecuteButton: "自動系実行",
      mapStatusPlaceholder:
        "マップ上のマスにカーソルを合わせると情報を表示します。",
      submitReminder: "最後に計画送信ボタンを押すのを忘れないように。",
      unsavedLeaveWarning:
        "未送信の開発計画があります。このままページを離れますか？",
      shortcutHeading: "キー入力簡易説明",
      shortcutLines: [
        "0-9=数量  Del=削除  BS=1つ前削除  Ins=資金繰り",
        "Z=地ならし  E=整地  S=植林  U=埋め立て",
        "K=掘削  N=農場  F=工場  B=ミサイル基地",
        "D=防衛施設  M=PPミサイル  A=誘致  Esc=閉じる",
      ],
    },
    maintenancePage: {
      title: "箱庭諸島 メンテナンスツール",
      authFailed: "認証に失敗しました。",
      resetFailed: "初期化に失敗しました。",
      resetSuccess: "ゲームデータを初期化しました。",
      invalidUnixSeconds: "有効なUNIX秒を入力してください。",
      timeUpdateFailed: "更新時間の変更に失敗しました。",
      timeUpdateSuccess: "最終更新時間を更新しました。",
      backupCreateFailed: "バックアップ作成に失敗しました。",
      backupCreateSuccess: "バックアップを作成しました。",
      backupRestoreFailed: "復元に失敗しました。",
      backupRestoreSuccess: (slot) => `バックアップ${slot}を復元しました。`,
      backupDeleteFailed: "削除に失敗しました。",
      backupDeleteSuccess: (slot) => `バックアップ${slot}を削除しました。`,
      masterPasswordLabel: "マスターパスワード：",
      fetchStatus: "状態を取得",
      fetchingStatus: "読み込み中...",
      activeDataHeading: "現役データ",
      statusSummary: (turn, count) => `ターン：${turn} / 登録島数：${count}`,
      lastUpdatedLabel: "最終更新時間：",
      epochPrefix: "1970年1月1日から ",
      epochUnitAndSubmit: " 秒 ",
      updateTimeButton: "秒指定で変更",
      createBackupButton: "バックアップを作成",
      resetButton: "新しいデータを作る（初期化）",
      backupsHeading: "バックアップ一覧",
      noBackups: "バックアップはありません。",
      colSlot: "スロット",
      colTurn: "ターン",
      colLastUpdated: "最終更新時間",
      colCreatedAt: "作成日時",
      colActions: "操作",
      backupSlotLabel: (slot) => `バックアップ${slot}`,
      restoreButton: "このデータを現役に",
      deleteButton: "削除",
    },
  },
} satisfies LocaleBundle;
