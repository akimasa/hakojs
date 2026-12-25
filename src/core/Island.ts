import type { PublicMoney } from "../i18n";
import { lands } from "./lands";

export { lands };

export interface Land {
  kind: lands;
  value: number;
  kind2?: lands;
  value2?: number;
  nation?: number;
  fog?: boolean;
  dis?: number;
}

export interface Command {
  kind: number;
  target: number;
  x: number;
  y: number;
  arg: number;
  tx?: number;
  ty?: number;
}

export interface DelayedCommand {
  id?: number;
  executeTurn: number;
  turn2?: number;
  islandId: number;
  kind: number;
  target: number;
  x: number;
  y: number;
  arg: number;
  tx?: number;
  ty?: number;
}

export interface UndergroundCell {
  kind: number; // 0=空間, 1=出口, 4=地下都市, 5=地下農場, 6=地下工場, 7=地下基地, 8=地下合成石油
  value: number;
}

export interface UndergroundSlot {
  x: number; // 地上土管X (-1=観光者隠蔽)
  y: number; // 地上土管Y (-1=観光者隠蔽)
  grid: UndergroundCell[][]; // 3x3
  no?: number; // 応答だけに付ける地下の番号 (Perl ugMap の $i。出口を失った地下を除いても番号は詰めない)
}

export interface PetMonster {
  name: string;
  imageUrl: string;
  kind: number;
  hp: number;
  maxHp: number;
  atk: number;
  def: number;
  spd: number;
  exp: number;
  stage: number; // 0, 1, 2
  special: number; // 0..10 (8=自爆)
  away: boolean;
  targetId?: number; // 遠征中
  wins: number;
}

/** 観光者に見せる育成怪獣（特殊技の番号と期間勝利数は含めない） */
export type PublicPetMonster = Omit<PetMonster, "special">;

export interface SubmapState {
  size: number;
  grid: Land[][];
  bbs: string[];
  solarWindTurn?: number;
}

export class Island {
  public name: string; // 島の名前
  public id: number; // ID番号
  public prize: string; // 受賞
  public absent: number; // 連続資金繰り数
  public comment: string; // コメント
  public password: string; // 暗号化パスワード
  public money: number; // 資金
  public food: number; // 食料
  public pop: number; // 人口
  public area: number; // 広さ
  public farm: number; // 農場
  public farmDeduct?: number; // 直前のターン末に崩れた超巨大都市の農場のうち、風車の2倍を付けない分
  public factory: number; // 工場
  public mountain: number; // 採掘場
  public score: number;
  public lands: Land[][]; // 地形
  public commands: Command[]; // コマンド
  public bbs: string[]; // ローカル掲示板
  public ownerName: string; // オーナー名
  public ally: number; // 陣営ID
  public orderFlags: number; // 島固有設定フラグ
  public turnsu: number; // 経過ターン数
  public zyuni: number; // 順位
  public evil: number; // 国連保護・好戦度
  public startTurn: number; // 発見ターン
  public predelete: boolean; // 管理人あずかりフラグ
  public commentLabels: string[]; // コメントラベル
  public ore: number; // 鉱石
  public oil: number; // 石油
  public weapon: number; // 兵器
  public sfarm: number; // 海底農場規模
  public tower: number; // 商業規模
  public seisei: number; // 精製場規模
  public bank: number; // 銀行数
  public port: number; // 港数
  public forest: number; // 森林数
  public fireStation: number; // 消防署数
  public police: number; // 警察署数
  public hospital: number; // 病院数
  public windmill: number; // 風車数
  public school: number; // 学校数
  public weather: number; // 天候コード (day2*1000 + day1*100 + today*10 + whp)
  public weatherHistory: number[]; // 過去11T天候履歴（現在〜10ターン前、index 0 が最新）
  public presents: number[]; // プレゼント在庫 [0..13]
  public vprizes: number[]; // 部門賞累計 [0..13]
  public status: number; // 現サイクル部門賞保持ビットフラグ (bit 0..13, Perl $island->{'status'})
  public rankPoint: number; // 順位点
  public rocketLevel: number; // ロケット打上げ回数
  public disasterCount: number; // 災害被弾回数
  public foilTurns: number; // アルミ箔効果残ターン
  public antiNuke: number; // 反核運動カウント
  public isBattleField: boolean; // Battle Field フラグ
  public underground: UndergroundSlot[]; // 地下スロット（最大5×3×3）
  public satellites: number[]; // 人工衛星5種保有数
  public spaceDissatisfaction: number; // 宇宙不満度
  public petMonster: PetMonster | null; // 育成怪獣
  public monsterFeed: number;
  public esa: number;
  public allex: number; // 育成怪獣の餌ストック
  public missileA: number; // ミサイル累積発射数
  public popspace: number; // 宇宙人口
  public spa: number; // 宇宙資産スコア
  public winP: number; // 勝利ポイント（占有ポイント累積）
  public loseP: number; // 敗北ポイント（被占有ポイント累積）
  public winS: number; // 勝利数（占有勝利数）
  public possess: number; // 自島未占有マス数
  public oceanX?: number; // 海域マップ上の配置X座標 (Perl $island->{'x'})
  public oceanY?: number; // 海域マップ上の配置Y座標 (Perl $island->{'y'})
  public cmdTurn: number; // 最終コマンド入力ターン (Perl $island->{'cmdTurn'})
  public cmdIp: string; // 最終コマンド入力元IP (Perl $island->{'cmdIp'})
  public cmdId: number; // 最終コマンド入力クッキーID (Perl $island->{'cmdId'})
  public cmdtime: number; // 最終コマンド入力UNIX秒 (Perl $island->{'cmdtime'})

  /** 前のターン末に数えたミサイル保有数と養殖場 (Perl estimateE)。次のターンの間使う。無ければ今の地形から数える */
  public turnEnd?: { missileK: number; yousyoku: number };
  public restoredCells?: Array<[number, number]>; // 直前のターン末に裏地形から戻ったマス (次のターン末まで農場・養殖場・ミサイル数に数えない)

  constructor() {
    this.name = "";
    this.id = -1;
    this.prize = "";
    this.absent = -1;
    this.comment = "";
    this.password = "";
    this.money = -1;
    this.food = -1;
    this.pop = -1;
    this.area = -1;
    this.farm = -1;
    this.factory = -1;
    this.mountain = -1;
    this.score = -1;
    this.lands = [[]];
    this.commands = [];
    this.bbs = [];
    this.ownerName = "";
    this.ally = 0;
    this.orderFlags = 0;
    this.turnsu = 0;
    this.zyuni = 0;
    this.evil = 0;
    this.startTurn = 0;
    this.predelete = false;
    this.commentLabels = [];
    this.ore = 0;
    this.oil = 0;
    this.weapon = 0;
    this.sfarm = 0;
    this.tower = 0;
    this.seisei = 0;
    this.bank = 0;
    this.port = 0;
    this.forest = 0;
    this.fireStation = 0;
    this.police = 0;
    this.hospital = 0;
    this.windmill = 0;
    this.school = 0;
    this.weather = 14;
    this.weatherHistory = [];
    this.presents = Array(14).fill(0);
    this.vprizes = Array(14).fill(0);
    this.status = 0;
    this.rankPoint = 0;
    this.rocketLevel = 0;
    this.disasterCount = 0;
    this.foilTurns = 0;
    this.antiNuke = 0;
    this.isBattleField = false;
    this.underground = [];
    this.satellites = [0, 0, 0, 0, 0];
    this.spaceDissatisfaction = 0;
    this.petMonster = null;
    this.monsterFeed = 0;
    this.esa = 0;
    this.allex = 0;
    this.missileA = 0;
    this.popspace = 0;
    this.spa = 0;
    this.winP = 0;
    this.loseP = 0;
    this.winS = 0;
    this.possess = 0;
    this.cmdTurn = 0;
    this.cmdIp = "";
    this.cmdId = 0;
    this.cmdtime = 0;
  }
}

export interface CamouflagedIsland {
  rank: number;
  name: string;
  id: number;
  prize: string;
  absent: number;
  comment: string;
  money: PublicMoney | null;
  food: number;
  pop: number;
  area: number;
  farm: number;
  factory: number;
  mountain: number;
  score: number;
  lands: Land[][];
  bbs: string[];
  ore?: number;
  oil?: number;
  weapon?: number;
  weather?: number;
  weatherHistory?: number[];
  vprizes?: number[];
  rankPoint?: number;
  sfarm?: number;
  tower?: number;
  seisei?: number;
  bank?: number;
  port?: number;
  forest?: number;
  fireStation?: number;
  police?: number;
  hospital?: number;
  windmill?: number;
  school?: number;
  isBattleField?: boolean;
  underground?: UndergroundSlot[];
  satellites?: number[];
  petMonster?: PublicPetMonster | null;
  esa?: number;
  ownerName?: string;
  commentLabels?: string[];
  evil?: number;
  predelete?: boolean;
  tournamentBye?: boolean;
  ally?: number;
  orderFlags?: number;
  presents?: number[];
  monsterCount?: number;
  warExp?: number;
  tournamentOpponentName?: string;
  fogActive?: boolean;
  militaryPower?: number;
  shipCount?: number;
  spacePop?: number;
  forestRate?: number;
  seaRate?: number;
  profile?: {
    bio: string;
    myhomeImage: string;
    customBg: string;
    customCss: string;
    useBgImage?: boolean;
    hideProfile?: boolean;
  } | null;
}

export type TournamentOpponentStatus = "finished" | "bye" | "tbd" | "matched";

export interface IslandSummary {
  rank: number;
  name: string;
  id: number;
  prize: string;
  absent: number;
  comment: string;
  money: PublicMoney | null;
  food: number;
  pop: number;
  area: number;
  farm: number;
  factory: number;
  mountain: number;
  ore?: number;
  oil?: number;
  weapon?: number;
  weather?: number;
  weatherHistory?: number[];
  vprizes?: number[];
  status?: number; // 今の期間に取っている部門賞 (ビット0..13)
  rankPoint?: number;
  sfarm?: number;
  tower?: number;
  seisei?: number;
  bank?: number;
  port?: number;
  forest?: number;
  fireStation?: number;
  police?: number;
  hospital?: number;
  windmill?: number;
  school?: number;
  isBattleField?: boolean;
  underground?: UndergroundSlot[];
  satellites?: number[];
  petMonster?: PublicPetMonster | null;
  esa?: number;
  ownerName?: string;
  commentLabels?: string[];
  evil?: number;
  predelete?: boolean;
  tournamentBye?: boolean;
  ally?: number;
  orderFlags?: number;
  presents?: number[];
  monsterCount?: number;
  warExp?: number;
  tournamentOpponentId?: number | null;
  tournamentOpponentStatus?: TournamentOpponentStatus;
  tournamentOpponentName?: string;
  fogActive?: boolean;
  militaryPower?: number;
  shipCount?: number;
  spacePop?: number;
  forestRate?: number;
  seaRate?: number;
  profile?: {
    bio: string;
    myhomeImage: string;
    customBg: string;
    customCss: string;
    useBgImage?: boolean;
    hideProfile?: boolean;
  } | null;
}
