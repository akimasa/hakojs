import { lands } from "../../core/lands";
import { isQhakoRuleset } from "../../core/settings";
import type {
  ErrorCode,
  LocaleBundle,
  LogEvent,
  LogPart,
  LogTrade,
  Point,
  PublicMoney,
} from "../types";

const pName = (text: string): LogPart => ({ style: "name", text });
const pCmd = (text: string): LogPart => ({ style: "command", text });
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
  6: "高速埋め立て",
  7: "高速掘削",
  8: "地質調査",
  9: "入植",
  10: "移民",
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
  20: "プレゼント建設",
  21: "銀行投資",
  22: "商業ビル整備",
  23: "消防署建設",
  24: "風車建設",
  25: "港建設",
  26: "警察署建設",
  27: "病院建設",
  28: "防波堤建設",
  29: "海底都市建設",
  30: "海底農場整備",
  // 発射系
  31: "ミサイル発射",
  32: "PPミサイル発射",
  33: "STミサイル発射",
  34: "陸地破壊弾発射",
  35: "怪獣派遣",
  36: "転移装置建設",
  37: "デストラップ建設",
  38: "海底記念碑建造",
  39: "マイホーム建設",
  40: "お花を植える",
  // 運営系
  41: "資金繰り",
  42: "食料売却",
  43: "資金援助",
  44: "食料援助",
  45: "誘致活動",
  46: "島の放棄",
  47: "トランプ設置",
  48: "ロケット台建設",
  49: "精製場整備",
  50: "SPPミサイル発射",
  51: "拡散弾発射",
  52: "破壊PP弾発射",
  53: "埋め立て弾発射",
  54: "S埋め立て弾発射",
  55: "バイオミサイル",
  56: "核ミサイル発射",
  57: "怪獣誘導弾発射",
  58: "誘導弾発射",
  59: "リングミサイル発射",
  // 自動入力系
  61: "整地自動入力",
  62: "地ならし自動入力",
  63: "全計画を白紙撤回",
  64: "伐採自動入力",
  65: "コロニー落し",
  66: "工作員派遣",
  67: "偵察",
  68: "ダミー命令",
  69: "S怪獣派遣",
  70: "怪獣操作",
  71: "ST怪獣操作",
  80: "造船",
  81: "船指令変更",
  82: "船全体移動",
  83: "船売却",
  85: "土管(地下)建設",
  86: "地下建設",
  110: "怪獣エッグ購入",
  111: "怪獣模擬訓練",
  112: "怪獣に餌",
  113: "怪獣遠征",
  114: "怪獣撤退",
  115: "怪獣餌譲渡",
  116: "怪獣譲渡",
  117: "怪獣売却",
  120: "宇宙ユニット建設",
  121: "宇宙都市建設",
  122: "宇宙農場建設",
  124: "宇宙工場建設",
  125: "宇宙ミ基地建設",
  126: "宇宙防衛施設建設",
  127: "宇宙ミサイル発射",
  128: "気象衛星打上",
  129: "観測衛星打上",
  130: "迎撃衛星打上",
  131: "軍事衛星打上",
  132: "防衛衛星打上",
  133: "宇宙輸送",
  123: "宇宙食料打上げ",
  134: "衛星操作",
  135: "宇宙占領",
  136: "宇宙ユニット破壊",
  137: "宇宙誘導ミサイル発射",
  138: "宇宙PPミサイル発射",
  139: "宇宙怪獣誘導弾発射",
  140: "海域ミサイル",
  141: "海域PPミサイル",
  142: "海域SPPミサイル",
  143: "宇宙入植",
  144: "降伏",
  // 取引・譲渡系
  98: "プレゼント譲渡",
  101: "鉱石売却",
  102: "鉱石援助",
  103: "原油売却",
  104: "原油援助",
  105: "兵器売却",
  106: "兵器援助",
  107: "鉱石購入",
  108: "原油購入",
  109: "兵器購入",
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
  8: "メタルいのら",
  9: "シーいのら",
  10: "デビルいのら",
  11: "メカジラ",
  12: "エンシェントいのら",
  13: "イダテン",
  14: "ラピットいのら",
  15: "ジバクレイ",
  16: "埋め立ていのら",
  17: "タイムボカン",
  18: "反撃いのら",
  19: "アシュラ",
  20: "スペースいのら",
  21: "シーゴースト",
  22: "グラテネスいのら",
  23: "カネゴン",
  24: "リッチいのら",
  25: "海底メカいのら",
  26: "迷彩いのら",
  27: "分裂いのら",
  28: "てるてるいのら",
  29: "逆さてるてる",
  30: "回復いのら",
  31: "ゴールドゴースト",
  32: "宇宙怪獣(緑)",
  33: "宇宙怪獣(黄)",
  34: "宇宙怪獣(赤)",
  35: "宇宙怪獣(青)",
  36: "究想いのら",
};

const monuments: Record<number, string> = {
  0: "モノリス",
  1: "平和記念碑",
  2: "戦いの碑",
  3: "廉価記念碑",
  4: "予備記念碑",
  5: "予備記念碑",
  6: "予備記念碑",
  7: "予備記念碑",
  8: "災害の碑",
  9: "純金の碑",
  10: "怪獣記念碑",
  11: "ロケット記念碑",
  12: "ロケット台(LV1)",
  13: "ロケット台(LV2)",
  14: "ロケット台(LV3)",
  15: "ロケット台(LV4)",
  16: "ロケット台(LV5)",
  17: "ロケット台(LV6)",
  18: "ロケット台(LV7)",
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
  10: "宇宙賞",
  11: "究想いのら賞",
  12: "怪獣杯",
};

// Perl hako-make.cgi:1022-1034 (番号は予約する制裁の番号)
const punishNames: string[] = [
  "なし（予約の取り消し）",
  "地震（座標指定）",
  "津波",
  "怪獣（人口条件クリア時のみ）",
  "地盤沈下（面積条件クリア時のみ）",
  "台風",
  "巨大隕石（座標指定）",
  "隕石",
  "噴火（座標指定）",
  "船を強制退避",
  "究想いのら降臨（座標指定）",
  "火災（座標指定）",
];

// 今は出力しない旧形式のログ punish_N の表示用 (番号の意味が今と違う)
const legacyPunishNames: string[] = [
  "資金半減",
  "食料半減",
  "地震",
  "津波",
  "台風",
  "隕石",
  "巨大隕石",
  "噴火",
  "火災",
  "怪獣出現",
  "汚染",
];

const shipNames: readonly string[] = [
  "海賊船",
  "海獣掃討艇",
  "イージス艦",
  "海底探査船",
  "予備",
  "予備",
  "幽霊船",
  "宝船",
  "小型漁船",
  "中型漁船",
  "大型漁船",
  "翼竜",
  "流氷",
  "夫婦岩",
  "豪華客船",
  "海風船",
];

const satelliteNames: readonly string[] = [
  "気象衛星",
  "観測衛星",
  "迎撃衛星",
  "軍事衛星",
  "防衛衛星",
];

const megaDirSuffix: Record<number, string> = {
  1: "−南西",
  2: "−西",
  3: "−北西",
  4: "−北東",
  5: "−東",
  6: "−南東",
};

function getCmdName(id: number): string {
  return commands[id] ?? `コマンド#${id}`;
}

function getMonsterName(kind: number): string {
  return monsters[kind] ?? "";
}

function decodeMonsterKind(value: number): number {
  const stride = isQhakoRuleset() || value >= 100 ? 100 : 10;
  return Math.floor(value / stride);
}

// 地形の呼び方
function getLandName(
  kind: number,
  value: number,
  ownerIslandName?: string,
): string {
  if (kind === lands.Sea) {
    if (value >= 10) return "養殖場";
    if (value === 1) return "浅瀬";
    return "海";
  }
  if (kind === lands.Waste) return value >= 10 ? "温泉" : "荒地";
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
  if (kind === lands.Defence) {
    if (value === 2) return "S防衛施設";
    if (value === 3) return "SS防衛施設";
    if (value === 10) return "ST防衛施設";
    if (value === 11) return "SST防衛施設";
    if (value === 20) return "霧付き防衛施設";
    if (value === 21) return "S霧付き防衛施設";
    return "防衛施設";
  }
  if (kind === lands.Mountain) return "山";
  if (kind === lands.Monster) return getMonsterName(decodeMonsterKind(value));
  if (kind === lands.Sbase) return "海底基地";
  if (kind === lands.Oil) {
    if (value === 5) return "海底防衛施設";
    if (value === 6) return "海底デストラップ";
    if (value === 7) return "海底消防署";
    if (value >= 35) return "海底都市";
    if (value >= 10) return "海底農場";
    return "海底油田";
  }
  if (kind === lands.Monument) return monuments[value] ?? monumentFallback;
  if (kind === lands.Haribote) {
    return value > 0
      ? getMonsterName(decodeMonsterKind(value)) || "ハリボテ"
      : "ハリボテ";
  }
  if (kind === lands.Osen) return "汚染土壌";
  if (kind === lands.Slum) return "スラム街";
  if (kind === lands.Tower) return "商業ビル";
  if (kind === lands.Seisei) {
    if (value === 10) return "銅精製場";
    if (value === 30) return "金精製場";
    return "石炭精製場";
  }
  if (kind === lands.Bank) return "銀行";
  if (kind === lands.Stadium) return "スタジアム";
  if (kind === lands.Amusement) return "遊園地";
  if (kind === lands.Casino) return "カジノ";
  if (kind === lands.Park) return "公園";
  if (kind === lands.School) return "学校";
  if (kind === lands.Dome) return "ドーム";
  if (kind === lands.Airport) return "空港";
  if (kind === lands.Fire) return value >= 10 ? "S消防署" : "消防署";
  if (kind === lands.Warp) return "転移装置";
  if (kind === lands.Zoo) return "動物園";
  if (kind === lands.Bigcity) return "大都市";
  if (kind === lands.Expo) return "博覧会";
  if (kind === lands.Megacity) return `巨大都市${megaDirSuffix[value] ?? ""}`;
  if (kind === lands.Megatower) return `巨大ビル${megaDirSuffix[value] ?? ""}`;
  if (kind === lands.MegaFact) return `巨大工場${megaDirSuffix[value] ?? ""}`;
  if (kind === lands.Deathtrap) return "デストラップ";
  if (kind === lands.Windmill) return "風車";
  if (kind === lands.Myhome) return "マイホーム";
  if (kind === lands.WarpR) return "転移先装置";
  if (kind === lands.Port) return "港";
  if (kind === lands.Police) return "警察署";
  if (kind === lands.KInora) return "究想いのら";
  if (kind === lands.Trump) {
    if (value < 1 || value > 14) return "トランプ裏";
    if (value === 14) return "トランプジョーカー";
    return `トランプ${value}`;
  }
  if (kind === lands.Flower) return value === 13 ? "サボテン" : "お花";
  if (kind === lands.Dokan) return "土管";
  if (kind === lands.Fuji) return "富士山";
  if (kind === lands.Tcity) return "商業都市";
  if (kind === lands.MegaFarm) return `巨大農場${megaDirSuffix[value] ?? ""}`;
  if (kind === lands.Hugecity) {
    if (value < 50) return "超巨大都市(中心)";
    if (value < 60) return "超巨大都市(都市)";
    if (value < 70) return "超巨大都市(工場)";
    if (value < 80) return "超巨大都市(商業)";
    return "超巨大都市(農場)";
  }
  if (kind === lands.Breakwater) return "防波堤";
  if (kind === lands.SMonument) return "海底記念碑";
  if (kind === lands.Hospital) return "病院";
  if (kind >= lands.Pirate && kind <= lands.BalloonS) {
    const baseName = shipNames[kind - lands.Pirate] ?? "不明";
    return ownerIslandName
      ? `${baseName}(${fmtIsland(ownerIslandName)}所属)`
      : baseName;
  }
  if (kind === lands.OceanIsland) return "無人島";
  if (kind === lands.OceanPlayer) return "プレイヤー島";
  if (kind === lands.OceanMonster) return "海域怪獣";
  if (kind === lands.SpaceEarth) return "地球";
  if (kind === lands.SpaceUnit) {
    if (value === 20) return "宇宙破壊ユニット";
    if (value === 1) return "宇宙建設中ユニット";
    if (value === 10) return "宇宙ユニット";
    return "宇宙基礎ユニット";
  }
  if (kind === lands.SpaceCity) {
    if (value < 30) return "宇宙村";
    if (value < 100) return "宇宙町";
    return "宇宙都市";
  }
  if (kind === lands.SpaceFarm) return "宇宙農場";
  if (kind === lands.SpaceFactory) return "宇宙工場";
  if (kind === lands.SpaceBase) return "宇宙ミサイル基地";
  if (kind === lands.SpaceDefence) return "宇宙防衛施設";
  if (kind === lands.SpaceSatellite) {
    const satIdx = value >= 0 && value <= 4 ? value : Math.floor(value / 1000);
    return satelliteNames[satIdx] ?? "人工衛星";
  }
  return "不明";
}

function getLandSymbol(kind: number, value: number): string {
  if (kind === lands.Sea) {
    if (value >= 10) return "魚";
    return value === 1 ? "浅" : "海";
  }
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
  if (kind === lands.Osen) return "汚";
  if (kind === lands.Slum) return "貧";
  if (kind === lands.Tower) return "商";
  if (kind === lands.Seisei) return "精";
  if (kind === lands.Bank) return "銀";
  if (kind === lands.Stadium) return "球";
  if (kind === lands.Amusement) return "遊";
  if (kind === lands.Casino) return "賭";
  if (kind === lands.Park) return "公";
  if (kind === lands.School) return "学";
  if (kind === lands.Dome) return "館";
  if (kind === lands.Airport) return "空";
  if (kind === lands.Fire) return "消";
  if (kind === lands.Warp) return "転";
  if (kind === lands.Zoo) return "動";
  if (kind === lands.Bigcity) return "大";
  if (kind === lands.Expo) return "博";
  if (kind === lands.Megacity) return "巨";
  if (kind === lands.Megatower) return "高";
  if (kind === lands.MegaFact) return "重";
  if (kind === lands.Deathtrap) return "罠";
  if (kind === lands.Windmill) return "風";
  if (kind === lands.Myhome) return "家";
  if (kind === lands.WarpR) return "先";
  if (kind === lands.Port) return "港";
  if (kind === lands.Police) return "警";
  if (kind === lands.KInora) return "究";
  if (kind === lands.Trump) return "札";
  if (kind === lands.Flower) return "花";
  if (kind === lands.Dokan) return "管";
  if (kind === lands.Fuji) return "富";
  if (kind === lands.Tcity) return "市";
  if (kind === lands.MegaFarm) return "牧";
  if (kind === lands.Hugecity) return "超";
  if (kind === lands.Breakwater) return "堤";
  if (kind === lands.SMonument) return "沈";
  if (kind === lands.Hospital) return "病";
  if (kind >= 101 && kind <= 116) return "船";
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
  MAINTENANCE: "只今メンテナンス中です。暫くお待ち下さい。",
  DEBUG_DISABLED: "デバッグモードが無効です。",
  MASTER_PASSWORD_INVALID: "マスターパスワードが違います。",
  BACKUP_NOT_FOUND: "バックアップが見つかりません。",
  PITR_NOT_SUPPORTED:
    "この環境では Point-in-Time Recovery (PITR) はサポートされていません。",
  PITR_UNAVAILABLE:
    "現在の実行環境では PITR API を利用できません（ローカル開発環境では非対応です）。",
  PITR_INVALID_TIMESTAMP:
    "復元日時の指定が不正です（未来の日時は指定できません）。",
  PITR_TIMESTAMP_OUT_OF_RANGE:
    "復元日時は最大30日前までの範囲で指定してください。",
  PITR_FAILED: "Point-in-Time Recovery (PITR) の処理に失敗しました。",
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

type QhakoEvent = Extract<LogEvent, { kind: "qhako.event" }>;

const qhakoLand = (e: QhakoEvent): LogPart =>
  pBold(getLandName(e.landKind ?? lands.Sea, e.landValue ?? 0, e.landOwner));
const qhakoLandAfter = (e: QhakoEvent): LogPart =>
  pBold(getLandName(e.revertedLandKind ?? lands.Sea, e.revertedLandValue ?? 0));

const qhakoPlace = (e: QhakoEvent): LogPart =>
  pName(
    `${fmtIsland(e.island)}${e.point === undefined ? "" : e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point)}`,
  );

const qhakoPoint = (e: QhakoEvent): LogPart =>
  pName(
    e.point === undefined || e.point === "hidden"
      ? "(?, ?)"
      : fmtPoint(e.point),
  );
const qhakoMonster = (e: QhakoEvent): LogPart =>
  pBold(
    `怪獣${e.monsterKind === undefined ? "" : getMonsterName(e.monsterKind)}`,
  );

const qhakoMonsterIs = (e: QhakoEvent, text: string): LogPart[] | null =>
  e.monsterKind === undefined
    ? null
    : [qhakoPlace(e), "の", qhakoMonster(e), text];

const qhakoMonsterTrap = (
  e: QhakoEvent,
  worked: string,
  text: string,
): LogPart[] | null =>
  e.monsterKind === undefined || e.landKind === undefined
    ? null
    : [
        qhakoMonster(e),
        "が",
        qhakoPlace(e),
        "の",
        qhakoLand(e),
        "へ到達、",
        qhakoLand(e),
        `が作動${worked}`,
        qhakoMonster(e),
        text,
      ];

function qhakoMissileAbort(e: QhakoEvent, reason: string): LogPart[] | null {
  if (
    !e.target ||
    e.comId === undefined ||
    e.point === undefined ||
    e.point === "hidden"
  ) {
    return null;
  }
  return [
    ...missilePrefix(e.island, e.target, e.point, e.comId),
    `を行おうとしましたが、${reason}`,
  ];
}

function qhakoCancel(e: QhakoEvent, reason: LogPart[]): LogPart[] | null {
  if (e.comId === undefined) return null;
  return [
    pName(fmtIsland(e.island)),
    "で予定されていた",
    // Perl hako-turn.cgi:1463: 記念碑・ロケット台の命令でも「ロケット打ち上げ」と書く
    pCmd(e.detail === "rocket" ? "ロケット打ち上げ" : getCmdName(e.comId)),
    "は、",
    ...reason,
    "ため中止されました。",
  ];
}

function fmtTrade({ resource, amount }: LogTrade): string {
  const names = {
    money: `資金${fmtMoney(amount)}`,
    food: `食料${fmtFood(amount)}`,
    ore: `鉱石${amount}トン`,
    oil: `原油${amount}万バレル`,
    weapon: `兵器${amount}万トン`,
  };
  return names[resource];
}

/** 宇宙の命令の中止理由 (Perl hako-turn.cgi:3829-3990) */
const spaceAbortReasons: Record<string, string> = {
  occupyTerrain: "占領できない地形の",
  occupyCondition: "占領条件を満たさない",
  notOwned: "所有以外の",
  terrain: "建設できない地形の",
  material: "資材不足の",
};

/**
 * 出来事ごとの文。必要な値が無い古いログでは null を返し、汎用の文を使う。
 */
const qhakoEventTexts: Record<string, (e: QhakoEvent) => LogPart[] | null> = {
  // Perl hako-turn.cgi:7667 (logMiss)
  weatherAbort: (e) =>
    qhakoCancel(e, [e.detail === "target" ? "標的が天候不順の" : "天候不順の"]),
  noSpacePrize: (e) => qhakoCancel(e, ["技術不足の"]),
  invalidSMonster: (e) => qhakoCancel(e, ["怪獣建造ができない怪獣の"]),
  // Perl logUNMiss
  unProtected: (e) =>
    e.target
      ? qhakoCancel(e, [
          "目標の",
          pName(fmtIsland(e.target)),
          "が国連保護期間の",
        ])
      : null,
  // Perl logMissS
  spaceAbort: (e) =>
    e.comId === undefined
      ? null
      : [
          pName(
            `宇宙${e.point && e.point !== "hidden" ? fmtPoint(e.point) : ""}`,
          ),
          "で予定されていた",
          pCmd(getCmdName(e.comId)),
          `は、${spaceAbortReasons[e.detail ?? ""] ?? "実行できない"}ため中止されました。`,
        ],
  // Perl logNoPresent
  noPresent: (e) =>
    e.comId === undefined
      ? null
      : [
          qhakoPlace(e),
          "で",
          pCmd(getCmdName(e.comId)),
          "は該当のプレゼントが無い為、中止されました。",
        ],
  // Perl logMeteoD
  meteoIntercepted: (e) =>
    e.landKind === undefined
      ? null
      : [
          qhakoPlace(e),
          "の",
          qhakoLand(e),
          "に",
          pDis(e.detail === "huge" ? "巨大隕石" : "隕石"),
          "が落下しましたが、見えない力により空中爆発しました。",
        ],
  // Perl hako-turn.cgi:10886 (logMWarp): 座標は転送先の島のもの
  warpMeteor: (e) =>
    e.target && e.point !== undefined && e.point !== "hidden"
      ? [
          pName(`${fmtIsland(e.target)}${fmtPoint(e.point)}`),
          "地点の空間が歪み、突然",
          pBold("隕石"),
          "が出現しました。どうやら",
          pName(fmtIsland(e.island)),
          "産のようです。",
        ]
      : null,
  // Perl logTsunamiStart の海底地震版
  quakeTsunami: (e) => [
    pName(fmtIsland(e.island)),
    "の地震は、震源が海だったため",
    pDis("大津波"),
    "発生！！",
  ],
  // Perl logFireD
  fireExtinguish: (e) =>
    e.landKind === undefined
      ? null
      : [
          qhakoPlace(e),
          "の",
          qhakoLand(e),
          "で出火しましたが、消防隊員の活躍により火災は未然に防ぎました。",
        ],
  pollution: (e) => {
    // Perl hako-turn.cgi:4777 (logEvent2)
    if (e.point === undefined) {
      return [
        pName(fmtIsland(e.island)),
        "で",
        pDis("公害"),
        "が発生しています。",
      ];
    }
    if (e.landKind === undefined) return null;
    // Perl logOsen
    return [
      qhakoPlace(e),
      "の",
      qhakoLand(e),
      "が",
      pDis("汚染"),
      "され壊滅しました。",
    ];
  },
  // Perl hako-turn.cgi:4782 (logEvent2)
  crime: (e) => [
    pName(fmtIsland(e.island)),
    "で",
    pDis("犯罪が多発"),
    "しています。",
  ],
  // Perl hako-turn.cgi:5251
  bankruptcy: (e) => [qhakoPlace(e), "の銀行が倒産し荒地になりました。"],
  // Perl hako-turn.cgi:5247-5248: 公開は座標を伏せ、機密で座標を知らせる
  bankBailout: (e) =>
    e.point === undefined || e.point === "hidden"
      ? [
          pName(`${fmtIsland(e.island)}(?, ?)`),
          "の銀行が倒産しそうになりましたが、公的資金投入により規模は半分になりましたが倒産を免れました。",
        ]
      : [
          "倒産しそうになったのは",
          pName(fmtPoint(e.point)),
          "地点の銀行です。",
        ],
  // Perl logClosedPort
  portClosed: (e) => [
    qhakoPlace(e),
    "の",
    pBold(getLandName(lands.Port, 0)),
    "は閉鎖したようです。",
  ],
  // Perl hako-turn.cgi:5006
  megaDegenerate: (e) =>
    e.landKind === undefined
      ? null
      : [
          qhakoPlace(e),
          "の",
          qhakoLand(e),
          "が",
          qhakoLandAfter(e),
          "に戻ってしまいました。",
        ],
  // Perl hako-turn.cgi:9788
  hugeCityCollapse: (e) =>
    e.landKind === undefined
      ? null
      : [
          qhakoPlace(e),
          "の",
          qhakoLand(e),
          "は、",
          qhakoLandAfter(e),
          "に戻ってしまいました。",
        ],
  // Perl hako-turn.cgi:5182
  hugeCityMerge: (e) =>
    e.landKind === undefined
      ? null
      : [
          qhakoPlace(e),
          "の",
          qhakoLand(e),
          "を中核として周囲が超巨大都市に発展しました。",
        ],
  // Perl hako-turn.cgi:5356
  tcityUpgrade: (e) => [
    qhakoPlace(e),
    "の",
    pBold(getLandName(lands.Tower, 200)),
    "が、",
    pBold(getLandName(lands.Tcity, 200)),
    "に発展しました。",
  ],
  // Perl hako-turn.cgi:5366
  tcityDowngrade: (e) => [
    qhakoPlace(e),
    "の",
    pBold(getLandName(lands.Tcity, 200)),
    "が、",
    pBold(getLandName(lands.Tower, 200)),
    "にレベルダウンしました。",
  ],
  // Perl hako-turn.cgi:384
  tournament_lose: (e) => [
    pName(fmtIsland(e.island)),
    "、",
    pBold("敗退"),
    "。",
  ],
  // Perl hako-turn.cgi:11108 (logLoseOut)
  tournament_lose_out: (e) => [
    pName(fmtIsland(e.island)),
    "、",
    pBold("予選落ち"),
    "。",
  ],
  // Perl hako-turn.cgi:5449
  tournament_warp_to_flower: (e) => [
    qhakoPlace(e),
    "の転移装置は、戦闘期間でないため取り壊されお花が植えられました。",
  ],
  // Perl hako-turn.cgi:277
  disasterMonument: (e) => [
    pName(fmtIsland(e.island)),
    "が災害王を獲得、多くの犠牲者の死を悼んで災害の碑が贈られました。",
  ],
  // Perl hako-turn.cgi:2253
  antiNukeBlock: (e) =>
    qhakoMissileAbort(e, "激しい反核運動のため中止されました。"),
  // Perl hako-turn.cgi:3204
  nukeNoBase: (e) =>
    qhakoMissileAbort(e, "ミサイル基地の不足により中止されました。"),
  // Perl logDefenceD
  defenceDowngrade: (e) =>
    e.landKind === undefined
      ? null
      : [
          "--- ",
          qhakoPoint(e),
          "の",
          pBold(`S${getLandName(e.landKind, e.landValue ?? 0)}`),
          `は${getLandName(e.landKind, e.landValue ?? 0)}にレベルダウンしました。`,
        ],
  // Perl logDefenceS
  defenceUpgrade: (e) =>
    e.landKind === undefined
      ? null
      : [
          "--- ",
          qhakoPoint(e),
          "の",
          qhakoLand(e),
          `はS${getLandName(e.landKind, e.landValue ?? 0)}に発展しました。`,
        ],
  // Perl logMsNormal
  missileReclaim: (e) =>
    e.landKind === undefined
      ? null
      : [
          "--- ",
          qhakoPoint(e),
          "の",
          qhakoLand(e),
          "に命中、一帯が隆起しました。",
        ],
  // Perl hako-turn.cgi:2601
  missileNuke: (e) =>
    e.landKind === undefined
      ? null
      : [
          "核は、",
          qhakoPlace(e),
          "の",
          qhakoLand(e),
          "に命中し周囲にも被害が出ました。",
        ],
  // Perl logMonsRei
  monsterMutateJibakurei: (e) =>
    e.monsterKind === undefined
      ? null
      : [
          "--- ",
          qhakoPoint(e),
          "の",
          qhakoMonster(e),
          "に命中。",
          qhakoMonster(e),
          "は力尽きましたが、成仏できずに",
          pBold("ジバクレイ"),
          "になりました。",
        ],
  // Perl logMonsC
  bioMonsterMutate: (e) => {
    if (e.monsterKind === undefined || e.prevMonsterKind === undefined) {
      return null;
    }
    return [
      qhakoPlace(e),
      "の",
      pBold(`怪獣${getMonsterName(e.prevMonsterKind)}`),
      "が汚染の影響で",
      qhakoMonster(e),
      "に突然変異しました。",
    ];
  },
  // Perl hako-turn.cgi:3185
  refugeesRejected: (e) => [
    pName(fmtIsland(e.island)),
    "にどこからともなく難民が漂着しましたが、",
    pName(fmtIsland(e.island)),
    "は受け入れを拒絶したようです。",
  ],
  // Perl logDummy
  dummyOrder: (e) =>
    e.comId === undefined
      ? null
      : [qhakoPlace(e), "の", pCmd(getCmdName(e.comId)), "はダミー命令です。"],
  // Perl logPresent
  aidPresent: (e) =>
    e.target
      ? [
          pName(fmtIsland(e.island)),
          "がプレゼントを",
          pName(fmtIsland(e.target)),
          "へ譲渡しました。",
        ]
      : null,
  // Perl logSpyF
  spyFail: (e) =>
    e.target && e.comId !== undefined
      ? [
          pName(fmtIsland(e.island)),
          "が",
          pName(fmtIsland(e.target)),
          "に",
          pCmd(getCmdName(e.comId)),
          "をしましたが、失敗して捕らえられました。",
        ]
      : null,
  // Perl hako-turn.cgi:1933-1947
  spyAgent: (e) => {
    if (!e.target) return null;
    const work =
      e.amount === undefined || e.amount <= 0
        ? "地震"
        : e.amount === 1
          ? `アルミ箔散布${e.point && e.point !== "hidden" ? fmtPoint(e.point) : ""}`
          : "食料焼き討ち";
    return [
      pName(fmtIsland(e.island)),
      "が",
      pName(fmtIsland(e.target)),
      "に",
      pCmd(`工作員派遣：${work}`),
      "を行い見事成功しました。",
    ];
  },
  // Perl hako-turn.cgi:4585
  spyFoil: (e) => [
    qhakoPlace(e),
    "で大量のアルミ箔が舞っている模様！！２ヘクスでミサイル防衛不可。",
  ],
  // Perl hako-turn.cgi:2074
  sss1: (e) => [
    pName(fmtIsland(e.island)),
    "が、",
    pBold("スーパーシールドシステム"),
    "を発動！！",
  ],
  // Perl hako-turn.cgi:4599
  sss2: (e) => [
    pName(fmtIsland(e.island)),
    "が、",
    pBold("スーパーシールドシステム２"),
    "を発動！！",
  ],
  // Perl hako-turn.cgi:4607
  colonyDrop: (e) =>
    e.target
      ? [
          pName(fmtIsland(e.island)),
          "が、降下させた",
          pBold("スペースコロニー"),
          "が遂に",
          pName(fmtIsland(e.target)),
          "へ墜落しました。",
        ]
      : null,
  // Perl hako-turn.cgi:4577
  sendSMonsterArrive: (e) =>
    e.target
      ? [
          pName(fmtIsland(e.island)),
          "が、送り込んだ怪獣が",
          pName(fmtIsland(e.target)),
          "に到着した模様！！",
        ]
      : null,
  // Perl hako-turn.cgi:9918
  possessDisarm: (e) => [
    pName(fmtIsland(e.island)),
    "は、武装放棄し",
    pBold("国連保護化"),
    "になりました。",
  ],
  // Perl hako-turn.cgi:10280
  monsterSplit: (e) => qhakoMonsterIs(e, "が分裂しました。"),
  // Perl logMonsMoveDeathtrap
  deathtrapKill: (e) =>
    qhakoMonsterTrap(e, "し", "は跡形も無く消え去りました！！"),
  deathtrapDamage: (e) =>
    qhakoMonsterTrap(e, "し", "はダメージを受けました！！"),
  // Perl logMonsMoveDeathtrapM
  deathtrapResist: (e) =>
    qhakoMonsterTrap(
      e,
      "しましたが",
      "は何事も無かったように踏み荒らしました！！",
    ),
  // Perl logWarpMonsMiss
  warpMonsterMiss: (e) =>
    e.monsterKind === undefined && e.landKind === undefined
      ? null
      : [
          "転送したはずの",
          e.monsterKind === undefined ? qhakoLand(e) : qhakoMonster(e),
          "が",
          qhakoPlace(e),
          "に",
          pBold("再び舞い戻ってきました！！"),
        ],
  // Perl logMonsZIBAKU
  monsterSelfDestruct: (e) =>
    e.monsterKind === undefined || e.landKind === undefined
      ? null
      : [
          qhakoMonster(e),
          "が",
          qhakoPlace(e),
          "の",
          qhakoLand(e),
          "へ移動した際、突然膨れたかと思うと一気に",
          pBold("爆発しました！！"),
        ],
  // Perl logMonsMoney
  monsterMoneyDrop: (e) =>
    e.monsterKind === undefined ||
    e.landKind === undefined ||
    e.amount === undefined
      ? null
      : [
          qhakoPlace(e),
          "の",
          qhakoLand(e),
          "が",
          qhakoMonster(e),
          "に踏み荒らされましたが、",
          pBold(fmtMoney(e.amount)),
          "を落としました。",
        ],
  // Perl hako-turn.cgi:10415
  monsterVanish: (e) => qhakoMonsterIs(e, "は自然消滅したようです。"),
  // Perl hako-turn.cgi:10428
  monsterWeaken: (e) => qhakoMonsterIs(e, "は弱ったようです。"),
  // Perl logMonsEAT
  monsterEatFood: (e) =>
    e.monsterKind === undefined || e.landKind === undefined
      ? null
      : [
          qhakoMonster(e),
          "が",
          qhakoPlace(e),
          "の",
          qhakoLand(e),
          "へ移動した際、恐ろしいほどの吸引力で島の備蓄食料の５％",
          ...(e.amount === undefined ? [] : [`（${fmtFood(e.amount)}）`]),
          "を吸い込み食べてしまいました。",
        ],
  // Perl hako-turn.cgi:10441 (logMonsMove): 迷彩いのらは座標を伏せる
  monsterMoveHidden: (e) =>
    e.monsterKind === undefined || e.landKind === undefined
      ? null
      : [
          qhakoPlace(e),
          "の",
          qhakoLand(e),
          "が",
          qhakoMonster(e),
          "に踏み荒らされました。",
        ],
  // Perl hako-turn.cgi:10454 (logMonsC)
  osenMonsterMutate: (e) => qhakoEventTexts.bioMonsterMutate(e),
  // Perl hako-turn.cgi:5411
  monsterHeal: (e) =>
    qhakoMonsterIs(
      e,
      "は、精神を集中したかと見えるとみるみる傷が回復しました。",
    ),
  // Perl hako-turn.cgi:10116
  kinoraDefeated: (e) => [
    qhakoPlace(e),
    "の",
    pBold(`怪獣${getLandName(lands.KInora, 0)}`),
    "は力尽き、倒れました。",
  ],
  // Perl hako-turn.cgi:10167
  kinoraJump: (e) => [
    qhakoPlace(e),
    "に",
    pBold(`怪獣${getLandName(lands.KInora, 0)}`),
    "がジャンプし周囲１へクスが踏みつけられました。",
  ],
  // Perl exchange.cgi:969-972 (logExcDead1)
  exchangeSellerAbandoned: (e) =>
    e.amount === undefined
      ? null
      : [
          `取引番号 ${e.amount} は`,
          pName(fmtIsland(e.island)),
          "が",
          pBold("無人島"),
          "になったために無効となりました。",
        ],
  // Perl exchange.cgi:975-978 (logExcDead2)
  exchangeBidderAbandoned: (e) =>
    e.amount === undefined
      ? null
      : [
          `取引番号 ${e.amount} は`,
          pName(fmtIsland(e.island)),
          "が",
          pBold("無人島"),
          "になったために募集継続となりました。",
        ],
  // Perl exchange.cgi:981-984 (logExcLimit)
  exchangeExpired: (e) =>
    e.amount === undefined
      ? null
      : [`取引番号 ${e.amount} は応募がなかったために無効となりました。`],
  // Perl exchange.cgi:987-991 (logExcSuccess)
  exchangeSettled: (e) =>
    e.amount === undefined || !e.target || !e.trade || !e.tradeFor
      ? null
      : [
          `取引番号 ${e.amount} は`,
          pName(e.detail === "merchant" ? e.island : fmtIsland(e.island)),
          "が",
          pBold(fmtTrade(e.trade)),
          "、",
          pName(fmtIsland(e.target)),
          "が",
          pBold(fmtTrade(e.tradeFor)),
          "を交換することで成立しました。",
          pBold(e.detail === "manual" ? "（手動取引）" : "（自動取引）"),
        ],
  // Perl exchange.cgi:994-1001 (logExcPenalty)
  exchangeDefault: (e) =>
    e.amount === undefined || !e.trade
      ? null
      : [
          `取引番号 ${e.amount} は`,
          pName(fmtIsland(e.island)),
          "に",
          pBold(fmtTrade(e.trade)),
          "の備蓄がないことが判明！！",
          ...(e.penalty === undefined
            ? ["取引は行われませんでした。"]
            : [
                "箱庭資源取引委員会では",
                pBold(`制裁発動(${e.penalty})`),
                "を決定しました。",
              ]),
        ],
  exchangePenaltyMonster: (e) =>
    e.amount === undefined
      ? null
      : [
          "箱庭資源取引委員会が",
          pName(fmtIsland(e.island)),
          "に制裁として",
          pBold(`人造怪獣を${e.amount}匹`),
          "送り込みました。",
        ],
  exchangePenaltyMonument: (e) =>
    e.amount === undefined
      ? null
      : [
          "箱庭資源取引委員会が",
          pName(fmtIsland(e.island)),
          "に制裁として",
          pBold(`記念碑を${e.amount}個`),
          "落としました。",
        ],
};

type SubmapEvent = Extract<
  LogEvent,
  { kind: "qhako.oceanEvent" | "qhako.spaceEvent" }
>;

const submapPlace = (e: SubmapEvent): LogPart =>
  pName(
    `${e.kind === "qhako.spaceEvent" ? "宇宙" : "海域"}${e.point ? fmtPoint(e.point) : ""}`,
  );

const submapCancel = (e: SubmapEvent, reason: string): LogPart[] | null =>
  e.comId === undefined
    ? null
    : [
        pName(fmtIsland(e.island)),
        "で予定されていた",
        pCmd(getCmdName(e.comId)),
        `は、${reason}ため中止されました。`,
      ];

const submapLandIs = (e: SubmapEvent, ...text: LogPart[]): LogPart[] | null =>
  e.landKind === undefined
    ? null
    : [
        submapPlace(e),
        "の",
        pBold(getLandName(e.landKind, e.landValue ?? 0, e.landOwner)),
        ...text,
      ];

const submapTrample = (e: SubmapEvent): LogPart[] | null =>
  e.monsterKind === undefined
    ? null
    : submapLandIs(
        e,
        "が",
        pBold(`怪獣${getMonsterName(e.monsterKind)}`),
        "に跡形も無く破壊されました。",
      );

/** 宇宙・海域の出来事の文。必要な値が無い古いログでは null を返す */
const submapEventTexts: Record<string, (e: SubmapEvent) => LogPart[] | null> = {
  // Perl hako-turn.cgi:3555-3559 (logMiss)
  noSpacePrize: (e) => submapCancel(e, "技術不足の"),
  solarWindAbort: (e) => submapCancel(e, "宇宙風が激しく吹き荒れている"),
  // Perl logMissS2
  occupyFailed: (e) =>
    e.comId === undefined
      ? null
      : [
          submapPlace(e),
          "で予定されていた",
          pCmd(getCmdName(e.comId)),
          "は、抵抗勢力のため失敗しました。",
        ],
  // Perl logSpaceEvent
  solarWindEnd: (e) => [submapPlace(e), "で太陽風が収まりました。"],
  // Perl logWideDamageSpace
  wideDamageSpaceVoid: (e) =>
    submapLandIs(e, "は一瞬にして", pBold("虚無"), "になりました。"),
  wideDamageSpaceShatter: (e) =>
    submapLandIs(e, "は一瞬にして", pBold("粉々"), "になりました。"),
  // Perl logSpaceDisEvent
  satelliteFall: (e) =>
    submapLandIs(e, "が、燃料切れで地球に向け降下しました。"),
  spaceHugeMeteo: (e) =>
    submapLandIs(
      e,
      "付近で空間が歪んだと思うと突然巨大な隕石が出現しました！！",
    ),
  rebellion: (e) => submapLandIs(e, "が、一斉に蜂起され独立しました。"),
  // Perl logMonsMoveSpace
  spaceMonsterTrample: submapTrample,
  monsterTrample: submapTrample,
  // Perl logMonsMoveOcean
  monsterAttack: (e) =>
    e.monsterKind === undefined
      ? null
      : [
          pBold(`怪獣${getMonsterName(e.monsterKind)}`),
          "が",
          submapPlace(e),
          "の",
          pBold(fmtIsland(e.island)),
          "へ特攻しました。",
        ],
  // Perl logMsOPlayer
  playerHit: (e) =>
    e.point
      ? [
          "--- ",
          pName(fmtPoint(e.point)),
          "の",
          pBold(`${getLandName(lands.OceanPlayer, 0)}(${fmtIsland(e.island)})`),
          "付近に落下、破片が降り注いだ模様。",
        ]
      : null,
};

function submapEventText(e: SubmapEvent): LogPart[] | null {
  const text = submapEventTexts[e.eventKey]?.(e);
  if (text) return text;
  if (
    (e.eventKey === "monsterHit" || e.eventKey === "monsterKilled") &&
    e.monsterKind !== undefined &&
    e.point
  ) {
    // Perl hako-turn.cgi:7979-7991 (logMsMonSpace / logMsMonKillSpace)
    const monster = pBold(`怪獣${getMonsterName(e.monsterKind)}`);
    return [
      "--- ",
      pName(fmtPoint(e.point)),
      "の",
      monster,
      "に命中、",
      monster,
      e.eventKey === "monsterHit"
        ? "は苦しそうに咆哮しました。"
        : "は力尽き、倒れました。",
    ];
  }
  if (e.eventKey.startsWith("cmd_")) {
    const command = pCmd(getCmdName(Number(e.eventKey.slice(4))));
    return e.amount === undefined
      ? // Perl logLandSucS
        [
          submapPlace(e),
          "で",
          pName(fmtIsland(e.island)),
          "による",
          command,
          "が行われました。",
        ]
      : // Perl hako-turn.cgi:3573 (logAid)
        [
          pName(fmtIsland(e.island)),
          "が",
          pName("宇宙"),
          "へ",
          pBold(fmtFood(e.amount)),
          "の",
          command,
          "を行いました。",
        ];
  }
  return null;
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
    ore: (v: number): string => `${v}トン`,
    oil: (v: number): string => `${v}万バレル`,
    arms: (v: number): string => `${v}万トン`,
    area: fmtArea,
    tree: fmtTree,
    seasonMonth: (month: number): string => {
      const names = [
        "",
        "睦月",
        "如月",
        "弥生",
        "卯月",
        "皐月",
        "水無月",
        "文月",
        "葉月",
        "長月",
        "神無月",
        "霜月",
        "師走",
      ];
      return names[month] ?? `${month}月`;
    },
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
    "command.cancel.noWeapon": (e) => {
      // Perl hako-turn.cgi:2140, 2237, 3241
      const purposes = {
        missile: "ミサイル発射",
        colony: "コロニー降下",
        monster: "怪獣建造",
      };
      return [
        pName(fmtIsland(e.island)),
        "で予定されていた",
        pCmd(getCmdName(e.comId)),
        `は、${purposes[e.purpose]}に必要な兵器不足のため中止されました。`,
      ];
    },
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
      pName(fmtPoint(e.point)),
      "が",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      "だったため中止されました。",
    ],
    "command.cancel.noLandAround": (e) => [
      pName(fmtIsland(e.island)),
      "で予定されていた",
      pCmd(getCmdName(e.comId)),
      "は、予定地の",
      pName(fmtPoint(e.point)),
      `の周辺に${e.requiredTerrain === "sea" ? "海" : "陸地"}がなかったため中止されました。`,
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
    // Perl hako-turn.cgi:3643 (logMiss)
    "command.cancel.noMonster": (e) => [
      pName(fmtIsland(e.island)),
      "で予定されていた",
      pCmd(getCmdName(e.comId)),
      "は、適当な怪獣がいなかったため中止されました。",
    ],
    "command.cancel.maxLevel": (e) => [
      pName(fmtIsland(e.island)),
      "で予定されていた",
      pCmd(getCmdName(e.comId)),
      "は、既に最大規模のため中止されました。",
    ],
    "command.landSuccess": (e) => {
      const ptStr =
        e.point === "hidden"
          ? "(?, ?)"
          : e.point !== undefined
            ? `${fmtPoint(e.point)}${e.undergroundPoint ? `の${fmtPoint(e.undergroundPoint)}` : ""}`
            : "";
      const labelMap: Record<string, string> = {
        autoCut: "自動伐採",
        fujiBuild: "富士山造成",
        sellFish: "魚売却",
        aquaculture: "養殖場整備",
        warpDest: "転移先装置建設",
        underseaFireStation: "海底消防署建設",
        rocketPad: "ロケット台建設",
        underseaDeathtrap: "海底デストラップ建設",
        ugCity: "地下都市建設",
        ugFarm: "地下農場建設",
        ugFactory: "地下工場建設",
        ugBase: "地下ミサイル基地",
        ugOilFactory: "地下合成石油工場建設",
      };
      const cmdLabel =
        (e.labelKey ? labelMap[e.labelKey] : undefined) ?? getCmdName(e.comId);
      return [
        pName(`${fmtIsland(e.island)}${ptStr}`),
        "で",
        pCmd(cmdLabel),
        e.labelKey === "fujiBuild"
          ? "が行われました。突如として周囲の地盤が隆起し富士山になりました。"
          : "が行われました。",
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
    "command.gold": (e) => [
      pName(fmtIsland(e.island)),
      "での",
      pCmd(getCmdName(e.comId)),
      "中に金鉱脈発見、",
      pBold(`${fmtMoney(e.amount)}相当の金`),
      "が採掘されました。",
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
    "command.onsenFound": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "で",
      pBold(fmtMoney(e.budget)),
      "の予算をつぎ込んだ",
      pCmd(getCmdName(e.comId)),
      "が行われ、",
      pBold("温泉"),
      "が掘り当てられました。",
    ],
    "command.onsenNotFound": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "で",
      pBold(fmtMoney(e.budget)),
      "の予算をつぎ込んだ",
      pCmd(getCmdName(e.comId)),
      "が行われましたが、温泉は見つからず荒地になりました。",
    ],
    "command.searchResult": (e) => {
      const suffixMap: Record<string, string> = {
        gold: "、金鉱脈が発見されました。",
        copper: "、銅鉱脈が発見されました。",
        coal: "、炭鉱脈が発見されました。",
        onsen: "、温泉が発見されました。",
        groundwater: "、大量の地下水が噴出して浅瀬になりました。",
        monster: "、太古の怪獣が発見されました。",
        none: "ましたが何も見つからず荒地になりました。",
      };
      return [
        pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
        "で",
        pBold(fmtMoney(e.budget)),
        "の予算をつぎ込んだ",
        pCmd(getCmdName(e.comId)),
        "が行われ",
        suffixMap[e.outcome] ?? "ましたが何も見つからず荒地になりました。",
      ];
    },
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
    "command.sendMonsterArrive": (e) => [
      pName(fmtIsland(e.island)),
      "が、送り込んだ怪獣が",
      pName(fmtIsland(e.target)),
      "に到着した模様！！",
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
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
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
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      "に着弾。海底がえぐられました。",
    ],
    "missile.ldLand": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      "を行い",
      pName(fmtPoint(e.targetPoint)),
      "の",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      "に着弾。陸地は水没しました。",
    ],
    "missile.waste": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      "を行いましたが、",
      pName(fmtPoint(e.targetPoint)),
      "の",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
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
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      // Perl hako-turn.cgi:2786-2887 の $result
      e.revertedLandKind !== undefined
        ? `に命中、一帯が被害を受け${getLandName(e.revertedLandKind, e.revertedLandValue ?? 0)}に戻ってしまいました。`
        : e.survived
          ? "に命中、一帯が被害を受けました。"
          : "に命中、一帯が壊滅しました。",
    ],
    "missile.trumpFlip": (e) => [
      ...missilePrefix(e.island, e.target, e.point, e.comId),
      "を行い、",
      pName(fmtPoint(e.targetPoint)),
      "の",
      pBold(getLandName(lands.Trump, 0)),
      "に命中、一帯がめくられ",
      pBold(getLandName(lands.Trump, e.cardNumber)),
      "になりました。",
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
    "growth.oilIncome": (e) =>
      e.unit === "oil"
        ? [
            pName(fmtIsland(e.island)),
            "の",
            pBold(getLandName(e.landKind, e.landValue)),
            "から、",
            pBold(`${e.amount}万バレル`),
            "の収益が上がりました。",
          ]
        : [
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
    "growth.slum": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "が貧困により",
      pDis("スラム街"),
      "に変化しました。",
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
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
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
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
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
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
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
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      "は一瞬にして",
      pBold("荒地"),
      "と化しました。",
    ],
    "disaster.earthquakeStart": (e) => [
      pName(fmtIsland(e.island)),
      "で大規模な",
      pDis("地震"),
      "が発生！！",
      ...(e.point ? ["震源は", pName(fmtPoint(e.point)), "付近の模様。"] : []),
    ],
    "disaster.earthquakeHit": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "の",
      pBold(getLandName(e.landKind, e.landValue)),
      "は",
      pDis("地震"),
      e.damaged ? "により被害を受けました。" : "により壊滅しました。",
    ],
    "disaster.starvationStart": (e) => [
      pName(fmtIsland(e.island)),
      "の",
      pDis("食料が不足"),
      "しています！！",
    ],
    "disaster.starvationHit": (e) => {
      const lName = getLandName(e.landKind, e.landValue);
      if (e.revertedLandKind !== undefined) {
        const revertedName = getLandName(
          e.revertedLandKind,
          e.revertedLandValue ?? 0,
        );
        return [
          pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
          "の",
          pBold(lName),
          "に",
          pBold("食料を求めて住民が殺到"),
          "。",
          pBold(lName),
          "は",
          pBold(revertedName),
          "に戻ってしまいました。",
        ];
      }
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
      e.damaged ? "により被害を受けました。" : "により崩壊しました。",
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
    "disaster.typhoonHit": (e) => {
      const suffix =
        e.outcome === "destroyed"
          ? "で破壊されました。"
          : e.outcome === "damaged"
            ? "で被害を受けました。"
            : e.outcome === "shipwrecked"
              ? "で難破しました。"
              : "で飛ばされました。";
      return [
        pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
        "の",
        pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
        "は",
        pDis("台風"),
        suffix,
      ];
    },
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
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      "に",
      pDis("隕石"),
      "が落下、一帯が水没しました。",
    ],
    "disaster.eruptionStart": (e) =>
      e.landKind !== undefined
        ? [
            pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
            "地点で",
            pDis(e.reEruption ? "火山が再噴火" : "火山が噴火"),
            "、",
            pBold(getLandName(e.landKind, e.landValue ?? 0, e.landOwner)),
            "が",
            pBold("山"),
            "になりました。",
          ]
        : [
            pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
            "地点で",
            pDis(e.reEruption ? "火山が再噴火" : "火山が噴火"),
            "、",
            pBold("山"),
            e.reEruption ? "になりました。" : "が出来ました。",
          ],
    "disaster.eruptionLand": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "地点の",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      "は、",
      pDis("噴火"),
      "の影響で陸地になりました。",
    ],
    "disaster.eruptionShallow": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "地点の",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
      "は、",
      pDis("噴火"),
      "の影響で海底が隆起、浅瀬になりました。",
    ],
    "disaster.eruptionDamage": (e) => [
      pName(`${fmtIsland(e.island)}${fmtPoint(e.point)}`),
      "地点の",
      pBold(getLandName(e.landKind, e.landValue, e.landOwner)),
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
    "qhako.event": (e) => {
      const labels: Record<string, string> = {
        game_end: "ゲーム終了・優勝決定",
        survival_sink: "サバイバル沈没",
        survival_win: "サバイバル優勝",
        tournament_win: "トーナメント優勝",
        tournament_advance: "トーナメント勝ち上がり",
        tournament_consolation: "敗者復活",
        tournament_lose_out: "トーナメント敗退",
        greatHarvest: "大豊作",
        goodHarvest: "豊作",
        badHarvest: "凶作",
        flood: "洪水",
        drought: "日照り",
        rainForestGrowth: "雨による森の潤い",
        pollution: "公害",
        crime: "犯罪",
        redTideStart: "赤潮発生",
        redTide: "赤潮",
        quake4hex: "広域地震",
        giftFound: "プレゼント発見",
        pollutionChain: "公害連鎖",
        bankruptcy: "銀行倒産",
        bankBailout: "銀行公的資金注入",
        portClosed: "港閉鎖",
        onsenEvent: "温泉異変",
        emigration: "移民送り出し",
        refugeesRejected: "難民の受け入れを拒絶",
        aidPresent: "プレゼント譲渡",
        noPresent: "該当のプレゼントが無い為、中止",
        fireExtinguish: "消防署による消火",
        megaMerge: "巨大地形へ発展",
        megaDegenerate: "巨大地形の退化",
        hugeCityMerge: "超巨大都市へ発展",
        hugeCityCollapse: "超巨大都市崩壊",
        goldMonumentIncome: "純金の碑からの収益",
        tcityUpgrade: "商業都市へ発展",
        tcityDowngrade: "商業ビルへレベルダウン",
        colonyDrop: "コロニー落し",
        colonyLaunch: "スペースコロニー降下開始",
        colonySssDefend: "SSS防衛によるコロニー迎撃",
        spyAgent: "工作員活動",
        deathtrapKill: "デストラップ怪獣撃破",
        unMonsterKill: "国連軍による怪獣成敗",
        monsterHeal: "怪獣の傷回復",
        warpMonster: "転移装置による怪獣転送",
        warpMonsterEnter: "転移装置へ吸い込まれ",
        warpMonsterMiss: "転移装置転送失敗",
        warpMeteor: "転移装置による隕石転送",
        warpMeteorEnter: "転移装置への隕石落下",
        monsEvo: "育成怪獣進化",
        monsEvoFail: "育成怪獣進化失敗",
        specialSpp: "海獣掃討艇による自動SPP砲撃",
        exchangePenaltyMissile: "取引委員会の制裁砲撃",
        exchangeSellerAbandoned: "出品者による取引放棄",
        exchangeBidderAbandoned: "入札者による取引放棄",
        exchangeDefault: "取引不履行による制裁",
        exchangeSettled: "取引所での取引成立",
        exchangeExpired: "取引所の出品期限切れ",
        surrender: "降伏（賠償金支払）",
        antiNukeBlock: "反核運動による核発射阻止",
        allyAttackBlocked: "同陣営への攻撃中止",
        expoAward: "繁栄達成記念・博覧会プレゼント獲得",
        expoAward30: "30万人達成記念・博覧会プレゼント獲得",
        expoAward50: "50万人達成記念・博覧会プレゼント獲得",
        expoAward100: "100万人達成記念・博覧会プレゼント獲得",
        expoAward150: "150万人達成記念・博覧会プレゼント獲得",
        quakeTsunami: "地震連動の海底大津波",
        dummyOrder: "ダミー命令実行",
        weatherAbort: "天候不順により中止",
        colonySss1: "コロニー落し（SSS1防衛）",
        colonySss2: "コロニー落し（SSS2防衛）",
        fireAutoRecover: "消防署の自動再建を予約",
        meteoIntercepted: "隕石迎撃成功",
        sss1: "スーパーシールドシステム1発動",
        sss2: "スーパーシールドシステム2発動",
        sss2Blocked: "スーパーシールドシステム2による攻撃無効化",
        attackRestricted: "攻撃制限期間による中止",
        bfTargetBlocked: "Battle Field対象制限による中止",
        unProtected: "国連軍による保護・攻撃阻止",
        stCaughtReveal: "STミサイル発射元の特定",
        monsterCounterHugeMeteo: "怪獣の反撃（巨大隕石召喚）",
        monsterCounterMeteo: "怪獣の反撃（隕石召喚）",
        balloonMeteo: "海風船撃破による隕石落下",
        spyFail: "工作員活動失敗",
        spyArson: "工作員による放火工作",
        spyFoil: "工作員によるアルミ箔散布",
        reconBase: "偵察隊による基地発見",
        reconSpot: "偵察隊による地形確認",
        reconHaribote: "偵察隊によるハリボテ防衛施設発見",
        reconHariboteInora: "偵察隊によるハリボテいのら発見",
        noSpacePrize: "宇宙賞未獲得のため中止",
        invalidSMonster: "不正なS怪獣指定のため中止",
        sendSMonsterArrive: "S怪獣の襲来",
        manipulateMonster: "怪獣操作を実行",
        manipulateMonsterST: "ST怪獣操作を実行",
        possessDisarm: "占有解除・武装解除",
        unShipKill: "国連軍による敵対艦船成敗",
        shipWreck: "嵐による艦船遭難",
        kinoraDefeated: "怪獣究想いのら撃破",
        kinoraJump: "怪獣究想いのらジャンプ",
        kinoraFly: "怪獣究想いのら他島飛来",
        kinoraArrive: "怪獣究想いのら出現",
        defenceDowngrade: "防衛施設レベルダウン",
        defenceUpgrade: "S/SS防衛施設への進化",
        warpMissile: "転移装置へのミサイル着弾",
        warpMissileArrive: "転移装置によるミサイル出現",
        missileReclaim: "埋立弾による埋立",
        missileNuke: "核ミサイル着弾",
        bioMissileHit: "バイオミサイルによる土壌汚染",
        monsterMutateJibakurei: "いのらゴーストのジバクレイ変異",
        goldMonumentSpawn: "ゴールドゴースト撃破（純金の碑出現）",
        bioMonsterMutate: "バイオミサイルによる怪獣突然変異",
        pirateSurrender: "海賊船の帰属",
        missileShipSink: "ミサイルによる艦船撃沈",
        missileShipDamage: "ミサイルによる艦船損傷",
        missileBankReward: "銀行破壊による資金漂着",
        monsterSplit: "怪獣分裂",
        deathtrapResist: "デストラップ耐性発揮",
        deathtrapDamage: "デストラップ怪獣損傷",
        monsterSelfDestruct: "怪獣自爆",
        monsterMoneyDrop: "怪獣による資金投下",
        monsterVanish: "怪獣の自然消滅",
        monsterWeaken: "怪獣の弱体化",
        monsterEatFood: "グラテネスいのらによる食料消費",
        monsterMoveHidden: "迷彩いのらによる踏破",
        osenMonsterMutate: "汚染土壌による怪獣突然変異",
        kinoraMissileHeal: "怪獣究想いのら命中（回復）",
        kinoraMissileDamage: "怪獣究想いのら命中（ダメージ）",
        trumpPairMoney: "トランプペア賞金獲得",
        trumpPairPresent: "トランプペア賞金＆プレゼント獲得",
        trumpPairMegaCity: "トランプペア大都市建設予定",
        trumpJoker: "トランプジョーカー発動",
        autoTree: "森の自動伐採・再植林",
        shipMove: "船全体移動",
        wideDamageOsen: "放射能汚染",
        balloonPop: "海風船破裂",
        balloonMoney: "海風船（資金）",
        balloonFood: "海風船（食料）",
        balloonFlower: "海風船（お花）",
        balloonBigMissile: "海風船（巨大隕石）",
        balloonQuake: "海風船（地震）",
        balloonMonster: "海風船（怪獣出現）",
        admin_present: "管理人からのプレゼント",
        exchangePenaltyMonster: "取引委員会の制裁（怪獣派遣）",
        exchangePenaltyMonument: "取引委員会の制裁（記念碑落下）",
        tournament_monster_auto_expedition: "トーナメント怪獣自動遠征",
        tournament_warp_to_flower: "トーナメント転移装置のお花化",
      };
      if (
        e.eventKey === "tournament_advance" &&
        (e.winReason !== undefined || e.tournamentStage !== undefined)
      ) {
        // Perl hako-turn.cgi:11085-11103 (logWin)
        const str = e.winReason === "bye" ? "不戦勝" : "勝利";
        const fTurn =
          e.tournamentStage === "final"
            ? "決勝戦"
            : e.tournamentStage === "semifinal"
              ? "準決勝"
              : `${e.nextRound ?? 2}回戦`;
        if (e.amount && e.amount > 0) {
          return [
            pName(fmtIsland(e.island)),
            `${str}し、`,
            pBold(`${fTurn}進出！　${fmtMoney(e.amount)}`),
            "の報酬金が支払われました。",
          ];
        }
        return [
          pName(fmtIsland(e.island)),
          `${str}し、`,
          pBold(`${fTurn}進出！`),
        ];
      }
      if (e.eventKey === "tournament_win" && e.winReason !== undefined) {
        // Perl hako-turn.cgi:11096 (logWin 決勝戦優勝)
        const str = e.winReason === "bye" ? "不戦勝" : "勝利";
        return [pName(fmtIsland(e.island)), `${str}し、`, pBold("優勝！！")];
      }
      if (e.eventKey === "tournament_consolation") {
        // Perl hako-turn.cgi:408-409
        return [pName(fmtIsland(e.island)), "、", pBold("敗者復活！")];
      }
      if (e.eventKey === "colonyLaunch" && e.target) {
        return [
          pName(fmtIsland(e.island)),
          "が",
          pBold("スペースコロニー"),
          "を",
          pName(fmtIsland(e.target)),
          "に向けて降下させました。",
        ];
      }
      if (e.eventKey === "goldMonumentIncome" && e.amount !== undefined) {
        return [
          pName(fmtIsland(e.island)),
          "の",
          pBold("純金の碑"),
          "から、",
          pBold(fmtMoney(e.amount)),
          "の金が削り取られました。",
        ];
      }
      if (e.eventKey === "expoAward" && e.amount !== undefined) {
        const man = e.amount >= 1000 ? Math.floor(e.amount / 100) : e.amount;
        return [
          pName(fmtIsland(e.island)),
          "で",
          pBold(`${man}万人達成記念の博覧会が開催されることが決定しました`),
          "。",
        ];
      }
      if (e.eventKey === "rainForestGrowth") {
        return [
          pName(fmtIsland(e.island)),
          "で",
          pBold("雨のおかげで"),
          "、木々が潤いました。",
        ];
      }
      if (e.eventKey === "kinoraMissileHeal") {
        const pt =
          e.point !== undefined
            ? [pName(e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point)), "の"]
            : [];
        return [
          ...pt,
          pBold("怪獣究想いのら"),
          "に命中しましたが、効果が無いばかりか回復しているようだ。",
        ];
      }
      if (e.eventKey === "kinoraMissileDamage") {
        const pt =
          e.point !== undefined
            ? [pName(e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point)), "の"]
            : [];
        return [
          ...pt,
          pBold("怪獣究想いのら"),
          "に命中し、",
          pBold("怪獣究想いのら"),
          "はダメージを受けました。",
        ];
      }
      if (e.eventKey === "trumpPairMoney" && e.amount !== undefined) {
        return [
          pName(fmtIsland(e.island)),
          "は、引いたカードが揃い賞金を",
          pBold(fmtMoney(e.amount)),
          "ゲットしました。",
        ];
      }
      if (e.eventKey === "trumpPairPresent" && e.amount !== undefined) {
        return [
          pName(fmtIsland(e.island)),
          "は、引いたカードが揃い賞金を",
          pBold(fmtMoney(e.amount)),
          "とプレゼントセットをゲットしました。",
        ];
      }
      if (e.eventKey === "trumpPairMegaCity") {
        return [
          pName(fmtIsland(e.island)),
          "は、引いたカードが揃い何故か大都市が建設予定になりました。",
        ];
      }
      if (e.eventKey === "trumpJoker") {
        return [
          "ジョーカーが",
          pBold("怪獣"),
          "を",
          pName(fmtIsland(e.island)),
          "に生み出そうとしている。",
        ];
      }
      if (e.eventKey === "flood") {
        // Perl hako-turn.cgi:4760 (logEvent2)
        return [
          pName(fmtIsland(e.island)),
          "で",
          pDis("洪水が発生！！"),
          "島の人口が減りました。",
        ];
      }
      if (e.eventKey === "drought") {
        // Perl hako-turn.cgi:4765 (logEvent2)
        return [
          pName(fmtIsland(e.island)),
          "で",
          pDis("日照りが発生！！"),
          "いろんな被害が出ました。",
        ];
      }
      if (e.eventKey === "giftFound") {
        // Perl hako-turn.cgi:4787-4826
        const giftMessages: Record<number, string> = {
          10: "に翼竜が出現！！観光客が集まりました。",
          11: "に流氷が出現！！観光客が集まりました。",
          12: "に夫婦岩が出現！！観光客が集まりました。",
          13: "に大陸から移民漂着！！人口が増えました。",
          0: "で、何故か公園が誘致され、観光客が集まりました。",
          1: "で、大陸のゼネコンからスタジアム建設資金を寄付され、観光客が集まりました。",
          2: "で、ドーム建設予算案が議会で可決され、観光客が集まりました。",
          3: "で、大陸の資産家がカジノ建設を決定、観光客が集まりました。",
          4: "で、島の財閥が遊園地建設を決定、観光客が集まりました。",
          5: "で、住民が学校の建設を切望し建設が決定、大陸からたくさんの移民者がやってきました。",
          6: "で、空港建設の予算が組まれ建設することが決定、大陸からたくさんの移民者がやってきました。",
          7: "で、大都市を建設するという噂が広がり大陸からたくさんの移民者がやってきました。",
          8: "で、動物好きの実業家が動物園を開園を決定、観光客が集まりました。",
        };
        const msg = e.amount !== undefined ? giftMessages[e.amount] : undefined;
        if (msg) {
          return [pName(fmtIsland(e.island)), msg];
        }
      }
      if (e.eventKey === "warpMeteorEnter" && e.point !== undefined) {
        // Perl hako-turn.cgi:7845-7848 (logWarpMeteo)
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          pBold("隕石"),
          "が",
          pName(`${fmtIsland(e.island)}${ptText}`),
          "の",
          pBold(getLandName(lands.Warp, 0)),
          "へ落下、",
          pBold("時空の狭間に吸い込まれました！！"),
        ];
      }
      if (e.eventKey === "warpMissile" && e.point !== undefined) {
        // Perl hako-turn.cgi:2554
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "--- ",
          pName(ptText),
          "の",
          pBold(getLandName(lands.Warp, 0)),
          "に着弾。",
          pBold("時空の狭間に吸い込まれました！！"),
        ];
      }
      if (e.eventKey === "warpMissileArrive" && e.point !== undefined) {
        // Perl hako-turn.cgi:7867-7870, 10882 (logMWarp)
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        if (e.target) {
          return [
            pName(`${fmtIsland(e.target)}${ptText}`),
            "地点の空間が歪み、突然",
            pBold("ミサイル"),
            "が出現しました。どうやら",
            pName(fmtIsland(e.island)),
            "産のようです。",
          ];
        }
        return [
          pName(`${fmtIsland(e.island)}${ptText}`),
          "地点の空間が歪み、突然",
          pBold("ミサイル"),
          "が出現しました。",
        ];
      }
      if (e.eventKey === "warpMonsterEnter" && e.point !== undefined) {
        // Perl hako-turn.cgi:7857-7860, 10390 (logWarpMons)
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const monLabel =
          e.amount !== undefined ? `怪獣${getMonsterName(e.amount)}` : "怪獣";
        return [
          pBold(monLabel),
          "が",
          pName(`${fmtIsland(e.island)}${ptText}`),
          "の",
          pBold(getLandName(lands.Warp, 0)),
          "へ到達、",
          pBold("時空の狭間に吸い込まれました！！"),
        ];
      }
      if (
        e.eventKey === "warpMonster" &&
        e.target !== undefined &&
        e.point !== undefined
      ) {
        // Perl hako-turn.cgi:7867-7870, 10878 (logMWarp)
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const monLabel =
          e.amount !== undefined ? `怪獣${getMonsterName(e.amount)}` : "怪獣";
        return [
          pName(`${fmtIsland(e.target)}${ptText}`),
          "地点の空間が歪み、突然",
          pBold(monLabel),
          "が出現しました。どうやら",
          pName(fmtIsland(e.island)),
          "産のようです。",
        ];
      }
      if (
        e.eventKey === "kinoraFly" &&
        e.target !== undefined &&
        e.point !== undefined
      ) {
        // Perl hako-turn.cgi:10154 (logEventP)
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          pName(`${fmtIsland(e.island)}${ptText}`),
          "の",
          pBold("怪獣究想いのら"),
          "は、",
          pName(fmtIsland(e.target)),
          "へ飛び立ちました。",
        ];
      }
      if (
        e.eventKey === "kinoraArrive" &&
        e.point !== undefined &&
        e.landKind !== undefined
      ) {
        // Perl hako-turn.cgi:10155 (logMonsCome)
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          pName(fmtIsland(e.island)),
          "に",
          pDis("怪獣究想いのら"),
          "が出現！",
          pName(ptText),
          "の",
          pBold(getLandName(e.landKind, e.landValue ?? 0)),
          "が踏み荒らされました。",
        ];
      }
      if (e.eventKey === "attackRestricted") {
        // Perl hako-turn.cgi:889 (logMiss)
        const comName =
          e.landKind !== undefined ? getCmdName(e.landKind) : "攻撃系コマンド";
        const turns = e.amount ?? 0;
        return [
          pName(fmtIsland(e.island)),
          "で予定されていた",
          pCmd(comName),
          `は、${turns}ターンの間、攻撃系コマンドは自島以外禁止されているため中止されました。`,
        ];
      }
      if (e.eventKey === "bfTargetBlocked") {
        // Perl hako-turn.cgi:915 (logMiss)
        const comName =
          e.landKind !== undefined ? getCmdName(e.landKind) : "コマンド";
        return [
          pName(fmtIsland(e.island)),
          "で予定されていた",
          pCmd(comName),
          "は、ターゲットがBattle Fieldのため中止されました。",
        ];
      }
      if (e.eventKey === "sss2Blocked" && e.landKind !== undefined) {
        // Perl hako-turn.cgi:903
        return [
          pName(fmtIsland(e.island)),
          "の",
          pCmd(getCmdName(e.landKind)),
          "は、目標がスーパーシールドシステム2発動中のため失敗しました。",
        ];
      }
      if (
        e.eventKey === "reconBase" &&
        e.point !== undefined &&
        e.landKind !== undefined
      ) {
        // Perl hako-turn.cgi:1971, 7834-7837 (logBeseFind)
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          pName(`${fmtIsland(e.island)}${ptText}`),
          "に",
          pBold(getLandName(e.landKind, e.amount ?? 0)),
          `（経験値${e.amount ?? 0}）を発見しました。`,
        ];
      }
      if (
        (e.eventKey === "reconSpot" ||
          e.eventKey === "reconHaribote" ||
          e.eventKey === "reconHariboteInora") &&
        e.point !== undefined
      ) {
        // Perl hako-turn.cgi:1973-1986, 7840-7843 (logLandTruth)。古い reconSpot は amount に地形種別を持つ
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const kind = e.landKind ?? e.amount ?? lands.Sea;
        const landText = getLandName(kind, e.landValue ?? 0, e.landOwner);
        const [seen, truth] =
          e.eventKey === "reconHaribote"
            ? [getLandName(lands.Defence, 0), getLandName(lands.Haribote, 0)]
            : e.eventKey === "reconHariboteInora"
              ? [getLandName(lands.Defence, 0), "ハリボテいのら"]
              : kind === lands.Bank
                ? [getLandName(lands.Forest, 0), landText]
                : kind === lands.GhostShip
                  ? [getLandName(lands.Sea, 0), landText]
                  : kind === lands.Pirate
                    ? [getLandName(lands.Pirate, 0), landText]
                    : [landText, "本物"];
        return [
          pName(`${fmtIsland(e.island)}${ptText}`),
          "地点の",
          pBold(seen),
          "はどうやら",
          pBold(truth),
          "のようです。",
        ];
      }
      if (e.eventKey === "redTideStart") {
        return [pName(fmtIsland(e.island)), "に", pDis("赤潮"), "発生！！"];
      }
      if (e.eventKey === "redTide" && e.point !== undefined) {
        return [
          pName(
            `${fmtIsland(e.island)}${e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point)}`,
          ),
          "の",
          pBold(getLandName(lands.Sea, 10)),
          "は",
          pDis("赤潮"),
          "で全滅しました。",
        ];
      }
      if (e.eventKey === "autoTree") {
        // Perl hako-turn.cgi:7751-7754 (logAutoTree)
        return [
          pName(fmtIsland(e.island)),
          "の",
          pBold("森"),
          "を",
          pCmd("伐採"),
          "、新たに",
          pCmd("植林"),
          "しました。",
        ];
      }
      if (
        (e.eventKey === "manipulateMonster" ||
          e.eventKey === "manipulateMonsterST" ||
          e.eventKey === "shipMove") &&
        e.target !== undefined
      ) {
        // Perl hako-turn.cgi:8353-8363 (logManipulate / logManipulateS)
        const comName =
          e.eventKey === "manipulateMonster"
            ? "怪獣操作"
            : e.eventKey === "manipulateMonsterST"
              ? "ST怪獣操作"
              : "船全体移動";
        if (!e.island) {
          return [
            pBold("何者か"),
            "が",
            pName(fmtIsland(e.target)),
            "で",
            pCmd(comName),
            "を行っているようです。",
          ];
        }
        return [
          pName(fmtIsland(e.island)),
          "が",
          pName(fmtIsland(e.target)),
          "で",
          pCmd(comName),
          "を行いました。",
        ];
      }
      if (
        e.eventKey === "missileShipSink" ||
        e.eventKey === "missileShipDamage" ||
        e.eventKey === "balloonPop" ||
        e.eventKey === "pirateSurrender"
      ) {
        // Perl hako-turn.cgi:8133-8153, 2899, 2915 (logMsShip / logMsShipD / logMsShipS)
        const shipName =
          e.landKind !== undefined
            ? getLandName(e.landKind, e.landValue ?? 0, e.landOwner)
            : e.eventKey === "balloonPop"
              ? getLandName(lands.BalloonS, 0)
              : e.eventKey === "pirateSurrender"
                ? getLandName(lands.Pirate, 0)
                : "艦船";
        const ptText =
          e.point !== undefined
            ? e.point === "hidden"
              ? "(?, ?)"
              : fmtPoint(e.point)
            : "";
        const resultText =
          e.eventKey === "missileShipSink"
            ? "沈没しました。"
            : e.eventKey === "missileShipDamage"
              ? "ダメージを受けました。"
              : e.eventKey === "balloonPop"
                ? "割れました。"
                : "観念しました。";
        if (e.target !== undefined) {
          const actor = e.island ? pName(fmtIsland(e.island)) : pBold("何者か");
          const comName =
            e.amount !== undefined ? getCmdName(e.amount) : getCmdName(33);
          return [
            actor,
            "が",
            pName(fmtIsland(e.target)),
            "に向けて",
            pCmd(comName),
            "を行い、",
            ...(ptText ? [pName(ptText), "の"] : []),
            pBold(shipName),
            "に命中。",
            pBold(shipName),
            `は${resultText}`,
          ];
        }
        return [
          "--- ",
          ...(ptText ? [pName(ptText), "の"] : []),
          pBold(shipName),
          "に命中。",
          pBold(shipName),
          `は${resultText}`,
        ];
      }
      if (e.eventKey === "balloonMoney" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "--- ",
          pName(ptText),
          `の海風船が割れ何故か中に入っていた${fmtMoney(e.amount ?? 0)}が降ってきました。`,
        ];
      }
      if (e.eventKey === "balloonFood" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "--- ",
          pName(ptText),
          "の海風船が割れ何故か中に入っていた食料が降ってきました。",
        ];
      }
      if (e.eventKey === "balloonFlower" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const fName = getLandName(e.landKind ?? lands.Flower, e.landValue ?? 1);
        return [
          "--- ",
          pName(ptText),
          "の海風船が割れたと同時に中から大量の",
          pBold(fName),
          "が降ってきました！！",
        ];
      }
      if (
        (e.eventKey === "balloonMeteo" || e.eventKey === "balloonQuake") &&
        e.point !== undefined
      ) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return ["--- ", pName(ptText), "の海風船が割れました"];
      }
      if (e.eventKey === "balloonBigMissile" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "--- ",
          pName(ptText),
          "の海風船が割れ突然出現した異空間から",
          pBold("巨大隕石"),
          "が現れました。",
        ];
      }
      if (e.eventKey === "balloonMonster" && e.point !== undefined) {
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const mName = getMonsterName(e.amount ?? 21);
        return [
          "--- ",
          pName(ptText),
          "の海風船が割れたと同時に異空間が突如として広がり中から",
          pBold(`怪獣${mName}`),
          "が出現しました！！",
        ];
      }
      if (
        e.eventKey === "goldMonumentSpawn" &&
        e.target !== undefined &&
        e.point !== undefined
      ) {
        // Perl hako-turn.cgi:8018-8020 (logMonsGold)
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const mLabel = `怪獣${getMonsterName(31)}`;
        const comName =
          e.amount !== undefined ? getCmdName(e.amount) : getCmdName(31);
        return [
          pName(fmtIsland(e.island)),
          "が",
          pName(fmtIsland(e.target)),
          "に向けて",
          pCmd(comName),
          "を行い、",
          pName(ptText),
          "の",
          pBold(mLabel),
          "に命中。",
          pBold(mLabel),
          "は力尽きました。そのときの残骸で",
          pBold("純金の碑"),
          "が造られました。",
        ];
      }
      if (e.eventKey === "unMonsterKill" && e.point !== undefined) {
        // Perl hako-turn.cgi:7851-7854 (logUNMons)
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const mLabel =
          e.landKind === lands.KInora
            ? getLandName(lands.KInora, 0)
            : e.amount !== undefined
              ? `怪獣${getMonsterName(e.amount)}`
              : "怪獣";
        return [
          pName(`${fmtIsland(e.island)}${ptText}`),
          "の",
          pBold(mLabel),
          "は国連軍によって成敗され荒地になりました。",
        ];
      }
      if (e.eventKey === "bioMissileHit" && e.point !== undefined) {
        // Perl hako-turn.cgi:7921-7923 (logBioMs)
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          "--- ",
          pName(ptText),
          "の",
          pBold(
            getLandName(
              e.landKind ?? lands.Waste,
              e.landValue ?? 0,
              e.landOwner,
            ),
          ),
          "に落ち、一帯が",
          pBold("汚染"),
          "しました。",
        ];
      }
      if (e.eventKey === "stCaughtReveal") {
        // Perl hako-turn.cgi:7915-7918 (logMsCaughtH)
        const comName =
          e.amount !== undefined ? getCmdName(e.amount) : getCmdName(33);
        return [
          "防いだ",
          pCmd(comName),
          "を撃った島は、",
          pName(fmtIsland(e.island)),
          "のようです。",
        ];
      }
      if (
        (e.eventKey === "monsterCounterHugeMeteo" ||
          e.eventKey === "monsterCounterMeteo") &&
        e.point !== undefined
      ) {
        // Perl hako-turn.cgi:2687-2695, 8029-8031 (logMonsCounter)
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        const mLabel = `怪獣${getMonsterName(18)}`;
        const tail =
          e.eventKey === "monsterCounterHugeMeteo"
            ? "に命中。しかし効果が無いばかりか仕返しに宇宙から巨大隕石を呼び寄せました。"
            : "に命中。しかし効果が無いばかりか仕返しに宇宙から隕石を呼ぼうとしている。";
        return ["--- ", pName(ptText), "の", pBold(mLabel), tail];
      }
      if (e.eventKey === "missileBankReward" && e.amount !== undefined) {
        // Perl hako-turn.cgi:8040-8043 (logMsBank)
        return [
          pName(fmtIsland(e.island)),
          "にどこからともなく",
          pBold(`${fmtMoney(e.amount)}ものお金`),
          "が漂着しました。",
          pName(fmtIsland(e.island)),
          "は快く受けとったようです。",
        ];
      }
      if (e.eventKey === "emigration" && e.amount !== undefined) {
        // Perl hako-turn.cgi:8214-8217 (logRefugees)
        return [
          pName(fmtIsland(e.island)),
          "が",
          ...(e.target ? [pName(fmtIsland(e.target)), "に"] : []),
          pBold(`${fmtPop(e.amount)}もの移民`),
          "を送りこみました。",
        ];
      }
      if (e.eventKey === "monsEvo" && e.amount !== undefined) {
        // Perl hako-turn.cgi:8088-8091 (logMonsEvo)
        const newName = `怪獣${getMonsterName(e.amount)}`;
        if (e.prevMonsterKind !== undefined) {
          const prevName = `怪獣${getMonsterName(e.prevMonsterKind)}`;
          return [
            pName(fmtIsland(e.island)),
            "で",
            pCmd("怪獣に餌を与える"),
            "を行い",
            pBold(prevName),
            "の元怪獣が",
            pBold(newName),
            "に突然変異しました。",
          ];
        }
        return [
          pName(fmtIsland(e.island)),
          "で",
          pCmd("怪獣に餌を与える"),
          "を行い",
          pBold(newName),
          "に突然変異しました。",
        ];
      }
      if (e.eventKey === "monsEvoFail") {
        // Perl hako-turn.cgi:8093-8096 (logMonsEvoF)
        return [
          pName(fmtIsland(e.island)),
          "で",
          pCmd("怪獣に餌を与える"),
          "を行いましたが、何も変化がありませんでした。",
        ];
      }
      if (
        e.eventKey === "onsenEvent" &&
        e.point !== undefined &&
        e.landKind !== undefined
      ) {
        // Perl hako-turn.cgi:8580-8583 (logFalldownLandO)
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          pName(`${fmtIsland(e.island)}${ptText}`),
          "の",
          pBold(getLandName(e.landKind, e.landValue ?? 0, e.landOwner)),
          "は温泉のくみ上げすぎにより海の中へ沈みました。",
        ];
      }
      if (e.eventKey === "wideDamageOsen" && e.point !== undefined) {
        // Perl hako-turn.cgi:8615-8618 (logWideDamageOsen)
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          pName(`${fmtIsland(e.island)}${ptText}`),
          "の",
          pBold(
            getLandName(
              e.landKind ?? lands.Waste,
              e.landValue ?? 0,
              e.landOwner,
            ),
          ),
          "は放射能で",
          pBold("汚染"),
          "しました。",
        ];
      }
      if (
        e.eventKey === "megaMerge" &&
        e.point !== undefined &&
        e.targetPoint !== undefined &&
        e.landKind !== undefined &&
        e.amount !== undefined
      ) {
        // Perl hako-turn.cgi:5554
        const ptText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
        return [
          pName(`${fmtIsland(e.island)}${ptText}`),
          "と",
          pName(fmtPoint(e.targetPoint)),
          "の",
          pBold(getLandName(e.landKind, e.landValue ?? 0)),
          "が",
          pBold(getLandName(e.amount, 0)),
          "に発展しました。",
        ];
      }
      const text = qhakoEventTexts[e.eventKey]?.(e);
      if (text) return text;
      const punishLabel = e.eventKey.startsWith("punish_")
        ? legacyPunishNames[Number(e.eventKey.slice(7))]
        : undefined;
      const label =
        labels[e.eventKey] ??
        (e.eventKey.startsWith("punish_")
          ? punishLabel
            ? `管理人制裁（${punishLabel}）`
            : `管理人制裁(${e.eventKey.slice(7)})`
          : e.eventKey);
      const ptParts =
        e.point !== undefined
          ? [pName(e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point)), "の"]
          : [];
      return [
        pName(fmtIsland(e.island)),
        "で",
        ...ptParts,
        pBold(label),
        ...(e.amount !== undefined ? [`（${e.amount}）`] : []),
        "が発生しました。",
      ];
    },
    "qhako.opinion": (e) => {
      const opinionLabels: Record<string, string> = {
        lowForest: "自然保護団体が森林保護を求めています。",
        lowForestProtest: "自然保護団体が植林しろと抗議デモを行っています。",
        highSea: "海底系の建造物が多すぎます。シーいのらが出るかもしれません。",
        areaOver: "陸地面積が限界値を超えています。",
        commerceOver: "商業地が多すぎます。",
        commerceUnder: "住民が商業ビルを要望してます。",
        seaPopOver:
          "海底人口過剰です。森かミサイル基地に怪獣がでるかも知れません。",
        lowFood: "食料備蓄が心許ないです。農場を増設してください。",
        lowSafety: "治安が悪化しています。警察署の建設をお願いします。",
        pollutionWarn:
          "工場過多で公害の恐れがあります。森林や病院を増やしてください。",
      };
      return [
        pName(fmtIsland(e.island)),
        "の住民から意見：",
        pBold(opinionLabels[e.opinionKey] ?? e.opinionKey),
      ];
    },
    "qhako.vprize": (e) => {
      const vprizeNames = [
        "農業王",
        "工業王",
        "商業王",
        "水産王",
        "森林王",
        "ミサイル王",
        "ハリボテ王",
        "怪獣王",
        "石油王",
        "災害王",
        "船舶王",
        "記念碑王",
        "宇宙王",
        "園芸王",
      ];
      return [
        pName(fmtIsland(e.island)),
        `が第${e.turn}ターンの`,
        pBold(vprizeNames[e.prizeIndex] ?? `部門賞#${e.prizeIndex + 1}`),
        "を獲得しました！",
      ];
    },
    "qhako.rocket": (e) =>
      e.launched
        ? [
            pName(fmtIsland(e.island)),
            pBold(`ロケット打ち上げ成功！（賞金${fmtMoney(e.reward)}）`),
          ]
        : e.failed
          ? [
              pName(fmtIsland(e.island)),
              "が",
              pCmd("ロケット"),
              "を打ち上げましたが、",
              pBold("失敗"),
              "しました。",
            ]
          : [
              pName(fmtIsland(e.island)),
              `がロケット台 LV${e.level} を建設しました。`,
            ],
    "qhako.prepareSummary": (e) => {
      if (e.points && e.points.length > 0) {
        let mask = 0;
        const coordTokens: string[] = [];
        for (const pt of e.points) {
          if (pt.kind === "prepare") {
            mask |= 1;
            coordTokens.push(`整(${pt.x}, ${pt.y})`);
          } else if (pt.kind === "reclaim") {
            mask |= 2;
            coordTokens.push(`埋(${pt.x}, ${pt.y})`);
          } else if (pt.kind === "destroy") {
            mask |= 4;
            coordTokens.push(`掘(${pt.x}, ${pt.y})`);
          } else {
            coordTokens.push(`(${pt.x}, ${pt.y})`);
          }
        }
        const patterns = [
          "整地",
          "埋め立て",
          "整地、埋め立て",
          "掘削",
          "整地、掘削",
          "埋め立て、掘削",
          "整地、埋め立て、掘削",
        ];
        const cmdLabel = patterns[mask - 1] ?? "整地";
        const parts: LogPart[] = [
          pName(fmtIsland(e.island)),
          "で",
          pCmd(cmdLabel),
          "が行われました。 ",
          pBold("⇒"),
          ` ${coordTokens.join(" ")}`,
        ];
        if (e.count > 1) {
          parts.push("の", pBold(`${e.count}ケ所`));
        }
        return parts;
      }
      return [
        pName(fmtIsland(e.island)),
        `で整地系コマンドを ${e.count} 回実行しました。`,
      ];
    },
    "qhako.worldStats": (e) => [
      `箱庭諸島統計：総人口 ${fmtPop(e.pop)}、総面積 ${fmtArea(e.area)}、総資金 ${fmtMoney(e.money)}${e.bank > 0 ? `、総預金 ${fmtMoney(e.bank * 1000)}` : ""}`,
    ],
    "qhako.resourceTrade": (e) => {
      const resLabel =
        e.resource === "ore" ? "鉱石" : e.resource === "oil" ? "原油" : "兵器";
      const amountUnit =
        e.resource === "ore"
          ? `${e.amount}トン`
          : e.resource === "oil"
            ? `${e.amount}万バレル`
            : `${e.amount}万トン`;
      const actionLabel =
        e.action === "sell" ? "売却" : e.action === "buy" ? "購入" : "援助";
      return [
        pName(fmtIsland(e.island)),
        ...(e.target ? ["から", pName(fmtIsland(e.target)), "へ"] : ["で"]),
        `${resLabel} ${amountUnit}を${actionLabel}しました。`,
      ];
    },
    "qhako.missileSummary": (e) => {
      // 宇宙には天候が無い (Perl hako-turn.cgi:7821-7823 logMissileSpace)
      const missLabel = e.target === "宇宙" ? "失敗" : "天候";
      const targetLabel =
        e.target === "海域" || e.target === "宇宙"
          ? e.target
          : fmtIsland(e.target);
      return [
        missileActor(e.island),
        "が",
        pName(`${targetLabel}${fmtPoint(e.point)}`),
        "地点に向けて",
        pBold(`${e.fired}発`),
        "の",
        pCmd(getCmdName(e.comId)),
        `を行いました。(命中${e.hits}、無害${e.harmless}、${missLabel}${e.weather}、防衛${e.intercepted})`,
      ];
    },
    "qhako.shipEvent": (e) => {
      const pointText = e.point === "hidden" ? "(?, ?)" : fmtPoint(e.point);
      const islandPoint = pName(`${fmtIsland(e.island)}${pointText}`);
      const shipName = getLandName(e.shipKind, 0, e.landOwner);
      if (e.eventKey === "appear" || e.eventKey === "appeared") {
        // Perl hako-turn.cgi:8172-8175 (logShipCome)
        return [islandPoint, "に", pBold(shipName), "出現！！"];
      }
      if (e.eventKey === "left" || e.eventKey === "evacuated") {
        // Perl hako-turn.cgi:8183-8186, 10629, 10674 (logShipDis)
        return [
          islandPoint,
          "の",
          pBold(shipName),
          "が島の領海から離れていきました。",
        ];
      }
      if (e.eventKey === "returned") {
        // Perl hako-turn.cgi:8177-8180, 10807 (logShipComeIs)
        return [islandPoint, "に", pBold(shipName), "が、帰ってきました！！"];
      }
      if (e.eventKey === "unShipKill") {
        // Perl hako-turn.cgi:8128-8131 (logUNShip)
        return [
          islandPoint,
          "地点の",
          pBold(shipName),
          "は、国連軍によって成敗されました。",
        ];
      }
      if (e.eventKey === "shipWreck") {
        // Perl hako-turn.cgi:8123-8126, 5081 (logShipWreck)
        return [
          islandPoint,
          "地点の",
          pBold(shipName),
          "は、保有島が存在しない為遭難しました。",
        ];
      }
      if (e.eventKey === "deathtrapSunk") {
        // Perl hako-turn.cgi:8188-8191, 10694 (logShipMoveDeathtrap)
        const trapName =
          e.landKind !== undefined
            ? getLandName(e.landKind, e.landValue ?? 0)
            : getLandName(lands.Deathtrap, 0);
        return [
          pBold(shipName),
          "が",
          islandPoint,
          "の",
          pBold(trapName),
          "へ到達、",
          pBold(trapName),
          "が作動し",
          pBold(shipName),
          "は撃沈しました！！",
        ];
      }
      if (e.eventKey === "probeOilFound") {
        // Perl hako-turn.cgi:10753
        return [islandPoint, "で", pBold("油田"), "が発見されたようです。"];
      }
      if (e.eventKey === "pirateSink") {
        // Perl hako-turn.cgi:10572 (logShipDis)
        return [
          islandPoint,
          "の",
          pBold(shipName),
          "が海賊襲来により沈没しました。",
        ];
      }
      if (e.eventKey === "pirateHijack") {
        // Perl hako-turn.cgi:10569 (logShipDis)
        return [
          islandPoint,
          "の",
          pBold(shipName),
          "が海賊襲来により",
          ...(e.target ? [pName(fmtIsland(e.target)), "に"] : []),
          "乗っ取られました。",
        ];
      }
      if (e.eventKey === "icebergSink") {
        // Perl hako-turn.cgi:10594 (logShipDis)
        return [
          islandPoint,
          "の",
          pBold(shipName),
          "が氷山と衝突し沈没しました。",
        ];
      }
      if (e.eventKey === "captured") {
        // Perl hako-turn.cgi:10612 (logShipDis)
        return [islandPoint, "の", pBold(shipName), "を拿捕しました。"];
      }
      if (e.eventKey === "sold") {
        // Perl hako-turn.cgi:3331 (logEventP)
        return [islandPoint, "の船が売却されました。"];
      }
      if (e.eventKey === "built") {
        // Perl hako-turn.cgi:1737-1773 (logLandSuc)
        const buildComName =
          e.shipKind === lands.FishSShip
            ? "漁船造船"
            : e.shipKind === lands.FishMShip || e.shipKind === lands.FishLShip
              ? "漁船追加造船"
              : e.shipKind === lands.ProbeShip
                ? "海底探査船造船"
                : e.shipKind === lands.MonsShip
                  ? "海獣掃討艇造船"
                  : e.shipKind === lands.Titanic
                    ? "豪華客船造船"
                    : e.shipKind === lands.AegisShip
                      ? "イージス艦造船"
                      : `${shipName}造船`;
        return [islandPoint, "で", pCmd(buildComName), "が行われました。"];
      }
      if (e.eventKey === "orderChanged") {
        // Perl hako-turn.cgi:8166-8169, 3317 (logShipOrderC)
        const shipOrderNames = ["特殊", "移動", "防御", "撤退", "攻撃"];
        const orderName =
          e.order !== undefined ? shipOrderNames[e.order] : undefined;
        return orderName
          ? [
              islandPoint,
              "の",
              pBold(shipName),
              "の指令を",
              pBold(orderName),
              "に変更しました。",
            ]
          : [islandPoint, "の", pBold(shipName), "の指令を変更しました。"];
      }
      if (e.eventKey === "plundered") {
        // Perl hako-turn.cgi:8161-8164, 10739 (logShipPlunder)
        if (e.landKind !== undefined) {
          const targetLandName = getLandName(e.landKind, e.landValue ?? 0);
          return [
            islandPoint,
            "の",
            pBold(targetLandName),
            "付近に",
            pBold(shipName),
            "が移動しました。その際に略奪を行い",
            pBold(targetLandName),
            "は破壊されました。",
          ];
        }
        return [
          islandPoint,
          "付近に",
          pBold(shipName),
          "が移動し、略奪を行いました。",
        ];
      }
      if (e.eventKey === "warpEnter") {
        // Perl hako-turn.cgi:7857-7860, 10706 (logWarpMons)
        return [
          pBold(shipName),
          "が",
          islandPoint,
          "の",
          pBold(getLandName(lands.Warp, 0)),
          "へ到達、",
          pBold("時空の狭間に吸い込まれました！！"),
        ];
      }
      if (e.eventKey === "warped") {
        // Perl hako-turn.cgi:7867-7870, 10878 (logMWarp)
        if (e.target) {
          return [
            pName(`${fmtIsland(e.target)}${pointText}`),
            "地点の空間が歪み、突然",
            pBold(shipName),
            "が出現しました。どうやら",
            pName(fmtIsland(e.island)),
            "産のようです。",
          ];
        }
        return [
          islandPoint,
          "地点の空間が歪み、突然",
          pBold(shipName),
          "が出現しました。",
        ];
      }
      if (e.eventKey === "monsterHit") {
        // Perl hako-turn.cgi:10501 (logMonster)
        const monsterLabel =
          e.monsterKind !== undefined
            ? `怪獣${getMonsterName(e.monsterKind)}`
            : "怪獣";
        return [
          islandPoint,
          "の",
          pBold(monsterLabel),
          "は、どこからかダメージを受けました。",
        ];
      }
      if (e.eventKey === "monsterKilled") {
        // Perl hako-turn.cgi:10505 (logMonster)
        const monsterLabel =
          e.monsterKind !== undefined
            ? `怪獣${getMonsterName(e.monsterKind)}`
            : "怪獣";
        return [
          islandPoint,
          "の",
          pBold(monsterLabel),
          "は、どこからかの攻撃により消滅したようです。",
        ];
      }
      const shipActions: Record<string, string> = {
        dispatched: "他島派遣",
      };
      return [
        islandPoint,
        `で艦船（${shipName}）：${shipActions[e.eventKey] ?? e.eventKey}。`,
      ];
    },
    "qhako.possessVictory": (e) => [
      pName(fmtIsland(e.island)),
      "が",
      pName(fmtIsland(e.target)),
      `を占有率 ${e.ratio}% で制圧！（報酬 ${fmtMoney(e.reward)}）`,
    ],
    "qhako.recon": (e) => [
      pName(fmtIsland(e.island)),
      "の偵察隊が",
      pName(`${fmtIsland(e.target)}${fmtPoint(e.point)}`),
      `周辺を偵察（基地${e.bases} / 罠${e.traps}）。`,
    ],
    "qhako.oceanEvent": (e) => {
      const text = submapEventText(e);
      if (text) return text;
      const areaName = "海域";
      if (e.eventKey === "monsterCome") {
        // Perl hako-turn.cgi:8266-8269 (logMonsComeOcean)
        const monsterLabel =
          e.monsterKind !== undefined
            ? `怪獣${getMonsterName(e.monsterKind)}`
            : "海域怪獣";
        return [
          pName(areaName),
          "に",
          pBold(monsterLabel),
          "出現！！",
          ...(e.point ? [pName(fmtPoint(e.point)), "の"] : []),
          pBold(getLandName(lands.Sea, 0)),
          "が跡形も無く破壊されました。",
        ];
      }
      if (e.eventKey === "monsterMove") {
        // Perl hako-turn.cgi:8281-8283 (logMonsMoveSpace2)
        const monsterLabel =
          e.monsterKind !== undefined
            ? `怪獣${getMonsterName(e.monsterKind)}`
            : "海域怪獣";
        return [
          pName(`${areaName}${e.point ? fmtPoint(e.point) : ""}`),
          "に",
          pBold(monsterLabel),
          "が移動しました。",
        ];
      }
      const oceanLabels: Record<string, string> = {
        monsterKilled: "海域怪獣を撃破",
        monsterHit: "海域怪獣に命中",
        missileSplash: "海域ミサイル着弾",
        monsterAttack: "海域怪獣が襲来・上陸",
        shieldHit: "海域シールドに命中",
        playerHit: "プレイヤー島に命中",
        monsterMove: "海域怪獣が移動",
        monsterTrample: "海域怪獣が艦船・施設を破壊",
      };
      return [
        submapPlace(e),
        ...(e.island === areaName
          ? []
          : ["（", pName(fmtIsland(e.island)), "）"]),
        `：${oceanLabels[e.eventKey] ?? `海域イベント（${e.eventKey}）`}。`,
      ];
    },
    "qhako.spaceEvent": (e) => {
      const text = submapEventText(e);
      if (text) return text;
      const areaName = "宇宙";
      if (e.eventKey === "spaceMonsterCome") {
        // Perl hako-turn.cgi:8260-8263 (logMonsComeSpace)
        const monsterLabel =
          e.monsterKind !== undefined
            ? `怪獣${getMonsterName(e.monsterKind)}`
            : "宇宙怪獣";
        return [
          pName(areaName),
          "に",
          pBold(monsterLabel),
          "出現！！",
          ...(e.point ? [pName(fmtPoint(e.point)), "の"] : []),
          pBold(
            getLandName(
              e.landKind ?? lands.SpaceCity,
              e.landValue ?? (e.landKind === undefined ? 100 : 0),
            ),
          ),
          "が跡形も無く破壊されました。",
        ];
      }
      if (e.eventKey === "spaceMonsterEarthAttack") {
        // Perl hako-turn.cgi:8290-8293 (logMonsMoveEarth)
        const monsterLabel =
          e.monsterKind !== undefined
            ? `怪獣${getMonsterName(e.monsterKind)}`
            : "宇宙怪獣";
        return [
          pBold(monsterLabel),
          "が",
          pName(`${areaName}${e.point ? fmtPoint(e.point) : ""}`),
          "の",
          pBold(getLandName(lands.SpaceEarth, 0)),
          "の引力に引きずり込まれ跡形も無く消え去りました。",
        ];
      }
      if (e.eventKey === "spaceDefenceSelfDestruct") {
        // Perl hako-turn.cgi:8285-8288 (logMonsMoveDefenceS)
        const monsterLabel =
          e.monsterKind !== undefined
            ? `怪獣${getMonsterName(e.monsterKind)}`
            : "宇宙怪獣";
        const defName = getLandName(lands.SpaceDefence, 0);
        return [
          pBold(monsterLabel),
          "が",
          pName(`${areaName}${e.point ? fmtPoint(e.point) : ""}`),
          "の",
          pBold(defName),
          "へ到達、",
          pBold(`${defName}の自爆装置が作動！！`),
        ];
      }
      if (e.eventKey === "spaceMonsterMove") {
        // Perl hako-turn.cgi:8281-8283 (logMonsMoveSpace2)
        const monsterLabel =
          e.monsterKind !== undefined
            ? `怪獣${getMonsterName(e.monsterKind)}`
            : "宇宙怪獣";
        return [
          pName(`${areaName}${e.point ? fmtPoint(e.point) : ""}`),
          "に",
          pBold(monsterLabel),
          "が移動しました。",
        ];
      }
      const missileResults: Record<string, string> = {
        missileDust: "宇宙の塵になり",
        missileDestroyed: "破壊され",
        missileDamaged: "被害を受け",
      };
      const missileResult = missileResults[e.eventKey];
      if (missileResult && e.point && e.landKind !== undefined) {
        // Perl hako-turn.cgi:3706-3745 (logMsSpace)
        const owner = e.landOwner ? `(${fmtIsland(e.landOwner)})` : "";
        return [
          "--- ",
          pName(fmtPoint(e.point)),
          "の",
          pBold(`${getLandName(e.landKind, e.landValue ?? 0)}${owner}`),
          `に命中、一帯が${missileResult}ました。`,
        ];
      }
      const spaceLabels: Record<string, string> = {
        monsterKilled: "宇宙怪獣を撃破",
        monsterHit: "宇宙怪獣に命中",
        solarWind: "太陽風が発生",
        solarWindEnd: "太陽風が終息",
        solarWindAbort: "太陽風のため宇宙コマンド中止",
        rebellion: "宇宙施設が独立蜂起",
        spaceMonsterAttack: "宇宙怪獣が地球へ特攻",
        spaceMonsterMove: "宇宙怪獣が移動",
        spaceMonsterTrample: "宇宙怪獣が施設を破壊",
        wideDamageSpace: "宇宙広域攻撃が着弾",
        wideDamageSpaceVoid: "宇宙広域被害により虚無に帰しました",
        wideDamageSpaceShatter: "宇宙広域被害により粉々に破壊されました",
        noSpacePrize: "宇宙賞未獲得のため中止",
        satelliteFall: "人工衛星が墜落",
        spaceHugeMeteo: "宇宙工場付近で空間が歪み巨大な隕石が出現",
      };
      return [
        submapPlace(e),
        ...(e.island === areaName
          ? []
          : ["（", pName(fmtIsland(e.island)), "）"]),
        `：${spaceLabels[e.eventKey] ?? `宇宙イベント（${e.eventKey}）`}。`,
      ];
    },
    "qhako.monsterBattle": (e) => {
      const cancelReasons: Record<string, string> = {
        cancelNoMonster: "怪獣がいない",
        cancelInBattle: "戦闘中の",
        cancelTargetNoMonster: "ターゲットに怪獣がいないか遠征中の",
        cancelTargetInBattle: "ターゲットが戦闘中の",
        cancelSelfTarget: "自分の島だった",
        cancelNotInBattle: "戦闘中でない",
        cancelTargetHasMonster: "ターゲットに既に怪獣がいる",
        cancelNoTarget: "ターゲットが存在しない",
        cancelNoEsa: "餌が無い",
        cancelEsaAid: "餌が無いまたは、ターゲットに餌がある",
      };
      if (cancelReasons[e.eventKey]) {
        return [
          pName(fmtIsland(e.island)),
          "の",
          pCmd(getCmdName(e.comId ?? 0)),
          `は、${cancelReasons[e.eventKey]}ため中止されました。`,
        ];
      }
      if (e.eventKey === "ensei") {
        return [
          pName(fmtIsland(e.island)),
          "で",
          pCmd(getCmdName(e.comId ?? 113)),
          "を行い",
          pName(fmtIsland(e.target ?? "")),
          "に出撃しました。",
        ];
      }
      if (e.eventKey === "flee") {
        return [
          pName(fmtIsland(e.island)),
          "の育成怪獣",
          pBold(e.monsterName),
          "は、",
          pBold("戦いから逃げました。"),
        ];
      }
      if (e.eventKey === "aid") {
        return [
          pName(fmtIsland(e.island)),
          "は、",
          pName(fmtIsland(e.target ?? "")),
          "に怪獣を譲渡しました。",
        ];
      }
      if (e.eventKey === "sell") {
        return [
          pName(fmtIsland(e.island)),
          "で",
          pCmd(getCmdName(e.comId ?? 117)),
          "を行い、怪獣はいなくなりました。",
        ];
      }
      if (e.eventKey === "exer") {
        return [
          pName(fmtIsland(e.island)),
          "で餌を使った",
          pCmd(getCmdName(e.comId ?? 111)),
          "を行い、餌がなくなりました。",
        ];
      }
      if (e.eventKey === "esaAid") {
        return [
          pName(fmtIsland(e.island)),
          "が",
          pName(fmtIsland(e.target ?? "")),
          "へ怪獣の餌（",
          pBold(e.monsterName),
          "）を譲渡しました。",
        ];
      }
      if (e.eventKey === "esaGet") {
        return [
          pName(fmtIsland(e.island)),
          "が怪獣の餌（",
          pBold(e.monsterName),
          "）を取得しました。",
        ];
      }
      if (e.eventKey === "noAttack") {
        return [
          pName(fmtIsland(e.island)),
          "の",
          pBold(e.monsterName),
          "と",
          pName(fmtIsland(e.target ?? "")),
          "の",
          pBold(e.targetMonsterName ?? ""),
          "は互いに牽制し合い、動きませんでした。",
        ];
      }
      if (e.eventKey === "recover") {
        return [
          pName(fmtIsland(e.island)),
          "の育成怪獣",
          pBold(e.monsterName),
          `はHPを${e.amount ?? 0}回復しました。`,
        ];
      }
      if (e.eventKey === "reincarnate") {
        return [
          pName(fmtIsland(e.island)),
          "の育成怪獣",
          pBold(e.monsterName),
          "は死にきれずにジバクレイとなって転生しました。",
        ];
      }
      if (e.eventKey === "selfDestructFail") {
        return [
          pName(fmtIsland(e.island)),
          "の育成怪獣",
          pBold(e.monsterName),
          "は自滅しました。",
        ];
      }
      const attackMsgs: Record<string, string> = {
        attack: `通常攻撃、${e.amount ?? 0}のダメージをあたえた。`,
        miss: "通常攻撃、しかしよけられてしまった。",
        evade: "通常攻撃、しかしよけられてしまった。",
        guard: "通常攻撃、しかしダメージをあたえられない。",
        hardenBlock: "通常攻撃、しかしダメージをあたえられない。",
        selfDestructHit: `自爆攻撃、${e.amount ?? 0}のダメージをあたえた。`,
        selfDestructMiss: "自爆攻撃、しかしよけられてしまった。",
        critical: `必殺の一撃、${e.amount ?? 0}のダメージをあたえた。`,
        meteorStrike: `必殺の隕石落し発動、${e.amount ?? 0}のダメージをあたえた。`,
      };
      if (attackMsgs[e.eventKey]) {
        return [
          pName(fmtIsland(e.island)),
          "の",
          pBold(e.monsterName),
          "から",
          pName(fmtIsland(e.target ?? "")),
          ...(e.targetMonsterName ? ["の", pBold(e.targetMonsterName)] : []),
          `へ${attackMsgs[e.eventKey]}`,
        ];
      }
      const battleLabels: Record<string, string> = {
        hatched: "が孵化しました",
        win: "勝利しました",
        cupChampion: "が怪獣杯で優勝しました",
      };
      return [
        pName(fmtIsland(e.island)),
        "の育成怪獣",
        pBold(e.monsterName),
        ...(e.target ? ["が", pName(fmtIsland(e.target)), "に"] : [""]),
        `${battleLabels[e.eventKey] ?? `（${e.eventKey}）`}！`,
      ];
    },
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
    "history.dead2": (e) => [
      pName(fmtIsland(e.island)),
      "、特別ルールにより",
      pBold("沈没"),
      "となる。",
    ],
    "history.tournamentLose": (e) => [
      pName(fmtIsland(e.island)),
      "、",
      pBold("敗退で沈没"),
      "。",
    ],
    "history.tournamentWin": (e) => [
      pName(fmtIsland(e.island)),
      "、",
      pBold("優勝！！"),
    ],
    "history.tournamentLoseOut": (e) => [
      pName(fmtIsland(e.island)),
      "、",
      pBold("予選落ちで沈没"),
      "。",
    ],
    "history.delete": (e) => [
      pName(fmtIsland(e.island)),
      "に、突然天罰が降りあっというまに海に沈没し跡形もなくなりました。",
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
      oceanMap: "共通海域",
      spaceMap: "宇宙マップ",
      monsterList: "育成怪獣一覧",
      exchange: "取引所",
      camp: "陣営",
      ranking: "ランキング",
      history: "履歴・統計",
      profiles: "プロフィール",
      lbbs: "横断BBS",
      analyzer: "解析",
      help: "ヘルプ",
      rules: "設定値",
      skinLabel: "スキン",
      skins: {
        standard: "標準",
        khako: "khako風",
        khako2: "khako2風",
        ra: "ra風",
        space: "宇宙",
        ocean: "海域",
      },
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
      ore: "鉱石",
      oil: "石油",
      weapon: "兵器",
      weather: "天候",
      forecast: "予報",
      rankPoint: "順位点",
      sfarm: "海底農場",
      tower: "商業規模",
      seisei: "精製場",
      bank: "銀行",
      port: "港",
      safety: "消/警/病/風",
      weatherNames: ["快晴", "晴れ", "曇り", "濃霧", "雨", "大雨"],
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
      filterSourceLabel: "表示対象：",
      filterAll: "すべて",
      filterIslands: "島のみ",
      filterSpace: "宇宙マップ",
      filterOcean: "海域マップ",
      filterVisibilityLabel: "公開区分：",
      typePublic: "公開",
      typeSecret: "極秘",
      postTargetLabel: "投稿先：",
      postTypeLabel: "投稿種別",
    },
    home: {
      fetchError: "サーバーからのデータ取得に失敗しました。",
      advanceTurn: "ターンを進める",
      advancingTurn: "進行中...",
      nextUpdatePrefix: "次回の更新時間：",
      loginHeading: "自分の島へ",
      loginIslandPrompt: "ログインする島の名前は？",
      noIslandsOption: "登録されている島がありません",
      loginPasswordPrompt: "パスワードをどうぞ！！",
      loginSubmit: "同じ画面",
      loginSubmitNewWindow: "新しい画面",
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
      newIslandTournamentMonsterPrompt: "守護怪獣(怪獣バトル)は？",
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
      modeSimple: "簡易一覧",
      modeDetail: "詳細一覧",
      modeSettings: "新規参入、設定変更",
      bfHeading: "Battle Field 一覧",
      gameEndedBanner: (winner) =>
        winner
          ? `ゲーム終了！優勝は「${winner}」です。`
          : "ゲームは終了しました。",
      tournamentBanner: (phase, round) =>
        `トーナメント進行中: フェーズ ${phase} / ラウンド ${round}`,
      colProtection: "保護",
      colOwner: "オーナー",
      colWeather: "天気",
      colMonsters: "怪獣",
      colWarExp: "戦経",
      colOpponent: "対戦相手",
    },
    islandPage: {
      notFound: "島が見つかりませんでした。",
      loadFailed: "島のデータの読み込みに失敗しました。",
      jumpToIslandLabel: "他島へジャンプ：",
      jumpToIslandButton: "観光",
      authVisitToggle: "自島船表示",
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
        "0-9=数量  Del=削除  BS=1つ前削除  Ins=資金繰り  -=行挿入  .=行削除",
        "Z=地ならし  E=整地  S=植林  U=埋め立て  P=プレゼント建設  Y=怪獣誘導弾発射",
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
      uninhabited: "無人島",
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
        "0-9=数量  Del=削除  BS=1つ前削除  Ins=資金繰り  -=行挿入  .=行削除",
        "Z=地ならし  E=整地  S=植林  U=埋め立て  P=プレゼント建設  Y=怪獣誘導弾発射",
        "K=掘削  N=農場  F=工場  B=ミサイル基地",
        "D=防衛施設  M=PPミサイル  A=誘致  Esc=閉じる",
      ],
      commandHelpHeading: "コマンド解説",
      navHeading: "クイック移動",
      islandSettingsHeading: "島固有設定（9項目・オーナー情報）",
      islandSettingsSave: "島設定を保存",
      islandSettingsSaved: "島設定を保存しました",
      ownerNameLabel: "オーナー名",
      commentLabelsLabel: "ラベル（カンマ区切り）",
      orderFlagLabels: [
        "更新された取引情報を表示しない",
        "自動怪獣誘導弾発射（怪獣がいると強制的に怪獣誘導弾発射）",
        "採掘場は資金を生産する（OFF: 鉱石）",
        "開発画面で観光者通信→近況の順にする",
        "工場は資金を生産する（OFF: 兵器）",
        "開発画面を軽量化表示にする",
        "天候不順で中止された命令を残す（最大10回）",
        "消防署火災自動復旧機能を使う",
        "油田は資金を生産する（OFF: 原油）",
      ],
      // Perl hako-map.cgi:2717-2734
      orderFlagHelp: [
        {
          title: "自動怪獣誘導弾発射",
          lines: [
            "ターン開始時に自島に1匹以上の怪獣がいると、1番目の命令に強制的に怪獣誘導弾発射が挿入され、実行されます。",
            "怪獣誘導弾発射が自動発射された場合、本来の1番目の命令は実行されません（内政ならば実行されます）。",
            "何らかの原因で既に怪獣がいない場合は、中止のログが流れますが、本来の1番目の命令が実行されます。",
          ],
        },
        {
          title: "天候不順で中止された命令を残す",
          lines: [
            "海底都市建設、ロケット打ち上げ、コロニー落としが天候不順により中止されても、命令予定から消えません。ただし10回までです（海底都市が11個並んでいたら、11個目は消えます）。",
            "命令が行われず資金繰りになる場合があります。規定ターン数資金繰りが続くと、命令があっても自動放棄が命令の先頭に上書きされます。",
          ],
        },
        {
          title: "消防署火災自動復旧機能",
          lines: [
            "火災で消防署自身が燃えたターンに、元の座標への建設命令が自動で一番上に入ります（地上の場合は地ならしも）。",
            "命令が満杯だと、後ろの命令が切れます。",
            "戦争中でも、命令が一番上に入ります。",
          ],
        },
      ],
      categoryMissile: "ミサイル",
      categoryMonster: "育成怪獣",
      categorySpace: "宇宙",
      categoryOcean: "海域",
      presentPopupLabel: "プレゼント",
      popupPresentTitle: "プレゼント操作",
      popupMissileTitle: "ミサイル",
      popupUndergroundTitle: "地下建設",
      popupSpaceTitle: "宇宙開発",
      popupOceanTitle: "海域攻撃",
      presentNames: [
        "公園",
        "スタジアム",
        "ドーム",
        "カジノ",
        "遊園地",
        "学校",
        "空港",
        "大都市",
        "動物園",
        "博覧会",
        "怪獣記念碑",
        "災害の碑",
      ],
      presentBuild: "建設",
      presentAid: "譲渡",
      presentBuildLabel: (name) => `${name}建設`,
      presentAidLabel: (name, count) => `${name}譲渡(${count})`,
      noPresents: "プレゼントはありません。",
      ugFacilityNames: [
        "地下都市",
        "地下農場",
        "地下工場",
        "地下ミサイル基地",
        "地下合成石油工場",
      ],
      allForestShort: "全森",
      point2Field: "座標２",
      lockCoord1: "座標1",
      lockCoord2: "座標2",
      targetModeIsland: "島",
      targetModeUnderground: "地下",
      targetModeSpace: "宇宙",
      targetModeOcean: "海域",
      formatSlotPoint2: (x, y, tx, ty, cmdName) => [
        `(${x}, ${y})→(${tx}, ${ty})`,
        `で${cmdName}`,
      ],
      formatSlotSpace: (spaceName, x, y, cmdName, particle = "で") => [
        `${spaceName}`,
        `(${x}, ${y})`,
        `${particle}${cmdName}`,
      ],
      undergroundHeading: "地下マップ（クリックで座標1・座標2へ反映）",
      petMonsterHeading: "育成怪獣プロフィール",
      petMonsterNameLabel: "名前",
      petMonsterImageLabel: "画像URL",
      petMonsterSave: "更新",
      petMonsterSaved: "育成怪獣プロフィールを更新しました。",
      exchangeNotice: (count) =>
        `資源取引所に現在 ${count} 件の有効な出品があります。`,
      floatingNaviLabel: "追従ナビ",
      punishNames,
    },
    rankingPage: {
      islandNameLabel: "島の名前",
      pointsLabel: "ポイント",
      monsterKillsLabel: "撃退内訳",
      monsterKillCountLabel: "撃退数",
    },
    helpPage: {
      title: "箱庭諸島 (qhako) ヘルプ",
      subtitle:
        "基本ルール・特殊ゲームモード・地形・怪獣・艦船・ショートカット一覧",
    },
    historyPage: {
      delayedCommandsEmpty: "現在、ターン差命令はありません。",
    },
    rulesPage: {
      title: "現在のサーバー設定値",
      loading: "設定値を読み込み中...",
      labels: {
        tournamentMode: "簡易トーナメントモード",
        warMode: "戦争モード",
        survivalMode: "簡易サバイバルモード",
        allyMode: "簡易陣営分けモード",
        allyBbs: "各陣営内の極秘通信を認証観光モードで参照できるか",
        allyDisp: "同陣営内の命令・戦力を作戦本部で参照できるか",
        flexTime: "時間帯別更新間隔 (flexTime)",
        giveupTurn: "放棄コマンド自動入力ターン数",
        costChangeName: "名前変更のコスト",
        bigcityFood: "大都市の食糧消費量 (bigcityFood)",
        bigcityFoodNormal: "通常の町と同じ消費量",
        bigcityFoodTriple: "3倍の消費量 (+400)",
        bigCityMFlg: "大都市への怪獣出現 (bigCityMFlg)",
        aidMinPopUnlimited: "制限なし",
        spaceEfficiency: "宇宙工場・宇宙農場の稼働倍率 (spaceEfficiency)",
        spaceIncome: "宇宙工場・宇宙農場の千人規模あたり地上収入 (spaceIncome)",
        dBaseAuto: "防衛施設は怪獣に踏まれた時自爆するか",
        maxExpPoint: "基地の経験値の最大値",
        winMoney: "占有勝利報酬: 資金 (winMoney)",
        winFood: "占有勝利報酬: 食料 (winFood)",
        winWeapon: "占有勝利報酬: 兵器 (winWeapon)",
        colonyDelayTurns: "ターン差命令: コロニー落し遅延ターン数",
        sSendMonsterDelayTurns: "ターン差命令: S怪獣派遣遅延ターン数",
        sendMonsterDelayTurns: "ターン差命令: 怪獣派遣遅延ターン数",
        disableBuyCommand: "資源購入コマンド禁止",
      },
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
      autoBackupDisabledNote:
        "※ Cloudflare Workers 環境ではターン進行時の自動バックアップは無効です（手動での作成・復元のみ）。過去時点への復元には下の Point-in-Time Recovery (PITR) をご利用ください。",
      pitrHeading: "Point-in-Time Recovery (PITR / Durable Objects SQLite)",
      pitrDescription: (days) =>
        `SQLite ストレージを有効にした Cloudflare Durable Objects の PITR 機能を使い、最大 ${days} 日前までの任意の時点またはブックマークへデータベース全体を復元できます。`,
      pitrStatusAvailable: (days) =>
        `利用可能（最大 ${days} 日前まで復元可能）`,
      pitrStatusUnavailableLocal:
        "Cloudflare Workers 環境ですが、現在のランタイム（ローカルの wrangler dev 等）では PITR API を利用できません。本番デプロイ後に有効になります。",
      pitrStatusUnsupported:
        "この環境（Node.js 等）では PITR は利用できません。Cloudflare Workers (SQLite 有効 Durable Objects) 環境専用です。",
      pitrCurrentBookmarkLabel: "現在のブックマーク：",
      pitrRefreshBookmarkButton: "最新ブックマークを取得",
      pitrCopyButton: "コピー",
      pitrCopiedMessage: "ブックマークをクリップボードにコピーしました。",
      pitrRestoreByTimeHeading: "日時指定 (JST) で復元",
      pitrQuickPresetsLabel: "クイック指定：",
      pitrResolveBookmarkButton: "この日時のブックマークを確認",
      pitrRestoreByTimeButton: "この時点に復元...",
      pitrResolvedBookmarkLabel: "解決されたブックマーク：",
      pitrRestoreByBookmarkHeading: "ブックマーク指定で復元",
      pitrBookmarkPlaceholder: "復元するブックマーク文字列を入力",
      pitrRestoreByBookmarkButton: "このブックマークに復元...",
      pitrConfirmHeading: "PITR 復元の確認",
      pitrConfirmDescription:
        "Durable Object の SQLite ストレージ全体を指定時点へ巻き戻し、セッションを再起動します（現在のデータおよび手動バックアップスロットも指定時点の状態へ戻ります）。復元直後に発行される Undo ブックマークで元に戻すことも可能です。",
      pitrConfirmExecuteButton: "復元を実行する",
      pitrCancelButton: "キャンセル",
      pitrRestoreSuccess:
        "Point-in-Time Recovery (PITR) でデータを復元し、Durable Object を再起動しました。",
      pitrRestoreFailed: "PITR 復元に失敗しました。",
      pitrBookmarkFetchFailed: "ブックマークの取得に失敗しました。",
      pitrUndoHeading: "直前の復元を取り消す (Undo)",
      pitrUndoBookmarkLabel: "復元前の状態ブックマーク (Undo)：",
      pitrUndoButton: "復元前の状態に戻す...",
      pitrInvalidDateTime:
        "復元日時が不正です（存在しない日付や範囲外の値は指定できません）。",
      pitrFutureTimestamp: "未来の日時は指定できません。",
      pitrOutOfRangeTimestamp: (days) =>
        `復元日時は現在時刻から最大 ${days} 日前までの範囲で指定してください。`,
      pitrBookmarkRequired: "復元するブックマークを入力してください。",
    },
  },
} satisfies LocaleBundle;
