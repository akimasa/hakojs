import coms from "../coms";
import {
  applyTournamentMonsterAutoExpedition,
  isTournamentCommandForbidden,
  resolveTournamentCommandTarget,
} from "../gameMode";
import {
  countAround,
  getBaseExpCap,
  getSeaCheckType,
  inBounds,
  isUnderseaCityOrFarm,
  landFailFields,
  replaceLandPreservingNation,
  seaAround,
  stepHex,
  wideDamage,
} from "../hex";
import * as Island from "../Island";
import { formatPrize, parsePrize } from "../prize";
import settings, { isQhakoRuleset } from "../settings";
import { parseWeather } from "../weather";
import { recordSeichiLog, type TurnContext } from "./context";
import { ORDER_FLAG_AUTO_MONSTER_MISSILE } from "./economy";
import { executeMissileCommand, isSss2ActiveTurn } from "./missile";
import { executePetMonsterCommand } from "./monsterBattle";
import { executeQhakoCombatCommand } from "./qhakoCombat";
import {
  executeQhakoCommand,
  isWeatherAbortedCommand,
  slideBackRepeatCommand,
  slideBackWeatherAborted,
} from "./qhakoCommands";

export { slideBackRepeatCommand };

import {
  COM_SPECIAL_SPP,
  countMonsShipPool,
  executeShipCommand,
  type QhakoShipIslandExt,
} from "./qhakoShips";
import { executeOceanCommand, executeSpaceCommand } from "./submaps";
import { executeUndergroundCommand } from "./underground";

// Perl hako-turn.cgi:833-839 準拠: ミサイル／ハリボテ後の同一ターン継続が許可されるコマンド
// 除外: 造船・海底記念碑・基地・防衛・海底基地・記念碑(ロケット)・海底都市/農場・土管・地下建設・攻撃/運営/海域系
// 許可: 開発系・一般内政建設・怪獣バトル(110..117)・宇宙開発(120..139, 143)
function isAllowedAfterMissile(kind: number): boolean {
  const C = coms.coms;
  if (
    // 開発系 (Perl 1..9)
    kind === C.prepare.id ||
    kind === C.prepare2.id ||
    kind === C.reclaim.id ||
    kind === C.reclaim2.id ||
    kind === C.destroy.id ||
    kind === C.destroy2.id ||
    kind === C.selltree.id ||
    kind === C.search.id ||
    kind === C.pioneer.id ||
    // 一般内政建設 (Perl 11..16, 25, 28..39 + hakojs seisei)
    kind === C.plant.id ||
    kind === C.farm.id ||
    kind === C.factory.id ||
    kind === C.mountain.id ||
    kind === C.bank.id ||
    kind === C.buildPresent.id ||
    kind === C.haribote.id ||
    kind === C.tower.id ||
    kind === C.fireStation.id ||
    kind === C.warp.id ||
    kind === C.windmill.id ||
    kind === C.myhome.id ||
    kind === C.deathtrap.id ||
    kind === C.port.id ||
    kind === C.police.id ||
    kind === C.trump.id ||
    kind === C.flower.id ||
    kind === C.breakwater.id ||
    kind === C.hospital.id ||
    kind === C.seisei.id
  ) {
    return true;
  }
  // 怪獣バトル系 (110..117)
  if (kind >= C.monsEgg.id && kind <= C.monsSell.id) {
    return true;
  }
  // 宇宙開発系 (120..139, 143)
  if (
    (kind >= C.spaceLaunch.id && kind <= C.spaceMissileMGM.id) ||
    kind === C.spacePioneer.id
  ) {
    return true;
  }
  return false;
}

// コマンドフェイズ
// Perl hako-turn.cgi:886-891: 攻撃制限 ($Hatkturn) 対象コマンド (50..90, >=140, HcomWarp)
function isAttackRestrictCommand(kind: number): boolean {
  const C = coms.coms;
  return (
    kind === C.missileNM.id ||
    kind === C.missilePP.id ||
    kind === C.missileSPP.id ||
    kind === C.missileDM.id ||
    kind === C.missileST.id ||
    kind === C.missileLD.id ||
    kind === C.missilePLD.id ||
    kind === C.missileRM.id ||
    kind === C.missileSRM.id ||
    kind === C.bioMissile.id ||
    kind === C.missileNCM.id ||
    kind === C.missileMGM.id ||
    kind === C.missileGM.id ||
    kind === C.missileRNG.id ||
    kind === C.colonyDrop.id ||
    kind === C.sendmonster.id ||
    kind === C.sendSMonster.id ||
    kind === C.manipulateMonster.id ||
    kind === C.manipulateMonsterST.id ||
    kind === C.spyAgent.id ||
    kind === C.recon.id ||
    kind === C.dummyOrder.id ||
    kind === C.shipOrder.id ||
    kind === C.shipOrderAll.id ||
    kind === C.oceanMissileNM.id ||
    kind === C.oceanMissilePP.id ||
    kind === C.oceanMissileST.id ||
    kind === C.warp.id
  );
}

// Perl hako-turn.cgi:893-919: 対象島ありコマンド全般（SSS2 防壁 & Battle Field 制限の共通対象）
// ※ Perl L897 `(($kind >= 92) && ($kind <= 97))` により資金援助 (money=94)・食料援助 (food=95) は対象外
function isTargetCommand(kind: number): boolean {
  const C = coms.coms;
  return (
    kind === C.monument.id ||
    kind === C.smonument.id ||
    kind === C.missileNM.id ||
    kind === C.missilePP.id ||
    kind === C.missileSPP.id ||
    kind === C.missileDM.id ||
    kind === C.missileST.id ||
    kind === C.missileLD.id ||
    kind === C.missilePLD.id ||
    kind === C.missileRM.id ||
    kind === C.missileSRM.id ||
    kind === C.bioMissile.id ||
    kind === C.missileNCM.id ||
    kind === C.missileMGM.id ||
    kind === C.missileGM.id ||
    kind === C.missileRNG.id ||
    kind === C.colonyDrop.id ||
    kind === C.sendmonster.id ||
    kind === C.sendSMonster.id ||
    kind === C.manipulateMonster.id ||
    kind === C.manipulateMonsterST.id ||
    kind === C.spyAgent.id ||
    kind === C.recon.id ||
    kind === C.shipOrder.id ||
    kind === C.shipOrderAll.id ||
    kind === C.aidOre.id ||
    kind === C.aidOil.id ||
    kind === C.aidWeapon.id ||
    kind === C.aidPresent.id ||
    kind === C.emigration.id ||
    kind === C.monsEnsei.id ||
    kind === C.monsEsaAid.id ||
    kind === C.monsAid.id
  );
}

// Perl の資源売却は援助と同じ命令 (HcomOreSell..HcomWeponSell = 101..103) で、目標が自島のもの
function isResourceSellCommand(kind: number): boolean {
  const C = coms.coms;
  return (
    kind === C.sellOre.id || kind === C.sellOil.id || kind === C.sellWeapon.id
  );
}

// Perl hako-turn.cgi:906-918: Battle Field に対して許可されるコマンド (kind < 50 / 通常・PPミサイル / 怪獣派遣 / 移民)
function isBattleFieldAllowedCommand(kind: number): boolean {
  const C = coms.coms;
  return (
    kind === C.monument.id ||
    kind === C.smonument.id ||
    kind === C.missileNM.id ||
    kind === C.missilePP.id ||
    kind === C.sendmonster.id ||
    kind === C.emigration.id
  );
}

/**
 * Perl hako-turn.cgi:744-758: income() 末尾でキュー先頭（HcomSpecialSPP を除く）が
 * Prepare2(arg=22) の場合のみ、全荒地 (value <= 1) への地ならしに展開する。
 */
export function expandPrepare2AllWaste(
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): void {
  const Commands = coms.coms;
  for (let cNo = 0; cNo < island.commands.length; cNo++) {
    const cmd = island.commands[cNo];
    if (!cmd) continue;
    if (cmd.kind === COM_SPECIAL_SPP) continue;
    if (cmd.kind === Commands.prepare2.id && cmd.arg === 22) {
      island.commands.splice(cNo, 1);
      const expanded: Island.Command[] = [];
      const totalPoints = settings.islandSize * settings.islandSize;
      for (let i = 0; i < totalPoints; i++) {
        const sx = rpx[i];
        const sy = rpy[i];
        const c = island.lands[sx]?.[sy];
        if (c && c.kind === Island.lands.Waste && c.value <= 1) {
          // Perl hako-turn.cgi:751-755: ループ内で毎回 slideBack(..., $cNo) するため逆順に積まれる
          expanded.unshift({
            kind: Commands.prepare2.id,
            target: island.id,
            x: sx,
            y: sy,
            arg: 0,
          });
        }
      }
      if (expanded.length > 0) {
        // Perl hako-main.cgi:454-474 (slideBack) / hako-turn.cgi:754 準拠:
        // 展開時は即時 commandMax 切り詰めせず、ターン終了時の正規化で切り詰める
        island.commands.splice(cNo, 0, ...expanded);
      } else {
        island.commands.push({
          kind: Commands.donothing.id,
          x: 0,
          y: 0,
          arg: 0,
          target: 0,
        });
      }
    }
    break;
  }
}

export function executeCommand(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): number {
  const Commands = coms.coms;
  const memo = ctx.islandMemo[island.id];

  // Perl hako-turn.cgi:771-777: 天候等で中止され戻された命令(flg > 0)は同一ターン内スキップ
  let cNo = -1;
  for (let i = 0; i < island.commands.length; i++) {
    if (!isWeatherAbortedCommand(island.commands[i], ctx.turn)) {
      cNo = i;
      break;
    }
  }
  if (cNo < 0) {
    return 1;
  }

  const peeked = island.commands[cNo];
  if (!peeked) {
    return 1;
  }
  // qhako モード: ミサイル／ハリボテ後の同一ターン継続制限 (Perl hako-turn.cgi:833-839 準拠)
  if (
    isQhakoRuleset() &&
    memo.afMissile >= 1 &&
    !isAllowedAfterMissile(peeked.kind)
  ) {
    return 1;
  }

  // qhako モード: 移民は1ターンに1回まで (Perl hako-turn.cgi:841-842 準拠)
  if (
    isQhakoRuleset() &&
    peeked.kind === Commands.emigration.id &&
    memo.afEmigra >= 1
  ) {
    return 1;
  }

  // Perl hako-turn.cgi:844-850, 902-905, 941-950:
  // doCommand ループ内で SpecialSPP(200) を消化した後の通常コマンド前に、
  // 強制怪獣誘導弾 (order & 16) が有効かつターン開始時 monsmgmflg==1 なら
  // コマンドキューを消費せず HcomMissileMGM を通常フロー (SSS2/absent=0/コストチェック含む) へ差し替えて実行する
  if (
    isQhakoRuleset() &&
    peeked.kind !== COM_SPECIAL_SPP &&
    (island.orderFlags & ORDER_FLAG_AUTO_MONSTER_MISSILE) !== 0 &&
    !memo.autoMgmChecked
  ) {
    let hasWildMonster = memo.monsmgmflg;
    if (hasWildMonster === undefined) {
      hasWildMonster = false;
      for (let lx = 0; lx < settings.islandSize && !hasWildMonster; lx++) {
        for (let ly = 0; ly < settings.islandSize; ly++) {
          if (island.lands[lx]?.[ly]?.kind === Island.lands.Monster) {
            hasWildMonster = true;
            break;
          }
        }
      }
    }
    memo.autoMgmChecked = true;
    if (hasWildMonster) {
      memo.monsmgmflg = false;
      return executeSingleCommand(
        ctx,
        island,
        {
          kind: Commands.missileMGM.id,
          target: island.id,
          x: 0,
          y: 0,
          arg: 1,
        },
        rpx,
        rpy,
        false,
        cNo,
      );
    }
  }

  // Perl hako-turn.cgi:851: income() 末尾で展開されなかった Prepare2(arg=22) は doCommand で展開せずターン終了
  if (
    isQhakoRuleset() &&
    peeked.kind === Commands.prepare2.id &&
    peeked.arg === 22
  ) {
    return 1;
  }

  // コマンド取り出し（対象を取り出し、以降を詰めて最後に資金繰り）
  const [command] = island.commands.splice(cNo, 1);
  if (!command) {
    return 1;
  }
  island.commands.push({
    kind: Commands.donothing.id,
    x: 0,
    y: 0,
    arg: 0,
    target: 0,
  });

  return executeSingleCommand(ctx, island, command, rpx, rpy, false, cNo);
}

export function executeSingleCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  rpx: number[],
  rpy: number[],
  isDelayed = false,
  cNo = 0,
): number {
  const Commands = coms.coms;

  // 各要素の取り出しとトーナメント制御・座標クランプ (Perl hako-turn.cgi:779-788, 802-831, 867-880 準拠)
  let kind = command.kind;
  const target =
    !isDelayed && ctx.hako
      ? resolveTournamentCommandTarget(ctx.hako, island, command.target)
      : command.target;
  if (!isDelayed && ctx.hako) {
    applyTournamentMonsterAutoExpedition(ctx.hako, island);
  }
  if (!isDelayed && isTournamentCommandForbidden(kind, ctx.hako)) {
    return 0;
  }
  const isOceanCoordCmd =
    kind === Commands.oceanMissileNM.id ||
    kind === Commands.oceanMissilePP.id ||
    kind === Commands.oceanMissileST.id;
  const isSpaceCoordCmd =
    (kind >= Commands.spaceLaunch.id && kind <= Commands.spaceMissileMGM.id) ||
    kind === Commands.spacePioneer.id;
  const maxCoord = isOceanCoordCmd
    ? Math.max(0, (ctx.oceanMap?.size ?? settings.islandSize) - 1)
    : isSpaceCoordCmd
      ? Math.max(0, (ctx.spaceMap?.size ?? settings.islandSize) - 1)
      : Math.max(0, settings.islandSize - 1);
  const clampCoord = (v: number): number =>
    Math.max(0, Math.min(maxCoord, Math.trunc(v || 0)));
  const x = clampCoord(command.x);
  const y = clampCoord(command.y);
  const clampedTx =
    command.tx !== undefined ? clampCoord(command.tx) : command.tx;
  const clampedTy =
    command.ty !== undefined ? clampCoord(command.ty) : command.ty;
  // Perl hako-turn.cgi:857-865, 2274-2286, 3198-3200:
  // 特殊命令 $HcomSpecialSPP (200) は国連保護・海獣掃討艇存在チェック通過後、
  // $kind = $HcomMissileSPP, $kind2 = $HcomSpecialSPP として統一ミサイル処理へ合流する
  let specialSpp = false;
  if (isQhakoRuleset() && kind === COM_SPECIAL_SPP) {
    const ext = island as QhakoShipIslandExt;
    if (ext.monsship === undefined) {
      ext.monsship = countMonsShipPool(island);
    }
    const underUnProtection =
      (settings.unProtectionTurns > 0 &&
        island.turnsu + island.evil < settings.unProtectionTurns) ||
      island.evil === 0;
    if (underUnProtection || ext.monsship < 1) {
      return 0;
    }
    kind = Commands.missileSPP.id;
    specialSpp = true;
  }
  const clampedCommand: Island.Command = {
    ...command,
    kind,
    target,
    x,
    y,
    tx: clampedTx,
    ty: clampedTy,
  };
  let arg = command.arg;
  // 導出値
  const name = island.name;
  const id = island.id;
  const landX = Math.min(x, Math.max(0, island.lands.length - 1));
  const landY = Math.min(
    y,
    Math.max(0, (island.lands[landX]?.length ?? 1) - 1),
  );
  let landKind = island.lands[landX][landY].kind;
  let lv = island.lands[landX][landY].value;
  const comDef = coms.comFromId(kind);
  if (!comDef) {
    return 1;
  }
  let cost = coms.getEffectiveCommandCost(comDef, ctx.warMode);
  const point: [number, number] = [x, y];
  const turn = ctx.turn;
  const memo = ctx.islandMemo[island.id];

  // Perl hako-turn.cgi:886-919: 攻撃制限 ($Hatkturn)・SSS2 防壁 ($HdefenceHex)・Battle Field 制限を一元判定
  if (isQhakoRuleset() && !isDelayed) {
    if (
      settings.attackRestrictTurn > 0 &&
      id !== target &&
      isAttackRestrictCommand(kind) &&
      turn - island.startTurn <= settings.attackRestrictTurn
    ) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "attackRestricted",
          island: name,
          amount: settings.attackRestrictTurn,
          landKind: kind,
        },
        id,
      );
      return 0;
    }

    const isSell = isResourceSellCommand(kind);
    if (isSell || (isTargetCommand(kind) && target > 0)) {
      const tIsland = isSell ? island : ctx.getIsland(target);
      if (tIsland && isSss2ActiveTurn(tIsland, turn)) {
        // Perl hako-turn.cgi:903: logOut(実行島名・コマンド名・目標SSS2, $id, $target)
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "sss2Blocked",
            island: name,
            target: tIsland.name,
            landKind: kind,
          },
          id,
          tIsland.id,
        );
        return 1;
      }
      if (
        (Boolean(tIsland?.isBattleField) || target > 90) &&
        !isBattleFieldAllowedCommand(kind)
      ) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "bfTargetBlocked",
            island: name,
            landKind: kind,
          },
          id,
        );
        return 0;
      }
    }
  }

  if (command.kind === Commands.donothing.id) {
    // 資金繰り (Perl hako-turn.cgi:921-925: 作業ターン数 turnsu を1戻す)
    if (isQhakoRuleset()) {
      island.turnsu = Math.max(0, island.turnsu - 1);
    }
    island.money += 10;
    island.absent++;

    // 自動放棄
    if (island.absent >= settings.giveupTurn) {
      island.commands[0] = {
        kind: Commands.giveup.id,
        target: 0,
        x: 0,
        y: 0,
        arg: 0,
      };
    }
    return 1;
  }

  // Perl hako-turn.cgi:941 (doCommand) / 4544-4612 (doCommandLate):
  // 遅延コマンド到着時は発信元島の放置ターンを変更しない
  if (!isDelayed) {
    island.absent = 0;
  }

  // Perl hako-turn.cgi:945-950, 1416-1427, 1497-1499 準拠:
  // 地上消防署 (cost=600, 消費=300) および廉価記念碑 (cost=9999, 消費=2500) とも
  // 事前コストチェックはコマンド基本コスト (cost) のまま行い、建造実行時のみ減額消費する
  const checkCost = cost;

  // コストチェック（遅延実行時は登録時に控除済み）
  if (!isDelayed && checkCost > 0) {
    // 金の場合
    if (island.money < checkCost) {
      ctx.logEvent(
        {
          v: 1,
          kind: "command.cancel.noMoney",
          island: name,
          comId: kind,
        },
        id,
      );
      return 0;
    }
  } else if (!isDelayed && checkCost < 0) {
    // 食料の場合
    if (island.food < -checkCost) {
      ctx.logEvent(
        {
          v: 1,
          kind: "command.cancel.noFood",
          island: name,
          comId: kind,
        },
        id,
      );
      return 0;
    }
  }

  // コマンドで分岐
  if (kind === Commands.prepare.id || kind === Commands.prepare2.id) {
    // 整地、地ならし
    const cell = island.lands[x][y];
    const isUnderseaFacility = isQhakoRuleset() && isUnderseaCityOrFarm(cell);

    const cannotPrepare = isQhakoRuleset()
      ? (landKind === Island.lands.Sea && !isUnderseaFacility) ||
        (landKind === Island.lands.Oil && lv === 0) ||
        landKind === Island.lands.Osen ||
        landKind === Island.lands.Mountain ||
        landKind === Island.lands.Monster ||
        landKind === Island.lands.KInora ||
        landKind === Island.lands.Breakwater ||
        getSeaCheckType(landKind) === 2
      : landKind === Island.lands.Sea ||
        landKind === Island.lands.Sbase ||
        landKind === Island.lands.Oil ||
        landKind === Island.lands.Mountain ||
        landKind === Island.lands.Monster;

    if (cannotPrepare) {
      // 整地不可地形
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    // 目的の場所を平地（海底施設・海底基地・海底記念碑は海）にする
    if (
      isQhakoRuleset() &&
      (landKind === Island.lands.Oil ||
        landKind === Island.lands.Sbase ||
        landKind === Island.lands.SMonument ||
        isUnderseaFacility)
    ) {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Sea,
        0,
      );
    } else {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Plains,
        0,
      );
    }
    recordSeichiLog(ctx, island, "prepare", Commands.prepare.id, point);
    // 金を差し引く
    island.money -= cost;

    if (kind === Commands.prepare2.id) {
      // 地ならし
      memo.prepare2++;
      // ターン消費せず
      return 0;
    }
    // 整地なら、埋蔵金の可能性あり
    if (ctx.random(1000) < settings.disMaizo) {
      const v = 100 + ctx.random(901);
      island.money += v;
      ctx.addPrizeMoney?.(id, v, "treasure");
      ctx.logEvent(
        {
          v: 1,
          kind: "command.maizo",
          island: name,
          comId: kind,
          amount: v,
        },
        id,
      );
    }
    return 1;
  }

  if (kind === Commands.reclaim.id) {
    // 埋め立て
    // 周りに陸があるかチェック
    const seaCount = isQhakoRuleset()
      ? seaAround(island.lands, x, y, 7)
      : countAround(island.lands, x, y, Island.lands.Sea, 7) +
        countAround(island.lands, x, y, Island.lands.Oil, 7) +
        countAround(island.lands, x, y, Island.lands.Sbase, 7);

    // qhako: 平地＋海0＋山>=2＋富士山0 で富士山造成 (Perl hako-turn.cgi:1015-1025)
    if (
      isQhakoRuleset() &&
      landKind === Island.lands.Plains &&
      seaCount === 0 &&
      countAround(island.lands, x, y, Island.lands.Mountain, 7) > 1 &&
      countAround(island.lands, x, y, Island.lands.Fuji, 7) === 0
    ) {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Fuji,
        0,
      );
      // fujiAround(lv=0): 方向3,4へ裾野(lv=1,2)を配置
      for (let i = 3; i < 5; i++) {
        const { sx, sy } = stepHex(x, y, i);
        if (inBounds(sx, sy)) {
          island.lands[sx][sy] = replaceLandPreservingNation(
            island.lands[sx][sy],
            Island.lands.Fuji,
            i - 2,
          );
        }
      }
      island.money -= cost;
      ctx.logData.logLandSuc({
        id,
        name,
        comId: kind,
        point,
        turn,
        labelKey: "fujiBuild",
      });
      return 1;
    }

    const seaChk = getSeaCheckType(landKind);
    const canReclaim = isQhakoRuleset()
      ? seaChk === 1 || seaChk === 3
      : landKind === Island.lands.Sea ||
        landKind === Island.lands.Oil ||
        landKind === Island.lands.Sbase;

    if (!canReclaim) {
      // 海、海底基地、油田、防波堤、海底記念碑しか埋め立てできない
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    if (seaCount === 7) {
      // 全部海だから埋め立て不能
      ctx.logEvent(
        {
          v: 1,
          kind: "command.cancel.noLandAround",
          island: name,
          comId: kind,
          point,
        },
        id,
      );
      return 0;
    }
    if (
      (landKind === Island.lands.Sea && lv >= 1) ||
      (isQhakoRuleset() && landKind === Island.lands.Breakwater)
    ) {
      // 浅瀬または防波堤の場合
      // 目的の場所を荒地にする
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Waste,
        0,
      );
      recordSeichiLog(ctx, island, "reclaim", kind, point);
      island.area++;

      if (seaCount <= 4) {
        // 周りの海が3ヘックス以内なので、浅瀬にする
        for (let i = 1; i < 7; i++) {
          const { sx, sy } = stepHex(x, y, i);
          if (
            inBounds(sx, sy) &&
            island.lands[sx][sy].kind === Island.lands.Sea &&
            !(isQhakoRuleset() && isUnderseaCityOrFarm(island.lands[sx][sy]))
          ) {
            // 範囲内の場合 (Perl hako-turn.cgi:1057: $HlandSea のみ浅瀬化、海底都市/海底農場($HlandOil)は除外)
            island.lands[sx][sy].value = 1;
          }
        }
      }
    } else {
      // 深海・油田・海底基地・海底記念碑なら、目的の場所を浅瀬にする
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Sea,
        1,
      );
      recordSeichiLog(ctx, island, "reclaim", kind, point);
    }

    // 金を差し引く
    island.money -= cost;
    return 1;
  }

  if (kind === Commands.destroy.id) {
    // 掘削
    const cannotDestroy = isQhakoRuleset()
      ? landKind === Island.lands.Sbase ||
        landKind === Island.lands.Oil ||
        landKind === Island.lands.Monster ||
        landKind === Island.lands.KInora ||
        getSeaCheckType(landKind) === 2 ||
        isUnderseaCityOrFarm(island.lands[x][y])
      : landKind === Island.lands.Sbase ||
        landKind === Island.lands.Oil ||
        landKind === Island.lands.Monster;

    if (cannotDestroy) {
      // 海底基地、油田、怪獣、究想いのら、艦船は掘削できない
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }

    const isOilSearch = landKind === Island.lands.Sea && lv === 0;
    const isSpaSearch =
      isQhakoRuleset() &&
      arg !== 0 &&
      (landKind === Island.lands.Plains ||
        landKind === Island.lands.Town ||
        (landKind === Island.lands.Waste && lv <= 1));

    if (isOilSearch || isSpaSearch) {
      // 海なら油田探し、qhako の平地/町/荒地(<=1)で arg!=0 なら温泉掘削
      if (arg === 0) {
        arg = 1;
      }
      const value = Math.min(arg * cost, island.money);
      let p = Math.floor(value / cost);
      if (isQhakoRuleset() && p > 50) {
        p = 50; // 最高50%
      }
      const spent = isQhakoRuleset() ? p * cost : value;
      island.money -= spent;

      if (isOilSearch) {
        // 見つかるか判定 (Perl hako-turn.cgi:1108-1124: ログの投資額は切捨て・上限前の value を表示)
        if (p > ctx.random(100)) {
          // 油田見つかる
          ctx.logEvent(
            {
              v: 1,
              kind: "command.oilFound",
              island: name,
              comId: kind,
              point,
              budget: value,
            },
            id,
          );
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Oil,
            0,
          );
        } else {
          // 無駄撃ちに終わる
          ctx.logEvent(
            {
              v: 1,
              kind: "command.oilNotFound",
              island: name,
              comId: kind,
              point,
              budget: value,
            },
            id,
          );
        }
      } else {
        // 温泉掘削 (Perl hako-turn.cgi:1125-1135)
        const mountainBonus =
          countAround(island.lands, x, y, Island.lands.Mountain, 7) * 10;
        if (p + mountainBonus > ctx.random(100)) {
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Waste,
            20 + ctx.random(p + 41),
          );
          ctx.logEvent(
            {
              v: 1,
              kind: "command.onsenFound",
              island: name,
              comId: kind,
              point,
              budget: value,
            },
            id,
          );
        } else {
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Waste,
            1,
          );
          ctx.logEvent(
            {
              v: 1,
              kind: "command.onsenNotFound",
              island: name,
              comId: kind,
              point,
              budget: value,
            },
            id,
          );
        }
      }
      return 1;
    }
    // 目的の場所を海にする。山なら荒地に。浅瀬・防波堤・海底記念碑なら深海に。
    if (landKind === Island.lands.Mountain) {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Waste,
        0,
      );
    } else if (
      landKind === Island.lands.Sea ||
      (isQhakoRuleset() &&
        (landKind === Island.lands.Breakwater ||
          landKind === Island.lands.SMonument))
    ) {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Sea,
        0,
      );
    } else {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Sea,
        1,
      );
      island.area--;
    }
    recordSeichiLog(ctx, island, "destroy", kind, point);
    // 金を差し引く
    island.money -= cost;
    return 1;
  }

  if (kind === Commands.selltree.id) {
    // 伐採 / 養殖場売却
    if (landKind === Island.lands.Sea && lv >= 10 && isQhakoRuleset()) {
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Sea,
        1,
      );
      ctx.logData.logLandSuc({
        id,
        name,
        comId: kind,
        point,
        turn,
        labelKey: "sellFish",
      });
      island.money += settings.treeValue * lv;
      return 0;
    }
    if (landKind !== Island.lands.Forest) {
      // 森以外は伐採できない
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    // 目的の場所を平地にする
    island.lands[x][y] = replaceLandPreservingNation(
      island.lands[x][y],
      Island.lands.Plains,
      0,
    );
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    // 売却金を得る
    island.money += settings.treeValue * lv;
    return isQhakoRuleset() ? 0 : 1;
  }

  if (
    kind === Commands.plant.id ||
    kind === Commands.farm.id ||
    kind === Commands.factory.id ||
    kind === Commands.base.id ||
    kind === Commands.monument.id ||
    kind === Commands.haribote.id ||
    kind === Commands.dbase.id
  ) {
    // qhako: 森上の地上建設(植林以外)は自動伐採売却して平地化 (Perl hako-turn.cgi:1214-1221)
    if (
      isQhakoRuleset() &&
      landKind === Island.lands.Forest &&
      kind !== Commands.plant.id
    ) {
      island.money += settings.treeValue * lv;
      ctx.logData.logLandSuc({
        id,
        name,
        comId: Commands.selltree.id,
        point,
        turn,
        labelKey: "autoCut",
      });
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Plains,
        0,
      );
      landKind = Island.lands.Plains;
      lv = 0;
    }

    // 地上建設系
    if (
      !(
        landKind === Island.lands.Plains ||
        landKind === Island.lands.Town ||
        (isQhakoRuleset() &&
          landKind === Island.lands.Sea &&
          lv === 1 &&
          kind === Commands.plant.id) ||
        (isQhakoRuleset() &&
          landKind === Island.lands.Sea &&
          lv === 0 &&
          !isUnderseaCityOrFarm(island.lands[x][y]) &&
          kind === Commands.dbase.id) ||
        (isQhakoRuleset() &&
          landKind === Island.lands.Base &&
          (kind === Commands.base.id || kind === Commands.monument.id)) ||
        (landKind === Island.lands.Monument && kind === Commands.monument.id) ||
        (landKind === Island.lands.Farm && kind === Commands.farm.id) ||
        (landKind === Island.lands.Factory && kind === Commands.factory.id) ||
        (landKind === Island.lands.Defence && kind === Commands.dbase.id)
      )
    ) {
      // 不適当な地形
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    // 種類で分岐
    if (kind === Commands.plant.id) {
      if (isQhakoRuleset() && landKind === Island.lands.Sea && lv === 1) {
        // 浅瀬を養殖場にする
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Sea,
          10,
        );
        ctx.logData.logLandSuc({
          id,
          name,
          comId: kind,
          point,
          turn,
          labelKey: "aquaculture",
        });
      } else {
        // 目的の場所を森にする
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Forest,
          1,
        ); // 木は最低単位
        ctx.logData.logPlantPublic({ id, name, turn });
        ctx.logData.logLandSuc({
          id,
          name,
          comId: kind,
          point,
          turn,
          secret: true,
        });
      }
    } else if (kind === Commands.base.id) {
      // 目的の場所をミサイル基地にする（qhako は既存基地への重ね建てで経験値加算）
      if (isQhakoRuleset() && landKind === Island.lands.Base) {
        const baseExpCap = getBaseExpCap(
          Island.lands.Base,
          ctx.warMode ?? ctx.hako,
        );
        if (lv >= baseExpCap) {
          // ミサイル数上限に達している場合は経験値を増やさない
        } else if (lv < 15) {
          island.lands[x][y].value = Math.min(baseExpCap, lv + 5);
        } else if (lv < 20) {
          island.lands[x][y].value = Math.min(baseExpCap, 20);
        } else {
          island.lands[x][y].value = Math.min(baseExpCap, lv + 1);
        }
      } else {
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Base,
          0,
        ); // 経験値0
      }
      ctx.logData.logPlantPublic({ id, name, turn });
      ctx.logData.logLandSuc({
        id,
        name,
        comId: kind,
        point,
        turn,
        secret: true,
      });
    } else if (kind === Commands.haribote.id) {
      // 目的の場所をハリボテにする
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Haribote,
        0,
      );
      ctx.logData.logLandSuc({
        id,
        name,
        comId: kind,
        point,
        turn,
        secret: true,
      });
      ctx.logData.logLandSuc({
        id,
        name,
        comId: Commands.dbase.id,
        point,
        turn,
      });
      if (isQhakoRuleset()) {
        // Perl hako-turn.cgi:1324-1330: コストチェックのみ行い資金非消費・ターン非消費で return 0
        memo.afMissile = 1;
        return 0;
      }
    } else if (kind === Commands.farm.id) {
      // 農場
      if (landKind === Island.lands.Farm) {
        // すでに農場の場合
        island.lands[x][y].value += isQhakoRuleset() ? 5 : 2;
        if (island.lands[x][y].value > 50) {
          island.lands[x][y].value = 50; // 最大 50000人
        }
      } else {
        // 目的の場所を農場に
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Farm,
          10,
        ); // 規模 = 10000人
      }
      ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    } else if (kind === Commands.factory.id) {
      // 工場
      if (landKind === Island.lands.Factory) {
        // すでに工場の場合
        island.lands[x][y].value += 10; // 規模 + 10000人
        if (island.lands[x][y].value > 100) {
          island.lands[x][y].value = 100; // 最大 100000人
        }
      } else {
        // 目的の場所を工場に
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Factory,
          30,
        ); // 規模 = 30000人
      }
      ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    } else if (kind === Commands.dbase.id) {
      // 防衛施設
      // Perl hako-turn.cgi:1393: ターン開始時に無かった島も、ここから着弾時の防衛判定をする
      if (memo.start) memo.start.defence = true;
      if (landKind === Island.lands.Defence) {
        // すでに防衛施設の場合: $arg に関わらず常に自爆装置セット (Perl hako-turn.cgi:1394-1397: lv=1, logBombSet)
        island.lands[x][y].value = 1;
        ctx.logEvent(
          {
            v: 1,
            kind: "command.dbaseSelfDestructSet",
            island: name,
            point,
            landKind,
            landValue: lv,
          },
          id,
        );
      } else if (
        isQhakoRuleset() &&
        landKind === Island.lands.Sea &&
        !isUnderseaCityOrFarm(island.lands[x][y])
      ) {
        // qhako: 深海で海底防衛施設 (Oil, value=5)
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Oil,
          5,
        );
        ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
      } else {
        // 目的の場所を防衛施設に (qhako: arg=1→ST防衛(10), arg=2→霧防衛(20), 他→0)
        const initVal =
          isQhakoRuleset() && arg === 1
            ? 10
            : isQhakoRuleset() && arg === 2
              ? 20
              : 0;
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Defence,
          initVal,
        );
        if (initVal > 0) {
          ctx.logData.logPlantPublic({ id, name, turn });
          ctx.logData.logLandSuc({
            id,
            name,
            comId: kind,
            point,
            turn,
            secret: true,
          });
        } else {
          ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
        }
      }
    } else if (kind === Commands.monument.id) {
      // 記念碑 (Perl hako-turn.cgi:1428-1505): lv===3 (廉価記念碑) は発射分岐を除外し通常建造で上書き許可
      if (isQhakoRuleset() && landKind === Island.lands.Monument && lv > 11) {
        // ロケット台からのロケット発射 (LV1=10%..LV7=70%)
        const weather = parseWeather(island.weather);
        if (weather.today > 1) {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "weatherAbort",
              comId: kind,
              detail: "rocket",
              island: name,
            },
            id,
          );
          slideBackWeatherAborted(ctx, island, clampedCommand);
          return 0;
        }
        const rocketLv = lv - 11; // 1..7
        if (rocketLv > ctx.random(10)) {
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Monument,
            11,
          );
          island.rocketLevel++;
          const parsedPrize = parsePrize(island.prize);
          const isFirst = (parsedPrize.flags & (1 << 9)) === 0;
          const reward = isFirst ? 64999 : 54999;
          if (isFirst) {
            parsedPrize.flags |= 1 << 9;
            island.prize = formatPrize(parsedPrize);
          }
          // Perl hako-turn.cgi:1478, 1482, 1565: 上限キャップ前に加算し、後続の cost 減算を反映
          // 報酬は賞金ランキング (money.log) に記録しない (Perl hako-turn.cgi:1470-1484)
          island.money += reward;
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.rocket",
              island: name,
              level: rocketLv,
              launched: true,
              reward,
            },
            id,
          );
        } else {
          const nextVal = Math.min(18, lv + 1);
          island.lands[x][y].value = nextVal;
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.rocket",
              island: name,
              level: nextVal - 11,
              launched: false,
              failed: true,
              reward: 0,
            },
            id,
          );
        }
      } else if (
        landKind === Island.lands.Monument &&
        (!isQhakoRuleset() || lv !== 3)
      ) {
        // すでに記念碑の場合（Perl hako-turn.cgi:1430: ロケット台・廉価記念碑 lv===3 を除く）：ターゲット取得
        const tIsland = ctx.getIsland(target);
        if (tIsland === undefined) {
          // ターゲットがすでにない場合は何も言わずに中止
          return 0;
        }
        if (isQhakoRuleset()) {
          // 国連保護チェック (Perl hako-turn.cgi:1436-1440)
          if (
            tIsland.turnsu + tIsland.evil < settings.unProtectionTurns ||
            tIsland.evil === 0
          ) {
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "unProtected",
                target: tIsland.name,
                comId: kind,
                island: name,
              },
              id,
              target,
            );
            return 0;
          }
          island.evil += 60;
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Waste,
            0,
          );
          ctx.logEvent(
            {
              v: 1,
              kind: "command.monumentLaunch",
              island: name,
              point,
              landKind,
              landValue: lv,
            },
            id,
          );
          const tx = command.tx ?? 0;
          const ty = command.ty ?? 0;
          let dx: number;
          let dy: number;
          if (tx === 0 && ty === 0) {
            dx = ctx.random(settings.islandSize);
            dy = ctx.random(settings.islandSize);
          } else {
            const stepped = stepHex(tx, ty, ctx.random(61));
            dx = stepped.sx;
            dy = stepped.sy;
          }
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.bigMissile",
              island: tIsland.name,
              point: [dx, dy],
            },
            tIsland.id,
          );
          wideDamage({
            id: tIsland.id,
            name: tIsland.name,
            lands: tIsland.lands,
            x: dx,
            y: dy,
            logEvent: (event, logId) => ctx.logEvent(event, logId),
            getIslandName: (oid) => ctx.getIsland(oid)?.name,
          });
        } else {
          ctx.islandMemo[tIsland.id].bigmissile++;
          // その場所は荒地に
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Waste,
            0,
          );
          ctx.logEvent(
            {
              v: 1,
              kind: "command.monumentLaunch",
              island: name,
              point,
              landKind,
              landValue: lv,
            },
            id,
          );
        }
      } else if (isQhakoRuleset() && landKind === Island.lands.Base) {
        // ミサイル基地上へのロケット台建設 (Perl hako-turn.cgi:1489-1493)
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Monument,
          12,
        );
        ctx.logData.logLandSuc({
          id,
          name,
          comId: kind,
          point,
          turn,
          labelKey: "rocketPad",
        });
      } else {
        // 目的の場所を記念碑に
        island.lands[x][y].kind = Island.lands.Monument;
        if (isQhakoRuleset()) {
          if (arg === 3) {
            cost = 2500; // 廉価記念碑
          } else if (arg > 3) {
            arg = 0;
          }
        } else if (arg >= settings.monumentName.length) {
          arg = 0;
        }
        island.lands[x][y].value = arg;
        ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
      }
    }

    // 金を差し引く
    island.money -= cost;

    // 回数付きなら、コマンドを戻す
    if (
      kind === Commands.farm.id ||
      kind === Commands.factory.id ||
      (isQhakoRuleset() && kind === Commands.base.id)
    ) {
      if (arg > 1) {
        arg--;
        slideBackRepeatCommand(ctx, island, {
          kind,
          target,
          x,
          y,
          arg,
        });
      }
    }
    return 1;
  }

  if (kind === Commands.mountain.id) {
    // 採掘場
    if (landKind !== Island.lands.Mountain) {
      // 山以外には作れない
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y].value += isQhakoRuleset() ? 10 : 5;
    if (island.lands[x][y].value > 200) {
      island.lands[x][y].value = 200; // 最大 200000人
      if (isQhakoRuleset()) {
        // Perl hako-turn.cgi:1596-1600: 最大規模超過時はコスト非消費・ターン非消費で最大規模中止ログを出力
        ctx.logEvent(
          {
            v: 1,
            kind: "command.cancel.maxLevel",
            island: name,
            comId: kind,
          },
          id,
        );
        return 0;
      }
    }
    if (isQhakoRuleset() && ctx.random(250) < settings.disMaizo) {
      // Perl hako-turn.cgi:1601-1605, 8401-8408 (logGold): 金鉱脈発見 (200 + random(1001))
      const v = 200 + ctx.random(1001);
      island.money += v;
      ctx.addPrizeMoney?.(id, v, "treasure");
      ctx.logEvent(
        {
          v: 1,
          kind: "command.gold",
          island: name,
          comId: kind,
          amount: v,
        },
        id,
      );
    }
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });

    // 金を差し引く
    island.money -= cost;
    if (arg > 1) {
      arg--;
      slideBackRepeatCommand(ctx, island, {
        kind,
        target,
        x,
        y,
        arg,
      });
    }
    return 1;
  }

  if (kind === Commands.sbase.id) {
    // 海底基地 (Perl hako-turn.cgi:1644-1648: 海底都市・海底農場の上書き不可)
    if (
      landKind !== Island.lands.Sea ||
      lv !== 0 ||
      (isQhakoRuleset() && isUnderseaCityOrFarm(island.lands[x][y]))
    ) {
      // 海以外には作れない
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y] = replaceLandPreservingNation(
      island.lands[x][y],
      Island.lands.Sbase,
      0,
    ); // 経験値0
    ctx.logData.logLandSuc({ id, name, comId: kind, point: "hidden", turn });
    // 金を差し引く
    island.money -= cost;
    return 1;
  }

  if (
    kind === Commands.missileNM.id ||
    kind === Commands.missilePP.id ||
    kind === Commands.missileST.id ||
    kind === Commands.missileLD.id
  ) {
    // 発見後攻撃制限（自島への誤射/テスト撃ちは除外）
    if (
      isQhakoRuleset() &&
      !isDelayed &&
      settings.attackRestrictTurn > 0 &&
      target !== id &&
      turn - island.startTurn <= settings.attackRestrictTurn
    ) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "attackRestricted",
          island: name,
          amount: settings.attackRestrictTurn,
          landKind: kind,
        },
        id,
      );
      return 0;
    }
    // ミサイル系
    return executeMissileCommand(
      ctx,
      island,
      kind,
      target,
      x,
      y,
      arg,
      cost,
      rpx,
      rpy,
      cNo,
    );
  }

  if (kind === Commands.sendmonster.id) {
    if (
      isQhakoRuleset() &&
      !isDelayed &&
      settings.attackRestrictTurn > 0 &&
      target !== id &&
      turn - island.startTurn <= settings.attackRestrictTurn
    ) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "attackRestricted",
          island: name,
          amount: settings.attackRestrictTurn,
          landKind: kind,
        },
        id,
      );
      return 0;
    }
    // 怪獣派遣：ターゲット取得
    const tIsland = ctx.getIsland(target);
    if (tIsland === undefined) {
      // ターゲットがすでにない
      ctx.logEvent(
        {
          v: 1,
          kind: "command.cancel.noTargetPeople",
          island: name,
          comId: kind,
        },
        id,
      );
      return 0;
    }

    // qhakoモード: 国連保護チェック・兵器消費(arg=2)・evil+40・1ターン遅延キュー投入 (Perl hako-turn.cgi:3225-3262)
    if (isQhakoRuleset() && !isDelayed) {
      if (
        (settings.unProtectionTurns > 0 &&
          tIsland.turnsu + tIsland.evil < settings.unProtectionTurns) ||
        tIsland.evil === 0
      ) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "unProtected",
            target: tIsland.name,
            comId: kind,
            island: name,
          },
          id,
          target,
        );
        return 0;
      }
      if (arg === 2) {
        if (island.weapon < 100) {
          ctx.logEvent(
            {
              v: 1,
              kind: "command.cancel.noWeapon",
              island: name,
              comId: kind,
              purpose: "monster",
            },
            id,
          );
          return 0;
        }
        island.weapon -= 100;
      }
      if (id !== target) {
        island.evil += 40;
      }
      island.money -= cost;
      ctx.logEvent(
        {
          v: 1,
          kind: "command.sendMonster",
          island: name,
          target: tIsland.name,
        },
        id,
        target,
      );
      // Perl hako-turn.cgi:3251: $HcomSendMonsterTurn (settings.sendMonsterDelayTurns) を参照
      ctx.enqueueDelayedCommand({
        executeTurn: turn + settings.sendMonsterDelayTurns,
        turn2: turn,
        islandId: id,
        kind,
        target,
        x,
        y,
        arg,
        ...(command.tx !== undefined ? { tx: command.tx } : {}),
        ...(command.ty !== undefined ? { ty: command.ty } : {}),
      });
      return 1;
    }

    // 遅延到着 (qhako: Perl hako-turn.cgi:4563-4573 doCommandLate)
    // カウンタ加算と到着ログ出力のみ行い、実出現は災害フェーズの怪獣出現ループへ委ねる
    if (isQhakoRuleset() && isDelayed) {
      const tMemo = ctx.islandMemo[tIsland.id];
      if (arg === 1) {
        tMemo.monstersend1 = (tMemo.monstersend1 ?? 0) + 1;
      } else if (arg === 2) {
        tMemo.monstersend2 = (tMemo.monstersend2 ?? 0) + 1;
      } else if (arg === 3) {
        tMemo.monstersend3 = (tMemo.monstersend3 ?? 0) + 1;
      } else {
        tMemo.monstersend++;
      }
      ctx.logEvent(
        {
          v: 1,
          kind: "command.sendMonsterArrive",
          island: name,
          target: tIsland.name,
        },
        id,
        target,
      );
      return 1;
    }

    // classic 即時実行
    ctx.logEvent(
      {
        v: 1,
        kind: "command.sendMonster",
        island: name,
        target: tIsland.name,
      },
      id,
      target,
    );
    island.money -= cost;
    ctx.islandMemo[tIsland.id].monstersend++;
    return 1;
  }

  if (kind === Commands.sell.id) {
    // 輸出量決定
    if (arg === 0) {
      arg = 1;
    }
    const value = Math.min(arg * -cost, island.food);
    // 輸出ログ
    ctx.logEvent(
      {
        v: 1,
        kind: "command.sellFood",
        island: name,
        comId: kind,
        amount: value,
      },
      id,
    );
    island.food -= value;
    island.money += Math.trunc(value / 10);
    return 0;
  }

  if (kind === Commands.food.id || kind === Commands.money.id) {
    // 援助可能人口制限 (Perl hako-turn.cgi:3449-3452: ログを出さずサイレント中止)
    if (
      isQhakoRuleset() &&
      settings.aidMinPop > 0 &&
      island.pop < settings.aidMinPop
    ) {
      return 0;
    }
    // 援助系：ターゲット取得 (Perl hako-turn.cgi:897, 3455-3480: Battle Field も制限対象外)
    const tIsland = ctx.getIsland(target);
    if (tIsland === undefined) {
      ctx.logEvent(
        {
          v: 1,
          kind: "command.cancel.noTarget",
          island: name,
          comId: kind,
        },
        id,
      );
      return 0;
    }

    // 援助量決定
    if (arg === 0) {
      arg = 1;
    }
    let value = 0;
    if (cost < 0) {
      value = Math.min(arg * -cost, island.food);
    } else {
      value = Math.min(arg * cost, island.money);
    }

    // 援助ログ
    ctx.logEvent(
      {
        v: 1,
        kind: "command.aid",
        island: name,
        target: tIsland.name,
        comId: kind,
        resource: cost < 0 ? "food" : "money",
        amount: value,
      },
      id,
      target,
    );

    if (cost < 0) {
      island.food -= value;
      tIsland.food += value;
    } else {
      island.money -= value;
      tIsland.money += value;
    }
    return 0;
  }

  if (kind === Commands.propaganda.id) {
    // 誘致活動 (Perl hako-turn.cgi:1614-1641: 回数指定連続実行対応)
    ctx.logData.logLandSuc({ id, name, comId: kind, turn });
    memo.propaganda = 1;
    island.money -= cost;
    if (isQhakoRuleset() && arg > 1) {
      arg--;
      slideBackRepeatCommand(ctx, island, {
        kind,
        target,
        x,
        y,
        arg,
        tx: clampedTx,
        ty: clampedTy,
      });
    }
    return 1;
  }

  if (kind === Commands.giveup.id) {
    // 放棄
    ctx.logEvent(
      {
        v: 1,
        kind: "command.giveup",
        island: name,
      },
      id,
    );
    ctx.pushHistoryEvent({
      v: 1,
      kind: "history.giveup",
      island: name,
    });
    memo.dead = 1;
    return 1;
  }

  if (isQhakoRuleset()) {
    // 発見後攻撃制限（追加ミサイル・特殊攻撃も含む。遅延到着実行は登録時に検証済みのためスキップ）
    // ※Perl hako-turn.cgi には同陣営への攻撃・偵察・工作員制限は存在しないため allyAttackBlocked は設けない
    if (
      !isDelayed &&
      settings.attackRestrictTurn > 0 &&
      target !== id &&
      turn - island.startTurn <= settings.attackRestrictTurn &&
      ((kind >= 50 && kind <= 59) || (kind >= 65 && kind <= 71))
    ) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "attackRestricted",
          island: name,
          amount: settings.attackRestrictTurn,
          landKind: kind,
        },
        id,
      );
      return 0;
    }

    const combatResult = executeQhakoCombatCommand(
      ctx,
      island,
      clampedCommand,
      cost,
      rpx,
      rpy,
      isDelayed,
      cNo,
      specialSpp ? { specialSpp: true } : undefined,
    );
    if (combatResult !== null) {
      return combatResult;
    }

    const shipResult = executeShipCommand(ctx, island, clampedCommand, cost);
    if (shipResult !== null) {
      return shipResult;
    }

    const ugResult = executeUndergroundCommand(
      ctx,
      island,
      clampedCommand,
      cost,
    );
    if (ugResult !== null) {
      return ugResult;
    }

    const oceanResult = executeOceanCommand(
      ctx,
      island,
      clampedCommand,
      cost,
      rpx,
      rpy,
    );
    if (oceanResult !== null) {
      return oceanResult;
    }

    const spaceResult = executeSpaceCommand(ctx, island, clampedCommand, cost);
    if (spaceResult !== null) {
      return spaceResult;
    }

    const petResult = executePetMonsterCommand(
      ctx,
      island,
      clampedCommand,
      cost,
    );
    if (petResult !== null) {
      return petResult;
    }

    const qhakoResult = executeQhakoCommand(
      ctx,
      island,
      clampedCommand,
      cost,
      rpx,
      rpy,
    );
    if (qhakoResult !== null) {
      return qhakoResult;
    }
  }

  return 1;
}
