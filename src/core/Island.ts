import type { PublicMoney } from "../i18n";

// 地形番号
export enum lands {
  Sea, // 海
  Waste, // 荒地
  Plains, // 平地
  Town, // 町系
  Forest, // 森
  Farm, // 農場
  Factory, // 工場
  Base, // ミサイル基地
  Defence, // 防衛施設
  Mountain, // 山
  Monster, // 怪獣
  Sbase, // 海底基地
  Oil, // 海底油田
  Monument, // 記念碑
  Haribote, // ハリボテ
}

export interface Land {
  kind: lands;
  value: number;
  kind2?: lands;
  value2?: number;
  nation?: number;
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
  islandId: number;
  kind: number;
  target: number;
  x: number;
  y: number;
  arg: number;
  tx?: number;
  ty?: number;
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
}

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
}
