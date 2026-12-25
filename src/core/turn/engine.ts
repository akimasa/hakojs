import type { HistoryEvent, LogEvent } from "../../i18n";
import {
  addWorldStats,
  cleanupExchangeForRemovedIslands,
  computeWorldStatsSnapshot,
  countTurnEndTerrain,
  type PunishQueueEntry,
  processExchangePenalties,
  processExchangeTurn,
  recordCampShareHistory,
  recordMonsterKill,
  recordPrizeMoney,
  recordShipSink,
  recordWorldStatsHistory,
  type TurnEndTerrain,
  updateRankingsOnTurn,
} from "../community";
import coms from "../coms";
import {
  getEffectiveUnitTime,
  isAllyFeatureEnabled,
  isIslandFrozenForTurn,
  isTournamentMode,
  isTurnStopped,
  isWarMode,
  processGameModePostSort,
  processGameModePreSort,
} from "../gameMode";
import type Hakojima from "../Hakojima";
import { estimateIsland } from "../hex";
import * as Island from "../Island";
import type { LogMode } from "../Log";
import { formatPrize, parsePrize } from "../prize";
import { getIsland, pushHistoryEvent } from "../queries";
import settings, { isQhakoRuleset } from "../settings";
import { advanceWeather } from "../weather";
import {
  executeCommand,
  executeSingleCommand,
  expandPrepare2AllWaste,
} from "./commands";
import {
  applyIncome,
  createIslandMemo,
  type IslandMemo,
  randomArray,
  randomPointArray,
  type TurnContext,
} from "./context";
import { processIslandDisastersAndPrizes } from "./disasters";
import { applyQhakoIncome } from "./economy";
import { processEachHex } from "./growth";
import {
  maintainFujiAround,
  maintainMegaAndHugeFacilities,
  maintainStartOfTurnMegaPairs,
} from "./merge";
import { clearTrumpCancelled, setAegisPool } from "./missile";
import { awardMonsterCup, createPetMonsterBattles } from "./monsterBattle";
import { checkPossessVictory } from "./qhakoCombat";
import { hasMyhome } from "./qhakoCommands";
import {
  countEndSea,
  evaluateDepartmentPrizes,
  finalizeQhakoIslandTurn,
  processQhakoDisastersAndEvents,
  recordTurnStartBalance,
} from "./qhakoEvents";
import { createMonsterVisitor, processPriorityMonsters } from "./qhakoMonsters";
import {
  createShipVisitor,
  enqueueSpecialSppCommands,
  evacuateIslandShips,
  isShipKind,
  type QhakoShipIslandExt,
} from "./qhakoShips";
import {
  oceanMente,
  processOceanTurn,
  spaceEstimate,
  spaceHex,
  syncOceanMap,
} from "./submaps";
import { clearShipCounts, collectTurnStart } from "./turnStart";
import {
  cleanupOrphanedUndergroundSlots,
  processUndergroundEconomy,
} from "./underground";

export interface TurnOptions {
  random?: (i: number) => number;
  now?: number;
}

function defaultRandom(i: number): number {
  return Math.floor(Math.random() * i);
}

function createTurnContext(
  hako: Hakojima,
  islandMemo: Record<number, IslandMemo>,
  random: (i: number) => number,
): TurnContext {
  const logEvent = (
    event: LogEvent,
    id: number,
    targetId = 0,
    mode: LogMode = "public",
  ): void => {
    hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode);
  };

  const emitHistoryEvent = (event: HistoryEvent): void => {
    pushHistoryEvent(hako, event);
  };

  const logPrize = (
    id: number,
    name: string,
    prizeKind: number,
    turnPrize?: number,
  ): void => {
    logEvent(
      {
        v: 1,
        kind: "island.prize",
        island: name,
        prizeKind,
        turnPrize,
      },
      id,
    );
    emitHistoryEvent({
      v: 1,
      kind: "history.prize",
      island: name,
      prizeKind,
      turnPrize,
    });
  };

  const cupUnit = settings.turnPrizeUnit || 100;
  return {
    hako,
    get turn() {
      return hako.islandTurn;
    },
    get warMode() {
      return isWarMode(hako);
    },
    // Perl hako-turn.cgi:98-101: 250T以降、ターン杯ターンに全BF共有で1体のみ究想いのら出現フラグを立てる
    kinoraFlg: hako.islandTurn > 250 && hako.islandTurn % cupUnit === 0,
    get logData() {
      return hako.logData;
    },
    get islandMemo() {
      return islandMemo;
    },
    get oceanMap() {
      return hako.oceanMap;
    },
    get spaceMap() {
      return hako.spaceMap;
    },
    getAllIslands: () => hako.islands,
    getIsland: (id) => getIsland(hako, id),
    random,
    logEvent,
    pushHistoryEvent: emitHistoryEvent,
    logPrize,
    enqueueDelayedCommand: (cmd) => {
      hako.delayedCommands.push(cmd);
    },
    addPrizeMoney: (islandId, amount, category = "monster") => {
      recordPrizeMoney(hako, islandId, category, amount);
    },
    recordMonsterKill: (killerId, targetId, monsterKind) => {
      recordMonsterKill(hako, killerId, targetId, monsterKind);
    },
    addShipSink: (islandId, count = 1, shipKind, byMissile = true) => {
      if (count <= 0) return;
      if (shipKind !== undefined) {
        // SHIP_RANKING_POINTS は 105/106 欠番を詰めた 14 種配列 (101..104 -> 0..3, 107..116 -> 4..13)
        let shipIndex = shipKind;
        if (shipKind >= Island.lands.Pirate) {
          const offset = shipKind - Island.lands.Pirate;
          shipIndex =
            offset <= 3 ? offset : offset >= 6 && offset <= 15 ? offset - 2 : 0;
        }
        for (let i = 0; i < count; i++) {
          recordShipSink(hako, islandId, shipIndex, byMissile);
        }
        return;
      }
      hako.community.rankings.shipSinks[islandId] =
        (hako.community.rankings.shipSinks[islandId] ?? 0) + count;
    },
  };
}

function processDelayedCommands(
  ctx: TurnContext,
  hako: Hakojima,
  rpx: number[],
  rpy: number[],
): void {
  if (hako.delayedCommands.length === 0) {
    return;
  }
  const due: typeof hako.delayedCommands = [];
  const pending: typeof hako.delayedCommands = [];
  for (const item of hako.delayedCommands) {
    if (item.executeTurn <= hako.islandTurn) {
      due.push(item);
    } else {
      pending.push(item);
    }
  }
  hako.delayedCommands = pending;

  // Perl hako-turn.cgi:4546-4562 (doCommandLate):
  // 逆順走査 ($#HcomL .. 0) し、発信元島が凍結中 (predelete / トーナメント不戦勝) でも発信元・標的が存在していれば発動する
  for (let i = due.length - 1; i >= 0; i--) {
    const item = due[i];
    const island = getIsland(hako, item.islandId);
    if (!island) {
      continue;
    }
    // SSS2 の予約 (コロニー落し・数量2) は自島で発動するので、目標の島が消えていても止めない
    const isSss2 = item.kind === coms.coms.colonyDrop.id && item.arg === 2;
    if (!isSss2 && item.target > 0 && !getIsland(hako, item.target)) {
      continue;
    }
    executeSingleCommand(
      ctx,
      island,
      {
        kind: item.kind,
        target: item.target,
        x: item.x,
        y: item.y,
        arg: item.arg,
        tx: item.tx,
        ty: item.ty,
      },
      rpx,
      rpy,
      true,
    );
  }
}

function isBattleFieldIsland(island: {
  id: number;
  isBattleField?: boolean;
}): boolean {
  return Boolean(island.isBattleField) || island.id > 90;
}

/**
 * 船の出現予約と、怪獣操作・船操作の向きを消す。
 * Perl ではどれも島ファイルに保存されない (hako-main.cgi writeIsland) 1ターン限りの値で、
 * SSS 発動中や凍結中で使われなかった分もターンの終わりに失われる。
 */
function clearTurnScopedReservations(island: Island.Island): void {
  const ext = island as QhakoShipIslandExt & { manipulate?: number };
  ext.piratesend = undefined;
  ext.ghost = undefined;
  ext.wingdragon = undefined;
  ext.icefloe = undefined;
  ext.couplerock = undefined;
  ext.manipulate = undefined;
  ext.shipMoveM = undefined;
  ext.shipMoveMt = undefined;
  ext.shipMoveMid = undefined;
  ext.shipMoveT = undefined;
  ext.shipMoveTt = undefined;
  ext.shipMoveTid = undefined;
}

/**
 * Perl hako-turn.cgi:5777-5810 準拠:
 * Battle Field 島 ($id > 90) の毎ターンステータス強制リセット。
 */
export function resetBattleFieldStatus(island: Island.Island): void {
  island.area = 0;
  island.forest = 0;
  island.pop = -island.id;
  island.farm = 0;
  island.port = 0;
  island.factory = 0;
  island.tower = 0;
  island.mountain = 0;
  island.sfarm = 0;
  island.seisei = 0;
  island.bank = 0;
  island.fireStation = 0;
  island.police = 0;
  island.hospital = 0;
  island.windmill = 0;
  island.school = 0;
  island.popspace = 0;
  island.spa = 0;
  island.turnEnd = { missileK: 0, yousyoku: 0 };

  island.evil = 200;
  island.zyuni = 0;
  island.rankPoint = 0;
  island.vprizes = [];
  island.score = 0;
  island.disasterCount = 0;
  island.absent = 0;
  island.turnsu = 1000;
}

function computeSpacePopByIsland(hako: Hakojima): Map<number, number> {
  const spacePopMap = new Map<number, number>();
  const spaceMap = hako.spaceMap;
  if (!spaceMap) return spacePopMap;
  for (let x = 0; x < spaceMap.size; x++) {
    for (let y = 0; y < spaceMap.size; y++) {
      const cell = spaceMap.grid[x]?.[y];
      if (
        cell &&
        cell.kind === Island.lands.SpaceCity &&
        cell.nation &&
        cell.nation > 0
      ) {
        spacePopMap.set(
          cell.nation,
          (spacePopMap.get(cell.nation) ?? 0) + cell.value,
        );
      }
    }
  }
  return spacePopMap;
}

// 人口順にソート（人口が同じときは直前のターンの順番のまま）
function sortIslandsByPop(hako: Hakojima): void {
  hako.islands = hako.islands
    .map((island, idx) => ({ island, idx }))
    .sort((a, b) => b.island.pop - a.island.pop || a.idx - b.idx)
    .map((item) => item.island);
}

export function turnMain(hako: Hakojima, options?: TurnOptions): void {
  // 最終更新時間を flexTime / トーナメントフェーズ (@HtmTime1..3) 対応の有効更新間隔で更新
  // Perl hako-init.cgi:123: トーナメント時は $HrepeatTurn 無視
  // Perl hako-turn.cgi:19-25: repeatTurn > 1 のときは最終バッチターンでのみ加算
  const effectiveUnitSec = getEffectiveUnitTime(hako.islandTurn, hako);
  const repeatTurn = isTournamentMode(hako)
    ? 1
    : Math.trunc(settings.repeatTurn || 0);
  if (repeatTurn > 1) {
    if (hako.islandTurn % repeatTurn === repeatTurn - 1) {
      hako.islandLastTime += effectiveUnitSec * 1000;
    }
  } else {
    hako.islandLastTime += effectiveUnitSec * 1000;
  }

  // ターン番号
  hako.islandTurn++;

  hako.logData.beginTurn();

  // アシュラの属性の抽選はターン処理の中だけで有効 (Perl はターン処理のプロセスの変数を書き換えるだけで、
  // 描画は init-game.cgi:345 の 0 を見る)
  const ashuraSpecial = settings.monsterSpecial[19];

  // Perl hako-turn.cgi:45-62: 災害半減期 ($Hdishangen) は各災害判定箇所
  // (disasters.ts / growth.ts / qhakoEvents.ts / qhakoShips.ts) で isDisasterHalvingTurn(ctx.turn) により1回だけ適用する
  try {
    // 順番決めと座標配列を作る
    const order = randomArray(hako.islands.length);
    const { rpx, rpy } = randomPointArray();

    // islandMemoおよびターン限定の一時状態をリセットして初期化
    const islandMemo: Record<number, IslandMemo> = {};
    for (const island of hako.islands) {
      islandMemo[island.id] = createIslandMemo();
      // Perl: $island->{'Meteo'}/{'Crime'}/{'Pollution'}/{'AEruption'} は1ターン限りの一時値のためターン開始時にリセット
      const extIsland = island as Island.Island & {
        meteo?: number;
        Crime?: number;
        Pollution?: number;
        AEruption?: number;
        AEruptionX?: number;
        AEruptionY?: number;
      };
      extIsland.meteo = 0;
      extIsland.Crime = 0;
      extIsland.Pollution = 0;
      extIsland.AEruption = 0;
      extIsland.AEruptionX = 0;
      extIsland.AEruptionY = 0;
      clearTrumpCancelled(island);
    }

    const ctx = createTurnContext(
      hako,
      islandMemo,
      options?.random ?? defaultRandom,
    );

    const qhakoMode = isQhakoRuleset();
    const randomFn = options?.random ?? defaultRandom;

    // 予約された管理人制裁を読み込んでクリア (Perl hako-turn.cgi:584-603 readPunishData + unlink)
    const punishByIsland = new Map<number, PunishQueueEntry>();
    if (hako.community.punishQueue && hako.community.punishQueue.length > 0) {
      for (const entry of hako.community.punishQueue) {
        if (entry.kind > 0) {
          punishByIsland.set(entry.islandId, entry);
        }
      }
      hako.community.punishQueue = [];
    }

    // 0. 資源取引のペナルティ処理・アシュラ特殊能力抽選 (Perl hako-turn.cgi:41,43: 収入・コマンド・成長・災害の前)
    if (qhakoMode) {
      processExchangePenalties(hako, randomFn, ctx, { rpx, rpy });
      if (settings.monsterSpecial.length > 19) {
        settings.monsterSpecial[19] = ctx.random(7) + 2;
      }
    }

    // 1. 収入、消費フェイズ (Perl hako-turn.cgi:73-82)
    // 天候遷移は各島成長フェイズ (doEachHex) へ移動し1ターンずれを解消
    for (let i = 0; i < hako.islands.length; i++) {
      const island = hako.islands[order[i]];
      // 開始ターン未設定 (startTurn === 0) 時の自動補完 (Perl hako-turn.cgi:9367-9372 estimateS 暫定処理)
      if (island.startTurn === 0) {
        island.startTurn = Math.max(1, hako.islandTurn - island.turnsu * 3);
      }
      // Perl estimateS (hako-turn.cgi:9451-9516, 9550-9556, 9573):
      // ターン開始時の 2マス巨大施設ペア崩壊チェック後に集計し、地下合成石油工場は factory に合算しない
      // （凍結島はターン終了時の estimateE がスキップされるため表示用の合算状態を維持）
      if (qhakoMode && !isIslandFrozenForTurn(hako, island)) {
        maintainStartOfTurnMegaPairs(island);
      }
      const { farm, mountain } = island;
      estimateIsland(island, {
        includeUgOilInFactory:
          !qhakoMode || isIslandFrozenForTurn(hako, island),
        restoreSeaBacking: false,
        settleSlum: true,
      });
      if (qhakoMode && island.turnEnd) {
        // Perl estimateS は農場と採掘場を数えず、前のターン末 (estimateE) の値が収入と失業者の計算に使われる
        island.farm = farm;
        island.mountain = mountain;
      }
      const start = qhakoMode ? collectTurnStart(island, hako) : undefined;
      islandMemo[island.id].start = start;
      // 制裁9: 船強制退避 (Perl hako-turn.cgi:9387-9397 estimateS 内)
      // Perl は船のマスで退避と裏地形の復帰だけを行って次のマスへ進むため、出てきた地形も、
      // 無所属の船・この島へ帰ってきた船も、このターンは数えない。集計を済ませてから退避させる。
      const evacuated = punishByIsland.get(island.id)?.kind === 9;
      if (evacuated) {
        if (start) clearShipCounts(start);
        evacuateIslandShips(ctx, island);
      }
      if (start) setAegisPool(island, hako.islandTurn, start.aegis);
      // ターン開始前の人口・資金・食料・宇宙賞保有状態・怪獣存在フラグをメモる (収入処理前: Perl L76-79, L9485)
      islandMemo[island.id].oldPop = island.pop;
      if (qhakoMode) {
        let hasWildMonster = false;
        for (let lx = 0; lx < settings.islandSize && !hasWildMonster; lx++) {
          for (let ly = 0; ly < settings.islandSize; ly++) {
            if (island.lands[lx]?.[ly]?.kind === Island.lands.Monster) {
              hasWildMonster = true;
              break;
            }
          }
        }
        islandMemo[island.id].monsmgmflg = hasWildMonster;
        islandMemo[island.id].hadMyhome = hasMyhome(island);
        recordTurnStartBalance(
          island,
          island.money,
          island.food,
          (parsePrize(island.prize).flags & 512) !== 0,
        );
      }
      if (qhakoMode && isIslandFrozenForTurn(hako, island)) {
        continue;
      }
      if (qhakoMode && isBattleFieldIsland(island)) {
        // Battle Field (ID 91..99) は収入処理および turnsu 加算をスキップ（Perl hako-turn.cgi:612-639 準拠）
      } else if (qhakoMode) {
        // 島固有のターン数 (Perl hako-turn.cgi:639: income 通常島分岐・コマンドフェイズ前)
        island.turnsu++;
        // 海獣掃討艇の発射プール集計と他島海賊船・海獣への自動迎撃 ($HcomSpecialSPP) キュー先頭挿入
        // (Perl hako-turn.cgi:9410-9422, 9483-9486 estimateS 準拠)
        enqueueSpecialSppCommands(island, evacuated);
        applyQhakoIncome(island, randomFn, {
          rankIndex: order[i],
          turn: hako.islandTurn,
          memo: islandMemo[island.id],
          logEvent: ctx.logEvent,
          start,
        });
      } else {
        if (!isBattleFieldIsland(island)) {
          island.turnsu++;
        }
        applyIncome(island);
      }
      if (qhakoMode) {
        // 怪獣先移動 (Perl hako-turn.cgi:727-742: income 末尾・コマンドフェイズ前、Battle Field 含む)
        processPriorityMonsters(ctx, island, rpx, rpy);
        // 荒地全地ならし展開 (Perl hako-turn.cgi:744-758: income 末尾でキュー先頭が Prepare2 && arg===22 のときのみ展開)
        expandPrepare2AllWaste(island, rpx, rpy);
      }
    }

    // 1-2. 宇宙開始集計・太陽風判定・ユニット自動進行 (Perl hako-turn.cgi:83: income 直後・doCommandLate 前)
    if (qhakoMode) {
      spaceEstimate(ctx, hako, 0, randomFn);
    }

    // 2. 遅延コマンドキューの消化 (Perl hako-turn.cgi:85)
    processDelayedCommands(ctx, hako, rpx, rpy);

    // 3. 通常コマンド処理 (Perl hako-turn.cgi:88-96)
    for (let i = 0; i < hako.islands.length; i++) {
      const island = hako.islands[order[i]];
      if (qhakoMode && isIslandFrozenForTurn(hako, island)) {
        continue;
      }
      while (executeCommand(ctx, island, rpx, rpy) === 0) {
        // コマンドがターンを消費しない間は続けて実行する（強制怪獣誘導弾も doCommand 内で判定）
      }
      const logOmit2 = settings.logOmit2 ?? 1;
      if (qhakoMode && logOmit2 > 0 && islandMemo[island.id].prepareCount > 0) {
        ctx.logData.logPrepareSummary({
          id: island.id,
          name: island.name,
          count: islandMemo[island.id].prepareCount,
          points:
            logOmit2 === 1 ? islandMemo[island.id].seichiPoints : undefined,
          turn: hako.islandTurn,
        });
      }
    }

    // 4. 宇宙・海域の成長処理 (Perl hako-turn.cgi:103-105: doEachHex の直前)
    if (qhakoMode) {
      syncOceanMap(hako);
      spaceHex(ctx, hako, randomFn);
      processOceanTurn(ctx, hako, randomFn);
    }

    // 5. 各島成長および単ヘックス災害（天候遷移含む: Perl hako-turn.cgi:107-110, 4620-4768）
    for (let i = 0; i < hako.islands.length; i++) {
      const island = hako.islands[order[i]];
      if (qhakoMode && isIslandFrozenForTurn(hako, island)) {
        continue;
      }
      const isBf = qhakoMode && isBattleFieldIsland(island);
      if (qhakoMode) {
        advanceWeather(island, randomFn, islandMemo[island.id].start);
      }
      const punishEntry = punishByIsland.get(island.id);
      // 船と怪獣は成長と同じ1周の中で、マスに来た順に動かす (Perl hako-turn.cgi:4888-5749)
      const ships =
        qhakoMode && !isBf
          ? createShipVisitor(ctx, island, rpx, rpy)
          : undefined;
      const monsters = qhakoMode
        ? createMonsterVisitor(ctx, hako, island, rpx, rpy)
        : undefined;
      processEachHex(
        ctx,
        island,
        rpx,
        rpy,
        // 工作員の地震は制裁の予約を上書きする (Perl hako-turn.cgi:4581-4583) ので、火災の制裁は消える
        punishEntry?.kind === 11 && !islandMemo[island.id].pendingPunish
          ? { x: punishEntry.x, y: punishEntry.y }
          : undefined,
        monsters && {
          visit: (x, y) =>
            isShipKind(island.lands[x][y].kind)
              ? (ships?.visit(x, y) ?? false)
              : monsters.visit(x, y),
          spawnBattleFieldKInora: monsters.spawnBattleFieldKInora,
        },
      );
      ships?.finish();
      monsters?.finish();
    }

    // 6. 島全体処理および死滅判定 (Perl hako-turn.cgi:122-140)
    // qhako は島ごとに「災害 → 怪獣バトル → 集計 (estimateE) → 降伏 → 死滅判定」まで続けてから次の島へ進む。
    // 怪獣杯の授与は Perl L310-316 準拠で死滅判定・部門賞の後
    const petBattles = qhakoMode
      ? createPetMonsterBattles(ctx, hako, randomFn, order)
      : undefined;
    const turnEndTerrain = new Map<number, TurnEndTerrain>();
    const worldStats = computeWorldStatsSnapshot(hako, turnEndTerrain, []);
    // 死滅判定（Battle Field は人口0でも消滅しない）
    const judgeIslandDeath = (island: Island.Island, isBf: boolean): void => {
      const memo = islandMemo[island.id];
      if (memo.dead === 1) {
        // qhako では下の統計に人口を数えてから、死滅島の除外で -100 にする
        if (!qhakoMode) island.pop = 0;
      } else if (!isBf && island.pop === 0) {
        memo.dead = 1;
        // 死滅メッセージ
        ctx.logEvent(
          {
            v: 1,
            kind: "island.dead",
            island: island.name,
          },
          island.id,
        );
        ctx.pushHistoryEvent({
          v: 1,
          kind: "history.dead",
          island: island.name,
        });
      }
    };
    for (let i = 0; i < hako.islands.length; i++) {
      const island = hako.islands[order[i]];
      if (qhakoMode && isIslandFrozenForTurn(hako, island)) {
        continue;
      }
      if (qhakoMode && island.foilTurns > 0) {
        island.foilTurns--;
      }
      const isBf = qhakoMode && isBattleFieldIsland(island);
      const islandPunish = punishByIsland.get(island.id);
      if (!isBf) {
        processIslandDisastersAndPrizes(
          ctx,
          island,
          rpx,
          rpy,
          islandPunish,
          false,
          qhakoMode,
        );
        if (qhakoMode) {
          processQhakoDisastersAndEvents(ctx, island, rpx, rpy, {
            deferFinalize: true,
            skipRedTide: true,
          });
        }
      } else {
        if (islandPunish?.kind === 10) {
          // Perl hako-turn.cgi:5765-5777: BF でも制裁10(究想いのら降臨)は実行される
          processIslandDisastersAndPrizes(
            ctx,
            island,
            rpx,
            rpy,
            islandPunish,
            true,
          );
        } else {
          // Perl hako-turn.cgi:5779-5810: Battle Field は estimateE を通らないので海裏地形を戻さない
          estimateIsland(island, { restoreSeaBacking: false });
        }
        // Perl hako-turn.cgi:5777-5810: BF 毎ターンステータス強制リセット
        resetBattleFieldStatus(island);
      }
      if (!qhakoMode) continue;

      if (!isBf) {
        petBattles?.processIsland(island);
        // Perl estimateE (hako-turn.cgi:9594-9960): 部門賞用の集計は、海の裏地形の復帰と
        // 降伏による武装放棄より前に数える。この後に他島から落ちた隕石などは次のターンの数字に出る
        maintainFujiAround(island.lands);
        const terrain = countTurnEndTerrain(hako, island);
        turnEndTerrain.set(island.id, terrain);
        island.turnEnd = {
          missileK: terrain.missileK,
          yousyoku: terrain.yousyoku,
        };
        // 9622-9630, 9669, 9689-9864: 巨大施設・超巨大都市・富士山維持崩壊チェック、地下経済処理、最終集計
        maintainMegaAndHugeFacilities(island, ctx);
        processUndergroundEconomy(ctx, island);
        // Perl hako-main.cgi:1280-1288 (writeIsland): 災害等で土管を失った地下スロットの出口座標をクリア
        cleanupOrphanedUndergroundSlots(island);
        estimateIsland(island, { settleSlum: true });
        islandMemo[island.id].endSea = countEndSea(island);
        // 9610-9618, 9875-9925: ターン杯占有清算 -> 降伏判定 -> ターン杯占有クリア
        settleTurnPrizeOccupation(hako, {
          clearNation: false,
          islands: [island],
        });
        checkPossessVictory(ctx, hako, turnEndTerrain, [island]);
        clearTurnPrizeOccupation(hako, [island]);
        // 9951-9959: 統計は取引・換金・宇宙人口の加算より前の値で、死滅島も含む
        addWorldStats(
          worldStats,
          computeWorldStatsSnapshot(hako, turnEndTerrain, [island]),
        );
      }
      judgeIslandDeath(island, isBf);
    }
    if (!qhakoMode) {
      for (let i = 0; i < hako.islands.length; i++) {
        judgeIslandDeath(hako.islands[order[i]], false);
      }
    }

    // Perl hako-turn.cgi:150-165: doIslandProcess2 と宇宙人口加算は order 順で実行する
    const orderedLiveIslands = order
      .map((idx) => hako.islands[idx])
      .filter(
        (island): island is Island.Island =>
          Boolean(island) && islandMemo[island.id]?.dead !== 1,
      );

    // 7. 死滅島除外を取引所・海域同期・doIslandProcess2・ランキングの前に実施 (Perl hako-turn.cgi:127-154)
    const deadIslands = hako.islands.filter(
      (island) => islandMemo[island.id]?.dead === 1,
    );
    if (qhakoMode) {
      // Perl hako-turn.cgi:128,133: 死滅島は dead=1, pop=-100 の状態で spaceEstimate(1) を通過する
      for (const deadIsland of deadIslands) {
        deadIsland.pop = -100;
      }
    }
    const deadIslandIds = deadIslands.map((island) => island.id);
    hako.islands = hako.islands.filter(
      (island) => islandMemo[island.id]?.dead !== 1,
    );

    if (qhakoMode) {
      for (const deadId of deadIslandIds) {
        oceanMente(hako, deadId);
      }
      syncOceanMap(hako);
      processExchangeTurn(hako, randomFn);
      cleanupExchangeForRemovedIslands(hako, deadIslandIds);

      // Perl hako-turn.cgi:150-152, 6902-7043 (doIslandProcess2):
      // qhako災害・ペット怪獣戦・資源取引の確定値で収支差分/score/あふれ換金/機密ログ/繁栄賞・災難賞を order 順で実行
      for (const island of orderedLiveIslands) {
        if (
          isBattleFieldIsland(island) ||
          isIslandFrozenForTurn(hako, island)
        ) {
          continue;
        }
        finalizeQhakoIslandTurn(ctx, island, { includePrizes: true });
      }

      // Perl hako-turn.cgi:154: 地上成長・災害・死滅判定・資源取引・doIslandProcess2 の後に spaceEstimate(1) を実行
      spaceEstimate(ctx, hako, 1, randomFn, deadIslands);

      const spacePopMap = computeSpacePopByIsland(hako);
      for (const island of orderedLiveIslands) {
        const spacePop = spacePopMap.get(island.id) ?? 0;
        if (spacePop > 0 && !isBattleFieldIsland(island)) {
          island.pop += spacePop;
        }
      }
    }

    // 8. ターン終盤フェイズ (Perl hako-turn.cgi:167-485 準拠)
    // 8-0. 毎ターンの「箱庭諸島統計」全体公開ログおよび部門賞ターンの統計履歴記録 (Perl hako-turn.cgi:167-182)
    if (qhakoMode) {
      hako.logData.logWorldStats({
        turn: hako.islandTurn,
        pop: worldStats.totalPop,
        area: worldStats.totalArea,
        money: worldStats.totalMoney,
        bank: worldStats.totalBank,
      });
      recordWorldStatsHistory(hako, worldStats);
    }

    // 8-1. 部門賞・怪獣杯（人口ソート前: 前ターン順位順タイブレーク）
    if (qhakoMode) {
      evaluateDepartmentPrizes(ctx, hako, turnEndTerrain);
      // Perl hako-turn.cgi:310-316: 死滅判定・部門賞後に怪獣杯を授与 (logPrize 歴史ログ込み)
      const monsterCupChampionId = petBattles?.getChampionId() ?? null;
      if (monsterCupChampionId !== null) {
        awardMonsterCup(ctx, hako, monsterCupChampionId);
      }
    }

    // 8-2. トーナメント戦闘決着・敗退沈没 (Perl hako-turn.cgi:320-421: 人口ソート前)
    const tournamentHandledPreSort = processGameModePreSort(hako, randomFn);

    // 8-3. 人口順に安定ソートして順位を付与 (Perl hako-turn.cgi:427-429, BF は zyuni=0 固定: L5801)
    sortIslandsByPop(hako);
    hako.islands.forEach((island, idx) => {
      island.zyuni = qhakoMode && isBattleFieldIsland(island) ? 0 : idx + 1;
    });

    // 8-4. 歴代記録 (islandReki: Perl hako-turn.cgi:431)
    if (qhakoMode) {
      updateRankingsOnTurn(hako);
    }

    // 8-5. ターン杯処理 (Perl hako-turn.cgi:434-438: 人口ソート後・予選落ち/サバイバル削除前)
    if (
      hako.islands.length > 0 &&
      hako.islandTurn % settings.turnPrizeUnit === 0
    ) {
      const topIsland = qhakoMode
        ? hako.islands.find((isl) => !isBattleFieldIsland(isl))
        : hako.islands[0];
      if (topIsland) {
        ctx.logPrize(topIsland.id, topIsland.name, 0, hako.islandTurn);
        const parsed = parsePrize(topIsland.prize);
        parsed.turns.push(hako.islandTurn);
        topIsland.prize = formatPrize(parsed);
      }
    }

    // 8-6. トーナメント予選落ち削除・対戦決定 / サバイバル最下位削除 / 終了ターン判定 (Perl hako-turn.cgi:439-477)
    processGameModePostSort(hako, randomFn, tournamentHandledPreSort);

    // 8-7. 陣営統計履歴記録 (Perl hako-turn.cgi:480-: 陣営機能が有効なときだけ、削除された島を除外して集計)
    if (qhakoMode && isAllyFeatureEnabled(hako)) {
      recordCampShareHistory(hako);
    }

    // 8-8. ターン終了時のコマンドキュー長正規化・孤立地下スロット整理 (Perl hako-main.cgi:1282-1312 writeIsland)
    for (const island of hako.islands) {
      if (island.commands.length > settings.commandMax) {
        island.commands.length = settings.commandMax;
      }
      if (qhakoMode && island.underground.length > 0) {
        cleanupOrphanedUndergroundSlots(island);
      }
      if (qhakoMode) {
        clearTurnScopedReservations(island);
      }
    }

    // ログ書き出し・保持ターン超過分を削除
    hako.logData.flushTurn();
    hako.logData.pruneOlderThan(hako.islandTurn - settings.logMax + 1);
  } catch (err) {
    hako.logData.resetTurn();
    throw err;
  } finally {
    if (ashuraSpecial !== undefined) {
      settings.monsterSpecial[19] = ashuraSpecial;
    }
  }
}

// Perl hako-turn.cgi:9611-9618 (estimateE): ターン杯ターンに占有マス (cell.nation) を集計・クリアする
export function settleTurnPrizeOccupation(
  hako: Hakojima,
  options?: { clearNation?: boolean; islands?: readonly Island.Island[] },
): void {
  if (
    hako.islandTurn <= 0 ||
    settings.turnPrizeUnit <= 0 ||
    hako.islandTurn % settings.turnPrizeUnit !== 0
  ) {
    return;
  }
  const clearNation = options?.clearNation ?? true;
  const islandById = new Map<number, Island.Island>();
  for (const island of hako.islands) {
    islandById.set(island.id, island);
  }
  for (const island of options?.islands ?? hako.islands) {
    // Perl hako-turn.cgi:124, 5777-5810, 6896 (doIslandProcess -> estimateE):
    // Battle Field (id > 90) および凍結島 (predelete / トーナメント不戦勝) は estimateE を通らないため対象外
    if (isBattleFieldIsland(island) || isIslandFrozenForTurn(hako, island)) {
      continue;
    }
    for (let x = 0; x < settings.islandSize; x++) {
      const col = island.lands[x];
      if (!col) continue;
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = col[y];
        if (!cell) continue;
        const nation = cell.nation ?? 0;
        if (nation > 0) {
          const attacker = islandById.get(nation);
          if (attacker) {
            attacker.winP++;
          }
          if (nation !== island.id) {
            island.loseP++;
          }
        }
        if (clearNation && cell.nation !== undefined && cell.nation !== 0) {
          cell.nation = 0;
        }
      }
    }
  }
}

function clearTurnPrizeOccupation(
  hako: Hakojima,
  islands: readonly Island.Island[],
): void {
  if (
    hako.islandTurn <= 0 ||
    settings.turnPrizeUnit <= 0 ||
    hako.islandTurn % settings.turnPrizeUnit !== 0
  ) {
    return;
  }
  for (const island of islands) {
    if (isBattleFieldIsland(island) || isIslandFrozenForTurn(hako, island)) {
      continue;
    }
    for (let x = 0; x < settings.islandSize; x++) {
      const col = island.lands[x];
      if (!col) continue;
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = col[y];
        if (cell && cell.nation !== undefined && cell.nation !== 0) {
          cell.nation = 0;
        }
      }
    }
  }
}

// ターン処理判定
export function checkAndAdvanceTurn(
  hako: Hakojima,
  now = Date.now(),
  options?: TurnOptions,
): boolean {
  if (isTurnStopped(hako)) {
    return false;
  }
  const unitSec = getEffectiveUnitTime(hako.islandTurn, hako);
  if (now - hako.islandLastTime >= unitSec * 1000) {
    const repeats = isTournamentMode(hako)
      ? 1
      : Math.max(1, settings.repeatTurn || 1);
    for (let r = 0; r < repeats; r++) {
      if (isTurnStopped(hako)) break;
      turnMain(hako, { ...options, now });
    }
    return true;
  }
  return false;
}

export function debugAdvanceTurn(
  hako: Hakojima,
  options?: TurnOptions,
): boolean {
  if (settings.debug && !isTurnStopped(hako)) {
    const repeats = isTournamentMode(hako)
      ? 1
      : Math.max(1, settings.repeatTurn || 1);
    for (let r = 0; r < repeats; r++) {
      if (isTurnStopped(hako)) break;
      turnMain(hako, options);
    }
    return true;
  }
  return false;
}
