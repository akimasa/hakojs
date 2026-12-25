import type { TurnEndTerrain } from "../community";
import coms from "../coms";
import {
  getEffectivePossessThreshold,
  isIslandFrozenForTurn,
  isSurvivalMode,
} from "../gameMode";
import type Hakojima from "../Hakojima";
import {
  countAround,
  HEX_RANGE_2,
  HEX_RANGE_3,
  inBounds,
  isSeaKind,
  resolveShipOwnerName,
  shipSpec,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import { parsePrize } from "../prize";
import settings from "../settings";
import { parseWeather } from "../weather";
import { recordSeichiLog, type TurnContext } from "./context";
import { ORDER_FLAG_AUTO_MONSTER_MISSILE } from "./economy";
import {
  executeQhakoMissileUnified,
  isSss1Active,
  isSss2ActiveTurn,
  type QhakoMissileOptions,
  setSss1Active,
  setSss2ActiveTurn,
} from "./missile";
import { slideBackWeatherAborted } from "./qhakoCommands";

export { isSss1Active, isSss2ActiveTurn };

function isQhakoMissileId(kind: number): boolean {
  return kind >= 50 && kind <= 59;
}

// Perl hako-turn.cgi:9469-9471 (estimateS): 強制怪獣誘導弾の対象は通常怪獣 ($HlandMonster) のみ（究想いのら除外）
function findMonsterOnIsland(
  lands: Island.Land[][],
): { mx: number; my: number } | null {
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      if (lands[x][y].kind === Island.lands.Monster) {
        return { mx: x, my: y };
      }
    }
  }
  return null;
}

function hasTargetOwnedAegisAround(
  lands: Island.Land[][],
  targetId: number,
  x: number,
  y: number,
  range: number,
): boolean {
  for (let i = 0; i < range; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) continue;
    const cell = lands[sx][sy];
    if (cell.kind === Island.lands.AegisShip) {
      const spec = shipSpec(cell.value);
      if (spec.ownerId === targetId) {
        return true;
      }
    }
  }
  return false;
}

function isUnProtected(tIsland: Island.Island): boolean {
  return (
    tIsland.turnsu + tIsland.evil < settings.unProtectionTurns ||
    tIsland.evil === 0
  );
}

export function executeQhakoCombatCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  cost: number,
  rpx: number[],
  rpy: number[],
  isDelayed = false,
  cNo = 0,
  missileOptions?: QhakoMissileOptions,
): number | null {
  const Commands = coms.coms;
  const { kind, target, x, y } = command;
  let arg = command.arg;
  const id = island.id;
  const name = island.name;
  const turn = ctx.turn;

  // Perl hako-turn.cgi:886-919: 対象島あり攻撃系コマンド共通チェック（攻撃制限・SSS2・BF）
  const isTargetCombatCmd =
    kind === Commands.spyAgent.id ||
    kind === Commands.recon.id ||
    (kind === Commands.colonyDrop.id && !(arg === 1 || arg === 2)) ||
    kind === Commands.sendSMonster.id ||
    kind === Commands.manipulateMonster.id ||
    kind === Commands.manipulateMonsterST.id;

  if (!isDelayed && isTargetCombatCmd) {
    if (
      target !== id &&
      settings.attackRestrictTurn > 0 &&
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
    const targetIsl = ctx.getIsland(target);
    if (targetIsl) {
      if (target !== id && isSss2ActiveTurn(targetIsl, turn)) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "sss2Blocked",
            island: name,
            landKind: kind,
          },
          id,
          targetIsl.id,
        );
        return 1;
      }
      if (targetIsl.isBattleField || target > 90) {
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
    }
  }

  // ダミー命令 (68): 偽公開ログ＋機密ログ出力、コスト消費・ターン非消費 (Perl $HcomDummy)
  if (kind === Commands.dummyOrder.id) {
    const fakeComId =
      arg === 1
        ? Commands.mountain.id
        : arg === 2
          ? Commands.reclaim.id
          : Commands.farm.id;
    island.money = Math.max(0, island.money - cost);
    if (arg === 2) {
      recordSeichiLog(ctx, island, "reclaim", fakeComId, [x, y]);
    } else {
      ctx.logData.logLandSuc({
        id,
        name,
        comId: fakeComId,
        point: [x, y],
        turn,
      });
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "dummyOrder",
        comId: fakeComId,
        island: name,
        point: [x, y],
      },
      id,
      undefined,
      "secret",
    );
    return 0;
  }

  // 工作員派遣 (66): arg=0地震(3T後/海50%失敗), arg=1アルミ箔(1T後周囲2hexのみ1T無効), arg>=2即時食料20%減
  if (kind === Commands.spyAgent.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) return 0;
    if (!isDelayed) {
      if (isUnProtected(tIsland)) {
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
      island.evil += 30;
      island.money -= cost;

      const emitSpyFail = (): number => {
        // Perl logSpyF: 失敗・阻止時は遅延ログを出力
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "spyFail",
            target: tIsland.name,
            comId: kind,
            island: name,
          },
          id,
          target,
          "late",
        );
        return 1;
      };

      if (ctx.random(5) === 0) {
        return emitSpyFail();
      }
      if (
        countAround(tIsland.lands, x, y, Island.lands.Police, HEX_RANGE_3) > 0
      ) {
        return emitSpyFail();
      }
      if (
        inBounds(x, y) &&
        isSeaKind(tIsland.lands[x][y].kind) &&
        hasTargetOwnedAegisAround(tIsland.lands, target, x, y, HEX_RANGE_3)
      ) {
        return emitSpyFail();
      }

      if (arg === 0) {
        // 海上は50%で失敗
        if (
          inBounds(x, y) &&
          isSeaKind(tIsland.lands[x][y].kind) &&
          ctx.random(2) === 0
        ) {
          return emitSpyFail();
        }
        ctx.enqueueDelayedCommand({
          executeTurn: turn + 3,
          turn2: turn,
          islandId: id,
          kind,
          target,
          x,
          y,
          arg: 0,
          ...(command.tx !== undefined ? { tx: command.tx } : {}),
          ...(command.ty !== undefined ? { ty: command.ty } : {}),
        });
      } else if (arg === 1) {
        ctx.enqueueDelayedCommand({
          executeTurn: turn + 1,
          turn2: turn,
          islandId: id,
          kind,
          target,
          x,
          y,
          arg: 1,
          ...(command.tx !== undefined ? { tx: command.tx } : {}),
          ...(command.ty !== undefined ? { ty: command.ty } : {}),
        });
      } else {
        // arg >= 2: 即時相手食料20%減少
        const burned = Math.floor(tIsland.food * 0.2);
        tIsland.food = Math.max(0, tIsland.food - burned);
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "spyArson",
            island: tIsland.name,
            amount: burned,
          },
          target,
          undefined,
          "late",
        );
      }

      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "spyAgent",
          target: tIsland.name,
          ...(arg === 1 ? { point: [x, y] as [number, number] } : {}),
          island: name,
          amount: arg,
        },
        id,
        target,
        "secret",
      );
      return 1;
    }

    // 遅延実行 (Perl hako-turn.cgi:4578-4595: arg===0: doIslandProcess 地震予約 / arg!==0: 周囲2hexのみ1T防衛無効)
    if (arg === 0) {
      const tMemo = ctx.islandMemo[tIsland.id];
      if (tMemo) {
        tMemo.pendingPunish = { kind: 1, x, y };
      }
    } else {
      const tMemo = ctx.islandMemo[tIsland.id];
      if (tMemo) {
        for (let i = 0; i < HEX_RANGE_2; i++) {
          const pt = stepHex(x, y, i);
          if (inBounds(pt.sx, pt.sy)) {
            tMemo.foilHexes.add(`${pt.sx},${pt.sy}`);
          }
        }
      }
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "spyFoil",
          island: tIsland.name,
          point: [x, y],
        },
        target,
        undefined,
        "public",
      );
    }
    return 1;
  }

  // 偵察 (67): ターン消費(return 1)、37hex内の基地/森/防衛/ハリボテ/銀行/幽霊船/海賊船を看破
  if (kind === Commands.recon.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) return 0;
    if (isUnProtected(tIsland)) {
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
    island.evil += 30;
    island.money -= cost;

    let baseCount = 0;
    // Perl hako-turn.cgi:1970-1984: 看破対象は Base/Sbase/Forest/Defence/Haribote/Bank/GhostShip/Pirate のみ (Deathtrap は対象外)
    for (let i = 0; i < HEX_RANGE_3; i++) {
      const { sx, sy } = stepHex(x, y, i);
      if (!inBounds(sx, sy)) continue;
      const cell = tIsland.lands[sx][sy];
      const tL = cell.kind;
      if (tL === Island.lands.Base || tL === Island.lands.Sbase) {
        baseCount++;
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "reconBase",
            island: tIsland.name,
            point: [sx, sy],
            amount: cell.value,
            landKind: tL,
          },
          id,
          target,
          "secret",
        );
      } else if (tL === Island.lands.Haribote) {
        // Perl hako-turn.cgi:1974-1977: value === 0 はハリボテ防衛施設、value > 0 はハリボテいのらとして区別報告
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: cell.value > 0 ? "reconHariboteInora" : "reconHaribote",
            island: tIsland.name,
            point: [sx, sy],
            amount: cell.value > 0 ? cell.value : tL,
          },
          id,
          target,
          "secret",
        );
      } else if (
        tL === Island.lands.Forest ||
        tL === Island.lands.Defence ||
        tL === Island.lands.Bank ||
        tL === Island.lands.GhostShip ||
        tL === Island.lands.Pirate
      ) {
        const ownerName = resolveShipOwnerName(
          tL,
          cell.value,
          (ownerId) => ctx.getIsland(ownerId)?.name,
        );
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "reconSpot",
            island: tIsland.name,
            point: [sx, sy],
            landKind: tL,
            landValue: cell.value,
            ...(ownerName ? { landOwner: ownerName } : {}),
          },
          id,
          target,
          "secret",
        );
      }
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.recon",
        island: name,
        target: tIsland.name,
        point: [x, y],
        bases: baseCount,
        traps: 0,
      },
      id,
      target,
      "secret",
    );
    return 1;
  }

  // コロニー落し (65)
  if (kind === Commands.colonyDrop.id) {
    // arg === 1: 自島 SSS1 即時発動 (Perl L2073-2078: target に依らず自島発動)
    if (arg === 1 && !isDelayed) {
      setSss1Active(island, true, turn);
      // Perl hako-turn.cgi:2076: SSS1 発動時は副作用として犯罪多発 (Crime = 1) を設定
      (island as Island.Island & { Crime?: number }).Crime = 1;
      island.money -= cost;
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "sss1",
          island: name,
        },
        id,
      );
      return 1;
    }
    // arg === 2: 自島 SSS2 1ターン後発動 (Perl L2079-2083, L4598-4603: target に依らず自島発動)
    if (arg === 2) {
      if (!isDelayed) {
        island.money -= cost;
        ctx.enqueueDelayedCommand({
          executeTurn: turn + 1,
          turn2: turn,
          islandId: id,
          kind,
          // Perl hako-turn.cgi:2081: 計画の目標をそのまま登録する (一覧に出る。発動は自島)
          target,
          x,
          y,
          arg: 2,
          ...(command.tx !== undefined ? { tx: command.tx } : {}),
          ...(command.ty !== undefined ? { ty: command.ty } : {}),
        });
        return 1;
      }
      setSss1Active(island, true, turn);
      setSss2ActiveTurn(island, turn);
      // Perl hako-turn.cgi:4602: SSS2 遅延発動時は副作用として犯罪多発 (Crime = 1) を設定
      (island as Island.Island & { Crime?: number }).Crime = 1;
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "sss2",
          island: name,
        },
        id,
      );
      return 1;
    }

    const tIsland = ctx.getIsland(target);
    if (!tIsland) return 0;

    if (!isDelayed) {
      // 宇宙賞 (bit 9 = 512) チェック (Perl L2086-2093)
      const parsedPrize = parsePrize(island.prize);
      if (!(parsedPrize.flags & 512)) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "noSpacePrize",
            comId: kind,
            island: name,
          },
          id,
        );
        return 0;
      }
      // 国連保護チェック (Perl L2096-2100: 自島撃ちも除外しない)
      if (isUnProtected(tIsland)) {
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
      // 兵器200必須 (Perl L2140)
      if (island.weapon < 200) {
        ctx.logEvent(
          {
            v: 1,
            kind: "command.cancel.noWeapon",
            island: name,
            comId: kind,
            purpose: "colony",
          },
          id,
        );
        return 0;
      }
      // 標的島天候不順チェック (Perl L2142)
      const targetWeather = parseWeather(tIsland.weather);
      const hasMilSat = (island.satellites[3] ?? 0) > 0;
      if (targetWeather.today > 1 && !hasMilSat) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "weatherAbort",
            comId: kind,
            detail: "target",
            island: name,
          },
          id,
        );
        // Perl hako-turn.cgi:2144-2148: order&512 ならフラグ付き命令戻しして return 0 で後続コマンドを実行
        slideBackWeatherAborted(ctx, island, command);
        return 0;
      }

      island.money -= cost;
      island.weapon -= 200;
      island.evil += 200;
      // Perl hako-turn.cgi:2153 (logEventT): スペースコロニー降下開始の公開ログを出力
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "colonyLaunch",
          island: name,
          target: tIsland.name,
        },
        id,
        target,
      );
      // Perl hako-turn.cgi:2150, 2157: $arg = 0 にリセットし $HcomcolonyTurn 遅延で登録
      ctx.enqueueDelayedCommand({
        executeTurn: turn + settings.colonyDelayTurns,
        turn2: turn,
        islandId: id,
        kind,
        target,
        x,
        y,
        arg: 0,
        ...(command.tx !== undefined ? { tx: command.tx } : {}),
        ...(command.ty !== undefined ? { ty: command.ty } : {}),
      });
      return 1;
    }

    // Perl hako-turn.cgi:4604-4608 (doCommandLate):
    // 遅延コロニー落し到着時はフラグ (colony++, tunami=2) と墜落ログ出力のみを行い、
    // ランダム座標への SuperDamage・併発津波・SSS1/SSS2 による防御は災害フェーズ (disasters.ts) に委譲する
    const tMemo = ctx.islandMemo[tIsland.id];
    if (tMemo) {
      tMemo.colony = (tMemo.colony ?? 0) + 1;
      tMemo.tunami = 2;
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "colonyDrop",
        target: tIsland.name,
        island: name,
      },
      id,
      target,
    );
    return 1;
  }

  // S怪獣派遣 (69)
  if (kind === Commands.sendSMonster.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) {
      // Perl hako-turn.cgi:3220-3223 (logMsNoTarget)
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

    if (!isDelayed) {
      if (isUnProtected(tIsland)) {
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
      // 建造禁止怪獣チェック (Perl L3232-3237)
      const survivalStartTurn = Math.max(0, settings.survivalStartTurn ?? 100);
      const isSurvivalUnrestricted =
        isSurvivalMode(ctx.hako) && turn > survivalStartTurn;
      if (
        !isSurvivalUnrestricted &&
        (arg > 30 || (arg >= 12 && arg <= 17) || arg === 23 || arg === 24)
      ) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "invalidSMonster",
            comId: kind,
            island: name,
          },
          id,
        );
        return 0;
      }
      // 兵器200必須 (Perl L3238-3243)
      if (island.weapon < 200) {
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
      island.weapon -= 200;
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
      // Perl hako-turn.cgi:3249: $HcomSSendMonsterTurn (settings.sSendMonsterDelayTurns) を参照
      ctx.enqueueDelayedCommand({
        executeTurn: turn + settings.sSendMonsterDelayTurns,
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

    // Perl hako-turn.cgi:4574-4577 (doCommandLate):
    // 遅延到着時は monsEnsei フラグ設定 (上書き) と到着ログ出力のみを行い、
    // 出現対象地形 (町・スラム・大都市・風車、kind=25 は海底都市) や SSS1/SSS2 防御は災害フェーズ (disasters.ts) に委譲する
    const maxKind = Math.max(0, settings.monsterBHP.length - 1);
    const monsterKind = Math.max(0, Math.min(maxKind, arg));
    const tMemo = ctx.islandMemo[tIsland.id];
    if (tMemo) {
      tMemo.monsEnsei = monsterKind;
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "sendSMonsterArrive",
        target: tIsland.name,
        island: name,
      },
      id,
      target,
    );
    return 1;
  }

  // 怪獣操作 (70) / ST怪獣操作 (71) (Perl hako-turn.cgi:3263-3295)
  // コマンドフェイズでは manipulate 方向フラグ設定・資金消費・ログ出力のみ行い、
  // 実移動は成長フェイズ (qhakoMonsters.ts) に委ねる
  if (
    kind === Commands.manipulateMonster.id ||
    kind === Commands.manipulateMonsterST.id
  ) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) return 0;

    if (arg < 1) {
      arg = 1;
    } else if (arg >= 7) {
      arg = 6;
    }

    (tIsland as Island.Island & { manipulate?: number }).manipulate = arg;
    if (!isDelayed) {
      island.money -= cost;
    }

    // Perl hako-turn.cgi:8353-8363 (logManipulate / logManipulateS):
    // ST怪獣操作は実行側へ secret、対象島へ発信元・移動方向を伏せた late ログを出力
    if (kind === Commands.manipulateMonsterST.id) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "manipulateMonsterST",
          island: name,
          target: tIsland.name,
          amount: arg,
        },
        id,
        target,
        "secret",
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "manipulateMonsterST",
          island: "",
          target: tIsland.name,
        },
        target,
        undefined,
        "late",
      );
    } else {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "manipulateMonster",
          island: name,
          target: tIsland.name,
          amount: arg,
        },
        id,
        target,
        "public",
      );
    }
    return 1;
  }

  if (!isQhakoMissileId(kind)) {
    return null;
  }

  // 追加ミサイル10種（および海獣掃討艇 SpecialSPP）は統一ミサイルエンジンへ委譲
  return executeQhakoMissileUnified(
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
    missileOptions,
  );
}

export function runAutoMonsterMissile(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
  peekedKind?: number,
): boolean {
  if ((island.orderFlags & ORDER_FLAG_AUTO_MONSTER_MISSILE) === 0) {
    return false;
  }
  const headKind = peekedKind ?? island.commands[0]?.kind;
  // Perl hako-turn.cgi:844: 海獣掃討艇による特殊SPP(200)が先頭のときは割り込まない
  if (headKind === 200) {
    return false;
  }
  const memo = ctx.islandMemo[island.id];
  if (memo?.autoMgmChecked) {
    return false;
  }
  if (memo) {
    memo.autoMgmChecked = true;
  }
  const monsterPos = findMonsterOnIsland(island.lands);
  if (!monsterPos) return false;
  const def = coms.coms.missileMGM;
  const mgmCost = coms.getEffectiveCommandCost(def, ctx.warMode);
  // Perl hako-turn.cgi:844-850, 945-950: 通常コマンドのコストチェックへ合流するため資金不足ログを出力して return 0
  if (island.money < mgmCost) {
    ctx.logEvent(
      {
        v: 1,
        kind: "command.cancel.noMoney",
        island: island.name,
        comId: def.id,
      },
      island.id,
    );
    return false;
  }

  const prevAfMissile = memo?.afMissile ?? 0;
  const prevMissileA = island.missileA;
  const result = executeQhakoCombatCommand(
    ctx,
    island,
    {
      kind: def.id,
      target: island.id,
      x: monsterPos.mx,
      y: monsterPos.my,
      arg: 1,
    },
    mgmCost,
    rpx,
    rpy,
  );
  // Perl hako-turn.cgi:844-850, 3209-3210: MGM 発射成功時は afMissile=2 がセットされ、
  // キューを消費せず return 0 で次反復（同時実行可能コマンド判定）へ進む
  return (
    (result !== null && result !== 0) ||
    (memo?.afMissile ?? 0) > prevAfMissile ||
    island.missileA > prevMissileA
  );
}

// 占有勝敗 (Perl hako-turn.cgi L9875-9925, hako-init.cgi:124,161)
export const POSSESS_WIN_MONEY = 99999;
export const POSSESS_WIN_FOOD = 99999;
export const POSSESS_WIN_WEAPON = 9999;

export function checkPossessVictory(
  ctx: TurnContext,
  hako: Hakojima,
  terrain?: ReadonlyMap<number, TurnEndTerrain>,
  defenders: readonly Island.Island[] = hako.islands,
): void {
  const possessThreshold = getEffectivePossessThreshold(hako);
  if (possessThreshold <= 0) return;
  const totalPoints = settings.islandSize * settings.islandSize;

  for (const defender of defenders) {
    // Perl hako-turn.cgi:124, 5777-5810: Battle Field (id > 90) および凍結島は占有勝敗対象外
    if (
      defender.isBattleField ||
      defender.id > 90 ||
      isIslandFrozenForTurn(hako, defender)
    ) {
      continue;
    }
    let unoccupied = 0;
    const ownerCounts = new Map<number, number>();

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = defender.lands[x][y];
        const nation = cell.nation ?? 0;
        // Perl hako-turn.cgi:9610, 9875: $LandCount{0} のみを未占有扱いとする (nation === defender.id は未占有ではない)
        if (nation === 0) {
          unoccupied++;
        } else if (nation > 0 && nation !== defender.id) {
          ownerCounts.set(nation, (ownerCounts.get(nation) ?? 0) + 1);
        }
      }
    }
    // Perl hako-turn.cgi:9875: 自島未占有マス数 ($LandCount{0}) < $Hpossess のみで発動
    if (ownerCounts.size === 0 || unoccupied >= possessThreshold) continue;

    const sortedOwners = [...ownerCounts.entries()].sort((a, b) => b[1] - a[1]);
    let rankIdx = 0;

    for (const [attackerId, count] of sortedOwners) {
      const w = Math.floor((count * 10000) / totalPoints + 0.5) / 100;
      if (w <= 1) continue;

      const attacker = hako.islands.find((i) => i.id === attackerId);
      if (!attacker) continue;

      // Perl hako-turn.cgi:9888-9889: 占有率 w > 1 の全攻撃島へ基本点 int(w) を配分
      const basePoints = Math.trunc(w);
      attacker.winP += basePoints;
      defender.loseP += basePoints;

      if (rankIdx === 0) {
        // Perl hako-turn.cgi:9890-9921: 1位ボーナス int(w * 2) + 報酬 + evil=20000 + 防御島武装放棄
        const bonusPoints = Math.trunc(w * 2);
        attacker.winP += bonusPoints;
        defender.loseP += bonusPoints;
        if (attacker.evil > 0) {
          attacker.evil = 20000;
        }
        const rewardMoney = POSSESS_WIN_MONEY;
        attacker.money = Math.min(
          settings.maxMoney,
          attacker.money + rewardMoney,
        );
        attacker.food = Math.min(
          settings.maxFood,
          attacker.food + POSSESS_WIN_FOOD,
        );
        attacker.weapon = Math.min(
          settings.maxWeapon,
          attacker.weapon + POSSESS_WIN_WEAPON,
        );

        // Perl hako-turn.cgi:9921: 降伏した島の発射可能数は 0 になる
        const defenderTerrain = terrain?.get(defender.id);
        if (defenderTerrain) defenderTerrain.missileK = 0;
        if (defender.turnEnd) defender.turnEnd.missileK = 0;

        // 敗北島の武装放棄 (防衛施設・ミサイル基地・土管→花、海底基地→海) + 全マス nation=0 + 国連保護化 (evil=0)
        for (let x = 0; x < settings.islandSize; x++) {
          for (let y = 0; y < settings.islandSize; y++) {
            const cell = defender.lands[x][y];
            cell.nation = 0;
            if (
              cell.kind === Island.lands.Defence ||
              cell.kind === Island.lands.Base ||
              cell.kind === Island.lands.Dokan
            ) {
              defender.lands[x][y] = {
                kind: Island.lands.Flower,
                value: ctx.random(13) + 1,
                nation: 0,
              };
            } else if (cell.kind === Island.lands.Sbase) {
              defender.lands[x][y] = {
                kind: Island.lands.Sea,
                value: 0,
                kind2: Island.lands.Sea,
                value2: 0,
                nation: 0,
              };
            }
          }
        }
        defender.evil = 0;

        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.possessVictory",
            island: attacker.name,
            target: defender.name,
            ratio: w,
            reward: rewardMoney,
          },
          attacker.id,
          defender.id,
        );
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "possessDisarm",
            island: defender.name,
          },
          defender.id,
        );
      }
      rankIdx++;
    }
  }
}
