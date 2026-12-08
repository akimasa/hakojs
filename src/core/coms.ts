import settings, {
  isQhakoRuleset,
  isWarFlagEnabled,
  type WarFlagLikeHako,
} from "./settings";

export interface CommandDef {
  name: string;
  cost: number;
  id: number;
  qhakoOnly?: boolean;
  /** Perl qhako 5.54 (init-game.cgi) には存在しない hakojs 独自拡張コマンド */
  hakojsExt?: boolean;
  qhakoCost?: number;
  warCost?: number;
}

// 計画番号と名前・値段の設定
const commandDefs = {
  // 整地系
  prepare: {
    name: "整地",
    cost: 5,
    id: 1,
  },
  prepare2: {
    name: "地ならし",
    cost: 100,
    id: 2,
  },
  reclaim: {
    name: "埋め立て",
    cost: 150,
    id: 3,
  },
  destroy: {
    name: "掘削",
    cost: 200,
    id: 4,
  },
  selltree: {
    name: "伐採",
    cost: 0,
    id: 5,
  },
  reclaim2: {
    name: "高速埋め立て",
    cost: 800,
    id: 6,
    qhakoOnly: true,
  },
  destroy2: {
    name: "高速掘削",
    cost: 800,
    id: 7,
    qhakoOnly: true,
  },
  search: {
    name: "地質調査",
    cost: 1000,
    id: 8,
    qhakoOnly: true,
  },
  pioneer: {
    name: "入植",
    cost: -500,
    id: 9,
    qhakoOnly: true,
  },
  emigration: {
    name: "移民",
    cost: -100,
    id: 10,
    qhakoOnly: true,
  },
  // 作る系
  plant: {
    name: "植林",
    cost: 50,
    id: 11,
  },
  farm: {
    name: "農場整備",
    cost: 20,
    id: 12,
  },
  factory: {
    name: "工場建設",
    cost: 100,
    id: 13,
  },
  mountain: {
    name: "採掘場整備",
    cost: 300,
    id: 14,
  },
  base: {
    name: "ミサイル基地建設",
    cost: 300,
    id: 15,
  },
  dbase: {
    name: "防衛施設建設",
    cost: 800,
    id: 16,
    qhakoCost: 500,
  },
  sbase: {
    name: "海底基地建設",
    cost: 8000,
    id: 17,
  },
  monument: {
    name: "記念碑建造",
    cost: 9999,
    id: 18,
  },
  haribote: {
    name: "ハリボテ設置",
    cost: 1,
    id: 19,
    qhakoCost: 100,
  },
  buildPresent: {
    name: "プレゼント建設",
    cost: 0,
    id: 20,
    qhakoOnly: true,
  },
  bank: {
    name: "銀行投資",
    cost: 1000,
    id: 21,
    qhakoOnly: true,
  },
  tower: {
    name: "商業ビル整備",
    cost: 400,
    id: 22,
    qhakoOnly: true,
  },
  fireStation: {
    name: "消防署建設",
    cost: 600,
    id: 23,
    qhakoOnly: true,
  },
  windmill: {
    name: "風車建設",
    cost: 3000,
    id: 24,
    qhakoOnly: true,
  },
  port: {
    name: "港建設",
    cost: 800,
    id: 25,
    qhakoOnly: true,
  },
  police: {
    name: "警察署建設",
    cost: 1000,
    id: 26,
    qhakoOnly: true,
  },
  hospital: {
    name: "病院建設",
    cost: 1000,
    id: 27,
    qhakoOnly: true,
  },
  breakwater: {
    name: "防波堤建設",
    cost: 300,
    id: 28,
    qhakoOnly: true,
  },
  scity: {
    name: "海底都市建設",
    cost: 1000,
    id: 29,
    qhakoOnly: true,
  },
  sfarm: {
    name: "海底農場整備",
    cost: 600,
    id: 30,
    qhakoOnly: true,
  },
  warp: {
    name: "転移装置建設",
    cost: 1800,
    id: 36,
    qhakoOnly: true,
  },
  deathtrap: {
    name: "デストラップ建設",
    cost: 350,
    id: 37,
    qhakoOnly: true,
  },
  smonument: {
    name: "海底記念碑建造",
    cost: 19999,
    id: 38,
    qhakoOnly: true,
  },
  myhome: {
    name: "マイホーム建設",
    cost: 500,
    id: 39,
    qhakoOnly: true,
  },
  flower: {
    name: "お花を植える",
    cost: 100,
    id: 40,
    qhakoOnly: true,
  },
  // 発射系
  missileNM: {
    name: "ミサイル発射",
    cost: 20,
    id: 31,
  },
  missilePP: {
    name: "PPミサイル発射",
    cost: 50,
    id: 32,
    qhakoCost: 40,
  },
  missileST: {
    name: "STミサイル発射",
    cost: 50,
    id: 33,
    qhakoCost: 150,
  },
  missileLD: {
    name: "陸地破壊弾発射",
    cost: 100,
    id: 34,
    qhakoCost: 180,
  },
  sendmonster: {
    name: "怪獣派遣",
    cost: 3000,
    id: 35,
  },
  missileSPP: {
    name: "SPPミサイル発射",
    cost: 50,
    id: 50,
    qhakoOnly: true,
  },
  missileDM: {
    name: "拡散弾発射",
    cost: 30,
    id: 51,
    qhakoOnly: true,
  },
  missilePLD: {
    name: "破壊PP弾発射",
    cost: 200,
    id: 52,
    qhakoOnly: true,
  },
  missileRM: {
    name: "埋め立て弾発射",
    cost: 100,
    id: 53,
    qhakoOnly: true,
  },
  missileSRM: {
    name: "S埋め立て弾発射",
    cost: 3000,
    id: 54,
    qhakoOnly: true,
    warCost: 800,
  },
  bioMissile: {
    name: "バイオミサイル",
    cost: 170,
    id: 55,
    qhakoOnly: true,
  },
  missileNCM: {
    name: "核ミサイル発射",
    cost: 9800,
    id: 56,
    qhakoOnly: true,
    warCost: 6000,
  },
  missileMGM: {
    name: "怪獣誘導弾発射",
    cost: 1000,
    id: 57,
    qhakoOnly: true,
  },
  missileGM: {
    name: "誘導弾発射",
    cost: 1000,
    id: 58,
    qhakoOnly: true,
  },
  missileRNG: {
    name: "リングミサイル発射",
    cost: 60,
    id: 59,
    qhakoOnly: true,
  },
  colonyDrop: {
    name: "コロニー落し",
    cost: 34000,
    id: 65,
    qhakoOnly: true,
    warCost: 26000,
  },
  spyAgent: {
    name: "工作員派遣",
    cost: 3800,
    id: 66,
    qhakoOnly: true,
  },
  recon: {
    name: "偵察",
    cost: 300,
    id: 67,
    qhakoOnly: true,
  },
  dummyOrder: {
    name: "ダミー命令",
    cost: 10,
    id: 68,
    qhakoOnly: true,
  },
  sendSMonster: {
    name: "S怪獣派遣",
    cost: 6000,
    id: 69,
    qhakoOnly: true,
  },
  manipulateMonster: {
    name: "怪獣操作",
    cost: 700,
    id: 70,
    qhakoOnly: true,
  },
  manipulateMonsterST: {
    name: "ST怪獣操作",
    cost: 1500,
    id: 71,
    qhakoOnly: true,
  },
  shipBuild: {
    name: "造船",
    cost: 500,
    id: 80,
    qhakoOnly: true,
  },
  shipOrder: {
    name: "船指令変更",
    cost: 100,
    id: 81,
    qhakoOnly: true,
  },
  shipOrderAll: {
    name: "船全体移動",
    cost: 300,
    id: 82,
    qhakoOnly: true,
  },
  shipSell: {
    name: "船売却",
    cost: 0,
    id: 83,
    qhakoOnly: true,
  },
  dokan: {
    name: "土管(地下)建設",
    cost: 1000,
    id: 85,
    qhakoOnly: true,
  },
  ugBuild: {
    name: "地下建設",
    cost: 800,
    id: 86,
    qhakoOnly: true,
  },
  monsEgg: {
    name: "怪獣エッグ購入",
    cost: 3000,
    id: 110,
    qhakoOnly: true,
  },
  monsTrain: {
    name: "怪獣模擬訓練",
    cost: 500,
    id: 111,
    qhakoOnly: true,
  },
  monsFeed: {
    name: "怪獣に餌",
    cost: 500,
    id: 112,
    qhakoOnly: true,
  },
  monsEnsei: {
    name: "怪獣遠征",
    cost: 500,
    id: 113,
    qhakoOnly: true,
  },
  monsTettai: {
    name: "怪獣撤退",
    cost: 0,
    id: 114,
    qhakoOnly: true,
  },
  monsEsaAid: {
    name: "怪獣餌譲渡",
    cost: 0,
    id: 115,
    qhakoOnly: true,
  },
  monsAid: {
    name: "怪獣譲渡",
    cost: 0,
    id: 116,
    qhakoOnly: true,
  },
  monsSell: {
    name: "怪獣売却",
    cost: 0,
    id: 117,
    qhakoOnly: true,
  },
  spaceLaunch: {
    name: "宇宙ユニット建設",
    cost: 400,
    id: 120,
    qhakoOnly: true,
  },
  spaceCity: {
    name: "宇宙都市建設",
    cost: 1000,
    id: 121,
    qhakoOnly: true,
    hakojsExt: true,
  },
  spaceFarm: {
    name: "宇宙農場建設",
    cost: 500,
    id: 122,
    qhakoOnly: true,
  },
  spaceFactory: {
    name: "宇宙工場建設",
    cost: 1000,
    id: 124,
    qhakoOnly: true,
  },
  spaceBase: {
    name: "宇宙ミ基地建設",
    cost: 1000,
    id: 125,
    qhakoOnly: true,
  },
  spaceDefence: {
    name: "宇宙防衛施設建設",
    cost: 1000,
    id: 126,
    qhakoOnly: true,
  },
  spaceMissile: {
    name: "宇宙ミサイル発射",
    cost: 300,
    id: 127,
    qhakoOnly: true,
  },
  satWeather: {
    name: "気象衛星打上",
    cost: 2000,
    id: 128,
    qhakoOnly: true,
  },
  satRecon: {
    name: "観測衛星打上",
    cost: 2000,
    id: 129,
    qhakoOnly: true,
  },
  satIntercept: {
    name: "迎撃衛星打上",
    cost: 2000,
    id: 130,
    qhakoOnly: true,
  },
  satMilitary: {
    name: "軍事衛星打上",
    cost: 2000,
    id: 131,
    qhakoOnly: true,
  },
  satDefence: {
    name: "防衛衛星打上",
    cost: 2000,
    id: 132,
    qhakoOnly: true,
  },
  spaceTransport: {
    name: "宇宙輸送",
    cost: 500,
    id: 133,
    qhakoOnly: true,
    hakojsExt: true,
  },
  satControl: {
    name: "衛星操作",
    cost: 200,
    id: 134,
    qhakoOnly: true,
    hakojsExt: true,
  },
  spaceFood: {
    name: "宇宙食料打上げ",
    cost: 1000,
    id: 123,
    qhakoOnly: true,
  },
  spaceOccupy: {
    name: "宇宙占領",
    cost: 1000,
    id: 135,
    qhakoOnly: true,
  },
  spaceDestroy: {
    name: "宇宙ユニット破壊",
    cost: 200,
    id: 136,
    qhakoOnly: true,
  },
  spaceMissileGM: {
    name: "宇宙誘導ミサイル発射",
    cost: 200,
    id: 137,
    qhakoOnly: true,
  },
  spaceMissilePP: {
    name: "宇宙PPミサイル発射",
    cost: 200,
    id: 138,
    qhakoOnly: true,
  },
  spaceMissileMGM: {
    name: "宇宙怪獣誘導弾発射",
    cost: 1400,
    id: 139,
    qhakoOnly: true,
  },
  oceanMissileNM: {
    name: "海域ミサイル",
    cost: 40,
    id: 140,
    qhakoOnly: true,
  },
  oceanMissilePP: {
    name: "海域PPミサイル",
    cost: 50,
    id: 141,
    qhakoOnly: true,
  },
  oceanMissileST: {
    name: "海域SPPミサイル",
    cost: 60,
    id: 142,
    qhakoOnly: true,
  },
  spacePioneer: {
    name: "宇宙入植",
    cost: 1000,
    id: 143,
    qhakoOnly: true,
  },
  surrender: {
    name: "降伏",
    cost: 0,
    id: 144,
    qhakoOnly: true,
    hakojsExt: true,
  },
  // 運営系
  donothing: {
    name: "資金繰り",
    cost: 0,
    id: 41,
  },
  sell: {
    name: "食料売却",
    cost: -100,
    id: 42,
  },
  money: {
    name: "資金援助",
    cost: 100,
    id: 43,
  },
  food: {
    name: "食料援助",
    cost: -100,
    id: 44,
  },
  propaganda: {
    name: "誘致活動",
    cost: 1000,
    id: 45,
  },
  giveup: {
    name: "島の放棄",
    cost: 0,
    id: 46,
  },
  trump: {
    name: "トランプ設置",
    cost: 1500,
    id: 47,
    qhakoOnly: true,
  },
  rocket: {
    name: "ロケット台建設",
    cost: 5000,
    id: 48,
    qhakoOnly: true,
    hakojsExt: true,
  },
  seisei: {
    name: "精製場整備",
    cost: 800,
    id: 49,
    qhakoOnly: true,
    hakojsExt: true,
  },
  aidPresent: {
    name: "プレゼント譲渡",
    cost: 0,
    id: 98,
    qhakoOnly: true,
  },
  sellOre: {
    name: "鉱石売却",
    cost: 0,
    id: 101,
    qhakoOnly: true,
  },
  aidOre: {
    name: "鉱石援助",
    cost: 0,
    id: 102,
    qhakoOnly: true,
  },
  sellOil: {
    name: "原油売却",
    cost: 0,
    id: 103,
    qhakoOnly: true,
  },
  aidOil: {
    name: "原油援助",
    cost: 0,
    id: 104,
    qhakoOnly: true,
  },
  sellWeapon: {
    name: "兵器売却",
    cost: 0,
    id: 105,
    qhakoOnly: true,
  },
  aidWeapon: {
    name: "兵器援助",
    cost: 0,
    id: 106,
    qhakoOnly: true,
  },
  buyOre: {
    name: "鉱石購入",
    cost: 2,
    id: 107,
    qhakoOnly: true,
  },
  buyOil: {
    name: "原油購入",
    cost: 5,
    id: 108,
    qhakoOnly: true,
  },
  buyWeapon: {
    name: "兵器購入",
    cost: 24,
    id: 109,
    qhakoOnly: true,
  },
  // 自動入力系
  autoPrepare: {
    name: "整地自動入力",
    cost: 0,
    id: 61,
  },
  autoPrepare2: {
    name: "地ならし自動入力",
    cost: 0,
    id: 62,
  },
  autoDelete: {
    name: "全計画を白紙撤回",
    cost: 0,
    id: 63,
  },
  autoCut: {
    name: "伐採自動入力",
    cost: 0,
    id: 64,
    qhakoOnly: true,
  },
} satisfies Record<string, CommandDef>;

export type CommandMap = typeof commandDefs;

export function isAutoCommand(id: number): boolean {
  return (
    id === commandDefs.autoPrepare.id ||
    id === commandDefs.autoPrepare2.id ||
    id === commandDefs.autoDelete.id ||
    id === commandDefs.autoCut.id
  );
}

export function getEffectiveCommandCost(
  com: CommandDef,
  warModeOrHako?: boolean | WarFlagLikeHako,
): number {
  const isWar =
    typeof warModeOrHako === "boolean"
      ? warModeOrHako
      : isWarFlagEnabled(settings, warModeOrHako);
  if (isWar && com.warCost !== undefined) {
    return com.warCost;
  }
  if (isQhakoRuleset() && com.qhakoCost !== undefined) {
    return com.qhakoCost;
  }
  return com.cost;
}

export function isHakojsExtensionCommand(id: number): boolean {
  const def = (Object.values(commandDefs) as CommandDef[]).find(
    (item) => item.id === id,
  );
  return Boolean(def?.hakojsExt);
}

export function getStandardQhakoCommands(): Record<string, CommandDef> {
  const result: Record<string, CommandDef> = {};
  for (const [key, def] of Object.entries(commandDefs) as Array<
    [string, CommandDef]
  >) {
    if (!def.hakojsExt) {
      result[key] = def;
    }
  }
  return result;
}

const coms = {
  coms: commandDefs,
  comFromId(id: number): CommandDef | undefined {
    for (const def of Object.values(commandDefs)) {
      if (def.id === id) {
        return def;
      }
    }
    return undefined;
  },
  isAutoCommand,
  getEffectiveCommandCost,
  isExecutableCommand(id: number): boolean {
    const def = coms.comFromId(id);
    if (!def || isAutoCommand(id)) {
      return false;
    }
    if (def.hakojsExt) {
      return false;
    }
    if (def.qhakoOnly && !isQhakoRuleset()) {
      return false;
    }
    return true;
  },
};

export default coms;
