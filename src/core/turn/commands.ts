import coms from "../coms";
import { countAround, inBounds, stepHex } from "../hex";
import * as Island from "../Island";
import settings, { isQhakoRuleset } from "../settings";
import type { TurnContext } from "./context";
import { executeMissileCommand } from "./missile";
import { executePetMonsterCommand } from "./monsterBattle";
import { executeQhakoCombatCommand } from "./qhakoCombat";
import { executeQhakoCommand } from "./qhakoCommands";
import { executeShipCommand } from "./qhakoShips";
import { executeOceanCommand, executeSpaceCommand } from "./submaps";
import { executeUndergroundCommand } from "./underground";

// コマンドフェイズ
export function executeCommand(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): number {
  const Commands = coms.coms;
  const memo = ctx.islandMemo[island.id];
  const peeked = island.commands[0];
  if (!peeked) {
    return 1;
  }
  // qhako モード: ミサイル／ハリボテ後の同一ターン内政継続時、非内政コマンドが来たら消費せずターン終了
  const isDomesticBuild =
    (peeked.kind >= 1 && peeked.kind <= 30) ||
    (peeked.kind >= 36 && peeked.kind <= 40) ||
    (peeked.kind >= 47 && peeked.kind <= 49) ||
    peeked.kind === Commands.dokan.id ||
    peeked.kind === Commands.ugBuild.id;
  if (isQhakoRuleset() && memo.afMissile >= 1 && !isDomesticBuild) {
    return 1;
  }

  // qhako: 地ならし(prepare2) + arg=22 で全荒地(value<=1)を自動展開
  if (
    isQhakoRuleset() &&
    peeked.kind === Commands.prepare2.id &&
    peeked.arg === 22
  ) {
    island.commands.shift();
    const expanded: Island.Command[] = [];
    const totalPoints = settings.islandSize * settings.islandSize;
    for (let i = 0; i < totalPoints; i++) {
      const sx = rpx[i];
      const sy = rpy[i];
      const c = island.lands[sx][sy];
      if (c.kind === Island.lands.Waste && c.value <= 1) {
        expanded.push({
          kind: Commands.prepare2.id,
          target: island.id,
          x: sx,
          y: sy,
          arg: 0,
        });
      }
    }
    if (expanded.length > 0) {
      island.commands.unshift(...expanded);
      island.commands.length = settings.commandMax;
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

  // コマンド取り出し（最初のを取り出し、以降を詰めて最後に資金繰り）
  const command = island.commands.shift();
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

  return executeSingleCommand(ctx, island, command, rpx, rpy);
}

export function executeSingleCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  rpx: number[],
  rpy: number[],
  isDelayed = false,
): number {
  const Commands = coms.coms;

  // 各要素の取り出し
  const [kind, target, x, y] = [
    command.kind,
    command.target,
    command.x,
    command.y,
  ];
  let arg = command.arg;
  // 導出値
  const [name, id, landKind, lv] = [
    island.name,
    island.id,
    island.lands[x][y].kind,
    island.lands[x][y].value,
  ];
  const comDef = coms.comFromId(kind);
  if (!comDef) {
    return 1;
  }
  const cost = coms.getEffectiveCommandCost(comDef);
  const point: [number, number] = [x, y];
  const turn = ctx.turn;
  const memo = ctx.islandMemo[island.id];

  if (command.kind === Commands.donothing.id) {
    // 資金繰り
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

  island.absent = 0;

  // コストチェック（遅延実行時は登録時に控除済み）
  if (!isDelayed && cost > 0) {
    // 金の場合
    if (island.money < cost) {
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
  } else if (!isDelayed && cost < 0) {
    // 食料の場合
    if (island.food < -cost) {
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
    if (
      landKind === Island.lands.Sea ||
      landKind === Island.lands.Sbase ||
      landKind === Island.lands.Oil ||
      landKind === Island.lands.Mountain ||
      landKind === Island.lands.Monster
    ) {
      // 海、海底基地、油田、山、怪獣は整地できない
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    // 目的の場所を平地にする
    island.lands[x][y] = { kind: Island.lands.Plains, value: 0 };
    if (isQhakoRuleset()) {
      memo.prepareCount++;
    } else {
      ctx.logData.logLandSuc({
        id,
        name,
        comId: Commands.prepare.id,
        point,
        turn,
      });
    }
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
    if (
      landKind !== Island.lands.Sea &&
      landKind !== Island.lands.Oil &&
      landKind !== Island.lands.Sbase
    ) {
      // 海、海底基地、油田しか埋め立てできない
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    // 周りに陸があるかチェック
    const seaCount =
      countAround(island.lands, x, y, Island.lands.Sea, 7) +
      countAround(island.lands, x, y, Island.lands.Oil, 7) +
      countAround(island.lands, x, y, Island.lands.Sbase, 7);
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
    if (landKind === Island.lands.Sea && lv === 1) {
      // 浅瀬の場合
      // 目的の場所を荒地にする
      island.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
      ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
      island.area++;

      if (seaCount <= 4) {
        // 周りの海が3ヘックス以内なので、浅瀬にする
        for (let i = 1; i < 7; i++) {
          const { sx, sy } = stepHex(x, y, i);
          if (
            inBounds(sx, sy) &&
            island.lands[sx][sy].kind === Island.lands.Sea
          ) {
            // 範囲内の場合
            island.lands[sx][sy].value = 1;
          }
        }
      }
    } else {
      // 海なら、目的の場所を浅瀬にする
      island.lands[x][y] = { kind: Island.lands.Sea, value: 1 };
      ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    }

    // 金を差し引く
    island.money -= cost;
    return 1;
  }

  if (kind === Commands.destroy.id) {
    // 掘削
    if (
      landKind === Island.lands.Sbase ||
      landKind === Island.lands.Oil ||
      landKind === Island.lands.Monster
    ) {
      // 海底基地、油田、怪獣は掘削できない
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    if (landKind === Island.lands.Sea && lv === 0) {
      // 海なら、油田探し
      // 投資額決定
      if (arg === 0) {
        arg = 1;
      }
      const value = Math.min(arg * cost, island.money);
      const p = Math.floor(value / cost);
      island.money -= value;

      // 見つかるか判定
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
        island.lands[x][y] = { kind: Island.lands.Oil, value: 0 };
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
      return 1;
    }
    // 目的の場所を海にする。山なら荒地に。浅瀬なら海に。
    if (landKind === Island.lands.Mountain) {
      island.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
    } else if (landKind === Island.lands.Sea) {
      island.lands[x][y].value = 0;
    } else {
      island.lands[x][y] = { kind: Island.lands.Sea, value: 1 };
      island.area--;
    }
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    // 金を差し引く
    island.money -= cost;
    return 1;
  }

  if (kind === Commands.selltree.id) {
    // 伐採 / 養殖場売却
    if (landKind === Island.lands.Sea && lv >= 10 && isQhakoRuleset()) {
      island.lands[x][y] = { kind: Island.lands.Sea, value: 1 };
      ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
      island.money += settings.treeValue * lv;
      return 0;
    }
    if (landKind !== Island.lands.Forest) {
      // 森以外は伐採できない
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    // 目的の場所を平地にする
    island.lands[x][y] = { kind: Island.lands.Plains, value: 0 };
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
    // 地上建設系
    if (
      !(
        landKind === Island.lands.Plains ||
        landKind === Island.lands.Town ||
        (isQhakoRuleset() &&
          landKind === Island.lands.Sea &&
          lv === 1 &&
          kind === Commands.plant.id) ||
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
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    // 種類で分岐
    if (kind === Commands.plant.id) {
      if (isQhakoRuleset() && landKind === Island.lands.Sea && lv === 1) {
        // 浅瀬を養殖場にする
        island.lands[x][y] = { kind: Island.lands.Sea, value: 10 };
        ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
      } else {
        // 目的の場所を森にする
        island.lands[x][y] = { kind: Island.lands.Forest, value: 1 }; // 木は最低単位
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
      // 目的の場所をミサイル基地にする
      island.lands[x][y] = { kind: Island.lands.Base, value: 0 }; // 経験値0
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
      island.lands[x][y] = { kind: Island.lands.Haribote, value: 0 };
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
        island.money -= cost;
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
        island.lands[x][y] = { kind: Island.lands.Farm, value: 10 }; // 規模 = 10000人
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
        island.lands[x][y] = { kind: Island.lands.Factory, value: 30 }; // 規模 = 30000人
      }
      ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
    } else if (kind === Commands.dbase.id) {
      // 防衛施設
      if (landKind === Island.lands.Defence && isQhakoRuleset() && arg !== 1) {
        // qhako: 既存防衛施設への重ね建てで S防衛(2) -> SS防衛(3) へ強化
        const nextLv = lv < 2 ? 2 : Math.min(3, lv + 1);
        island.lands[x][y].value = nextLv;
        ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
      } else if (landKind === Island.lands.Defence) {
        // すでに防衛施設の場合
        island.lands[x][y].value = 1; // 自爆装置セット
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
      } else {
        // 目的の場所を防衛施設に
        island.lands[x][y] = { kind: Island.lands.Defence, value: 0 };
        ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
      }
    } else if (kind === Commands.monument.id) {
      // 記念碑
      if (landKind === Island.lands.Monument) {
        // すでに記念碑の場合：ターゲット取得
        const tIsland = ctx.getIsland(target);
        if (tIsland === undefined) {
          // ターゲットがすでにない場合は何も言わずに中止
          return 0;
        }
        ctx.islandMemo[tIsland.id].bigmissile++;
        // その場所は荒地に
        island.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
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
      } else {
        // 目的の場所を記念碑に
        island.lands[x][y].kind = Island.lands.Monument;
        if (arg >= settings.monumentName.length) {
          arg = 0;
        }
        island.lands[x][y].value = arg;
        ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });
      }
    }

    // 金を差し引く
    island.money -= cost;

    // 回数付きなら、コマンドを戻す
    if (kind === Commands.farm.id || kind === Commands.factory.id) {
      if (arg > 1) {
        arg--;
        island.commands.pop();
        island.commands.unshift({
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
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y].value += isQhakoRuleset() ? 10 : 5;
    if (island.lands[x][y].value > 200) {
      island.lands[x][y].value = 200; // 最大 200000人
    }
    ctx.logData.logLandSuc({ id, name, comId: kind, point, turn });

    // 金を差し引く
    island.money -= cost;
    if (arg > 1) {
      arg--;
      island.commands.pop();
      island.commands.unshift({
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
    // 海底基地
    if (landKind !== Island.lands.Sea || lv !== 0) {
      // 海以外には作れない
      ctx.logData.logLandFail({
        id,
        name,
        comId: kind,
        landKind,
        landValue: lv,
        point,
        turn,
      });
      return 0;
    }
    island.lands[x][y] = { kind: Island.lands.Sbase, value: 0 }; // 経験値0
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
    if (isQhakoRuleset() && island.ally > 0 && target !== id) {
      const tIsl = ctx.getIsland(target);
      if (tIsl && tIsl.ally === island.ally) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "allyAttackBlocked",
            island: name,
          },
          id,
          target,
        );
        return 0;
      }
    }
    // 発見後攻撃制限（自島への誤射/テスト撃ちは除外）
    if (
      isQhakoRuleset() &&
      settings.attackRestrictTurn > 0 &&
      target !== id &&
      turn - island.startTurn <= settings.attackRestrictTurn
    ) {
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
    );
  }

  if (kind === Commands.sendmonster.id) {
    if (
      isQhakoRuleset() &&
      settings.attackRestrictTurn > 0 &&
      target !== id &&
      turn - island.startTurn <= settings.attackRestrictTurn
    ) {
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

    // qhakoモード: 怪獣派遣は1ターン遅延キューへ投入（Perl doCommandLate 準拠）
    if (isQhakoRuleset() && !isDelayed) {
      island.money -= cost;
      ctx.enqueueDelayedCommand({
        executeTurn: turn + 1,
        islandId: id,
        kind,
        target,
        x,
        y,
        arg,
      });
      return 1;
    }

    // メッセージ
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
    ctx.islandMemo[tIsland.id].monstersend++;
    if (!isDelayed) {
      island.money -= cost;
    }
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
    // 援助可能人口制限
    if (
      isQhakoRuleset() &&
      settings.aidMinPop > 0 &&
      island.pop < settings.aidMinPop
    ) {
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
    // 援助系：ターゲット取得
    const tIsland = ctx.getIsland(target);
    if (
      tIsland === undefined ||
      (isQhakoRuleset() && (tIsland.isBattleField || tIsland.id > 90))
    ) {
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
    // 誘致活動
    ctx.logData.logLandSuc({ id, name, comId: kind, turn });
    memo.propaganda = 1;
    island.money -= cost;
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
    // 同陣営への誤射・攻撃制限 (ally > 0 の味方島への攻撃コマンドを中止)
    if (
      island.ally > 0 &&
      target !== id &&
      ((kind >= 50 && kind <= 59) ||
        (kind >= 65 && kind <= 71 && kind !== Commands.dummyOrder.id))
    ) {
      const tIsl = ctx.getIsland(target);
      if (tIsl && tIsl.ally === island.ally) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "allyAttackBlocked",
            island: name,
          },
          id,
          target,
        );
        return 0;
      }
    }

    // 発見後攻撃制限（追加ミサイル・特殊攻撃も含む）
    if (
      settings.attackRestrictTurn > 0 &&
      target !== id &&
      turn - island.startTurn <= settings.attackRestrictTurn &&
      ((kind >= 50 && kind <= 59) || (kind >= 65 && kind <= 71))
    ) {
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

    const combatResult = executeQhakoCombatCommand(
      ctx,
      island,
      command,
      cost,
      rpx,
      rpy,
      isDelayed,
    );
    if (combatResult !== null) {
      return combatResult;
    }

    const shipResult = executeShipCommand(ctx, island, command, cost);
    if (shipResult !== null) {
      return shipResult;
    }

    const ugResult = executeUndergroundCommand(ctx, island, command, cost);
    if (ugResult !== null) {
      return ugResult;
    }

    const oceanResult = executeOceanCommand(ctx, island, command, cost);
    if (oceanResult !== null) {
      return oceanResult;
    }

    const spaceResult = executeSpaceCommand(ctx, island, command, cost);
    if (spaceResult !== null) {
      return spaceResult;
    }

    const petResult = executePetMonsterCommand(ctx, island, command, cost);
    if (petResult !== null) {
      return petResult;
    }

    const qhakoResult = executeQhakoCommand(ctx, island, command, cost);
    if (qhakoResult !== null) {
      return qhakoResult;
    }
  }

  return 1;
}
