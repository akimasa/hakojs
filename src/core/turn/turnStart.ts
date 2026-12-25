import type Hakojima from "../Hakojima";
import {
  computeIslandMetrics,
  countYousyoku,
  monsterSpec,
  shipSpec,
} from "../hex";
import * as Island from "../Island";
import settings from "../settings";
import type { TurnContext } from "./context";
import { computeMissileK } from "./qhakoMonsters";
import { isPirateRateShip } from "./qhakoShips";

/**
 * ターン中の判定に使う島の集計値。Perl の estimateS (hako-turn.cgi:9359-9591) と同じく、
 * ターンの開始時に1回だけ数え、ターン中に地形が変わっても数え直さない。
 * missileK と yousyoku は前のターン末 (estimateE) の値。
 *
 * ここに無いターン開始時の値:
 * - 病院・警察署・工場・商業など: estimateIsland が書く island の欄
 * - 農場・採掘場 (前のターン末の値): island.farm / island.mountain
 * - 衛星の効果: island.satellites (spaceEstimate(0) の値)
 * - 宇宙工場の有無: spaceEstimate(0) の値 (submaps.ts)
 */
export interface TurnStartStats {
  missileK: number;
  yousyoku: number;
  /** 森・記念碑・花・公園が陸地に占める割合 (%) */
  forestRate: number;
  /** 海底施設の割合 (%) */
  seaRate: number;
  /** 海底の人口が陸より多い (Perl $island->{'kaiteipop'}) */
  seaPopDominant: boolean;
  /** てるてるいのらによる保水力の増減 */
  tenki: number;
  slumPop: number;
  /** 良いイベントの確率への富士山の加算 (%) */
  fujiEventBonus: number;
  /** 防衛施設がある。防衛施設建設の命令でも立つ (Perl hako-turn.cgi:1393, 9521) */
  defence: boolean;
  /** めくれた札の番号ごとの有無。ミサイルでめくる・壊すたびに書き換える */
  trump: boolean[];
  treasureShips: number;
  titanics: number;
  /** 海賊船の出現率に効く船 (漁船・客船・掃討艇・イージス艦・探査船) */
  pirateRateShips: number;
  /** イージス艦の迎撃回数 (1隻5回) の初期値 */
  aegis: number;
}

export function collectTurnStart(
  island: Island.Island,
  warModeOrHako?: boolean | Hakojima,
): TurnStartStats {
  const metrics = computeIslandMetrics(island, undefined, true);
  const stats: TurnStartStats = {
    missileK:
      island.turnEnd?.missileK ?? computeMissileK(island, warModeOrHako),
    yousyoku: island.turnEnd?.yousyoku ?? countYousyoku(island),
    forestRate: metrics.forestRate,
    seaRate: metrics.seaRate,
    seaPopDominant: false,
    tenki: 0,
    slumPop: 0,
    fujiEventBonus: 0,
    defence: false,
    trump: Array<boolean>(16).fill(false),
    treasureShips: 0,
    titanics: 0,
    pirateRateShips: 0,
    aegis: 0,
  };
  let landPop = 0;
  let seaPop = 0;
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const cell = island.lands[x]?.[y];
      if (!cell) continue;
      const { kind, value } = cell;
      if (isPirateRateShip(kind)) {
        stats.pirateRateShips++;
        if (kind === Island.lands.Titanic) {
          stats.titanics++;
        } else if (kind === Island.lands.AegisShip) {
          const spec = shipSpec(value);
          if (spec.order === 0 && spec.ownerId === island.id) stats.aegis += 5;
        }
      } else if (kind === Island.lands.TreasureS) {
        stats.treasureShips++;
      } else if (kind === Island.lands.Town) {
        landPop += Math.min(200, value);
      } else if (kind === Island.lands.Slum) {
        landPop += value;
        // 規模130以上は集計の時点で町に戻る (Perl hako-turn.cgi:9487-9494)
        if (value < 130) stats.slumPop += value;
      } else if (kind === Island.lands.Bigcity) {
        landPop += 1000;
      } else if (
        kind === Island.lands.Megacity ||
        kind === Island.lands.Tcity
      ) {
        landPop += 300;
      } else if (kind === Island.lands.Hugecity) {
        if (value < 60) landPop += 400;
      } else if (kind === Island.lands.Oil) {
        if (value >= 35) seaPop += value;
        else if (value === 5) stats.defence = true;
      } else if (kind === Island.lands.Sea) {
        if (cell.kind2 === Island.lands.Town) seaPop += cell.value2 ?? 0;
      } else if (kind === Island.lands.Defence) {
        stats.defence = true;
      } else if (kind === Island.lands.Fuji) {
        stats.fujiEventBonus += 2;
      } else if (kind === Island.lands.Trump) {
        stats.trump[value] = true;
      } else if (kind === Island.lands.Monster) {
        const mKind = monsterSpec(value).kind;
        if (mKind === 28) stats.tenki--;
        else if (mKind === 29) stats.tenki++;
      }
    }
  }
  for (const slot of island.underground) {
    if (island.lands[slot.x]?.[slot.y]?.kind !== Island.lands.Dokan) continue;
    for (const row of slot.grid) {
      for (const cell of row) {
        if (cell.kind === 4) landPop += Math.min(100, cell.value);
      }
    }
  }
  stats.seaPopDominant = seaPop > landPop;
  return stats;
}

/** 制裁「船の強制退避」を受けた島では、このターンは船を1隻も数えない (Perl hako-turn.cgi:9387-9397)。 */
export function clearShipCounts(stats: TurnStartStats): void {
  stats.treasureShips = 0;
  stats.titanics = 0;
  stats.pirateRateShips = 0;
  stats.aegis = 0;
}

/** ターン開始時の集計。ターン処理を通さない単体の呼び出しでは、今の地形から数える。 */
export function getTurnStart(
  ctx: TurnContext,
  island: Island.Island,
): TurnStartStats {
  return (
    ctx.islandMemo[island.id]?.start ??
    collectTurnStart(island, ctx.warMode ?? ctx.hako)
  );
}
